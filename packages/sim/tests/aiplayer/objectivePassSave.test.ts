// A checkpoint in the middle of the objective pass's missions (aiplayer/doctrine/objectives.ts `ObjectivePass`): a lone capturer walking to a solar tower, and a crew gathering outside a drone
// tower. The restored game agrees with the original tick for tick and state for state, and a checkpoint that leaves the passes out does not (the mission really is saved). The AI is the real
// Argent controller of the 2050 rules.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, CheckpointRefused, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files } from '../fixtures/u2050';
import { enclose } from '../fixtures/objectiveGather';

const ME = 1;

type Make = (template: string, owner: number, x: number, y: number) => SimObject;
type Layout = (make: Make, world: World) => SimObject;

function build(layout: Layout, player = ME): { world: World; unit: SimObject } {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(600, 600, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(player, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  return { world, unit: layout(make, world) };
}

const solar = (make: Make): SimObject => {
  make('u2050.obj.SolarTower', 0, 3200, 300);
  return make('u2050.Warden', ME, 300, 300);
};
const tower = (make: Make): SimObject => {
  make('u2050.obj.DroneTower', 0, 3200, 300);
  const first = make('u2050.Warden', ME, 300, 300);
  for (let i = 1; i < 4; i++) make('u2050.Warden', ME, 300, 300 + i * 8);
  return first;
};
/** O10e: a Kiln Warden inside a Police Station, and an Argent Needle within its garrison-clearing reach (300 + 100). */
const garrison = (make: Make, world: World): SimObject => {
  const st = make('u2050.garrison.PoliceStation', 0, 3200, 300);
  const rider = make('u2050.Warden', 2, 3200, 400);
  world.enqueue({ type: 'enter', player: 2, objects: [rider.id], target: st.id });
  return make('u2050.Needle', ME, 2850, 300);
};

const hex = (n: number): string => (n >>> 0).toString(16);

function conform(layout: Layout, omit: boolean): string | null {
  const a = build(layout);
  let at = -1;
  for (let i = 0; i < 2400 && at < 0; i++) {
    a.world.step();
    if (aiControllerOf(createReadonlyView(a.world), ME)?.doctrine.abilities.passHolds(a.unit.id) === true) at = a.world.tick;
  }
  if (at < 0) throw new Error('the mission never opened');
  for (let i = 0; i < 20; i++) a.world.step();
  const cp = a.world.checkpoint(omit ? { omit: { field: 'passes', match: (v: object) => v.constructor.name === 'Abilities' && 'passes' in v } } : {});
  const t = build(layout);
  // the active save takes the ordinary restore path (the hash check on); only the omission witness skips it, to see the divergence
  t.world.restore(JSON.parse(JSON.stringify(cp)), omit ? { skipHashCheck: true } : {});
  if (hex(a.world.hash()) !== hex(t.world.hash())) return `world hash after the restore: ${hex(t.world.hash())} vs ${hex(a.world.hash())}`;
  if (hex(a.world.controllersHash()) !== hex(t.world.controllersHash())) return `controllers hash after the restore: ${hex(t.world.controllersHash())} vs ${hex(a.world.controllersHash())}`;
  for (let i = 0; i < 400; i++) {
    a.world.step();
    t.world.step();
    if (hex(a.world.hash()) !== hex(t.world.hash())) return `world hash ${i + 1} ticks on`;
    if (hex(a.world.controllersHash()) !== hex(t.world.controllersHash())) return `controllers hash ${i + 1} ticks on`;
  }
  const ca = a.world.checkpoint();
  const cb = t.world.checkpoint();
  const d = diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals);
  return d === null ? null : `${d.path}: ${d.a} vs ${d.b}`;
}

const failure = (layout: Layout): string | null => {
  try {
    return conform(layout, true);
  } catch (e) {
    return `threw: ${(e as Error).message}`;
  }
};

describe.each([['a capturer walking to a solar tower', solar], ['a crew gathering at a drone tower', tower], ['a Needle clearing a garrison', garrison]] as const)('save and reload inside %s', (_name, layout) => {
  it('the restored game agrees tick for tick and state for state', () => {
    expect(conform(layout, false)).toBeNull();
  });

  it('a checkpoint that leaves the passes out fails (the mission really is saved)', () => {
    const f = failure(layout);
    expect(f).not.toBeNull();
    expect(f).not.toContain('never opened');
  });
});

it('resumes a partially elapsed stall, drops the same Levy on the same tick, and captures after reload', () => {
  const kiln = 2;
  const layout: Layout = (make, world) => {
    const first = make('u2050.Levy', kiln, 1100, 650);
    for (const y of [750, 850, 950]) make('u2050.Levy', kiln, 1100, y);
    make('u2050.obj.DroneTower', 0, 1800, 800);
    world.players[kiln]!.upgrades.add('u2050.Upgrade_ClaimCrews');
    return first;
  };
  const a = build(layout, kiln);
  const b = build(layout, kiln);
  const held = (world: World): boolean => aiControllerOf(createReadonlyView(world), kiln)?.doctrine.abilities.passHolds(a.unit.id) === true;
  while (a.world.tick < 220 && !held(a.world)) a.world.step();
  expect(held(a.world)).toBe(true);
  enclose(a.world, a.unit);
  for (let i = 0; i < 100; i++) a.world.step();
  expect(held(a.world)).toBe(true);
  const checkpoint = JSON.parse(JSON.stringify(a.world.checkpoint()));
  b.world.restore(checkpoint);
  expect(b.world.controllersHash()).toBe(a.world.controllersHash());
  expect(b.world.hash()).toBe(a.world.hash());
  const saved = a.world.tick;
  let released = -1;
  let captured = false;
  for (let i = 1; i <= 900 && !captured; i++) {
    const out = a.world.step();
    b.world.step();
    expect(b.world.controllersHash(), `controllers at +${i}`).toBe(a.world.controllersHash());
    expect(b.world.hash(), `world at +${i}`).toBe(a.world.hash());
    if (released < 0 && !held(a.world)) released = a.world.tick;
    captured = out.events.some((e) => e.type === 'ownerChanged' && e.id === 5 && e.to === kiln);
  }
  expect(released - saved).toBeGreaterThan(0);
  expect(released - saved).toBeLessThan(100);
  expect(captured).toBe(true);
  expect(b.world.get(5)?.owner).toBe(kiln);
});

describe('a checkpoint saved inside a drone-tower crew', () => {
  it('an ordinary restore refuses a mission whose power was left out, for a controllers-hash reason', () => {
    const a = build(tower);
    let at = -1;
    for (let i = 0; i < 2400 && at < 0; i++) {
      a.world.step();
      if (aiControllerOf(createReadonlyView(a.world), ME)?.doctrine.abilities.passHolds(a.unit.id) === true) at = a.world.tick;
    }
    if (at < 0) throw new Error('the mission never opened');
    for (let i = 0; i < 20; i++) a.world.step();
    const cp = a.world.checkpoint({ omit: { field: 'power', match: (v: object) => 'crew' in v && 'building' in v && 'deadline' in v && 'phase' in v } });
    const t = build(tower);
    let refused: unknown;
    try {
      t.world.restore(JSON.parse(JSON.stringify(cp)));
    } catch (e) {
      refused = e;
    }
    expect(refused).toBeInstanceOf(CheckpointRefused);
    expect((refused as CheckpointRefused).code).toBe('hash');
    expect((refused as Error).message).toContain('controllers hash');
  });
});
