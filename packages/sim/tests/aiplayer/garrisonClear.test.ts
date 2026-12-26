// O10e of the 2050 objectives AI: the garrison picker asks the building's own container who may enter (`canContain`: a town building admits the `garrisoner` line infantry, a
// Blockhouse any infantry), and a unit with a garrison-clearing weapon is held on an enemy-occupied building on its lane until the building is empty. The AI is the real one,
// driven one tick at a time as the controller drives it. The picker case fails on the code before this slice (the old picker sent every infantry kind); the clearing case fails
// too: a Needle following its lane passes the occupied Police Station without attacking, and the occupants shoot it dead.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, MapWaypoint, ObjectView, SimObject } from '../../src';
import { createReadonlyView, flat, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { teamFollowApproachPath } from '../../src/aiplayer/behaviours';
import { teamGarrisonNearestBuilding } from '../../src/aiplayer/teamOrders';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const STATION = 'u2050.garrison.PoliceStation';
const WARDEN = 'u2050.Warden';
const LANCER = 'u2050.Lancer';
const NEEDLE = 'u2050.Needle';

type Pt = [number, number];
const wp = (name: string, p: Pt, next?: string): MapWaypoint => ({ name, pos: { x: p[0], y: p[1], z: 0 }, labels: ['Center2'], ...(next === undefined ? {} : { links: [next] }) });
const LANE: MapWaypoint[] = [wp('C.0', [900, 1500], 'C.1'), wp('C.1', [1500, 1500], 'C.2'), wp('C.2', [2200, 2200], 'C.3'), wp('C.3', [2600, 2600])];
const STARTS: MapWaypoint[] = [{ name: 'Player1Start', pos: { x: 300, y: 300, z: 0 } }, { name: 'Player2Start', pos: { x: 2700, y: 2700, z: 0 } }];

/** A 2050 game with one Argent AI (abilities on) and a lane to Kiln; Kiln holds a structure at its start so it is the wave's enemy. */
function game(difficulty: 'easy' | 'normal' = 'normal') {
  const w = u2050World(5, undefined, 300, undefined, undefined, (size) => flat(size, size, 0, { waypoints: [...STARTS, ...LANE] }));
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ARGENT, difficulty, withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: NEEDLE, min: 1, max: 8 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  w.make('u2050.OpsCenter', KILN, 2700, 2700);
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      w.run(1);
      ai.update(ctx());
    }
  };
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max && !done(); i++) tick(1);
    return done();
  };
  const missions = (): number => ai.doctrine.abilities.openMissions().filter((m) => m.pass === 'objectives').length;
  const viewOf = (o: SimObject): ObjectView => o as unknown as ObjectView;
  return { ...w, ai, issued, tick, until, missions, viewOf };
}
type G = ReturnType<typeof game>;

/** A Police Station with one Kiln Warden inside; its owner is Kiln once the Warden has gone in. */
function occupied(g: G, x: number, y: number): SimObject {
  const st = g.make(STATION, 0, x, y);
  const rider = g.make(WARDEN, KILN, x, y + 100);
  g.world.enqueue({ type: 'enter', player: KILN, objects: [rider.id], target: st.id });
  g.run(120);
  expect(st.slots.garrison?.count()).toBe(1);
  expect(st.owner).toBe(KILN);
  return st;
}

describe('the garrison picker asks the container', () => {
  it('base: a Warden and a Lancer told to garrison: only the Warden is ordered (the town building admits `garrisoner`, not every infantry)', () => {
    const w = u2050World(5);
    const view = createReadonlyView(w.world);
    const ai = new AiPlayer(ARGENT, 'normal', def({ faction: 'u2050.FactionArgent' }));
    const issued: Command[] = [];
    ai.ctx = { tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} };
    ai.w = view;
    const st = w.make(STATION, 0, 800, 800);
    const warden = w.make(WARDEN, ARGENT, 700, 800);
    const lancer = w.make(LANCER, ARGENT, 720, 800);
    teamGarrisonNearestBuilding(ai, [warden as unknown as ObjectView, lancer as unknown as ObjectView]);
    const enters = issued.filter((c): c is Extract<Command, { type: 'enter' }> => c.type === 'enter');
    expect(enters).toHaveLength(1);
    expect(enters[0]?.target).toBe(st.id);
    expect(enters[0]?.objects).toEqual([warden.id]);
  });
});

describe('a wave clears an occupied building on its lane', () => {
  it('base: the Needle is held on the Police Station and empties it from outside the occupants\' reach, then rejoins', () => {
    const g = game();
    const st = occupied(g, 1500, 1700);
    const needle = g.make(NEEDLE, ARGENT, 900, 1500);
    const inst = g.ai.teams.createInstance(0, true);
    g.ai.teams.join(inst, needle.id);
    g.run(181); // the capturer's own scan
    g.tick(2);
    teamFollowApproachPath(g.ai, inst, 'Center', false);
    expect(g.until(() => g.ai.doctrine.abilities.passHolds(needle.id), 600), 'the pass holds the Needle').toBe(true);
    expect(g.missions()).toBe(1);
    expect(g.until(() => (st.slots.garrison?.count() ?? 0) === 0, 2400), 'the building is empty').toBe(true);
    expect(g.world.get(needle.id), 'the Needle survived: it fired from beyond the occupants\' reach').toBeDefined();
    expect(g.until(() => !g.ai.doctrine.abilities.passHolds(needle.id), 120), 'the unit is free again').toBe(true);
    expect(g.missions()).toBe(0);
  });

  it('Easy runs no garrison mission (Normal does)', () => {
    const g = game('easy');
    const st = occupied(g, 1500, 1700);
    const needle = g.make(NEEDLE, ARGENT, 1000, 1500);
    const inst = g.ai.teams.createInstance(0, true);
    g.ai.teams.join(inst, needle.id);
    g.run(181);
    g.tick(2);
    teamFollowApproachPath(g.ai, inst, 'Center', false);
    g.tick(600);
    expect(g.missions()).toBe(0);
    expect(st.slots.garrison?.count()).toBe(1);
    expect(g.issued.filter((c) => c.type === 'attackObject')).toEqual([]);
  });
});
