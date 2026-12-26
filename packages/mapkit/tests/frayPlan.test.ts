// The Fray skirmish AI plays a real game (balance baseline 2026-10-25: it earned 0 from supply, built ~0.5 Tinkers and 15 units a game, and lost 94% of its games to Argent).
// Real 2050 matches on a small generated map, as `npm run balance` plays them. Each bound was broken and a named test failed before it was restored (the commit notes).
import { describe, expect, it } from 'vitest';
import { playMatch } from '../cli/balance/match';
import type { MatchSpec } from '../cli/balance/match';

/** Each outcome bound holds on three simulation seeds (FI-6). The thresholds are the original ones. */
const SIM_SEEDS = [1, 2, 3];
const spec = (over: Partial<MatchSpec> = {}): MatchSpec => ({ factions: ['Fray', 'Kiln'], difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed: 1, minutes: 5, noRushMinutes: 0, ...over });

describe.each(SIM_SEEDS)('the Fray AI economy (sim seed %i)', (simSeed) => {
  it('earns supply income by minute five and trains the Tinkers that carry it (zero before the Cache spawned its free Tinker)', async () => {
    const r = await playMatch(spec({ simSeed }));
    const fray = r.recording.sides[0]!;
    console.log(`[frayPlan] seed ${simSeed} start 1: supply ${fray.income['supply'] ?? 0}, tinkers ${fray.built['u2050.Tinker']?.count ?? 0}, built ${Object.values(fray.built).reduce((n, b) => n + b.count, 0)}`);
    expect(fray.faction).toBe('u2050.FactionFray');
    // the generated Small map of 1.2.0 has 1.5 times the base, its supply mains 100 units farther out (6,600 of supply by minute five from start 1; 8,000 on the 1.1.0 map)
    expect(fray.income['supply'] ?? 0).toBeGreaterThan(6000);
    expect(fray.built['u2050.Tinker']?.count ?? 0).toBeGreaterThanOrEqual(2);
    expect(Object.values(fray.built).reduce((n, b) => n + b.count, 0)).toBeGreaterThan(20);
  }, 120_000);

  it('does so from start 2 as well (the mirror is not decided by the start)', async () => {
    const r = await playMatch(spec({ simSeed, factions: ['Kiln', 'Fray'] }));
    const fray = r.recording.sides[1]!;
    console.log(`[frayPlan] seed ${simSeed} start 2: supply ${fray.income['supply'] ?? 0}`);
    expect(fray.faction).toBe('u2050.FactionFray');
    expect(fray.income['supply'] ?? 0).toBeGreaterThan(8000);
  }, 120_000);
});
