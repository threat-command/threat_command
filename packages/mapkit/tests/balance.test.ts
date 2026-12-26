// The balance harness (`npm run balance`, docs/tools/balance.md): winner detection, the both-starts swap, kill and damage attribution, the Wilson interval, the aggregate flags, determinism.
// Real matches use the 2050 ruleset on a small generated map and finish in seconds. Every mechanism has a test that names it; the break-and-restore proofs are in the commit notes.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { aggregate, economyOf, fingerprint, timeoutFlag, wilson } from '../cli/balance/aggregate';
import type { Aggregate } from '../cli/balance/aggregate';
import { commandFor, decideOutcome, playMatch } from '../cli/balance/match';
import type { MatchResult, MatchSpec } from '../cli/balance/match';
import { parseOptions, planMatches } from '../cli/balance/plan';
import { MatchRecorder, isIdleBank, isStallMinute } from '../cli/balance/record';
import type { MinuteSample, Recording, SideRecord } from '../cli/balance/record';
import { emptyUse } from '../cli/balance/useTrack';
import { markdownReport } from '../cli/balance/report';

const spec = (over: Partial<MatchSpec> = {}): MatchSpec => ({ factions: ['Argent', 'Kiln'], difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed: 1, minutes: 30, noRushMinutes: 0, ...over });

// ---- hand-made recordings and results (no sim)
const side = (player: number, faction: string, over: Partial<SideRecord> = {}): SideRecord => ({
  player, faction, stats: { unitsBuilt: 0, unitsLost: 0, unitsKilled: 0, structuresBuilt: 0, structuresLost: 0, structuresKilled: 0, moneyEarned: 0 }, moneySpent: 0, income: {}, built: {}, firstAttackTick: null, upgrades: 0, upgradeList: {}, sciences: 0, rank: 1, powersFired: 0, powerList: {}, brownOuts: 0, brownOutEntries: 0, brownOutTicks: 0, brownOutTier3Ticks: 0, minutes: [],
  templates: {}, damageDealt: 0, valueKilled: 0, valueLost: 0, structureDamage: 0, lastStructureHitTick: null, waves: [], standing: null, use: emptyUse(), ...over,
});
const recording = (over: Partial<Recording> = {}): Recording => ({ sides: [side(1, 'u2050.FactionArgent'), side(2, 'u2050.FactionKiln')], matrix: {}, gameOverTick: null, winners: null, defeatedAt: {}, templates: {}, ...over });
const fake = (s: MatchSpec, winner: 1 | 2 | null, opts: { ended?: boolean; seconds?: number; rec?: Recording } = {}): MatchResult => ({
  id: JSON.stringify(s), spec: s, command: commandFor(s), map: { id: 'm', logicHash: 'h' }, outcome: { winner, how: winner === null ? 'draw' : (opts.ended ?? true) ? 'elimination' : 'timeout' }, ended: opts.ended ?? true,
  ticks: (opts.seconds ?? 600) * 30, seconds: opts.seconds ?? 600, recording: opts.rec ?? recording({ winners: winner === null ? [] : [winner] }), stateHash: '0',
});

describe('winner detection', () => {
  it('the sim\'s gameOver winner is the winner, "elimination"', () => {
    expect(decideOutcome(recording({ winners: [2] }))).toEqual({ winner: 2, how: 'elimination' });
    expect(decideOutcome(recording({ winners: [1] }))).toEqual({ winner: 1, how: 'elimination' });
  });
  it('a game with nobody left standing is a draw', () => {
    expect(decideOutcome(recording({ winners: [] }))).toEqual({ winner: null, how: 'draw' });
  });
  it('with no gameOver the limit scores value killed and marks it "timeout"; a near tie or an empty exchange is a draw', () => {
    const killed = (a: number, b: number): Recording => recording({ sides: [side(1, 'x', { valueKilled: a }), side(2, 'y', { valueKilled: b })] });
    expect(decideOutcome(killed(5000, 1000))).toEqual({ winner: 1, how: 'timeout' });
    expect(decideOutcome(killed(1000, 5000))).toEqual({ winner: 2, how: 'timeout' });
    expect(decideOutcome(killed(1000, 1010)).winner).toBeNull();
    expect(decideOutcome(killed(0, 0)).winner).toBeNull();
  });
  // seed 4: whether two Fray AIs finish each other inside the limit depends on the map (seeds 1 and 9 of generator 1.7.0 are stalemates at 30 minutes; seed 3 too since the 2050 missiles and shells fly as objects, task S, while seeds 2 and 4 to 8 end)
  it('a real match ends at the victory rule: the loser has lost every structure and the winner is a start', async () => {
    const r = await playMatch(spec({ factions: ['Fray', 'Fray'], map: { kind: 'gen', seed: 4, size: 'S' } }));
    expect(r.ended).toBe(true);
    expect(r.outcome.how).toBe('elimination');
    expect([1, 2]).toContain(r.outcome.winner);
    expect(r.ticks).toBeLessThan(30 * 60 * 30);
    expect(r.recording.gameOverTick).toBe(r.ticks);
    const loser = r.outcome.winner === 1 ? 2 : 1;
    expect(r.recording.defeatedAt[loser]).toBeDefined();
    expect(r.recording.defeatedAt[r.outcome.winner as number]).toBeUndefined();
  }, 120_000);
  it('a real match that hits the time limit is "timeout" with a score winner, not an elimination', async () => {
    const r = await playMatch(spec({ minutes: 2 }));
    expect(r.ended).toBe(false);
    expect(r.ticks).toBe(2 * 60 * 30);
    expect(r.recording.winners).toBeNull();
    expect(r.outcome.how === 'timeout' || r.outcome.how === 'draw').toBe(true);
  }, 120_000);
});

describe('both start positions', () => {
  it('a pairing is planned from both starts, and the difficulty travels with the faction', () => {
    const plan = planMatches(parseOptions(['--pairings', 'Argent-Kiln', '--sides', 'easy:normal', '--mapseeds', '1']));
    expect(plan).toHaveLength(2);
    expect(plan.map((p) => [p.factions.join('-'), p.difficulties.join(':')])).toEqual([['Argent-Kiln', 'easy:normal'], ['Kiln-Argent', 'normal:easy']]);
  });
  it('--starts as-listed plays one order; a mirror of equal difficulties is one match, an unequal mirror two', () => {
    expect(planMatches(parseOptions(['--pairings', 'Argent-Kiln', '--starts', 'as-listed', '--mapseeds', '1']))).toHaveLength(1);
    expect(planMatches(parseOptions(['--pairings', 'Fray-Fray', '--mapseeds', '1']))).toHaveLength(1);
    expect(planMatches(parseOptions(['--pairings', 'Fray-Fray', '--sides', 'easy:hard', '--mapseeds', '1']))).toHaveLength(2);
  });
  it('the default is the six cross pairings and the four mirrors, 3 maps, both starts', () => {
    const plan = planMatches(parseOptions([]));
    expect(plan).toHaveLength(48); // (6 cross pairings * 2 seatings + 4 mirrors) * 3 maps
    expect(new Set(plan.map((p) => p.factions.join('-'))).size).toBe(16);
  });
  it('the swapped match really seats the other faction on start 1', async () => {
    const [a, b] = planMatches(parseOptions(['--pairings', 'Argent-Kiln', '--mapseeds', '1', '--minutes', '1']));
    const ra = await playMatch(a as MatchSpec);
    const rb = await playMatch(b as MatchSpec);
    expect(ra.recording.sides.map((s) => s.faction)).toEqual(['u2050.FactionArgent', 'u2050.FactionKiln']);
    expect(rb.recording.sides.map((s) => s.faction)).toEqual(['u2050.FactionKiln', 'u2050.FactionArgent']);
  }, 120_000);
  it('a match\'s printed command plans exactly that match again', () => {
    for (const s of [spec(), spec({ difficulties: ['easy', 'hard'], factions: ['Fray', 'Kiln'], simSeed: 4, noRushMinutes: 5, cash: 7000 }), spec({ map: { kind: 'core', slug: 's1-first-light' }, minutes: 10 })]) {
      const argv = commandFor(s).replace('npm run balance -- ', '').split(' ');
      expect(planMatches(parseOptions(argv))).toEqual([s]);
    }
  });
  it('--modes: Argent, Kiln (K11), Fray (F11) and the Null Directive (N8) all have generals, not modes, so no side ever gets a mode and the plan carries none', () => {
    const plan = planMatches(parseOptions(['--pairings', 'Argent-NullDirective', '--mapseeds', '1']));
    for (const s of plan) expect(s.modes).toBeUndefined();
    expect(() => parseOptions(['--modes', 'Fray=aggressive'])).toThrow(/Fray has generals \(wreckers, ghost-cell, sky-rats\), not modes; use --generals Fray=<general>/);
    for (const s of planMatches(parseOptions(['--pairings', 'Argent-Fray', '--mapseeds', '1']))) expect(s.modes).toBeUndefined();
    expect(() => parseOptions(['--modes', 'Argent=aggressive'])).toThrow(/Argent has generals \(skyward, hardlight, netrunner\), not modes; use --generals Argent=<general>/);
    expect(() => parseOptions(['--modes', 'Kiln=aggressive'])).toThrow(/Kiln has generals \(ironclad, host, firestorm\), not modes; use --generals Kiln=<general>/); // K11: Kiln's lobby modes are gone
    for (const s of planMatches(parseOptions(['--pairings', 'Argent-Kiln', '--mapseeds', '1']))) expect(s.modes).toBeUndefined();
    for (const s of planMatches(parseOptions(['--pairings', 'Argent-Kiln', '--mapseeds', '1', '--modes', 'none']))) expect(s.modes).toBeUndefined();
    expect(() => parseOptions(['--modes', 'NullDirective=aggressive'])).toThrow(/NullDirective has generals \(swarm, colossus, grid\), not modes; use --generals NullDirective=<general>/);
    expect(() => parseOptions(['--modes', 'NullDirective=reckless'])).toThrow(/not Faction=mode/);
    expect(() => parseOptions(['--modes', 'Nobody=aggressive'])).toThrow(/not Faction=mode/);
    const s = plan[0] as MatchSpec;
    expect(planMatches(parseOptions(commandFor(s).replace('npm run balance -- ', '').split(' ')))).toEqual([s]);
  });
});

describe('kill and damage attribution', () => {
  const kinds: Record<string, string[]> = { 'x.Tank': ['vehicle', 'canAttack'], 'y.Tank': ['vehicle', 'canAttack'], 'x.Hub': ['structure'], 'y.Hub': ['structure'], 'x.Shell': ['projectile'] };
  const cost: Record<string, number> = { 'x.Tank': 1000, 'y.Tank': 700, 'x.Hub': 2000, 'y.Hub': 2500, 'x.Shell': 0 };
  const rec = (): MatchRecorder => new MatchRecorder({ kindsOf: (t) => kinds[t] ?? [], costOf: (t) => cost[t] ?? 0, relation: (a, b) => (a === b ? 'allies' : 'enemies') }, [{ player: 1, faction: 'X' }, { player: 2, faction: 'Y' }]);
  const created = (id: number, template: string, owner: number): SimEvent => ({ type: 'objectCreated', tick: 1, id, template, owner });
  const damaged = (tick: number, victim: number, source: number | null, amount: number): SimEvent => ({ type: 'damaged', tick, victim, source, amount, damageType: 'x' });
  const died = (tick: number, victim: number, killer: number | null): SimEvent => ({ type: 'objectDied', tick, victim, killer, deathType: 'normal' });

  it('credits damage and the kill to the SOURCE\'s template and the loss to the VICTIM\'s side, by cost', () => {
    const r = rec();
    r.ingest([created(1, 'x.Tank', 1), created(2, 'y.Tank', 2), created(3, 'y.Hub', 2)]);
    r.ingest([damaged(100, 2, 1, 300), damaged(110, 2, 1, 400), damaged(120, 3, 1, 50), died(130, 2, 1), damaged(140, 1, 2, 80)]);
    const out = r.result();
    const [s1, s2] = out.sides as [SideRecord, SideRecord];
    expect(s1.damageDealt).toBe(750);
    expect(s2.damageDealt).toBe(80);
    expect(s1.templates['x.Tank']).toMatchObject({ damageDealt: 750, kills: 1, valueKilled: 700, created: 1 });
    expect(s2.templates['y.Tank']).toMatchObject({ damageDealt: 80, deaths: 1, valueLost: 700, kills: 0 });
    expect(s1.valueKilled).toBe(700);
    expect(s2.valueLost).toBe(700);
    expect(s1.valueLost).toBe(0);
    expect(out.matrix['x.Tank>y.Tank']).toEqual({ kills: 1, damage: 700 });
    expect(out.matrix['x.Tank>y.Hub']).toEqual({ kills: 0, damage: 50 });
    expect(out.matrix['y.Tank>x.Tank']).toEqual({ kills: 0, damage: 80 });
    expect(s1.firstAttackTick).toBe(100);
    expect(s2.firstAttackTick).toBe(140);
    expect(Object.keys(out.matrix).length).toBe(3);
  });
  it('ignores friendly fire, unattributed damage and a defeated player\'s cleanup', () => {
    const r = rec();
    r.ingest([created(1, 'x.Tank', 1), created(2, 'x.Tank', 1), created(3, 'y.Hub', 2), created(4, 'y.Tank', 2)]);
    r.ingest([damaged(10, 2, 1, 100), damaged(11, 1, null, 100), damaged(12, 1, 3, 0)]);
    r.ingest([{ type: 'playerDefeated', tick: 20, player: 2 }, died(20, 3, null), died(20, 4, null)]);
    const out = r.result();
    expect(out.sides[0]?.damageDealt).toBe(0);
    expect(out.sides[1]?.valueLost).toBe(0);
    expect(out.sides[1]?.templates['y.Hub']?.deaths ?? 0).toBe(0);
    expect(out.matrix).toEqual({ 'y.Hub>x.Tank': { kills: 0, damage: 0 } });
    expect(out.defeatedAt).toEqual({ 2: 20 });
  });
  it('counts built things from production and finished construction, with timings, and not projectiles', () => {
    const r = rec();
    r.ingest([created(1, 'x.Hub', 1), created(2, 'x.Tank', 1), created(3, 'x.Tank', 1), created(4, 'x.Shell', 1), created(5, 'x.Hub', 1)]);
    r.ingest([{ type: 'unitProduced', tick: 300, producer: 1, id: 2, template: 'x.Tank' }, { type: 'unitProduced', tick: 500, producer: 1, id: 3, template: 'x.Tank' }, { type: 'unitProduced', tick: 600, producer: 1, id: 4, template: 'x.Shell' }, { type: 'constructionCompleted', tick: 900, builder: 2, id: 5 }]);
    const s1 = r.result().sides[0] as SideRecord;
    expect(s1.built['x.Tank']).toEqual({ count: 2, firstAt: 300, lastAt: 500, sumAt: 800 });
    expect(s1.built['x.Hub']).toEqual({ count: 1, firstAt: 900, lastAt: 900, sumAt: 900 });
    expect(s1.built['x.Shell']).toBeUndefined();
    expect(s1.stats.unitsBuilt).toBe(2);
  });
  it('in a real match what one side dealt is what the matrix holds, and what it killed it can only have been lost by the other', async () => {
    const r = await playMatch(spec({ factions: ['Kiln', 'Argent'] }));
    const dealt = r.recording.sides.reduce((n, s) => n + s.damageDealt, 0);
    const matrixDamage = Object.values(r.recording.matrix).reduce((n, c) => n + c.damage, 0);
    expect(dealt).toBeGreaterThan(1000);
    expect(matrixDamage).toBeCloseTo(dealt, 3);
    const kills = r.recording.sides.reduce((n, s) => n + Object.values(s.templates).reduce((m, t) => m + t.kills, 0), 0);
    expect(kills).toBeGreaterThan(5);
    expect(Object.values(r.recording.matrix).reduce((n, c) => n + c.kills, 0)).toBe(kills);
    const [a, b] = r.recording.sides as [SideRecord, SideRecord];
    expect(a.valueKilled).toBeLessThanOrEqual(b.valueLost);
    expect(b.valueKilled).toBeLessThanOrEqual(a.valueLost);
    expect(a.firstAttackTick).not.toBeNull();
    for (const s of r.recording.sides) expect(Object.keys(s.built).length).toBeGreaterThan(3);
  }, 300_000);
});

describe('economy and power signals (the 2050 AI economy plan, step 1)', () => {
  const recorder = (): MatchRecorder => new MatchRecorder({ kindsOf: () => [], costOf: () => 0, relation: (a, b) => (a === b ? 'allies' : 'enemies') }, [{ player: 1, faction: 'X' }, { player: 2, faction: 'Y' }]);
  const power = (tick: number, brownOut: boolean, brownoutTier?: 0 | 1 | 2 | 3): SimEvent => ({ type: 'powerChanged', tick, player: 1, production: 10, consumption: 12, brownOut, ...(brownoutTier === undefined ? {} : { brownoutTier }) });
  const supply = (tick: number, delta: number, reason: 'supply' | 'crate' = 'supply'): SimEvent => ({ type: 'moneyChanged', tick, player: 1, delta, balance: 0, reason });
  const probe = (over: Partial<{ centres: number; harvesters: number; stock: boolean; bank: number; excess: number }> = {}) => [{ player: 1, centres: 1, harvesters: 3, stock: true, bank: 0, excess: 50, army: 0, victoryStructures: 0, ...over }, { player: 2, centres: 1, harvesters: 3, stock: true, bank: 0, excess: 50, army: 0, victoryStructures: 0 }];

  it('counts a brown-out once per entry and the time spent in it, by tier, closing an open one at the end', () => {
    const r = recorder();
    // 3 events in a row with brownOut set: one entry. Browned out 100-400 (tier 1 until 250, tier 3 after), out 400-600, in again from 600 to the end at 1000
    r.ingest([power(50, false), power(100, true, 1), power(180, true, 1), power(250, true, 3), power(400, false, 0), power(600, true, 3)]);
    const s = r.result(1000).sides[0] as SideRecord;
    expect(s.brownOuts).toBe(4); // the old per-event count, kept
    expect(s.brownOutEntries).toBe(2);
    expect(s.brownOutTicks).toBe(300 + 400);
    expect(s.brownOutTier3Ticks).toBe(150 + 400);
  });
  it('a second result() call does not count the open brown-out twice', () => {
    const r = recorder();
    r.ingest([power(100, true, 3)]);
    r.result(500);
    expect((r.result(500).sides[0] as SideRecord).brownOutTicks).toBe(400);
  });
  it('samples supply per whole minute, and only supply money counts', () => {
    const r = recorder();
    r.ingest([supply(100, 300), supply(200, 500, 'crate'), supply(900, 200)]);
    r.sampleMinute(1, probe());
    r.ingest([supply(2000, 150)]);
    r.sampleMinute(2, probe({ harvesters: 0 }));
    r.sampleMinute(3, probe());
    const m = (r.result().sides[0] as SideRecord).minutes;
    expect(m.map((x) => x.supply)).toEqual([500, 150, 0]);
    expect(m.map((x) => x.harvesters)).toEqual([3, 0, 3]);
  });
  const min = (over: Partial<MinuteSample>): MinuteSample => ({ minute: 4, supply: 0, income: {}, centres: 1, harvesters: 2, stock: true, bank: 0, excess: 50, army: 0, victoryStructures: 0, ...over });
  it('a stall minute needs a centre, a harvester, stock in reach and no delivery, and is not the first minute', () => {
    expect(isStallMinute(min({}))).toBe(true);
    expect(isStallMinute(min({ supply: 1 }))).toBe(false);
    expect(isStallMinute(min({ centres: 0 }))).toBe(false);
    expect(isStallMinute(min({ harvesters: 0 }))).toBe(false);
    expect(isStallMinute(min({ stock: false }))).toBe(false);
    expect(isStallMinute(min({ minute: 1 }))).toBe(false);
  });
  it('idle bank is under 10 excess power with over 1,000 banked, in minutes 2 to 8', () => {
    expect(isIdleBank(min({ bank: 1001, excess: 9 }))).toBe(true);
    expect(isIdleBank(min({ bank: 1000, excess: 9 }))).toBe(false);
    expect(isIdleBank(min({ bank: 1500, excess: 10 }))).toBe(false);
    expect(isIdleBank(min({ bank: 1500, excess: 0, minute: 9 }))).toBe(false);
    expect(isIdleBank(min({ bank: 1500, excess: 0, minute: 1 }))).toBe(false);
  });
  it('economyOf reports each cross-faction side by faction: supply per active minute, stalled sides, harvesters, kill ratio; a mirror is left out', () => {
    const mins = (supplies: number[], harvesters = 3): MinuteSample[] => supplies.map((supply, i) => min({ minute: i + 2, supply, harvesters }));
    const sd = (p: number, f: string, minutes: MinuteSample[], over: Partial<SideRecord> = {}): SideRecord => side(p, f, { minutes, ...over });
    // Kiln side 1: 4 active minutes, 2 with no supply (a stalled side); Argent side 2: all four earn
    const cross = fake(spec(), 2, { rec: recording({ winners: [2], sides: [sd(1, 'k', mins([0, 0, 600, 600]), { valueKilled: 100, valueLost: 400 }), sd(2, 'a', mins([700, 700, 700, 700], 1), { valueKilled: 400, valueLost: 100 })] }) });
    const mirror = fake(spec({ factions: ['Kiln', 'Kiln'] }), 1);
    const e = economyOf([{ ...cross, spec: spec({ factions: ['Kiln', 'Argent'] }) }, mirror]);
    const kiln = e.find((x) => x.faction === 'Kiln')!;
    const argent = e.find((x) => x.faction === 'Argent')!;
    expect(e.map((x) => x.faction)).toEqual(['Argent', 'Kiln']);
    expect(kiln.sides).toBe(1);
    expect(kiln.supplyPerMinute).toBe(300);
    expect(kiln.stalledSides).toBe(1);
    expect(kiln.stallMinutes).toBe(2);
    expect(kiln.harvestersMean).toBe(3);
    expect(kiln.killRatio).toBeCloseTo(0.25, 10);
    expect(argent.supplyPerMinute).toBe(700);
    expect(argent.stalledSides).toBe(0);
    expect(argent.harvestersMean).toBe(1);
    expect(argent.killRatio).toBeCloseTo(4, 10);
  });
  it('a real match samples a side every whole minute with a centre and harvesters, and some supply arrives', async () => {
    const r = await playMatch(spec({ minutes: 4 }));
    for (const s of r.recording.sides) {
      expect(s.minutes.map((m) => m.minute)).toEqual([1, 2, 3, 4]);
      expect(s.minutes.every((m) => m.centres >= 1 && m.harvesters >= 1)).toBe(true);
      expect(s.minutes.reduce((n, m) => n + m.supply, 0)).toBeGreaterThan(0);
      expect(s.minutes.reduce((n, m) => n + m.supply, 0)).toBeLessThanOrEqual(s.income['supply'] ?? 0);
    }
  });
});

describe('the Kiln dock gridlock (2050 AI economy plan, C1)', () => {
  it('a Kiln v Argent game that gridlocked its Haulers from minute 3 (map 1, sim seed 2) now delivers supply in every minute from the second', async () => {
    const r = await playMatch(spec({ factions: ['Kiln', 'Argent'], simSeed: 2, minutes: 8 }));
    const kiln = (r.recording.sides[0] as SideRecord).minutes;
    // the game ends in its seventh minute since the 2050 AI bases were mirrored (2026-11-27): every recorded minute is still checked below
    expect(kiln.length).toBeGreaterThanOrEqual(7);
    expect(kiln.filter(isStallMinute).map((m) => m.minute)).toEqual([]);
    expect(kiln.slice(1).every((m) => m.supply > 0)).toBe(true);
  }, 120_000);
});

describe('the timeout rule and the gate set', () => {
  it('timeouts are a rate: at most 3% overall and a Wilson upper bound under 8%', () => {
    expect(timeoutFlag(0, 768)).toBeNull();
    expect(timeoutFlag(10, 768)).toBeNull(); // 1.3%, upper bound about 2.4%
    expect(timeoutFlag(24, 768)).not.toBeNull(); // 3.1%
    expect(timeoutFlag(1, 12)).not.toBeNull(); // 8.3% of a small run
    expect(timeoutFlag(0, 0)).toBeNull();
  });
  it('--gate plans 96 games per cross pairing, 48 per mirror, 768 in all', () => {
    const plan = planMatches(parseOptions(['--gate']));
    expect(plan).toHaveLength(768);
    const per = new Map<string, number>();
    for (const p of plan) { const k = [...p.factions].sort().join('-'); per.set(k, (per.get(k) ?? 0) + 1); }
    expect([...per.entries()].filter(([k]) => k.split('-')[0] !== k.split('-')[1]).every(([, n]) => n === 96)).toBe(true);
    expect([...per.entries()].filter(([k]) => k.split('-')[0] === k.split('-')[1]).map(([, n]) => n)).toEqual([48, 48, 48, 48]);
    expect(per.size).toBe(10);
    expect(planMatches(parseOptions(['--gate', '--mapseeds', '1']))).toHaveLength(96);
  });
});

describe('Wilson interval', () => {
  it('matches known values', () => {
    const w = wilson(5, 10);
    expect(w.rate).toBe(0.5);
    expect(w.lo).toBeCloseTo(0.2366, 3);
    expect(w.hi).toBeCloseTo(0.7634, 3);
    const z = wilson(0, 10);
    expect(z.lo).toBe(0);
    expect(z.hi).toBeCloseTo(0.2775, 3);
    const all = wilson(10, 10);
    expect(all.hi).toBe(1);
    expect(all.lo).toBeCloseTo(0.7225, 3);
    const big = wilson(70, 100);
    expect(big.lo).toBeCloseTo(0.6038, 3);
    expect(big.hi).toBeCloseTo(0.781, 3);
  });
  it('an empty sample is the whole range with no rate', () => {
    expect(wilson(0, 0)).toEqual({ wins: 0, n: 0, rate: null, lo: 0, hi: 1 });
  });
});

describe('aggregation and flags', () => {
  const games = (n: { aWins: number; bWins: number }, mk: (winner: 1 | 2, i: number) => MatchResult): MatchResult[] => [
    ...Array.from({ length: n.aWins }, (_, i) => mk(1, i)), ...Array.from({ length: n.bWins }, (_, i) => mk(2, i)),
  ];
  const of = (rs: MatchResult[], spotlight: string[] = []): Aggregate => aggregate({ results: rs, spotlight });

  it('pairs both start orders into one pairing and counts the wins of each faction', () => {
    const rs = [
      ...games({ aWins: 3, bWins: 1 }, (w) => fake(spec({ factions: ['Argent', 'Kiln'] }), w)),
      ...games({ aWins: 1, bWins: 3 }, (w) => fake(spec({ factions: ['Kiln', 'Argent'] }), w)),
    ];
    const a = of(rs);
    expect(a.pairings).toHaveLength(1);
    const p = a.pairings[0] as Aggregate['pairings'][number];
    expect(p).toMatchObject({ games: 8, aWins: 6, bWins: 2, mirror: false });
    expect(p.a.faction).toBe('Argent');
    expect(p.aRate.rate).toBe(0.75);
    expect(p.start1Rate.rate).toBe(0.5);
    expect(a.factions.map((f) => [f.faction, f.wins, f.losses])).toEqual([['Argent', 6, 2], ['Kiln', 2, 6]]);
  });
  it('flags a cross pairing beyond 65/35 whose interval excludes 50%, and not a small or near-even one', () => {
    const lopsided = of(games({ aWins: 21, bWins: 9 }, (w) => fake(spec(), w)));
    const f = lopsided.flags.filter((x) => x.kind === 'pairing');
    expect(f).toHaveLength(1);
    expect(f[0]?.measured).toContain('Argent won 70.0%');
    expect(of(games({ aWins: 7, bWins: 3 }, (w) => fake(spec(), w))).flags.filter((x) => x.kind === 'pairing')).toHaveLength(0);
    expect(of(games({ aWins: 18, bWins: 12 }, (w) => fake(spec(), w))).flags.filter((x) => x.kind === 'pairing')).toHaveLength(0);
    const flipped = of(games({ aWins: 9, bWins: 21 }, (w) => fake(spec(), w)));
    expect(flipped.flags.filter((x) => x.kind === 'pairing')).toHaveLength(1);
  });
  it('flags a mirror whose start-1 win rate is not about 50%, and not an even one', () => {
    const m = (w1: number, w2: number): Aggregate => of(games({ aWins: w1, bWins: w2 }, (w) => fake(spec({ factions: ['Fray', 'Fray'] }), w)));
    const skew = m(24, 6);
    expect(skew.pairings[0]?.mirror).toBe(true);
    expect(skew.flags.filter((x) => x.kind === 'mirror')).toHaveLength(1);
    expect(m(16, 14).flags.filter((x) => x.kind === 'mirror')).toHaveLength(0);
  });
  it('flags games that never ended, with the count', () => {
    const rs = [fake(spec(), 1), fake(spec(), 2, { ended: false }), fake(spec(), 1, { ended: false })];
    const a = of(rs);
    expect(a.timeouts).toBe(2);
    const f = a.flags.filter((x) => x.kind === 'unfinished');
    expect(f).toHaveLength(1);
    expect(f[0]?.measured).toContain('2 of 3');
  });
  it('flags one template above 40% of all damage, and ranks and spotlights units by value killed per cost', () => {
    const tallies = (big: number, small: number): SideRecord[] => [
      side(1, 'u2050.FactionArgent', { damageDealt: big + small, templates: { 'u.Big': { created: 10, damageDealt: big, valueKilled: 20000, kills: 10, valueLost: 1000, deaths: 1 }, 'u.Small': { created: 10, damageDealt: small, valueKilled: 1000, kills: 2, valueLost: 5000, deaths: 5 } } }),
      side(2, 'u2050.FactionKiln', { damageDealt: 100, templates: { 'k.Tank': { created: 10, damageDealt: 100, valueKilled: 3000, kills: 3, valueLost: 3000, deaths: 3 } } }),
    ];
    const rec2 = recording({ sides: tallies(900, 100), winners: [1], templates: { 'u.Big': { cost: 1000, cls: 'unit' }, 'u.Small': { cost: 500, cls: 'unit' }, 'k.Tank': { cost: 800, cls: 'unit' } } });
    const a = of([fake(spec(), 1, { rec: rec2 })], ['u.Small', 'k.Tank', 'nothing.Here']);
    const flag = a.flags.filter((x) => x.kind === 'damage-share');
    expect(flag.map((x) => x.subject)).toEqual(['u.Big']);
    expect(flag[0]?.measured).toContain('81.8%');
    const ranks = Object.fromEntries(a.templates.map((t) => [t.template, t.rank]));
    expect(ranks).toEqual({ 'u.Big': 1, 'k.Tank': 2, 'u.Small': 3 });
    expect(a.templates.find((t) => t.template === 'u.Big')?.valueKilledPerCost).toBeCloseTo(2, 5);
    expect(a.spotlight.map((s) => [s.template, s.stats === null ? null : s.stats.rank])).toEqual([['u.Small', 3], ['k.Tank', 2], ['nothing.Here', null]]);
    expect(a.flags.filter((x) => x.kind === 'spotlight').map((x) => x.subject).sort()).toEqual(['k.Tank', 'u.Small']);
  });
  it('lists the buildable templates a faction never built', () => {
    const rec2 = recording({ winners: [1] });
    rec2.sides[0]!.built = { 'u.Tank': { count: 2, firstAt: 1, lastAt: 2, sumAt: 3 } };
    rec2.sides[0]!.templates = { 'u.Tank': { created: 2, damageDealt: 0, valueKilled: 0, kills: 0, valueLost: 0, deaths: 0 } };
    rec2.templates = { 'u.Tank': { cost: 100, cls: 'unit' } };
    const a = aggregate({ results: [fake(spec(), 1, { rec: rec2 })], roster: { Argent: ['u.Tank', 'u.Ghost'], Kiln: ['k.Never'], Fray: ['f.Unplayed'] } });
    expect(a.neverBuilt).toEqual([{ faction: 'Argent', templates: ['u.Ghost'] }, { faction: 'Kiln', templates: ['k.Never'] }]);
  });
  it('a template a side started the match with is fielded, not never built, while a unit nobody made still is; the built counts do not change', () => {
    const r = new MatchRecorder({ kindsOf: (t) => (t === 'u.Hub' ? ['structure'] : ['vehicle']), costOf: () => 100, relation: (a, b) => (a === b ? 'allies' : 'enemies') }, [{ player: 1, faction: 'Argent' }, { player: 2, faction: 'Kiln' }]);
    r.ingest([{ type: 'objectCreated', tick: 0, id: 1, template: 'u.Hub', owner: 1 }, { type: 'objectCreated', tick: 900, id: 2, template: 'u.Tank', owner: 1 }, { type: 'unitProduced', tick: 900, id: 2, producer: 1 } as SimEvent]);
    const rec2 = r.result();
    expect(rec2.sides[0]!.templates['u.Hub']).toMatchObject({ created: 1, started: 1 });
    expect(rec2.sides[0]!.templates['u.Tank']!.started ?? 0).toBe(0);
    expect(Object.keys(rec2.sides[0]!.built)).toEqual(['u.Tank']); // the headquarters was never "built"
    const a = aggregate({ results: [fake(spec(), 1, { rec: rec2 })], roster: { Argent: ['u.Hub', 'u.Tank', 'u.Ghost'] } });
    expect(a.neverBuilt).toEqual([{ faction: 'Argent', templates: ['u.Ghost'] }]);
    const hub = a.templates.find((t) => t.template === 'u.Hub')!;
    expect(hub.gamesStarted).toBe(1);
    expect(hub.gamesBuilt).toBe(0);
    expect(hub.builtPerGame).toBe(0);
  });
  it('the ladder reports the stronger difficulty winning, and the report writes without error', () => {
    const rs = games({ aWins: 4, bWins: 0 }, (w) => fake(spec({ difficulties: ['normal', 'easy'] }), w));
    const a = of(rs);
    expect(a.ladder).toHaveLength(1);
    expect(a.ladder[0]?.rate.rate).toBe(1);
    expect(a.factions).toHaveLength(0);
    const md = markdownReport(a, parseOptions(['--sides', 'normal:easy']), rs, 'test');
    expect(md).toContain('## Flags');
    expect(md).toContain('AI difficulty ladder');
  });
});

describe('determinism', () => {
  it('the same options give an identical result, and a different sim seed does not', async () => {
    const s = spec({ factions: ['Fray', 'Kiln'], minutes: 3 });
    const a = await playMatch(s);
    const b = await playMatch(s);
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(a.stateHash).toBe(b.stateHash);
    expect(a.ticks).toBe(3 * 60 * 30);
    const c = await playMatch({ ...s, simSeed: 2 });
    expect(fingerprint(c)).not.toBe(fingerprint(a));
  }, 120_000);
});
