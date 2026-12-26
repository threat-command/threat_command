// `unpack` and `pack` (FI-6b-8, docs/components/pack-unpack.md): the Kiln Hive that becomes a Drill Yard and back, on the real 2050 content. The scenario u2050/units/hive/hive-deploy pins the timed
// behaviour end to end; these tests pin the gate, the verdicts, the exact health ratio, what is saved, and one named assertion for each thing that either survives a replacement or is ended on purpose:
//   AI team membership (ended, aiplayer/teamReplaced.test.ts), selection (the `objectReplaced` event the client follows), a Tap (let out alive), an Override record (follows), a checkpoint (replays).
import { describe, expect, it } from 'vitest';
import type { HashWriter, PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { overridesOf, startOverride } from '../../src/combat/override';
import { PackBody, packOf } from '../../src/combat/pack';
import { partsU2050 } from '../../src/parts/u2050';
import { diffGraphs } from '../../src/persist/diff';
import { glaRuleset } from '../fixtures/glaEngine';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const UNPACK = 'u2050.Ability_HiveUnpack';
const PACK = 'u2050.Ability_DrillYardPack';
const ARGENT = 1;
const KILN = 2;
const FRAY = 3;

const rejected = (w: U2050World): string[] => w.events.filter((e) => e.type === 'commandRejected').map((e) => (e as { reason: string }).reason);
const live = (w: U2050World, template: string, owner: number): SimObject[] => [...w.world.objects()].filter((o) => o.template.id === template && o.owner === owner);
const only = (w: U2050World, template: string, owner: number): SimObject => {
  const l = live(w, template, owner);
  expect(l.length, `${template} owned by ${owner}`).toBe(1);
  return l[0] as SimObject;
};
const hp = (o: SimObject): number => (o.slots.body as NonNullable<SimObject['slots']['body']>).health;

/** The press: enqueue and run one tick. */
function press(w: U2050World, o: SimObject, power: string): void {
  w.world.enqueue({ type: 'specialPower', player: o.owner, objects: [o.id], power } as never);
  w.run(1);
}

/** A Hive hurt by 100 of 400, unpacked at tick 4 and run until it is a Drill Yard (tick 184). */
function unpacked(extra?: (w: U2050World, hive: SimObject) => void): { w: U2050World; hive: SimObject; yard: SimObject } {
  const w = u2050World(7);
  const hive = w.make('u2050.Hive', KILN, 800, 800);
  w.make('u2050.FusionFurnace', KILN, 300, 300);
  w.run(2);
  w.world.enqueue({ type: 'debug.damage', player: KILN, objects: [hive.id], amount: 100 } as never);
  w.run(1);
  extra?.(w, hive);
  press(w, hive, UNPACK);
  w.run(185);
  return { w, hive, yard: only(w, 'u2050.DrillYard', KILN) };
}

describe('the gate', () => {
  it('only the Hive, the Drill Yard and the Fray Hideout, Cache, Caravan, Ark and Camp carry the components; a Zero Hour-shaped ruleset registers neither factory', () => {
    const real = partsU2050(compileContent(rulesetFromFiles(loadU2050Files())));
    const types = real.factories?.map((f) => f.type) ?? [];
    expect(types).toContain('unpack');
    expect(types).toContain('pack');
    const zh = partsU2050(compileContent(glaRuleset()));
    expect(zh.factories?.some((f) => f.type === 'unpack' || f.type === 'pack')).toBe(false);
    const entries = (loadU2050Files().objects as { entries: { id: string; components?: { type: string }[] }[] }).entries;
    const carriers = entries
      .filter((e) => (e.components ?? []).some((c) => c.type === 'unpack' || c.type === 'pack'))
      .map((e) => e.id)
      .sort();
    expect(carriers).toEqual(['u2050.Ark', 'u2050.Cache', 'u2050.Camp', 'u2050.Caravan', 'u2050.DrillYard', 'u2050.Hideout', 'u2050.Hive']);
  });

  it('an idle component writes nothing to the hash, and one that holds state writes it', () => {
    const w = u2050World(1);
    const hive = w.make('u2050.Hive', KILN, 800, 800);
    const body = packOf(hive) as PackBody;
    const words: number[] = [];
    const h = { u32: (n: number) => words.push(n), bool: (b: boolean) => words.push(b ? 1 : 0), str: () => words.push(-1) } as unknown as HashWriter;
    body.writeHash(h);
    expect(words).toEqual([]);
    body.packable = true;
    body.writeHash(h);
    expect(words).toEqual([0, 1, -1]);
  });
});

describe('the change in place', () => {
  it('takes 6 s: a Hive at tick 183, a Drill Yard at tick 184, at the same place and owner, with 340 of 440 health kept as a ratio', () => {
    const w = u2050World(7);
    const hive = w.make('u2050.Hive', KILN, 800, 800);
    w.run(2);
    w.world.enqueue({ type: 'debug.damage', player: KILN, objects: [hive.id], amount: 100 } as never);
    w.run(1);
    expect(hp(hive)).toBe(340);
    press(w, hive, UNPACK); // taken at tick 4, done at tick 4 + 180
    while (w.world.tick < 183) w.run(1);
    expect(live(w, 'u2050.DrillYard', KILN)).toHaveLength(0);
    expect(w.world.get(hive.id)).toBeDefined();
    w.run(2);
    const yard = only(w, 'u2050.DrillYard', KILN);
    expect(w.world.get(hive.id)).toBeUndefined();
    expect(yard.pos.x).toBe(800);
    expect(yard.pos.y).toBe(800);
    expect(hp(yard)).toBeCloseTo(900 * 17 / 22, 6); // 340 of 440 is 17/22
  });

  it('packs back at 6 s with the ratio kept: 17/22 of 900 becomes 340 of 440, and the saved state names the Hive', () => {
    const { w, yard } = unpacked();
    expect(packOf(yard)?.carried).toBe('u2050.Hive');
    expect(packOf(yard)?.packable).toBe(true);
    press(w, yard, PACK);
    w.run(185);
    const hive = only(w, 'u2050.Hive', KILN);
    expect(hp(hive)).toBeCloseTo(340, 6);
    expect(packOf(hive)?.carried).toBe('u2050.DrillYard');
    expect(rejected(w)).toEqual([]);
  });

  it('a Drill Yard built in the base does not pack: the press is refused invalidTarget', () => {
    const w = u2050World(7);
    const yard = w.make('u2050.DrillYard', KILN, 800, 800);
    press(w, yard, PACK);
    expect(rejected(w)).toEqual(['invalidTarget']);
    w.run(200);
    expect(w.world.get(yard.id)).toBeDefined();
    expect(live(w, 'u2050.Hive', KILN)).toHaveLength(0);
  });

  it('the objectReplaced event (what the client and the AI follow) names the old and the new id', () => {
    const w = u2050World(7);
    const hive = w.make('u2050.Hive', KILN, 800, 800);
    w.run(2);
    press(w, hive, UNPACK);
    const ev: SimEvent[] = w.run(185).filter((e) => e.type === 'objectReplaced');
    const yard = only(w, 'u2050.DrillYard', KILN);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ type: 'objectReplaced', from: hive.id, to: yard.id });
  });

  it('the passengers of a Hive step out when it unpacks, and are not inside the Drill Yard', () => {
    const { w, yard } = unpacked((_w, hive) => {
      const levy = _w.make('u2050.Levy', KILN, 800, 900);
      const contain = hive.slots.contain as NonNullable<SimObject['slots']['contain']>;
      expect(contain.add(levy)).toBe(true);
      expect(levy.containedBy).toBe(hive.id);
    });
    const levy = live(w, 'u2050.Levy', KILN)[0] as SimObject;
    expect(levy.containedBy).toBeNull();
    expect(yard.slots.contain).toBeUndefined();
  });

  it('production is cancelled and refunded when the Yard packs', () => {
    const { w, yard } = unpacked();
    const before = (w.world.players[KILN] as { money: number }).money;
    w.world.enqueue({ type: 'train', player: KILN, objects: [yard.id], template: 'u2050.Levy' } as never);
    w.run(2);
    const spent = before - (w.world.players[KILN] as { money: number }).money;
    expect(spent).toBeGreaterThan(0);
    press(w, yard, PACK);
    expect((w.world.players[KILN] as { money: number }).money).toBe(before);
  });

  it('a structure of anyone else on the spot refuses the unpack (illegalLocation) and the Hive stays', () => {
    const w = u2050World(7);
    w.make('u2050.Depot', FRAY, 800, 800 + 30);
    const hive = w.make('u2050.Hive', KILN, 800, 800);
    press(w, hive, UNPACK);
    expect(rejected(w)).toEqual(['illegalLocation']);
    w.run(200);
    expect(w.world.get(hive.id)).toBeDefined();
  });

  it('an enemy unit standing in the new footprint refuses the unpack (illegalLocation) and is not pushed; an own unit in the same place is walked out', () => {
    const w = u2050World(7);
    const hive = w.make('u2050.Hive', KILN, 800, 800);
    const foe = w.make('u2050.Levy', ARGENT, 810, 800);
    w.run(2);
    press(w, hive, UNPACK);
    expect(rejected(w)).toEqual(['illegalLocation']);
    w.run(200);
    expect(w.world.get(hive.id)).toBeDefined();
    expect(foe.pos.x).toBe(810);
  });

  it('own units left in the new footprint are walked out of it', () => {
    const w = u2050World(7);
    const hive = w.make('u2050.Hive', KILN, 800, 800);
    const levy = w.make('u2050.Levy', KILN, 810, 800);
    w.run(2);
    press(w, hive, UNPACK);
    expect(rejected(w)).toEqual([]);
    w.run(185);
    const yard = only(w, 'u2050.DrillYard', KILN);
    w.run(150);
    expect(Math.abs(levy.pos.x - yard.pos.x) > 14 || Math.abs(levy.pos.y - yard.pos.y) > 14).toBe(true);
  });

  it('a move order in the middle of the change cancels it: it is still a Hive 400 ticks on', () => {
    const w = u2050World(7);
    const hive = w.make('u2050.Hive', KILN, 800, 800);
    w.run(2);
    press(w, hive, UNPACK);
    w.run(60);
    w.world.enqueue({ type: 'move', player: KILN, objects: [hive.id], to: { x: 900, y: 900 } } as never);
    w.run(400);
    expect(live(w, 'u2050.DrillYard', KILN)).toHaveLength(0);
    expect(w.world.get(hive.id)).toBeDefined();
  });
});

describe('what survives a replacement, or is ended on purpose', () => {
  it('a Tap on the structure is let out alive at its edge (tapEnded, reason released), not killed with it', () => {
    const w = u2050World(7);
    const yardHive = w.make('u2050.Hive', KILN, 800, 800);
    w.make('u2050.FusionFurnace', KILN, 300, 300);
    w.run(2);
    press(w, yardHive, UNPACK);
    w.run(185);
    const yard = only(w, 'u2050.DrillYard', KILN);
    const cipher = w.make('u2050.Cipher', ARGENT, 600, 800);
    const slot = cipher.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>;
    expect(slot.execute('tap', yard)).toBe(true);
    w.run(2);
    w.events.length = 0;
    press(w, yard, PACK);
    w.run(185);
    const ended = w.events.filter((e) => e.type === 'tapEnded') as { reason: string; by: number; owner: number; building: number }[];
    expect(ended.map((e) => e.reason)).toEqual(['released']);
    expect(ended[0]).toMatchObject({ by: ARGENT, owner: KILN, building: yard.id }); // `by` is the tapper: the viewer filter (ui/events.ts) hands the event to the Tap's owner
    expect(w.world.get(cipher.id)).toBeDefined();
    expect(cipher.containedBy).toBeNull();
  });

  it('an overridden Hive cannot escape by unpacking: the record follows the new id with its owner, original and end tick unchanged, and the Yard goes back to Kiln when the Override ends', () => {
    const w = u2050World(7);
    const hive = w.make('u2050.Hive', KILN, 800, 800);
    w.make('u2050.FusionFurnace', ARGENT, 300, 300);
    w.run(2);
    expect(startOverride(w.world, hive, ARGENT, 900)).toBe(true);
    const ledger = overridesOf(w.world) as NonNullable<ReturnType<typeof overridesOf>>;
    const until = ledger.of(hive.id)?.until as number;
    press(w, hive, UNPACK);
    w.run(185);
    const yard = only(w, 'u2050.DrillYard', ARGENT);
    expect(ledger.has(hive.id)).toBe(false);
    expect(ledger.of(yard.id)).toMatchObject({ original: KILN, by: ARGENT, until });
    w.run(until - w.world.tick + 2);
    expect(yard.owner).toBe(KILN);
  });
});

describe('a save in the middle of the change', () => {
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  ];
  function build(): { world: World; hive: SimObject } {
    const content = compileContent(rulesetFromFiles(loadU2050Files()));
    const map = flat(300, 300, 0);
    const parts = realParts(map, content);
    const world = createSim({ seed: 7, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(world);
    const hive = world.create('u2050.Hive', KILN, { x: 800, y: 800, z: 0 }, 0);
    world.buildComplete(hive);
    return { world, hive };
  }
  const hex = (n: number): string => (n >>> 0).toString(16);

  /** Presses at tick 3, checkpoints at tick 90 (half through), restores a twin, and runs both 300 ticks; returns what differed (null: nothing). */
  function conform(omit: boolean): string | null {
    const a = build();
    while (a.world.tick < 2) a.world.step();
    a.world.enqueue({ type: 'specialPower', player: KILN, objects: [a.hive.id], power: UNPACK } as never);
    while (a.world.tick < 90) a.world.step();
    const cp = a.world.checkpoint(omit ? { omit: { field: 'until', match: (v: object) => v instanceof PackBody } } : {});
    const t = build();
    t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    if (hex(a.world.hash()) !== hex(t.world.hash())) return `world hash after the restore: ${hex(t.world.hash())} vs ${hex(a.world.hash())}`;
    for (let i = 0; i < 300; i++) {
      a.world.step();
      t.world.step();
      if (hex(a.world.hash()) !== hex(t.world.hash())) return `world hash ${i + 1} ticks on (tick ${a.world.tick}): ${hex(t.world.hash())} vs ${hex(a.world.hash())}`;
    }
    const ca = a.world.checkpoint();
    const cb = t.world.checkpoint();
    const d = diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals);
    const yards = [...t.world.objects()].filter((o) => o.template.id === 'u2050.DrillYard').length;
    return yards !== 1 ? `the restored twin has ${yards} Drill Yards` : d === null ? null : `${d.path}: ${d.a} vs ${d.b}`;
  }

  it('the restored game agrees tick for tick and state for state, and the Yard appears at the same tick in both', () => {
    expect(conform(false)).toBeNull();
  });
});
