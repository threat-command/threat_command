// 2050 generals, Kiln slice K4: `upgrade.speed` (a vehicle's top speed, apart from the Ram's charge), `playerEffects.quantity` (the batch a factory makes) and the production `trainFactor` (the Forge Crawler's
// `crawler.train`). Hand-built content on the committed 2050 rules. Zero Hour never writes any of these fields, so its behaviour is the unchanged suites and hashes.
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, SimObject } from '../../src';
import { RamCharge } from '../../src/combat/ramCharge';
import type { LocomotionImpl } from '../../src/move/locomotion';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
type Entry = Record<string, unknown> & { id: string; components?: { type: string; config: Record<string, unknown> }[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];
const upgrade = (files: RulesFiles, id: string, playerEffects?: PlayerEffectsDef): void => {
  entries(files, 'upgrades').push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(playerEffects !== undefined ? { playerEffects } : {}), unmapped: [] });
};
const component = (files: RulesFiles, object: string, type: string): { config: Record<string, unknown> } => entries(files, 'objects').find((o) => o.id === object)!.components!.find((c) => c.type === type)!;

// ---- upgrade.speed ----------------------------------------------------------------------------------------------------------------------------------------------------
const SLOW = 'test.Upgrade_Slow';
const withSpeed = (files: RulesFiles): void => {
  upgrade(files, SLOW);
  entries(files, 'objects').find((o) => o.id === 'u2050.Ram')!.components!.push({ key: 'upgrade.speed', type: 'upgrade.speed', config: { triggeredBy: [SLOW], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, factor: 0.9 }, unmapped: [] } as never);
};
const topSpeed = (o: SimObject): number => (o.slots.locomotion as LocomotionImpl).set.locomotors[0]!.maxSpeed('pristine');
const charge = (o: SimObject): RamCharge => o.components.find((c): c is RamCharge => c instanceof RamCharge)!;
/** Ground covered by a Ram sent east from rest, measured over the second 60 ticks (cruising). */
function cruised(w: U2050World, ram: SimObject): number {
  w.world.enqueue({ type: 'move', player: KILN, objects: [ram.id], to: { x: 2500, y: 300 } });
  w.run(60);
  const x0 = ram.pos.x;
  w.run(60);
  return ram.pos.x - x0;
}

describe('upgrade.speed', () => {
  it('a Ram under factor 0.9 covers 10 percent less ground than an untouched one', () => {
    const plain = u2050World(5, withSpeed);
    const slow = u2050World(5, withSpeed);
    const a = plain.make('u2050.Ram', KILN, 300, 300);
    const b = slow.make('u2050.Ram', KILN, 300, 300);
    slow.world.enqueue({ type: 'debug.setUpgrade', player: KILN, objects: [b.id], upgrade: SLOW, on: true });
    slow.run(2);
    plain.run(2);
    const base = cruised(plain, a);
    const less = cruised(slow, b);
    expect(base).toBeGreaterThan(50);
    expect(less / base).toBeCloseTo(0.9, 2);
  });

  it('the Ram charge doubles the slowed speed and gives back the slowed speed, not the full one', () => {
    const w = u2050World(6, withSpeed);
    const ram = w.make('u2050.Ram', KILN, 300, 300);
    const full = topSpeed(ram);
    w.world.enqueue({ type: 'debug.setUpgrade', player: KILN, objects: [ram.id], upgrade: SLOW, on: true });
    w.run(2);
    expect(topSpeed(ram)).toBeCloseTo(full * 0.9, 9);
    expect(charge(ram).initiate('u2050.Ability_RamCharge', {} as never)).toBe(true);
    expect(topSpeed(ram)).toBeCloseTo(full * 1.8, 9);
    w.run(120);
    expect(charge(ram).charging()).toBe(false);
    expect(topSpeed(ram)).toBeCloseTo(full * 0.9, 9);
  });

  it('a Ram whose trigger is removed (the mux reset path) returns to full speed', () => {
    // An object-type trigger: removing a player-type upgrade only deletes it from the player set and never runs the reset (no removal path reaches a module).
    const OBJ_TRIGGER = 'test.Upgrade_SlowObject';
    const w = u2050World(8, (files) => {
      entries(files, 'upgrades').push({ id: OBJ_TRIGGER, label: OBJ_TRIGGER, type: 'object', cost: { money: 0, buildTimeSec: 0 }, builtin: true, unmapped: [] });
      withSpeed(files);
      component(files, 'u2050.Ram', 'upgrade.speed').config['triggeredBy'] = [OBJ_TRIGGER];
    });
    const ram = w.make('u2050.Ram', KILN, 300, 300);
    const full = topSpeed(ram);
    w.world.enqueue({ type: 'debug.setUpgrade', player: KILN, objects: [ram.id], upgrade: OBJ_TRIGGER, on: true });
    w.run(2);
    expect(topSpeed(ram)).toBeCloseTo(full * 0.9, 9);
    w.world.enqueue({ type: 'debug.setUpgrade', player: KILN, objects: [ram.id], upgrade: OBJ_TRIGGER, on: false });
    w.run(2);
    expect(topSpeed(ram)).toBeCloseTo(full, 9);
  });

  it('without the upgrade the speed is the template\'s', () => {
    const w = u2050World(7, withSpeed);
    const ram = w.make('u2050.Ram', KILN, 300, 300);
    const other = u2050World(7).make('u2050.Ram', KILN, 300, 300);
    w.run(2);
    expect(topSpeed(ram)).toBe(topSpeed(other));
  });
});

// ---- quantity and crawler.train ---------------------------------------------------------------------------------------------------------------------------------------
const HOST = 'test.Upgrade_Host';
const unitsMade = (w: U2050World, template: string): number => w.events.filter((e) => e.type === 'unitProduced' && e.template === template).length;

describe('playerEffects.quantity', () => {
  const makeLevies = (effects: PlayerEffectsDef | undefined): number => {
    const w = u2050World(8, (files) => { if (effects !== undefined) upgrade(files, HOST, effects); });
    const yard = w.make('u2050.DrillYard', KILN, 300, 300);
    w.make('u2050.FusionPlant', KILN, 500, 500);
    if (effects !== undefined) w.world.services.economy.addPlayerUpgrade(KILN, HOST);
    w.world.enqueue({ type: 'train', player: KILN, objects: [yard.id], template: 'u2050.Levy' });
    w.run(2000);
    return unitsMade(w, 'u2050.Levy');
  };

  it('a Levy order yields the factory\'s two with no effect, and three under quantity 3', () => {
    expect(makeLevies(undefined)).toBe(2);
    expect(makeLevies({ quantity: [{ object: 'u2050.Levy', quantity: 3 }] })).toBe(3);
  });

  it('a quantity for another object changes nothing', () => {
    expect(makeLevies({ quantity: [{ object: 'u2050.Breaker', quantity: 5 }] })).toBe(2);
  });
});

describe('production trainFactor (crawler.train)', () => {
  const NAME = 'crawler.train';
  /** The tick the first Ram appears from a Forge Crawler. */
  const ramTick = (trainFactor: string | undefined, factor: number | undefined): number => {
    const w = u2050World(9, (files) => {
      const config = component(files, 'u2050.ForgeCrawler', 'production').config;
      if (trainFactor !== undefined) config['trainFactor'] = trainFactor;
      else delete config['trainFactor']; // K13: the shipped Forge Crawler names crawler.train now, so "no name" is made by removing it
      if (factor !== undefined) upgrade(files, HOST, { factors: { [NAME]: factor } });
    });
    const crawler = w.make('u2050.ForgeCrawler', KILN, 300, 300);
    w.make('u2050.FusionPlant', KILN, 500, 500);
    if (factor !== undefined) w.world.services.economy.addPlayerUpgrade(KILN, HOST);
    w.world.enqueue({ type: 'train', player: KILN, objects: [crawler.id], template: 'u2050.Ram' });
    expect(w.until(() => unitsMade(w, 'u2050.Ram') > 0, 6000)).toBe(true);
    return w.events.find((e) => e.type === 'unitProduced')!.tick;
  };

  it('a Forge Crawler under 0.75 finishes in three quarters of the time; with no factor, or no name on the config, the time is unchanged', () => {
    const base = ramTick(undefined, undefined);
    expect(ramTick(NAME, undefined)).toBe(base);
    expect(ramTick(undefined, 0.75)).toBe(base);
    expect(ramTick(NAME, 0.75)).toBe(Math.ceil(base * 0.75));
  });
});
