import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { heatOf } from '../../src/combat/heat';
import { u2050World } from '../fixtures/u2050';

const KILN = 2;
const ARGENT = 1;
const POWER = 'u2050.Ability_BrandThermalPurge';
const hp = (unit: SimObject): number => unit.slots.body!.health;

describe('Brand on the shipped 2050 rules', () => {
  it('scorches nearby enemies with its ordinary jet, without raising heat per victim or hitting allies', () => {
    const w = u2050World();
    const brand = w.make('u2050.Brand', KILN, 200, 200);
    const target = w.make('u2050.Cipher', ARGENT, 246, 200);
    const close = w.make('u2050.Cipher', ARGENT, 246, 220);
    const ally = w.make('u2050.Cipher', KILN, 246, 180);
    const outside = w.make('u2050.Cipher', ARGENT, 246, 232);
    w.world.enqueue({ type: 'attackObject', player: KILN, objects: [brand.id], target: target.id });
    expect(w.until(() => w.events.some((e) => e.type === 'weaponFired' && e.source === brand.id), 30)).toBe(true);
    expect(heatOf(brand)!.heat).toBe(1.2);
    expect(w.until(() => w.events.some((e) => e.type === 'weaponDetonated' && e.source === brand.id), 10)).toBe(true);
    expect(hp(target)).toBeCloseTo(80.4); // 6 flame at 160% versus infantry
    expect(hp(close)).toBeCloseTo(85.2); // 3 flame at 160%, 20 units from the impact centre
    expect(hp(ally)).toBe(90);
    expect(hp(outside)).toBe(90);
  });

  it.each([[25, 74, 86], [100, 26, 74], [125, 10, 70]])('spends all %s heat in one blast and clears overheat', (heat, infantryHp, vehicleHp) => {
    const w = u2050World();
    const brand = w.make('u2050.Brand', KILN, 200, 200);
    const h = heatOf(brand)!;
    w.run(360); // the power's 12-second initial reload
    const enemy = w.make('u2050.Cipher', ARGENT, 200, 250);
    const vehicle = w.make('u2050.Static', ARGENT, 200, 150);
    const ally = w.make('u2050.Cipher', KILN, 150, 200);
    const outside = w.make('u2050.Cipher', ARGENT, 264, 200);
    // Keep the ordinary flamer off while the command's one-shot effect is measured.
    brand.slots.ai!.stop('player');
    const vehicleStart = hp(vehicle);
    if (heat > 100) w.world.players[KILN]!.upgrades.add('u2050.Upgrade_HeatSinks');
    h.setHeat(heat);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [brand.id], power: POWER });
    const events = w.run(1);
    expect(events.filter((e) => e.type === 'specialPowerFired' && e.source === brand.id && e.power === POWER)).toHaveLength(1);
    expect(events.filter((e) => e.type === 'weaponDetonated' && e.source === brand.id && e.weapon === 'u2050.Weapon_BrandThermalPurgeBlast')).toHaveLength(1);
    expect(hp(enemy)).toBeCloseTo(infantryHp);
    expect(hp(vehicle)).toBeCloseTo(vehicleStart - (90 - vehicleHp));
    expect(hp(ally)).toBe(90);
    expect(hp(outside)).toBe(90);
    expect(h.heat).toBe(0);
    expect(h.overheated).toBe(false);
    expect(w.world.powers.slotsOf(brand).find((s) => s.def.id === POWER)?.readyTick()).toBe(721);
  });

  it('refuses a cold press without starting the reload', () => {
    const w = u2050World();
    const brand = w.make('u2050.Brand', KILN, 200, 200);
    w.run(360);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [brand.id], power: POWER });
    const events = w.run(1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'commandRejected', commandType: 'specialPower', reason: 'invalidTarget' }));
    expect(w.world.powers.slotsOf(brand).find((s) => s.def.id === POWER)?.isReady()).toBe(true);
  });
});
