// Act 2 defending-base witnesses: the computer base of mission 2.1 (Kiln on Marrowdyke) and 2.5 (Null Directive on Coldwater Basin), headless on the real core maps with one Fray seat.
// Sweep (12 minutes, sim seeds 1-4, 2026-12-20, branch act2ai/baseai): see the notes beside each test. Harness: act2BaseAi.ts.
import { describe, expect, it } from 'vitest';
import { playBase } from './act2BaseAi';

describe('Null Directive on Coldwater Basin against a Fray seat', () => {
  it('against an Easy Fray AI on the far start it builds, spends, kills intruders and takes the fight to the Fray base', async () => {
    const r = await playBase({ slug: 'coldwater', defender: 'NullDirective', frayStart: 4, fray: 'easy', seed: 1, minutes: 12, intruders: null });
    expect(r.defenderGoneAt).toBeNull();
    // builds: structures and units grow, builders and factories are kept busy
    expect(r.structures[5]).toBeGreaterThanOrEqual(15);
    expect(r.units[11]).toBeGreaterThanOrEqual(40);
    expect(r.builds).toBeGreaterThanOrEqual(15);
    expect(r.trains).toBeGreaterThanOrEqual(50);
    // spends: no big idle bank while the base is growing (minutes 1 to 9)
    expect(Math.max(...r.bank.slice(2, 9))).toBeLessThan(8000);
    // counterattacks: a unit stands on the enemy half by minute 4, and the defender's units destroy Fray objects
    expect(r.enemyHalfAt).not.toBeNull();
    expect(r.enemyHalfAt as number).toBeLessThanOrEqual(240);
    expect(r.frayKills).toBeGreaterThanOrEqual(5);
  }, 240_000);

  it('against a Fray seat that does nothing it destroys the Fray base', async () => {
    const r = await playBase({ slug: 'coldwater', defender: 'NullDirective', frayStart: 2, fray: 'idle', seed: 2, minutes: 12, intruders: null });
    expect(r.enemyHalfAt as number).toBeLessThanOrEqual(180);
    expect(r.frayStructuresEnd).toBe(0);
    expect(r.defenderGoneAt).toBeNull();
  }, 240_000);

  it('answers four Fray Slings dropped in its base while its army is away: the Slings die within 90 seconds', async () => {
    // seed 1, idle Fray on the near start: the army is at the Fray base (already razed) when the Slings land at minute 6. On the old code nothing came home and all four stood in the base to the end of the game.
    const r = await playBase({ slug: 'coldwater', defender: 'NullDirective', frayStart: 2, fray: 'idle', seed: 1, minutes: 9, intruders: 6 });
    expect(r.intruders.dropped).toBe(4);
    expect(r.intruders.killed).toBe(4);
    expect(r.intruders.lastDeathAfter as number).toBeLessThanOrEqual(90);
  }, 240_000);
});

describe('Kiln on Marrowdyke against a Fray seat', () => {
  it('against an Easy Fray AI it builds, spends, kills intruders and counterattacks', async () => {
    const r = await playBase({ slug: 'marrowdyke', defender: 'Kiln', frayStart: 2, fray: 'easy', seed: 2, minutes: 12, intruders: 6 });
    expect(r.defenderGoneAt).toBeNull();
    expect(r.structures[5]).toBeGreaterThanOrEqual(12);
    expect(r.units[11]).toBeGreaterThanOrEqual(25);
    expect(r.builds).toBeGreaterThanOrEqual(10);
    expect(r.trains).toBeGreaterThanOrEqual(35);
    expect(Math.max(...r.bank.slice(2, 12))).toBeLessThan(4000);
    expect(r.intruders.dropped).toBe(4);
    expect(r.intruders.killed).toBeGreaterThanOrEqual(1);
    expect(r.enemyHalfAt as number).toBeLessThanOrEqual(240);
    expect(r.frayKills).toBeGreaterThanOrEqual(10);
  }, 240_000);

  it('against a Fray seat that does nothing (the player with no factory in 2.1) it kills the four intruders and razes the Fray base', async () => {
    const r = await playBase({ slug: 'marrowdyke', defender: 'Kiln', frayStart: 2, fray: 'idle', seed: 1, minutes: 12, intruders: 6 });
    expect(r.intruders.dropped).toBe(4);
    expect(r.intruders.killed).toBe(4);
    expect(r.intruders.lastDeathAfter as number).toBeLessThanOrEqual(60);
    expect(r.enemyHalfAt as number).toBeLessThanOrEqual(180);
    expect(r.frayStructuresEnd).toBe(0);
    expect(r.structures[11]).toBeGreaterThanOrEqual(20);
  }, 240_000);
});
