// Save and reload with a wave's lane on its team (O10c, risky tier). A real 2050 Argent skirmish AI is ordered along the approach paths of a map with an unheld cannon (its team keeps the lane it
// chose: `TeamInstance.lane`); the world is checkpointed, rebuilt from the same setup, restored from the JSON, and both run on side by side: the world hash and the controllers hash every tick
// for 300 ticks, the lane on the restored team, and the whole state graph at the end must agree.
import { describe, expect, it } from 'vitest';
import type { MapWaypoint, PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { teamFollowApproachPath, teamMoveToApproachPath } from '../../src/aiplayer/behaviours';
import type { TeamInstance } from '../../src/aiplayer/state';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const wp = (name: string, label: string, p: [number, number], next?: string): MapWaypoint => ({ name, pos: { x: p[0], y: p[1], z: 0 }, labels: [label], ...(next === undefined ? {} : { links: [next] }) });
const WAYPOINTS: MapWaypoint[] = [
  { name: 'Player1Start', pos: { x: 300, y: 300, z: 0 } }, { name: 'Player2Start', pos: { x: 2700, y: 2700, z: 0 } },
  wp('c0', 'Center2', [900, 900], 'c1'), wp('c1', 'Center2', [1500, 1500], 'c2'), wp('c2', 'Center2', [2600, 2600]),
  wp('f0', 'Flank2', [300, 1000], 'f1'), wp('f1', 'Flank2', [300, 2400], 'f2'), wp('f2', 'Flank2', [2600, 2750]),
];

function build(): { world: World; unit: SimObject } {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(300, 300, 0, { waypoints: WAYPOINTS });
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: ARGENT, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: KILN, relation: 'enemies' }] },
    { index: KILN, faction: 'u2050.FactionKiln', color: 2, money: 100000 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(ARGENT, { difficulty: 'normal' }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  make('u2050.obj.MisfireCannon', 0, 1500, 1500);
  make('u2050.OpsCenter', KILN, 2700, 2700);
  return { world, unit: make('u2050.Warden', ARGENT, 300, 300) };
}

const hex = (n: number): string => (n >>> 0).toString(16);

describe('save and reload with a lane kept on a team', () => {
  it('the restored game keeps the lane, and agrees tick for tick and state for state', () => {
    const a = build();
    a.world.step();
    a.world.step();
    const ai = aiControllerOf(createReadonlyView(a.world), ARGENT);
    if (ai === undefined || ai === null) throw new Error('no AI');
    const inst: TeamInstance = ai.teams.createInstance(0, true);
    ai.teams.join(inst, a.unit.id);
    a.world.step();
    teamMoveToApproachPath(ai, inst, 'Center', false);
    expect(inst.lane?.label).toBe('Flank2');
    const cp = a.world.checkpoint();

    const t = build();
    t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    const twin = aiControllerOf(createReadonlyView(t.world), ARGENT);
    const restored = twin?.teams.instances.find((i: TeamInstance) => i.lane !== undefined);
    expect(restored?.lane).toEqual(inst.lane);
    expect(hex(t.world.hash())).toBe(hex(a.world.hash()));
    expect(hex(t.world.controllersHash())).toBe(hex(a.world.controllersHash()));

    // the follow after the restore stays on the lane on both sides
    const follow = (w: World, team: TeamInstance): void => {
      const c = aiControllerOf(createReadonlyView(w), ARGENT);
      if (c === undefined || c === null) throw new Error('no AI');
      teamFollowApproachPath(c, team, 'Center', false);
    };
    a.world.step();
    t.world.step();
    follow(a.world, inst);
    follow(t.world, restored as TeamInstance);
    for (let i = 0; i < 300; i++) {
      a.world.step();
      t.world.step();
      expect(hex(t.world.hash())).toBe(hex(a.world.hash()));
      expect(hex(t.world.controllersHash())).toBe(hex(a.world.controllersHash()));
    }
    const ca = a.world.checkpoint();
    const cb = t.world.checkpoint();
    expect(diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals)).toBeNull();
    expect(restored?.lane?.label).toBe('Flank2');
  });
});
