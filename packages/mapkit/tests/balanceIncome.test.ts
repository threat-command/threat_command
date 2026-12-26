// Balance harness track A (docs/plans/2050-long-term-income.md §5): --resources and --expansions, income per minute by reason, the minute the in-reach stock reaches 0, the post-stash table.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { aggregate } from '../cli/balance/aggregate';
import { homeOutOf, homeStockOutMinute, incomeOf, postStashOf, stockOutMinute, supplyStopMinute } from '../cli/balance/income';
import { commandFor, loadMap, mapRefId, playMatch } from '../cli/balance/match';
import type { MatchResult, MatchSpec } from '../cli/balance/match';
import { parseOptions, planMatches } from '../cli/balance/plan';
import { MatchRecorder } from '../cli/balance/record';
import type { MinuteSample, SideRecord } from '../cli/balance/record';
import { markdownReport } from '../cli/balance/report';
import { emptyUse } from '../cli/balance/useTrack';

const spec = (over: Partial<MatchSpec> = {}): MatchSpec => ({ factions: ['Argent', 'Kiln'], difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed: 1, minutes: 40, noRushMinutes: 0, ...over });

describe('--resources and --expansions', () => {
  it('parse, reach every generated map, the match command and its id', () => {
    const o = parseOptions(['--pairings', 'Argent-Kiln', '--resources', 'low', '--expansions', '0', '--mapseeds', '3']);
    expect(o.resources).toBe('low');
    expect(o.expansions).toBe(0);
    const [s] = planMatches(o);
    expect(s?.map).toEqual({ kind: 'gen', seed: 3, size: 'S', resources: 'low', expansions: 0 });
    expect(commandFor(s as MatchSpec)).toContain('--mapseeds 3 --mapsize S --resources low --expansions 0 --simseeds 1');
    expect(mapRefId(s?.map as never)).toBe('gen-S-3-reslow-exp0');
  });
  it('without them nothing changes: no field, same map id and command', () => {
    const o = parseOptions(['--pairings', 'Argent-Kiln', '--mapseeds', '3']);
    expect('resources' in o || 'expansions' in o).toBe(false);
    const [s] = planMatches(o);
    expect(s?.map).toEqual({ kind: 'gen', seed: 3, size: 'S' });
    expect(mapRefId(s?.map as never)).toBe('gen-S-3');
    expect(commandFor(s as MatchSpec)).not.toContain('--resources');
  });
  it('refuse values the generator refuses', () => {
    expect(() => parseOptions(['--resources', 'lots'])).toThrow(/low, standard or high/);
    expect(() => parseOptions(['--expansions', '5'])).toThrow(/0\.\.4/);
    expect(() => parseOptions(['--expansions', '1.5'])).toThrow(/0\.\.4/);
    expect(() => parseOptions(['--expansions'])).toThrow(/0\.\.4/);
  });
  it('change the generated map', async () => {
    const plain = await loadMap({ kind: 'gen', seed: 1, size: 'S' });
    const lean = await loadMap({ kind: 'gen', seed: 1, size: 'S', resources: 'low', expansions: 0 });
    expect(lean.logicHash).not.toBe(plain.logicHash);
    expect(lean.map.startPositions.length).toBe(2);
  });
});

const min = (minute: number, over: Partial<MinuteSample> = {}): MinuteSample => ({ minute, supply: 0, income: {}, centres: 1, harvesters: 2, stock: true, bank: 0, excess: 0, army: 0, victoryStructures: 0, ...over });
/** Minutes 1..n with stock to `stockTo` (3000 of supply a minute), then none and `after` as the income of every minute. */
const run = (n: number, stockTo: number, after: Record<string, number>): MinuteSample[] => Array.from({ length: n }, (_, i) => {
  const minute = i + 1;
  return min(minute, minute <= stockTo ? { income: { supply: 3000 }, supply: 3000 } : { stock: false, income: after, supply: after.supply ?? 0 });
});

describe('the minute the in-reach stock reaches 0', () => {
  it('is the first stock-less minute after one with stock, with a centre and a harvester', () => {
    expect(stockOutMinute(run(12, 7, {}))).toBe(8);
  });
  it('is null when the stock lasts, or never was', () => {
    expect(stockOutMinute(run(12, 12, {}))).toBeNull();
    expect(stockOutMinute(run(12, 0, {}))).toBeNull();
  });
  it('is not a side that lost its harvesters or centre', () => {
    const ms = run(10, 5, {}).map((m) => (m.minute === 6 ? { ...m, harvesters: 0 } : m.minute === 7 ? { ...m, centres: 0 } : m));
    expect(stockOutMinute(ms)).toBe(8);
  });
});

describe('the minute the in-reach stock reaches 0, from the boxes left near the centres', () => {
  const left = (n: number, boxes: readonly (number | null)[], over: (m: MinuteSample) => Partial<MinuteSample> = () => ({})): MinuteSample[] => Array.from({ length: n }, (_, i) => { const m = min(i + 1, { stockLeft: boxes[i] ?? 0 }); return { ...m, ...over(m) }; });
  it('is the first minute with a centre and 0 boxes after a minute with boxes', () => {
    expect(stockOutMinute(left(8, [400, 300, 200, 100, 0, 0, 0, 0]))).toBe(5);
  });
  it('does not mistake dead harvesters for an empty stash', () => {
    expect(stockOutMinute(left(8, [400, 400, 400, 400, 400, 400, 400, 400], (m) => (m.minute > 3 ? { harvesters: 0, stock: false } : {})))).toBeNull();
    expect(stockOutMinute(left(8, [400, 300, 0, 0, 0, 0, 0, 0], (m) => (m.minute > 3 ? { harvesters: 0, stock: false } : {})))).toBe(3);
  });
  it('is not a side with no centre, and is not known before the reach is (null)', () => {
    expect(stockOutMinute(left(6, [400, 400, 0, 0, 0, 0], () => ({ centres: 0 })))).toBeNull();
    expect(stockOutMinute(left(6, [null, null, 400, 0, 0, 0]))).toBe(4);
    expect(stockOutMinute(left(4, [null, null, null, null]))).toBeNull();
  });
  it('in a real match both sides read boxes within reach at the end of minute 1', async () => {
    const r = await playMatch(spec({ minutes: 2 }));
    for (const side of r.recording.sides) {
      const m = side.minutes[0] as MinuteSample;
      expect(m.stockLeft).toBeGreaterThan(0);
      expect(m.centres).toBeGreaterThan(0);
    }
  }, 120_000);
});

describe('the minute the supply stops', () => {
  it('is the last minute that delivered, when 3 or more sampled minutes after it delivered nothing', () => {
    expect(supplyStopMinute(run(12, 7, {}))).toBe(7);
    expect(supplyStopMinute(run(10, 7, {}))).toBe(7);
  });
  it('is null while the side still delivers, with fewer than 3 dry minutes, or when it never delivered', () => {
    expect(supplyStopMinute(run(12, 12, {}))).toBeNull();
    expect(supplyStopMinute(run(9, 7, {}))).toBeNull();
    expect(supplyStopMinute(run(12, 0, {}))).toBeNull();
  });
  it('does not need the stock to be out: a side whose stock is in reach but delivers nothing is stopped', () => {
    const ms = run(12, 12, {}).map((m) => (m.minute > 6 ? { ...m, supply: 0, income: {} } : m));
    expect(supplyStopMinute(ms)).toBe(6);
    expect(stockOutMinute(ms)).toBeNull();
  });
  it('gets its own table, with what is paid in the window besides supply', () => {
    const results = [game(run(20, 7, { exchange: 600 }), run(20, 9, {}))];
    const { afterSupplyStop } = incomeOf(results);
    expect(afterSupplyStop.find((f) => f.faction === 'Argent')).toMatchObject({ emptied: 1, medianOutMinute: 7, withWindow: 1, medianTotal: 600, medianSupply: 0, medianOther: 600, payingSides: 1 });
    expect(afterSupplyStop.find((f) => f.faction === 'Kiln')).toMatchObject({ emptied: 1, medianOutMinute: 9, medianTotal: 0, payingSides: 0 });
    const md = markdownReport(aggregate({ results }), parseOptions(['--pairings', 'Argent-Kiln']), results, 'stamp');
    expect(md).toContain('## Income after the supply stops');
    expect(md).toContain('| Kiln | 1 | 1 | 9 | 1 | 0 | 0 | 0 | 0 of 1 | 0 |');
  });
});

describe('income after the stash', () => {
  it('is the mean over the 5 minutes after the out minute, split into supply and the rest', () => {
    const w = postStashOf(run(20, 7, { exchange: 600, supply: 100 }));
    expect(w).toMatchObject({ outMinute: 8, minutes: 5, total: 700, supply: 100, other: 600, byReason: { exchange: 600, supply: 100 } });
  });
  it('uses the minutes that exist when the game ended first, and is null with none', () => {
    expect(postStashOf(run(10, 7, { crate: 50 }))).toMatchObject({ minutes: 2, total: 50 });
    expect(postStashOf(run(8, 7, {}))).toBeNull();
  });
});

const sideOf = (player: number, faction: string, minutes: MinuteSample[]): SideRecord => ({
  player, faction, stats: { unitsBuilt: 0, unitsLost: 0, unitsKilled: 0, structuresBuilt: 0, structuresLost: 0, structuresKilled: 0, moneyEarned: 0 }, moneySpent: 0, income: {}, built: {}, firstAttackTick: null, upgrades: 0, upgradeList: {}, sciences: 0, rank: 1, powersFired: 0, powerList: {}, brownOuts: 0, brownOutEntries: 0, brownOutTicks: 0, brownOutTier3Ticks: 0, minutes,
  templates: {}, damageDealt: 0, valueKilled: 0, valueLost: 0, structureDamage: 0, lastStructureHitTick: null, waves: [], standing: null, use: emptyUse(),
});
const game = (a: MinuteSample[], b: MinuteSample[], factions: MatchSpec['factions'] = ['Argent', 'Kiln']): MatchResult => {
  const s = spec({ factions });
  return {
    id: `${factions.join('-')}`, spec: s, command: commandFor(s), map: { id: 'm', logicHash: 'h' }, outcome: { winner: null, how: 'draw' }, ended: false, ticks: 40 * 1800, seconds: 40 * 60, stateHash: '0',
    recording: { sides: [sideOf(1, factions[0], a), sideOf(2, factions[1], b)], matrix: {}, gameOverTick: null, winners: null, defeatedAt: {}, templates: {} },
  };
};

describe('income per faction', () => {
  // Argent runs out at 8 (pays exchange 600 + supply 100 after) and at 6 (exchange 200); Kiln runs out at 10 and at 8 (nothing after)
  const results = [game(run(20, 7, { exchange: 600, supply: 100 }), run(20, 9, {})), game(run(20, 7, {}), run(20, 5, { exchange: 200 }), ['Kiln', 'Argent'])];
  it('reports every reason per minute over all sampled minutes, cross games only', () => {
    const { income } = incomeOf([...results, game(run(20, 7, { bounty: 9999 }), run(20, 7, { bounty: 9999 }), ['Argent', 'Argent'])]);
    const argent = income.find((f) => f.faction === 'Argent');
    expect(argent).toMatchObject({ sides: 2, minutes: 40 });
    expect(argent?.perMinute.exchange).toBeCloseTo((600 * 13 + 200 * 15) / 40);
    expect(argent?.perMinute.supply).toBeCloseTo((3000 * 7 + 100 * 13 + 3000 * 5) / 40);
    expect(argent?.perMinute.bounty).toBeUndefined();
  });
  it('reports the post-stash table: who ran out, when, what is paid after, and who pays besides supply', () => {
    const { afterStash } = incomeOf(results);
    const argent = afterStash.find((f) => f.faction === 'Argent');
    const kiln = afterStash.find((f) => f.faction === 'Kiln');
    expect(argent).toMatchObject({ sides: 2, emptied: 2, medianOutMinute: 7, withWindow: 2, medianTotal: 450, medianSupply: 50, medianOther: 400, payingSides: 2 });
    expect(kiln).toMatchObject({ sides: 2, emptied: 2, medianOutMinute: 9, withWindow: 2, medianTotal: 0, medianOther: 0, payingSides: 0 });
  });
  it('lands in the report with the options named, and a run without them names neither', () => {
    const o = parseOptions(['--pairings', 'Argent-Kiln', '--resources', 'low', '--expansions', '0', '--minutes', '40']);
    const md = markdownReport(aggregate({ results }), o, results, 'stamp');
    expect(md).toContain('; resources low; expansions 0; sim seeds');
    expect(md).toContain('## Income per minute by reason');
    expect(md).toContain('## Income after the stash runs out');
    expect(md).toContain('| Kiln | 2 | 2 | 9 | 2 | 0 | 0 | 0 | 0 of 2 | 0 | 0 |');
    expect(md).toContain('| faction | sides | minutes | all reasons | exchange | supply |');
    const plain = markdownReport(aggregate({ results }), parseOptions(['--pairings', 'Argent-Kiln']), results, 'stamp');
    expect(plain).not.toContain('resources low');
    const none = markdownReport(aggregate({ results: [game(run(5, 5, {}), run(5, 5, {}))] }), o, [], 'stamp');
    expect(none).toContain('| faction | sides | stock ran out | median minute | with a window | median income per minute | median supply | median besides supply | sides paying besides supply |\n|---|---|---|---|---|---|---|---|---|\n| Argent | 1 | 0 | - | 0 | - | - | - | 0 of 0 |');
  });
});

describe('the recorder samples income by reason per minute', () => {
  const money = (tick: number, delta: number, reason: 'supply' | 'crate' | 'exchange'): SimEvent => ({ type: 'moneyChanged', tick, player: 1, delta, balance: 0, reason } as SimEvent);
  it('keeps each minute\'s income apart, positive changes only', () => {
    const r = new MatchRecorder({ kindsOf: () => [], costOf: () => 0, relation: () => 'neutral' }, [{ player: 1, faction: 'Kiln' }]);
    const probe = { player: 1, centres: 1, harvesters: 1, stock: false, bank: 0, excess: 0, army: 0, victoryStructures: 0 };
    r.ingest([money(10, 300, 'supply'), money(20, 40, 'exchange'), money(30, -500, 'supply'), money(40, 60, 'exchange')]);
    r.sampleMinute(1, [probe]);
    r.ingest([money(2000, 7, 'crate')]);
    r.sampleMinute(2, [probe]);
    r.sampleMinute(3, [probe]);
    expect((r.result().sides[0] as SideRecord).minutes.map((m) => m.income)).toEqual([{ supply: 300, exchange: 100 }, { crate: 7 }, {}]);
  });
});

describe('source income after the home stock runs out (tuning plan step 0)', () => {
  /** Boxes at home for `to` minutes, then none; the far dock (stockLeft) keeps its boxes all game, as with the AI's doubled scan distance. */
  const home = (n: number, to: number, after: Record<string, number>, over: Partial<MinuteSample> = {}): MinuteSample[] => Array.from({ length: n }, (_, i) => {
    const minute = i + 1;
    return min(minute, { stockLeft: 900, homeStock: minute <= to ? 400 : 0, victoryStructures: 3, ...(minute <= to ? { income: { supply: 100 } } : { income: after }), ...over });
  });
  it('is the first minute with no home stock after one that had it, while stockLeft still reads far boxes', () => {
    expect(homeStockOutMinute(home(12, 5, {}))).toBe(6);
    expect(stockOutMinute(home(12, 5, {}))).toBeNull();
    expect(homeStockOutMinute(home(12, 12, {}))).toBeNull();
    expect(homeStockOutMinute(home(12, 5, {}, { centres: 0 }))).toBeNull();
    expect(homeStockOutMinute(Array.from({ length: 6 }, (_, i) => min(i + 1)))).toBeNull();
  });
  it('counts only exchange and salvage, over the 5 minutes after, for a side that still stands', () => {
    const w = homeOutOf(home(14, 5, { exchange: 300, salvage: 150, ai: 5000, refund: 700, supply: 40 }), { victoryStructures: 2 });
    expect(w).toMatchObject({ outMinute: 6, minutes: 5, total: 450, byReason: { exchange: 300, salvage: 150 } });
    expect(homeOutOf(home(14, 5, { exchange: 300 }), { victoryStructures: 0 })).toBeNull();
    expect(homeOutOf(home(14, 5, { exchange: 300 }), null)).not.toBeNull();
    expect(homeOutOf(home(14, 5, { exchange: 300 }, { victoryStructures: 0 }), null)).toBeNull();
    expect(homeOutOf(home(6, 5, {}), { victoryStructures: 1 })).toBeNull();
  });
  it('lands in the table and the report: a standing Argent pays, a losing Kiln side is left out', () => {
    const argent = home(20, 5, { exchange: 360 });
    const kiln = home(20, 7, { exchange: 700 });
    const results = [game(argent, kiln)];
    results[0]!.recording.sides[0]!.standing = { army: 10, victoryStructures: 4 };
    results[0]!.recording.sides[1]!.standing = { army: 0, victoryStructures: 0 };
    const { afterHomeOut } = incomeOf(results);
    expect(afterHomeOut.find((f) => f.faction === 'Argent')).toMatchObject({ emptied: 1, withWindow: 1, medianOutMinute: 6, medianSource: 360, paying: 1 });
    expect(afterHomeOut.find((f) => f.faction === 'Kiln')).toMatchObject({ emptied: 1, withWindow: 0, medianSource: null, paying: 0 });
    const md = markdownReport(aggregate({ results }), parseOptions(['--pairings', 'Argent-Kiln']), results, 'stamp');
    expect(md).toContain('## Source income after the home stock runs out');
    expect(md).toContain('| Argent | 1 | 1 | 6 | 1 | 360 | 1 of 1 | 360 | 0 |');
  });
  it('in a real match the home stock reads at most the in-reach stock, and both read boxes in minute 1', async () => {
    const r = await playMatch(spec({ minutes: 2 }));
    for (const side of r.recording.sides) {
      const m = side.minutes[0] as MinuteSample;
      expect(m.homeStock).toBeGreaterThan(0);
      expect(m.homeStock as number).toBeLessThanOrEqual(m.stockLeft as number);
    }
  }, 120_000);
});
