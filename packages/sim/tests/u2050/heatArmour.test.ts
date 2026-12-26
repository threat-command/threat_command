// 2050 Kiln generals, slice K5 (docs/plans/2050-generals-kiln-build.md): heat armour (`heat.armour`), dug-in armour (`deployedArmourAtCap`) and the Stoker's heat draw (`heatDraw`).
// The Ram: cap 100. A hit is `unresistable` so the object's own armour table does not blur the arithmetic: health lost = amount x (1 - reduction).
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, SimObject } from '../../src';
import { heatOf } from '../../src/combat/heat';
import { setStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
const FACTORS = 'test.Upgrade_HeatArmour';
type Entry = Record<string, unknown> & { id: string };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];
type Obj = { id: string; components: { type: string; config: Record<string, unknown> }[] };

interface Opts { factors?: Record<string, number>; deployedArmourAtCap?: number; draw?: boolean }
function world(o: Opts = {}): U2050World {
  const w = u2050World(1, (files) => {
    const playerEffects: PlayerEffectsDef | undefined = o.factors === undefined ? undefined : { factors: o.factors };
    entries(files, 'upgrades').push({ id: FACTORS, label: FACTORS, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(playerEffects !== undefined ? { playerEffects } : {}), unmapped: [] });
    const objs = entries(files, 'objects') as unknown as Obj[];
    if (o.deployedArmourAtCap !== undefined) objs.find((x) => x.id === 'u2050.Ram')!.components.find((c) => c.type === 'heat')!.config['deployedArmourAtCap'] = o.deployedArmourAtCap;
    if (o.draw === true) objs.find((x) => x.id === 'u2050.Levy')!.components.push({ type: 'heatDraw', config: { perSecond: 5, radius: 100 } });
  });
  if (o.factors !== undefined) w.world.services.economy.addPlayerUpgrade(KILN, FACTORS);
  return w;
}
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;

/** Health a Ram loses to one 10-point unresistable hit at `heat`, deployed or not. */
function lost(opts: Opts, heat: number, deployed = false): number {
  const g = world(opts);
  const ram = g.make('u2050.Ram', KILN, 500, 500);
  heatOf(ram)!.setHeat(heat);
  if (deployed) setStatus(ram.status, 'deployed', true);
  const before = hp(ram);
  ram.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 10, weapon: null });
  return before - hp(ram);
}

describe('heat.armour: a vehicle takes less damage the hotter it is', () => {
  it('Standard: full damage at the cap; Ironclad 1.0: 20% less at the cap and 10% less at half heat; Slag Armour 1.5: 30% less at the cap', () => {
    expect(lost({}, 100)).toBe(10);
    expect(lost({ factors: { 'heat.armour': 1 } }, 100)).toBe(8);
    expect(lost({ factors: { 'heat.armour': 1 } }, 50)).toBe(9);
    expect(lost({ factors: { 'heat.armour': 1.5 } }, 100)).toBe(7);
    expect(lost({ factors: { 'heat.armour': 1 } }, 0), 'cold').toBe(10);
  });

  it('a hit that heals is not cut', () => {
    const g = world({ factors: { 'heat.armour': 1 } });
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    ram.slots.body!.health = 50;
    heatOf(ram)!.setHeat(100);
    ram.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'healing', deathType: 'normal', amount: 10, weapon: null });
    expect(hp(ram)).toBe(60);
  });

  it('the vehicle own overheat burn is cut too: a Ram at the cap loses 9.6 in a second of burn (12 x 0.8), 12 with no factor', () => {
    const burn = (factors?: Record<string, number>): number => {
      const g = world(factors === undefined ? {} : { factors });
      const ram = g.make('u2050.Ram', KILN, 500, 500);
      const before = hp(ram);
      heatOf(ram)!.setHeat(100);
      g.run(35);
      return before - hp(ram);
    };
    expect(burn()).toBe(12);
    expect(burn({ 'heat.armour': 1 })).toBeCloseTo(9.6, 1);
  });
});

describe('deployedArmourAtCap: dug-in armour, for any player', () => {
  it('0.3 at the cap takes 30% less while deployed, nothing undeployed, and 15% at half heat', () => {
    const o = { deployedArmourAtCap: 0.3 };
    expect(lost(o, 100, true)).toBe(7);
    expect(lost(o, 100, false)).toBe(10);
    expect(lost(o, 50, true)).toBe(8.5);
  });

  it('adds to heat armour and the sum stops at 60%', () => {
    expect(lost({ deployedArmourAtCap: 0.3, factors: { 'heat.armour': 1 } }, 100, true)).toBe(5);
    expect(lost({ deployedArmourAtCap: 0.5, factors: { 'heat.armour': 2 } }, 100, true)).toBe(4);
  });
});

describe('heatDraw: the Stoker takes heat off its own hot neighbours', () => {
  it('beside two Rams at 60 it takes 5 from each in the first second, so they cool to 55 and it heats to 10; a Ram out of reach is left alone', () => {
    const g = world({ draw: true });
    const stoker = g.make('u2050.Levy', KILN, 500, 500);
    const a = g.make('u2050.Ram', KILN, 520, 500);
    const b = g.make('u2050.Ram', KILN, 500, 530);
    const far = g.make('u2050.Ram', KILN, 800, 800);
    const enemy = g.make('u2050.Ram', 1, 510, 500);
    for (const r of [a, b, far, enemy]) heatOf(r)!.setHeat(60);
    g.run(2);
    expect([heatOf(a)!.heat, heatOf(b)!.heat, heatOf(stoker)!.heat]).toEqual([55, 55, 10]);
    expect([heatOf(far)!.heat, heatOf(enemy)!.heat]).toEqual([60, 60]);
  });

  it('it draws only what it has room for and overheats at its cap', () => {
    const g = world({ draw: true });
    const stoker = g.make('u2050.Levy', KILN, 500, 500);
    const a = g.make('u2050.Ram', KILN, 520, 500);
    heatOf(a)!.setHeat(50);
    heatOf(stoker)!.setHeat(98);
    g.run(2);
    expect(heatOf(stoker)!.heat).toBe(100);
    expect(heatOf(stoker)!.overheated).toBe(true);
    expect(heatOf(a)!.heat).toBe(48);
  });

  it('drain takes the heat off and ends the overheat', () => {
    const g = world();
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    heatOf(ram)!.setHeat(100);
    expect(heatOf(ram)!.overheated).toBe(true);
    expect(heatOf(ram)!.drain(500)).toBe(100);
    expect(heatOf(ram)!.heat).toBe(0);
    expect(heatOf(ram)!.overheated).toBe(false);
  });
});
