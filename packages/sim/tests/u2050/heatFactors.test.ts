// 2050 Kiln generals, slice K2 (docs/plans/2050-generals-kiln-build.md section 1.3): the heat factors `heat.cap`, `heat.splash`, `heat.start` and `heat.bonus`, named by an owned player upgrade and read
// through `playerFactorNamed`. Hand-built upgrades on the committed 2050 rules; a player whose upgrades name none of them behaves as before (the Kiln heat scenarios keep their hashes).
// The Ram: cap 100, 12 heat a shot, one shot a second, burns 12 a second at the cap, splash share 0.25; tiers at 25, 50, 75 give damage x1.1, x1.2, x1.3.
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, SimObject } from '../../src';
import { heatOf } from '../../src/combat/heat';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
const FACTORS = 'test.Upgrade_HeatFactors';
type Entry = Record<string, unknown> & { id: string };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];
type Obj = { id: string; components: { type: string; config: Record<string, unknown> }[] };

/** A Kiln world where the player owns one upgrade naming `factors` (none: it owns nothing extra). The Levy's heat config names `heat.start` as its start factor. */
function world(factors?: Record<string, number>): U2050World {
  const w = u2050World(1, (files) => {
    const playerEffects: PlayerEffectsDef | undefined = factors === undefined ? undefined : { factors };
    entries(files, 'upgrades').push({ id: FACTORS, label: FACTORS, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(playerEffects !== undefined ? { playerEffects } : {}), unmapped: [] });
    const levy = (entries(files, 'objects') as unknown as Obj[]).find((o) => o.id === 'u2050.Levy')!;
    levy.components.find((c) => c.type === 'heat')!.config['startFactor'] = 'heat.start';
  });
  if (factors !== undefined) w.world.services.economy.addPlayerUpgrade(KILN, FACTORS);
  return w;
}
const heatOfObj = (o: SimObject) => heatOf(o)!;
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;

/** Shots a Ram fires at a depot until it overheats (the heat rising by one shot is one shot). */
function shotsToOverheat(factors?: Record<string, number>): number {
  const g = world(factors);
  const ram = g.make('u2050.Ram', KILN, 500, 500);
  const depot = g.make('u2050.Depot', 1, 690, 500);
  depot.slots.body!.health = 1e9;
  g.world.enqueue({ type: 'attackObject', player: KILN, objects: [ram.id], target: depot.id } as never);
  let shots = 0;
  let last = 0;
  for (let i = 0; i < 1200; i++) {
    g.run(1);
    const h = heatOfObj(ram);
    if (h.heat > last) shots++;
    last = h.heat;
    if (h.overheated) return shots;
  }
  return -1;
}

describe('heat.cap: the cap is the base cap times the factor', () => {
  it('cap 1.25 puts the Ram at 125; with no factor it stays 100', () => {
    const none = world().make('u2050.Ram', KILN, 500, 500);
    expect(heatOfObj(none).cap()).toBe(100);
    const g = world({ 'heat.cap': 1.25 });
    const ram = g.make('u2050.Ram', KILN, 500, 500);
    expect(heatOfObj(ram).cap()).toBe(125);
    heatOfObj(ram).setHeat(110);
    expect(heatOfObj(ram).overheated, '110 is under the new cap').toBe(false);
    heatOfObj(ram).setHeat(125);
    expect(heatOfObj(ram).overheated).toBe(true);
  });

  it('a Ram firing at a depot overheats on shot 9 with no factor and on shot 11 with cap 1.25', () => {
    expect(shotsToOverheat()).toBe(9);
    expect(shotsToOverheat({ 'heat.cap': 1.25 })).toBe(11);
  });
});

describe('heat.splash: the share of the burn the neighbours take', () => {
  /** Ram A at the cap and Ram B 30 away, run for three seconds of burn: the health each lost. */
  function burned(factors?: Record<string, number>): { a: number; b: number } {
    const g = world(factors);
    const a = g.make('u2050.Ram', KILN, 500, 500);
    const b = g.make('u2050.Ram', KILN, 530, 500);
    const [ha, hb] = [hp(a), hp(b)];
    heatOfObj(a).setHeat(100);
    g.run(100);
    return { a: ha - hp(a), b: hb - hp(b) };
  }
  it('with no factor B takes the quarter share; heat.splash 0 burns A the same and spares B; 0.5 halves the share', () => {
    expect(burned()).toEqual({ a: 36, b: 9 });
    expect(burned({ 'heat.splash': 0 })).toEqual({ a: 36, b: 0 });
    expect(burned({ 'heat.splash': 0.5 })).toEqual({ a: 36, b: 4.5 });
  });
});

describe('heat.start: a new object is born at the named fraction of its cap', () => {
  it('a Levy (its heat config names heat.start) is born at 50 of 100 with 0.5, cold with no factor; a Ram, which names none, is born cold', () => {
    const g = world({ 'heat.start': 0.5 });
    expect(heatOfObj(g.make('u2050.Levy', KILN, 500, 500)).heat).toBe(50);
    expect(heatOfObj(g.make('u2050.Ram', KILN, 540, 500)).heat).toBe(0);
    expect(heatOfObj(world().make('u2050.Levy', KILN, 500, 500)).heat).toBe(0);
  });

  it('the cap factor applies to the start: 0.5 of a cap of 125 is 62.5', () => {
    const g = world({ 'heat.start': 0.5, 'heat.cap': 1.25 });
    expect(heatOfObj(g.make('u2050.Levy', KILN, 500, 500)).heat).toBe(62.5);
  });

  it('a loaded save keeps the saved heat, not the start heat', () => {
    const g = world({ 'heat.start': 0.5 });
    const levy = g.make('u2050.Levy', KILN, 500, 500);
    heatOfObj(levy).setHeat(30);
    g.run(3);
    const saved = JSON.parse(JSON.stringify(g.world.checkpoint())) as ReturnType<typeof g.world.checkpoint>;
    const b = world({ 'heat.start': 0.5 });
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(g.world.hash());
    const restored = b.world.objects().find((o) => o.id === levy.id)!;
    expect(heatOfObj(restored).heat).toBe(30);
    for (let i = 0; i < 60; i++) {
      g.run(1);
      b.run(1);
      expect(b.world.hash(), `tick ${g.world.tick}`).toBe(g.world.hash());
    }
  });
});

describe('heat.bonus: a hot shot gains factor - 1 damage', () => {
  const damage = (factors: Record<string, number> | undefined, heat: number): number => {
    const ram = world(factors).make('u2050.Ram', KILN, 500, 500);
    heatOfObj(ram).setHeat(heat);
    return weaponsOf(ram)!.bonusFor('primary').damage;
  };
  it('1.15 adds 0.15 to the tier bonus while hot (1.1 + 0.15 at tier 1), nothing while cold', () => {
    expect(damage(undefined, 30)).toBeCloseTo(1.1, 9);
    expect(damage({ 'heat.bonus': 1.15 }, 30)).toBeCloseTo(1.25, 9);
    expect(damage({ 'heat.bonus': 1.15 }, 80)).toBeCloseTo(1.45, 9);
    expect(damage({ 'heat.bonus': 1.15 }, 10)).toBe(1);
  });
  it('two upgrades naming it multiply: 1.10 x 1.15 gives +26.5%', () => {
    expect(damage({ 'heat.bonus': 1.1 * 1.15 }, 30)).toBeCloseTo(1.1 + 0.265, 9);
  });
});
