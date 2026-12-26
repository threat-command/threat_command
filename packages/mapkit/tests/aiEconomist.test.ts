// The Netrunner Economist (A1c, tools/content/ai/build-orders/argent.json `generals.netrunner`, doctrine/totalNetwork.ts): real 2050 matches on a small generated map against Kiln, 20 minutes, the same
// seeds for Netrunner and for Standard Argent. What the plan promises and a played match must show: more harvesters and a second Depot than Standard, a Forward Relay and a Rookery built, a card bought at
// every rank reached, Total Network pressed, and no Vigil or Needle (the units the general gives up).
import { describe, expect, it } from 'vitest';
import { playMatch } from '../cli/balance/match';
import type { MatchSpec } from '../cli/balance/match';

const SEEDS = [1, 2, 3, 4, 5, 6];
const NR = 'u2050.';

async function side(general: string, simSeed: number) {
  const spec: MatchSpec = { factions: ['Argent', 'Kiln'], difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed, minutes: 20, noRushMinutes: 0, modes: ['', 'defensive'], generals: [general, ''] };
  const rankFiveCardTicks: number[] = [];
  const r = await playMatch(spec, { onEvents(events) {
    for (const e of events) if (e.type === 'sciencePurchased' && e.player === 1 && e.science.includes('Science_Card_Netrunner_R5_')) rankFiveCardTicks.push(e.tick);
  } });
  return { ...r.recording.sides[0]!, ticks: r.ticks, rankFiveCardTicks };
}
const built = (s: Awaited<ReturnType<typeof side>>, slug: string): number => s.built[`${NR}${slug}`]?.count ?? 0;
const sum = (xs: number[]): number => xs.reduce((n, x) => n + x, 0);

describe('Argent as the Netrunner Economist (real matches, 6 seeds, v Kiln, 20 minutes)', () => {
  it('out-grows Standard, fields the Mesh forward, buys a card at every rank and presses Total Network, and builds no Vigil or Needle', async () => {
    const nr = await Promise.all(SEEDS.map((s) => side('netrunner', s)));
    const std = await Promise.all(SEEDS.map((s) => side('', s)));
    process.stderr.write(`\n[aiEconomist] Ferry ${sum(nr.map((s) => built(s, 'Ferry')))} v Standard ${sum(std.map((s) => built(s, 'Ferry')))}; Depot ${sum(nr.map((s) => built(s, 'Depot')))} v ${sum(std.map((s) => built(s, 'Depot')))}; ForwardRelay ${sum(nr.map((s) => built(s, 'ForwardRelay')))}; Rookery ${sum(nr.map((s) => built(s, 'Rookery')))}\n`);
    // the general
    for (const s of nr) expect(s.general).toBe('netrunner');
    // the economy: a second supply site (a second Depot) and more harvesters than Standard in the same seeds
    expect(sum(nr.map((s) => built(s, 'Depot'))), 'Depots').toBeGreaterThan(sum(std.map((s) => built(s, 'Depot'))));
    expect(nr.filter((s) => built(s, 'Depot') >= 2).length, 'games with a second Depot').toBeGreaterThanOrEqual(4);
    expect(sum(nr.map((s) => built(s, 'Ferry'))), 'harvesters').toBeGreaterThan(sum(std.map((s) => built(s, 'Ferry'))));
    // the Mesh forward and the drone carrier
    expect(sum(nr.map((s) => built(s, 'ForwardRelay'))), 'Forward Relays').toBeGreaterThanOrEqual(3);
    expect(sum(nr.map((s) => built(s, 'Rookery'))), 'Rookeries').toBeGreaterThanOrEqual(3);
    // the units the general gives up are never built (Standard builds both)
    for (const s of nr) { expect(built(s, 'Vigil')).toBe(0); expect(built(s, 'Needle')).toBe(0); }
    expect(sum(std.map((s) => built(s, 'Vigil'))) + sum(std.map((s) => built(s, 'Needle'))), 'Standard builds them').toBeGreaterThan(0);
    // a Netrunner card at every rank reached, and nothing from another ladder
    for (const s of nr) {
      const cards = Object.keys(s.scienceList ?? {}).filter((k) => k.includes('Science_Card_'));
      for (const rank of [2, 3, 4]) if (s.rankAt?.[rank] !== undefined) expect(cards.filter((c) => c.includes(`Card_Netrunner_R${rank}_`)).length, `rank ${rank}`).toBe(1);
      const rankFiveAt = s.rankAt?.[5];
      if (rankFiveAt !== undefined) {
        // A rank reached on the final tick has no following AI purchase tick.
        if (rankFiveAt < s.ticks) expect(s.rankFiveCardTicks, `rank 5 at tick ${rankFiveAt}`).toEqual([rankFiveAt + 1]);
      }
      expect(cards.every((c) => c.includes('Card_Netrunner_'))).toBe(true);
    }
    expect(nr.filter((s) => s.rankAt?.[5] !== undefined).length, 'sides that reached rank 5').toBeGreaterThanOrEqual(3);
    // the capstone
    expect(sum(nr.map((s) => s.powerList['u2050.Power_TotalNetwork'] ?? 0)), 'Total Network presses').toBeGreaterThanOrEqual(1);
    expect(sum(std.map((s) => s.powerList['u2050.Power_TotalNetwork'] ?? 0)), 'Standard has no Total Network').toBe(0);
  }, 900_000);
});
