// Kiln's Heat (docs/plans/2050-faction-identity.md section 4.2, docs/components/heat.md) on the real 2050 rules, flat map. Every number is added up by hand beside it. The Ram's heat: cap 100, 12 a
// shot, cools 10 a second after one quiet second, tiers at 25, 50 and 75 (damage x1.1, x1.2, x1.3), overheated until it has cooled to 50, burns 12 a second, splash share 0.25 + 0.15 per other overheated unit.
import { describe, expect, it } from 'vitest';
import { compileContent, decodeSnapshot, encodeSnapshot, rulesetFromFiles } from '../../src';
import type { SimObject } from '../../src';
import { heatByte, heatOf } from '../../src/combat/heat';
import { partsU2050 } from '../../src/parts/u2050';
import { glaRuleset } from '../fixtures/glaEngine';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const KILN = 2;
const RAM_HP = 415;

const heatOfRam = (o: SimObject) => heatOf(o) as NonNullable<ReturnType<typeof heatOf>>;
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
/** Ticks until `o` loses health, from now (at most `max`). */
function ticksToBurn(g: U2050World, o: SimObject, max = 90): number {
  const before = hp(o);
  for (let i = 1; i <= max; i++) {
    g.run(1);
    if (hp(o) < before) return i;
  }
  return -1;
}

describe('the gate: the factory exists only for content that configures it', () => {
  it('the 2050 content registers heat; a Zero Hour-shaped ruleset does not, and its objects have none', () => {
    expect(partsU2050(compileContent(rulesetFromFiles(loadU2050Files()))).factories.map((f) => f.type)).toContain('heat');
    expect(partsU2050(compileContent(glaRuleset())).factories.map((f) => f.type)).not.toContain('heat');
  });

  it('only the armed Kiln units carry heat: the Ram does, the Rigger and an Argent Sabre do not', () => {
    const g = u2050World(1);
    expect(heatOf(g.make('u2050.Ram', KILN, 500, 500))).toBeDefined();
    expect(heatOf(g.make('u2050.Rigger', KILN, 520, 500))).toBeUndefined();
    expect(heatOf(g.make('u2050.Sabre', 1, 540, 500))).toBeUndefined();
  });
});

describe('heat raises the damage in steps: x1.1 from 25, x1.2 from 50, x1.3 from 75 and while overheated', () => {
  it.each([[0, 1], [24, 1], [25, 1.1], [49, 1.1], [50, 1.2], [74, 1.2], [75, 1.3], [99, 1.3], [100, 1.3]] as const)('a Ram at %i heat fires at x%s', (heat, damage) => {
    const g = u2050World(1);
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    heatOfRam(ram).setHeat(heat);
    expect(ram.slots.weapons?.bonusFor('primary').damage).toBeCloseTo(damage, 9);
  });
});

describe('cooling and the overheat', () => {
  it('the heat holds for a quiet second, then cools 10 a second', () => {
    const g = u2050World(1);
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    heatOfRam(ram).setHeat(80);
    g.run(25);
    expect(heatOfRam(ram).heat).toBe(80);
    g.run(5 + 90); // 30 quiet ticks, then 90 ticks at 10 / 30 = 30 off
    expect(Math.abs(heatOfRam(ram).heat - 50)).toBeLessThan(1);
  });

  it('at the cap the Ram burns 12 a second, and it stays overheated until it has cooled to half the cap, then stops burning', () => {
    const g = u2050World(1);
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    heatOfRam(ram).setHeat(100);
    expect(heatOfRam(ram).overheated).toBe(true);
    g.run(25);
    expect(hp(ram)).toBe(RAM_HP); // nothing burns in the first second
    const first = ticksToBurn(g, ram);
    expect(first).toBeGreaterThanOrEqual(5);
    expect(first).toBeLessThanOrEqual(6);
    expect(hp(ram)).toBe(RAM_HP - 12);
    g.run(130); // 30 ticks after the cap's last shot are quiet, then heat is about 100 - 125/3 = 58 at tick 155
    expect(heatOfRam(ram).heat).toBeGreaterThan(50);
    expect(heatOfRam(ram).overheated).toBe(true);
    g.run(60); // 36 more points off: cooled below 50
    expect(heatOfRam(ram).heat).toBeLessThan(50);
    expect(heatOfRam(ram).overheated).toBe(false);
    const hpWhenCool = hp(ram);
    g.run(120);
    expect(hp(ram)).toBe(hpWhenCool); // no burn once it is no longer overheated
    expect(hpWhenCool).toBeLessThan(RAM_HP - 12 * 4); // it burned for about five seconds while hot
  });

  it('with Coolant the burn is halved: 6 a second', () => {
    const g = u2050World(1);
    g.world.players[KILN]?.upgrades.add('u2050.Upgrade_Coolant');
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    heatOfRam(ram).setHeat(100);
    g.run(25);
    ticksToBurn(g, ram);
    expect(hp(ram)).toBe(RAM_HP - 6);
  });

  it('with Heat Sinks the cap is 125: 100 is not yet an overheat, and the bar reads the share of the larger cap', () => {
    const g = u2050World(1);
    g.world.players[KILN]?.upgrades.add('u2050.Upgrade_HeatSinks');
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    heatOfRam(ram).setHeat(100);
    expect(heatOfRam(ram).overheated).toBe(false);
    expect(heatByte(ram)).toBe(1 + 80);
    heatOfRam(ram).setHeat(500);
    expect(heatOfRam(ram).heat).toBe(125);
    expect(heatOfRam(ram).overheated).toBe(true);
  });

  it('a firing Ram builds 12 heat a shot; the shot of a Ram that fires nothing builds none', () => {
    const g = u2050World(1);
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    const depot = g.make('u2050.Depot', 1, 690, 500);
    g.world.enqueue({ type: 'attackObject', player: KILN, objects: [ram.id], target: depot.id } as never);
    g.run(36); // shots at ticks 6 and 36 (+ the tick the order waits for)
    expect(heatOfRam(ram).heat).toBeGreaterThanOrEqual(23.9);
    expect(heatOfRam(ram).heat).toBeLessThanOrEqual(24.1);
    const quiet = g.make('u2050.Ram', KILN, 500, 900);
    g.run(60);
    expect(heatOfRam(quiet).heat).toBe(0);
  });
});

describe('the snapshot carries the heat for the bar', () => {
  it('0 for an object with no heat, 1 + percent of the cap for one with, plus 128 while overheated', () => {
    const g = u2050World(1);
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    const rigger = g.make('u2050.Rigger', KILN, 520, 500);
    const levy = g.make('u2050.Levy', KILN, 540, 500);
    heatOfRam(ram).setHeat(50);
    heatOfRam(levy).setHeat(100);
    const snap = decodeSnapshot(encodeSnapshot(g.world));
    const at = (o: SimObject): number => snap.heat[snap.id.indexOf(o.id)] as number;
    expect(at(ram)).toBe(51);
    expect(at(rigger)).toBe(0);
    expect(at(levy)).toBe(101 + 128);
  });
});

describe('a save taken mid-overheat restores the heat', () => {
  /** A Ram that has been overheated for 45 ticks and a Levy next to it, in a world made to a fixed script. */
  const scene = (): { g: U2050World; ram: SimObject; levy: SimObject } => {
    const g = u2050World(1);
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    const levy = g.make('u2050.Levy', KILN, 530, 500);
    return { g, ram, levy };
  };

  it('the restored world has the same heat, the same overheat and the same hash, and runs on identically', () => {
    const a = scene();
    heatOfRam(a.ram).setHeat(100);
    a.g.run(45);
    expect(heatOfRam(a.ram).overheated).toBe(true);
    expect(hp(a.ram)).toBe(RAM_HP - 12);
    expect(hp(a.levy)).toBe(140 - 3); // the Levy beside it took the share, 0.25 of 12
    const saved = JSON.parse(JSON.stringify(a.g.world.checkpoint())) as ReturnType<typeof a.g.world.checkpoint>;
    const b = scene();
    b.g.world.restore(saved);
    const ramB = b.g.world.objects().find((o) => o.id === a.ram.id) as SimObject;
    expect(heatOfRam(ramB).heat).toBe(heatOfRam(a.ram).heat);
    expect(heatOfRam(ramB).overheated).toBe(true);
    expect(b.g.world.hash()).toBe(a.g.world.hash());
    a.g.run(200);
    b.g.run(200);
    expect(hp(ramB)).toBe(hp(a.ram));
    expect(hp(a.ram)).toBeLessThan(RAM_HP - 12 * 4);
    expect(b.g.world.hash()).toBe(a.g.world.hash());
  });
});
