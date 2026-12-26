// A checkpoint in the middle of the Ram's charge mission and of the Levy's claim mission (aiplayer/doctrine/ramCharge.ts, claim.ts): the restored game agrees with the original tick for tick and
// state for state, and a checkpoint that leaves the passes out does not (the mission really is saved). The AI is the real Kiln controller of the 2050 rules.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files } from '../fixtures/u2050';

const ME = 2; // Kiln: the AI

type Make = (template: string, owner: number, x: number, y: number) => SimObject;
type Layout = (make: Make) => SimObject;

function build(layout: Layout): { world: World; unit: SimObject } {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(600, 600, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(ME, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  return { world, unit: layout(make) };
}

const sturdy = (o: SimObject): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const ram = (make: Make): SimObject => {
  const r = make('u2050.Ram', ME, 300, 300);
  sturdy(r);
  sturdy(make('u2050.Dart', 1, 430, 305));
  return r;
};
const levy = (make: Make): SimObject => {
  make('u2050.Depot', 0, 500, 300);
  return make('u2050.Levy', ME, 300, 300);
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
  t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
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

describe.each([['the Ram charge', ram], ['the Levy claim', levy]] as const)('save and reload inside %s', (_name, layout) => {
  it('the restored game agrees tick for tick and state for state', () => {
    expect(conform(layout, false)).toBeNull();
  });

  it('a checkpoint that leaves the passes out fails (the mission really is saved)', () => {
    const f = failure(layout);
    expect(f).not.toBeNull();
    expect(f).not.toContain('never opened');
  });
});
