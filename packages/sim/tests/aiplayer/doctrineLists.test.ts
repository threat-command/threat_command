// The doctrine's per-tick environment (aiplayer/doctrine/abilities.ts `envOf`).
//
// `envOf` now reads each enemy player's own id-ordered list and merges them, and builds the neutral objects (`hostile`) only when a rule asks. The order is
// what the rules' tie-breaks read (`nearest` keeps the first of equal distances), so it must stay the whole table's id order: across enemy players, with the
// neutral objects interleaved, and after an owner change.
import { describe, expect, it } from 'vitest';
import type { OverlayV1 } from '@threat-command/packs/sim';
import type { ObjectView, PlayerSetup } from '../../src';
import { compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { envOf, unitPowersOf } from '../../src/aiplayer/doctrine/abilities';
import { isAlive, isUnderConstruction } from '../../src/aiplayer/objects';
import { shootsGround } from '../../src/aiplayer/powers';
import { loadU2050Files } from '../fixtures/u2050';
import { def, harness, scriptedRng } from './harness';

const AI = 2;
const USA = 1;
const TEST = 3;
const PLAYERS: readonly PlayerSetup[] = [
  { index: USA, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: AI, relation: 'enemies' }] },
  { index: AI, faction: 'fx.AiChina', color: 2, money: 5000, relations: [{ with: USA, relation: 'enemies' }, { with: TEST, relation: 'enemies' }] },
  { index: TEST, faction: 'fx.FactionTest', color: 3, money: 5000, relations: [{ with: AI, relation: 'enemies' }] },
];

const ids = (list: readonly ObjectView[]): number[] => list.map((o) => o.id);

/** The ids a whole-table filter gives: the membership and order the environment must have. */
const filtered = (world: ReturnType<typeof harness>['world'], owns: (owner: number) => boolean): number[] =>
  world.objects().filter((o) => owns(o.owner) && isAlive(o) && !isUnderConstruction(o)).map((o) => o.id);

const enemy = (owner: number): boolean => owner === USA || owner === TEST;

describe('the doctrine environment', () => {
  it('merges the enemy players\' lists in table id order, keeps the neutral objects for hostile only, and skips unfinished objects', () => {
    const h = harness(def(), { players: PLAYERS });
    // creation interleaves owners: a per-player concat would not read this order
    const neutral1 = h.w.create('fx.SupplyCenter', 0, 100, 100);
    const usa = h.w.create('fx.Ranger', USA, 200, 100);
    const test = h.w.create('fx.RedGuard', TEST, 300, 100);
    const own = h.w.create('fx.Ranger', AI, 400, 100);
    const neutral2 = h.w.create('fx.CommandCenter', 0, 500, 100);
    const usa2 = h.w.create('fx.HeavyTank', USA, 600, 100);
    const building = h.world.create('fx.RedGuard', TEST, { x: 700, y: 100, z: 0 }, 0, { underConstruction: true });
    h.tick(1);
    const env = envOf(h.ai);
    expect(ids(env.foes)).toEqual(filtered(h.world, enemy));
    expect(ids(env.foes)).toEqual([usa.id, test.id, usa2.id]);
    expect(ids(env.guns)).toEqual(env.foes.filter((o) => shootsGround(h.ai, o)).map((o) => o.id));
    expect(ids(env.hostile)).toEqual(filtered(h.world, (owner) => owner === 0 || enemy(owner)));
    expect(ids(env.hostile)).toEqual([neutral1.id, usa.id, test.id, neutral2.id, usa2.id]); // neutral and enemy interleaved by id
    expect(ids(env.hostile)).not.toContain(own.id);
    expect(ids(env.foes)).not.toContain(building.id);
    expect(envOf(h.ai)).toBe(env); // one build per tick
  });

  it('keeps the id order after an owner change to neutral', () => {
    const h = harness(def(), { players: PLAYERS });
    const neutral = h.w.create('fx.SupplyCenter', 0, 100, 100);
    const usa = h.w.create('fx.Ranger', USA, 200, 100);
    const test = h.w.create('fx.RedGuard', TEST, 300, 100);
    const usa2 = h.w.create('fx.HeavyTank', USA, 600, 100);
    h.tick(1);
    expect(ids(envOf(h.ai).foes)).toEqual([usa.id, test.id, usa2.id]);
    expect(h.world.changeOwner(usa, 0, 'capture')).toBe(true);
    h.tick(1);
    const env = envOf(h.ai);
    expect(ids(env.foes)).toEqual([test.id, usa2.id]);
    expect(ids(env.hostile)).toEqual([neutral.id, usa.id, test.id, usa2.id]); // the new neutral object stays between its id neighbours
  });
});

describe('the doctrine unit-power list', () => {
  it('is built once per AI and reads a special power changed in place by a live apply', () => {
    const input = rulesetFromFiles(loadU2050Files());
    const content = compileContent(input);
    const map = flat(300, 300, 0);
    const parts = realParts(map, content);
    const players: readonly PlayerSetup[] = [
      { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000 },
    ];
    const world = createSim({
      seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true,
      live: { ruleset: input, startStack: [], prepare: parts.prepare as NonNullable<typeof parts.prepare> },
    });
    parts.bind?.(world);
    const view = createReadonlyView(world);
    const ai = new AiPlayer(1, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent' }), ['abilities']));
    ai.ctx = { tick: world.tick, world: view, rng: scriptedRng(), issue: () => {}, emit: () => {} };
    ai.w = view;
    const powers = unitPowersOf(ai);
    expect(powers.map((p) => p.def.id)).toEqual([...powers.map((p) => p.def.id)].sort()); // id order
    const capture = powers.find((p) => p.def.id === 'u2050.Ability_WardenCapture');
    expect(capture, 'the Warden capture power is a unit rule').toBeDefined();
    const before = capture!.def.reloadTicks;
    const reload = {
      schema: 'gen.overlay/1', id: 'reload', label: 'reload', targets: { pack: 'u2050-rules', schema: '^6' },
      patches: [{ op: 'set', kind: 'specialPowers', entry: 'u2050.Ability_WardenCapture', path: 'reloadMs', value: 60000 }],
    } as unknown as OverlayV1;
    world.enqueue({ type: 'overlay.apply', player: 1, stack: [reload] });
    world.step(); // the live apply updates the compiled definition in place
    expect(capture!.def.reloadTicks).not.toBe(before);
    const after = unitPowersOf(ai);
    expect(after).toBe(powers); // still the one build: membership and order come from the rules
    expect(after.find((p) => p.def.id === 'u2050.Ability_WardenCapture')?.def).toBe(capture!.def); // the current definition, not a copy
  });
});
