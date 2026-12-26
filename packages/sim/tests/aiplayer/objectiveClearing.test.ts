// O10f of the 2050 objectives AI (doctrine/objectives.ts `ObjectivePass.startClearing`): route clearing. A wave marching down an approach path with a hostile gun beside the lane sends the capturers
// it carries to take the gun, and keeps marching. The AI is the real one, driven a tick at a time as the controller drives it, on a 3000 x 3000 map with one hand-placed approach path.
// Until this file, no test exercised the detaching: the pass's other tests start their crews from idle teams.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, MapWaypoint, ObjectView, SimObject } from '../../src';
import { createReadonlyView, flat, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { teamFollowApproachPath } from '../../src/aiplayer/behaviours';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const CANNON = 'u2050.obj.MisfireCannon';
const WARDEN = 'u2050.Warden';

type Pt = [number, number];
const wp = (name: string, p: Pt, next?: string): MapWaypoint => ({ name, pos: { x: p[0], y: p[1], z: 0 }, labels: ['Center2'], ...(next === undefined ? {} : { links: [next] }) });
/** The one approach path to Kiln, from the Argent side to the Kiln side of the map; the cannon at (1500, 1700) stands a little over 100 off it. */
const LANE: MapWaypoint[] = [wp('C.0', [900, 900], 'C.1'), wp('C.1', [1500, 1500], 'C.2'), wp('C.2', [2200, 2200], 'C.3'), wp('C.3', [2600, 2600])];
const STARTS: MapWaypoint[] = [{ name: 'Player1Start', pos: { x: 300, y: 300, z: 0 } }, { name: 'Player2Start', pos: { x: 2700, y: 2700, z: 0 } }];

/** Argent (the AI, abilities on) with a team of `wardens` Wardens and `others` units that cannot capture, standing near the lane's first point; Kiln holds a structure at its start (the enemy of the waves). */
function game(wardens: number, others: number) {
  const w = u2050World(5, undefined, 300, undefined, undefined, (size) => flat(size, size, 0, { waypoints: [...STARTS, ...LANE] }));
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ARGENT, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: WARDEN, min: 1, max: 8 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  w.make('u2050.OpsCenter', KILN, 2700, 2700);
  const crew: SimObject[] = [];
  const rest: SimObject[] = [];
  for (let i = 0; i < wardens; i++) crew.push(w.make(WARDEN, ARGENT, 900 + i * 8, 950));
  for (let i = 0; i < others; i++) rest.push(w.make('u2050.Lancer', ARGENT, 900 + i * 8, 970));
  const inst = ai.teams.createInstance(0, true);
  for (const u of [...crew, ...rest]) ai.teams.join(inst, u.id);
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      w.run(1);
      ai.update(ctx());
    }
  };
  /** Ticks the world and the AI until `done` (at most `max` ticks). Shadows the fixture's `until`, which does not run the AI. */
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max && !done(); i++) tick(1);
    return done();
  };
  const missions = (): { unit: number }[] => ai.doctrine.abilities.openMissions().filter((m) => m.pass === 'objectives');
  return { ...w, ai, inst, crew, rest, issued, tick, until, missions, view: (o: SimObject) => o as unknown as ObjectView };
}

describe('route clearing: the wave\'s capturers take a gun beside its lane', () => {
  it('base: the Wardens are detached and take the cannon; the units that cannot capture keep marching', () => {
    const g = game(3, 2);
    g.run(181); // the capturers' powers are ready
    const cannon = g.make(CANNON, 0, 1500, 1700);
    g.tick(2);
    teamFollowApproachPath(g.ai, g.inst, 'Center', false);
    expect(g.inst.lane?.label, 'the wave is on the lane').toBe('Center2');
    const crewIds = g.crew.map((u) => u.id);
    const before = g.rest.map((u) => ({ x: u.pos.x, y: u.pos.y }));
    expect(g.until(() => g.missions().length > 0, 600), 'a mission opens while the wave marches').toBe(true);
    expect(g.missions().map((m) => m.unit).sort(), 'it holds the three Wardens and nobody else').toEqual([...crewIds].sort());
    g.tick(150);
    const gone = g.rest.filter((u) => g.world.get(u.id) === undefined).length;
    const marched = g.rest.filter((u, i) => g.world.get(u.id) !== undefined && Math.hypot(u.pos.x - (before[i] as { x: number }).x, u.pos.y - (before[i] as { y: number }).y) > 40).length;
    expect(marched + gone, 'the rest of the wave kept marching (or died drawing the fire)').toBe(2);
    expect(g.until(() => cannon.owner === ARGENT, 6000), 'the cannon is the AI\'s').toBe(true);
  });

  it('one Warden short of what the rules say: nothing is detached, the wave marches on whole', () => {
    const g = game(2, 2);
    g.run(181);
    g.make(CANNON, 0, 1500, 1700);
    g.tick(2);
    teamFollowApproachPath(g.ai, g.inst, 'Center', false);
    g.tick(600);
    expect(g.missions()).toEqual([]);
  });

  it('no gun near the lane: nothing is detached', () => {
    const g = game(3, 2);
    g.run(181);
    g.make(CANNON, 0, 2400, 700); // far from the lane
    g.tick(2);
    teamFollowApproachPath(g.ai, g.inst, 'Center', false);
    g.tick(600);
    expect(g.missions()).toEqual([]);
  });
});
