// The skirmish AI fields hackers in small teams with a loss budget, and the budget holds (docs/plans/2050-ai-roster-d2.md item 5, which reverses FI-8 D7 at a capped cost: "Hackers come back small").
// The plans carry one team of two per faction (Argent Cipher, Fray Wire, Kiln Splicer; tools/content/ai/build-orders) that stays home, with a loss budget of 3, 3 and 2; the flush of the abilities
// doctrine charges each hacker it buys to the same budget (6c1bdd7ff: before it, Kiln built 17.6 Splicers a side on average in 30-minute mirrors, up to 27). Real 2050 matches on a small generated map,
// as `npm run balance` plays them, with the `abilities` doctrine feature on, show that the factions do field their hackers, never own more than the team and its budget (the cap below) and are refused at
// most 2 doctrine orders. The units and the Tap stay in the game for human players; the Tap missions are pinned on fixed layouts in packages/sim/tests/aiplayer/tapMissions.test.ts.
// (This file pinned the opposite until 2026-12-13: no hacker, no Tap, FI-8 D7, solar.io 2026-11-20.)
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject, World } from '@threat-command/sim';
import { playMatch } from '../cli/balance/match';
import type { MatchSpec } from '../cli/balance/match';
import type { U2050FactionName } from '../cli/u2050Host';

const SEEDS = [2, 4, 5];
const MINUTES = 12;

interface Run { hackers: Record<number, number>; placed: Record<number, number>; refused: Record<number, number>; hash: number; ticks: number }

const isTapper = (o: SimObject): boolean => o.template.components.some((c) => c.type === 'tap');

async function play(factions: [U2050FactionName, U2050FactionName], seed: number, minutes = MINUTES): Promise<Run> {
  const spec: MatchSpec = { factions, difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed: seed, minutes, noRushMinutes: 0, modes: ['Aggressive', 'Aggressive'], doctrine: ['abilities'] };
  const hackers: Record<number, number> = { 1: 0, 2: 0 };
  const placed: Record<number, number> = { 1: 0, 2: 0 };
  const refused: Record<number, number> = { 1: 0, 2: 0 };
  let hash = 0;
  let ticks = 0;
  await playMatch(spec, {
    onEvents: (events: readonly SimEvent[]) => {
      for (const e of events) {
        if (e.type === 'tapPlaced') placed[e.by] = (placed[e.by] ?? 0) + 1;
        if (e.type === 'commandRejected' && (e.commandType === 'specialPower' || e.commandType === 'enterAndCollide' || e.commandType === 'commandButtonHunt')) refused[e.player] = (refused[e.player] ?? 0) + 1;
      }
    },
    onTick: (world: World, t) => {
      ticks = t;
      if (t % 15 !== 0) return;
      for (const p of [1, 2]) hackers[p] = Math.max(hackers[p] ?? 0, [...world.objects()].filter((o) => o.owner === p && isTapper(o)).length);
    },
    onEnd: (world) => { hash = world.hash(); },
  });
  return { hackers, placed, refused, hash, ticks };
}

/** The most hackers a side owns at once, and the most Taps it places: the team's two plus its loss budget (the flush charges what it buys to the same budget). */
const CAP: Record<string, number> = { Argent: 2 + 3, Fray: 2 + 3, Kiln: 2 + 2 };

describe('the AI fields hackers in small teams, and the loss budget holds (real matches, 2050 AI roster D2 item 5)', () => {
  const PAIRINGS: [U2050FactionName, U2050FactionName][] = [['Fray', 'Argent'], ['Kiln', 'Argent']];

  for (const pairing of PAIRINGS) {
    it(`${pairing.join(' v ')}: each side fields its team of two on some seed, never owns or Taps with more than the team and its budget, and at most 2 doctrine orders per side are refused`, async () => {
      const most: Record<number, number> = { 1: 0, 2: 0 };
      for (const seed of SEEDS) {
        const run = await play(pairing, seed);
        for (const p of [1, 2]) {
          const who = `${pairing[p - 1]} (seed ${seed})`;
          const cap = CAP[pairing[p - 1] as string] as number;
          process.stderr.write(`\n[aiTaps] ${who}: hackers ${run.hackers[p]}, Taps placed ${run.placed[p]}, refused ${run.refused[p]}, ticks ${run.ticks}\n`);
          most[p] = Math.max(most[p] as number, run.hackers[p] as number);
          expect(run.hackers[p], `${who}: most hackers owned at once (cap ${cap})`).toBeLessThanOrEqual(cap);
          expect(run.placed[p], `${who}: Taps placed (cap ${cap})`).toBeLessThanOrEqual(cap);
          expect(run.refused[p] ?? 0, `${who}: refused doctrine orders`).toBeLessThanOrEqual(2);
        }
      }
      for (const p of [1, 2]) expect(most[p], `${pairing[p - 1]}: most hackers owned at once over the seeds`).toBeGreaterThanOrEqual(2);
    }, 1_800_000);
  }

  it('a match is deterministic: the same spec played twice ends on the same state hash', async () => {
    const a = await play(['Kiln', 'Argent'], 1, 4);
    const b = await play(['Kiln', 'Argent'], 1, 4);
    expect(a.ticks).toBe(b.ticks);
    expect(a.hash).toBe(b.hash);
  }, 900_000);
});
