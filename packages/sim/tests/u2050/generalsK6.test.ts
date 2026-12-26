// 2050 generals, Kiln slice K6: the capstones Unbroken (the Ironclad's vehicles cannot drop below 1 health for 20 s) and Total Mobilisation (the Host's Drill Yards, Hives and Forge Crawlers make free
// Levy batches for 45 s). Hand-built content on the committed 2050 rules (the power rows are slice K13's): a Command Bunker gets the two powers, a Drill Yard the `mobilise` marker and an Anvil the
// `unbroken` marker. Expected values are written out; Zero Hour never configures the types, so its behaviour and hashes are the unchanged suites.
import { describe, expect, it } from 'vitest';
import type { DamageInfo, PlayerEffectsDef, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
const ENEMY = 1;
const UNBROKEN = 'u2050.Power_Unbroken';
const MOBILISE = 'u2050.Power_TotalMobilisation';
const HOST = 'test.Upgrade_Host';
type Entry = Record<string, unknown> & { id: string; components?: { key: string; type: string; config: Record<string, unknown> }[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];
const obj = (files: RulesFiles, id: string): Entry => entries(files, 'objects').find((o) => o.id === id)!;

/** K13 shipped both powers: the Command Bunker holds them and the archetypes mark the Drill Yard, Hive, Forge Crawler and every ground vehicle, so only the quantity effect is grafted on. */
function edit(quantity: boolean): (files: RulesFiles) => void {
  return (files) => {
    if (quantity) {
      const effects: PlayerEffectsDef = { quantity: [{ object: 'u2050.Levy', quantity: 3 }] };
      entries(files, 'upgrades').push({ id: HOST, label: HOST, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects: effects, unmapped: [] });
    }
  };
}

const hit = (amount: number, damageType = 'armorPiercing'): DamageInfo => ({ source: null, sourcePlayer: ENEMY, damageType, deathType: 'normal', amount, weapon: null } as DamageInfo);
const health = (g: U2050World, o: SimObject): number => g.world.get(o.id)?.slots.body?.health ?? 0;
const alive = (g: U2050World, o: SimObject): boolean => g.world.get(o.id) !== undefined && (g.world.get(o.id)!.slots.body?.health ?? 0) > 0;

function scene(quantity = false): { g: U2050World; bunker: SimObject } {
  const g = u2050World(11, edit(quantity));
  const bunker = g.make('u2050.CommandBunker', KILN, 100, 100);
  g.make('u2050.FusionPlant', KILN, 500, 500);
  for (const science of ['u2050.Science_Unbroken', 'u2050.Science_TotalMobilisation']) g.world.services.economy.addScience(KILN, science);
  if (quantity) g.world.services.economy.addPlayerUpgrade(KILN, HOST);
  g.run(2);
  return { g, bunker };
}
const press = (g: U2050World, bunker: SimObject, power: string): void => {
  g.world.enqueue({ type: 'specialPower', player: KILN, objects: [bunker.id], power } as never);
  g.run(1);
};
const levies = (g: U2050World): number => g.events.filter((e) => e.type === 'unitProduced' && e.template === 'u2050.Levy').length;

describe('Unbroken', () => {
  it('a marked vehicle hit for ten times its health stays at 1 during the power, and dies to a hit after it ends', () => {
    const { g, bunker } = scene();
    const anvil = g.make('u2050.Anvil', KILN, 300, 300);
    const max = anvil.slots.body!.maxHealth;
    press(g, bunker, UNBROKEN);
    const until = g.world.players[KILN]!.unbrokenUntil!;
    expect(until - g.world.tick).toBe(600); // 20 s at 30 ticks
    g.world.damage(anvil.id, hit(max * 10));
    expect(health(g, anvil)).toBe(1);
    g.world.damage(anvil.id, hit(50, 'unresistable')); // the unit's own burn and unresistable hits are covered too (A2)
    expect(health(g, anvil)).toBe(1);
    g.run(until - g.world.tick); // the tick the power is over
    expect(g.world.players[KILN]!.unbrokenUntil).toBeUndefined();
    g.world.damage(anvil.id, hit(5));
    expect(alive(g, anvil)).toBe(false);
  });

  it('a scripted kill (Body.kill) still kills a marked vehicle during the power', () => {
    const { g, bunker } = scene();
    const anvil = g.make('u2050.Anvil', KILN, 300, 300);
    press(g, bunker, UNBROKEN);
    anvil.slots.body!.kill(null);
    expect(alive(g, anvil)).toBe(false);
  });

  it('an aircraft (no marker), and an enemy\'s marked vehicle, die during the power', () => {
    const { g, bunker } = scene();
    const hauler = g.make('u2050.Bison', KILN, 300, 300); // an aircraft: the marker goes on ground vehicles only
    const levy = g.make('u2050.Levy', KILN, 320, 300);
    const theirs = g.make('u2050.Anvil', ENEMY, 340, 300);
    press(g, bunker, UNBROKEN);
    for (const o of [hauler, levy, theirs]) g.world.damage(o.id, hit(100000));
    expect([hauler, levy, theirs].map((o) => alive(g, o))).toEqual([false, false, false]);
  });

  it('a hit that leaves health above 1 is taken whole', () => {
    const { g, bunker } = scene();
    const anvil = g.make('u2050.Anvil', KILN, 300, 300);
    const max = anvil.slots.body!.maxHealth;
    press(g, bunker, UNBROKEN);
    const before = health(g, anvil);
    g.world.damage(anvil.id, hit(10));
    expect(health(g, anvil)).toBeLessThan(before);
    expect(health(g, anvil)).toBeGreaterThan(before - 11);
    expect(before).toBe(max);
  });

  it('a save in the middle of the power reloads to the same hash, and the reloaded vehicle is still held at 1', () => {
    const { g, bunker } = scene();
    const anvil = g.make('u2050.Anvil', KILN, 300, 300);
    press(g, bunker, UNBROKEN);
    g.run(100);
    const saved = JSON.parse(JSON.stringify(g.world.checkpoint())) as ReturnType<typeof g.world.checkpoint>;
    const h = g.world.hash();
    const b = u2050World(11, edit(false));
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(h);
    b.world.damage(anvil.id, hit(1e6));
    expect(health(b, anvil)).toBe(1);
  });
});

describe('Total Mobilisation', () => {
  it('a Drill Yard makes a free Levy batch every Levy build time (180 ticks), the first a build time after the power, and none after 45 s', () => {
    const { g, bunker } = scene();
    const yard = g.make('u2050.DrillYard', KILN, 300, 300);
    g.run(10);
    const money = g.world.players[KILN]!.money;
    const queued = yard.slots.production!.entries().length;
    press(g, bunker, MOBILISE);
    const start = g.world.tick;
    const until = g.world.players[KILN]!.mobiliseUntil!;
    expect(until - start).toBe(1350); // 45 s at 30 ticks
    g.run(179);
    expect(levies(g)).toBe(0);
    g.run(41); // the exit lets the units out a few ticks apart
    expect(levies(g)).toBe(2); // the Drill Yard's own batch size is two
    g.run(180);
    expect(levies(g)).toBe(4);
    g.run(until - g.world.tick + 400); // past the end: 45 s holds seven batches' worth of build time (7 x 180 = 1260 of 1349), no more
    expect(levies(g)).toBe(14);
    expect(g.world.players[KILN]!.mobiliseUntil).toBeUndefined();
    expect(g.world.players[KILN]!.money).toBe(money); // free
    expect(yard.slots.production!.entries().length).toBe(queued); // outside the queue
  });

  it('under a quantity effect of 3 each batch is three Levies', () => {
    const { g, bunker } = scene(true);
    g.make('u2050.DrillYard', KILN, 300, 300);
    g.run(10);
    press(g, bunker, MOBILISE);
    g.run(220);
    expect(levies(g)).toBe(3);
  });

  it('a Drill Yard outside the power, and an enemy\'s Drill Yard, make nothing', () => {
    const { g, bunker } = scene();
    g.make('u2050.DrillYard', KILN, 300, 300);
    g.make('u2050.DrillYard', ENEMY, 300, 500);
    g.run(400);
    expect(levies(g)).toBe(0);
    press(g, bunker, MOBILISE);
    g.run(220);
    expect(g.events.filter((e) => e.type === 'unitProduced').every((e) => g.world.get((e as unknown as { id: number }).id)?.owner === KILN)).toBe(true);
    expect(levies(g)).toBe(2);
  });

  it('a save in the middle of the power reloads to the same hash and goes on to the same batches', () => {
    const { g, bunker } = scene();
    g.make('u2050.DrillYard', KILN, 300, 300);
    g.run(10);
    press(g, bunker, MOBILISE);
    g.run(100);
    const saved = JSON.parse(JSON.stringify(g.world.checkpoint())) as ReturnType<typeof g.world.checkpoint>;
    const h = g.world.hash();
    const b = u2050World(11, edit(false));
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(h);
    g.run(1400);
    b.run(1400);
    expect(b.world.hash()).toBe(g.world.hash());
    expect(levies(b)).toBe(levies(g));
    expect(levies(b)).toBeGreaterThan(10);
  });
});
