import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const POWER = 'u2050.Ability_BreakerThermite';
const CHARGE = 'u2050.BreakerCharge';
const hp = (o: SimObject): number => o.slots.body!.health;
const charges = (w: ReturnType<typeof u2050World>): number => w.world.objects().filter((o) => o.template.id === CHARGE).length;

/** The targets stand unarmed so that nothing but the charge touches the Breaker or the victim. */
const unarmed = (...ids: string[]) => (files: RulesFiles): void => {
  for (const o of files['objects']!.entries as { id: string; weaponSets: unknown[] }[]) if (ids.includes(o.id)) o.weaponSets = [];
};

describe('Breaker Thermite Charge on the shipped 2050 rules', () => {
  it('runs up to an Anvil, plants a charge that rides it, and 4 seconds later takes 600 off it through its armour', () => {
    const w = u2050World(1, unarmed('u2050.Anvil'));
    const breaker = w.make('u2050.Breaker', KILN, 100, 150);
    w.run(1000); // the power's 30 second reload at the start
    const anvil = w.make('u2050.Anvil', ARGENT, 260, 150);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [breaker.id], power: POWER, target: anvil.id });
    expect(w.until(() => charges(w) > 0, 600)).toBe(true);
    expect(w.events.some((e) => e.type === 'specialPowerFired' && (e as { power?: string }).power === POWER)).toBe(true);
    const planted = w.world.tick;
    expect(breaker.pos.x).toBeGreaterThan(150); // it ran up
    expect(hp(anvil)).toBe(1010);
    expect(w.until(() => hp(anvil) < 1010, 300)).toBe(true);
    expect(w.world.tick - planted).toBe(120); // 4 s at 30 ticks a second
    expect(hp(anvil)).toBe(410); // 600 unresistable: no armour reduces it
    expect(charges(w)).toBe(0);
    expect(hp(breaker)).toBe(breaker.slots.body!.maxHealth);
  });

  it.each(['u2050.Ram', 'u2050.Mandate', 'u2050.Rookery'])('destroys a %s in one charge', (template) => {
    const w = u2050World(1, unarmed(template));
    const breaker = w.make('u2050.Breaker', KILN, 100, 150);
    w.run(1000);
    const target = w.make(template, ARGENT, 140, 150);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [breaker.id], power: POWER, target: target.id });
    expect(w.until(() => charges(w) > 0, 600)).toBe(true);
    w.run(118); // the tick before the blast
    const before = hp(breaker);
    expect(w.until(() => w.world.get(target.id) === undefined || hp(target) <= 0, 10)).toBe(true);
    expect(hp(breaker)).toBe(before); // the blast hits enemies only: the Breaker beside it is untouched
  });

  it('still blasts when the Breaker that planted it is killed after the plant', () => {
    const w = u2050World(1, unarmed('u2050.Anvil'));
    const breaker = w.make('u2050.Breaker', KILN, 100, 150);
    w.run(1000);
    const anvil = w.make('u2050.Anvil', ARGENT, 140, 150);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [breaker.id], power: POWER, target: anvil.id });
    expect(w.until(() => charges(w) > 0, 600)).toBe(true);
    w.world.enqueue({ type: 'debug.kill', player: KILN, objects: [breaker.id] });
    w.run(2);
    expect(w.world.get(breaker.id) === undefined || hp(breaker) <= 0).toBe(true);
    expect(charges(w)).toBe(1); // the charge outlives its planter
    expect(w.until(() => hp(anvil) < 1010, 300)).toBe(true);
    expect(hp(anvil)).toBe(410);
  });

  it('is refused on a structure, a soldier or an own vehicle', () => {
    const w = u2050World(1, unarmed('u2050.RelayPylon', 'u2050.Cipher', 'u2050.Ram'));
    const breaker = w.make('u2050.Breaker', KILN, 100, 150);
    w.run(1000);
    const pylon = w.make('u2050.RelayPylon', ARGENT, 160, 150);
    const soldier = w.make('u2050.Cipher', ARGENT, 160, 190);
    const own = w.make('u2050.Ram', KILN, 160, 110);
    w.events.length = 0;
    for (const t of [pylon, soldier, own]) w.world.enqueue({ type: 'specialPower', player: KILN, objects: [breaker.id], power: POWER, target: t.id });
    w.run(400);
    expect(charges(w)).toBe(0);
    expect(w.events.some((e) => e.type === 'specialPowerFired')).toBe(false); // no press went through, so the reload never started
  });
});
