// The FI-8 instruments (docs/plans/2050-fi8-balance.md, steps A2 and A3): the AI's attack waves from the command log, the army and standing structures the recorder keeps, the timeout section of the report, and the compare of two runs.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LoggedCommand, SimEvent } from '@threat-command/sim';
import { describe, expect, it } from 'vitest';
import { compareResults, compareRate, comparisonMarkdown, MOVE_SE, releaseCheckResults, releaseCheckMarkdown, RELEASE_RATE_MIN, RELEASE_RATE_MAX, RELEASE_TIMEOUT_MULTIPLE } from '../cli/balance/compare';
import { WAVE_GAP_TICKS, wavesOf } from '../cli/balance/endgame';
import { commandFor, playMatch } from '../cli/balance/match';
import type { MatchResult, MatchSpec } from '../cli/balance/match';
import { MatchRecorder } from '../cli/balance/record';
import type { SideRecord } from '../cli/balance/record';
import { endgameSection, markdownReport } from '../cli/balance/report';
import { emptyUse } from '../cli/balance/useTrack';
import { parseOptions } from '../cli/balance/plan';
import { aggregate } from '../cli/balance/aggregate';

const spec = (over: Partial<MatchSpec> = {}): MatchSpec => ({ factions: ['Kiln', 'NullDirective'], difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed: 1, minutes: 30, noRushMinutes: 0, ...over });

const ai = (tick: number, command: Record<string, unknown>): LoggedCommand => ({ tick, source: 'ai', command: command as unknown as LoggedCommand['command'] });
const attack = (tick: number, player: number, objects: number[], type = 'attackMove'): LoggedCommand => ai(tick, { type, player, objects, to: { x: 0, y: 0 } });

describe('attack waves from the AI command log (A3)', () => {
  it('orders within the wave gap form one wave; a longer pause starts the next; the size counts distinct units', () => {
    const log = [
      attack(100, 1, [1, 2]),
      attack(100 + WAVE_GAP_TICKS, 1, [2, 3]), // still within the gap of the last order: same wave, unit 2 counted once
      attack(100 + 2 * WAVE_GAP_TICKS + 1, 1, [4]), // a pause longer than the gap: a new wave
      attack(5000, 1, [5, 6, 7, 8, 9, 10]),
    ];
    expect(wavesOf(log)[1]).toEqual([
      { tick: 100, size: 3, orders: 2 },
      { tick: 100 + 2 * WAVE_GAP_TICKS + 1, size: 1, orders: 1 },
      { tick: 5000, size: 6, orders: 1 },
    ]);
  });
  it('a hunt, an attack-path (followPath with attack) and an attack-area count; a plain path, a guard, a move and a special-case collide do not', () => {
    const log = [
      attack(10, 1, [1], 'hunt'),
      ai(20, { type: 'followPath', player: 1, objects: [2], path: 'P', asGroup: false, attack: true }),
      ai(30, { type: 'followPath', player: 1, objects: [3], path: 'P', asGroup: false }),
      ai(40, { type: 'guardArea', player: 1, objects: [4], area: 'A' }),
      ai(50, { type: 'move', player: 1, objects: [5], to: { x: 0, y: 0 } }),
      ai(60, { type: 'enterAndCollide', player: 1, objects: [6], target: 9, kind: 'ram' }),
      ai(70, { type: 'attackArea', player: 1, objects: [7], area: 'A' }),
    ];
    expect(wavesOf(log)[1]).toEqual([{ tick: 10, size: 3, orders: 3 }]);
  });
  it('only the AI\'s own orders count, and each side keeps its own waves', () => {
    const log: LoggedCommand[] = [
      { tick: 10, source: 'player', command: { type: 'attackMove', player: 1, objects: [1], to: { x: 0, y: 0 } } as LoggedCommand['command'] },
      attack(20, 1, [2, 3]),
      attack(25, 2, [9]),
    ];
    expect(wavesOf(log)).toEqual({ 1: [{ tick: 20, size: 2, orders: 1 }], 2: [{ tick: 25, size: 1, orders: 1 }] });
  });
});

describe('the recorder keeps the endgame signals (A3)', () => {
  const kinds: Record<string, string[]> = { 'x.Tank': ['vehicle', 'canAttack'], 'y.Hub': ['structure'], 'x.Shell': ['projectile'] };
  const cost: Record<string, number> = { 'x.Tank': 1000, 'y.Hub': 2000, 'x.Shell': 0 };
  const rec = (): MatchRecorder => new MatchRecorder({ kindsOf: (t) => kinds[t] ?? [], costOf: (t) => cost[t] ?? 0, relation: (a, b) => (a === b ? 'allies' : 'enemies') }, [{ player: 1, faction: 'X' }, { player: 2, faction: 'Y' }]);
  const created = (id: number, template: string, owner: number): SimEvent => ({ type: 'objectCreated', tick: 1, id, template, owner });
  const damaged = (tick: number, victim: number, source: number, amount: number): SimEvent => ({ type: 'damaged', tick, victim, source, amount, damageType: 'x' });

  it('damage to an enemy structure sets its last tick and total; damage to a unit does not', () => {
    const r = rec();
    r.ingest([created(1, 'x.Tank', 1), created(2, 'y.Hub', 2), created(3, 'x.Tank', 2)]);
    r.ingest([damaged(100, 3, 1, 50), damaged(200, 2, 1, 80), damaged(300, 1, 2, 999)]);
    const [s1, s2] = r.result().sides as [SideRecord, SideRecord];
    expect(s1.structureDamage).toBe(80);
    expect(s1.lastStructureHitTick).toBe(200);
    expect(s2.structureDamage).toBe(0);
    expect(s2.lastStructureHitTick).toBeNull();
  });
  it('each minute sample carries the army and the victory structures the probe read; the waves and the standing come in with the result', () => {
    const r = rec();
    const probe = (player: number, army: number, victoryStructures: number) => ({ player, centres: 1, harvesters: 1, stock: true, bank: 0, excess: 0, army, victoryStructures });
    r.sampleMinute(1, [probe(1, 1500, 3), probe(2, 0, 0)]);
    r.sampleMinute(2, [probe(1, 900, 2), probe(2, 400, 0)]);
    const waves = { 1: [{ tick: 500, size: 4, orders: 2 }] };
    const out = r.result(54000, {}, { waves, standing: [probe(1, 900, 2), probe(2, 400, 0)] });
    const [s1, s2] = out.sides as [SideRecord, SideRecord];
    expect(s1.minutes.map((m) => [m.minute, m.army, m.victoryStructures])).toEqual([[1, 1500, 3], [2, 900, 2]]);
    expect(s2.minutes.map((m) => m.army)).toEqual([0, 400]);
    expect(s1.waves).toEqual([{ tick: 500, size: 4, orders: 2 }]);
    expect(s2.waves).toEqual([]);
    expect(s1.standing).toEqual({ army: 900, victoryStructures: 2 });
    expect(s2.standing).toEqual({ army: 400, victoryStructures: 0 });
  });
});

describe('the timeout section of the report (A3)', () => {
  const timeoutGame = (seed: number, s1: Partial<SideRecord>, s2: Partial<SideRecord>): MatchResult => {
    const side = (player: number, faction: string, over: Partial<SideRecord>): SideRecord => ({
      player, faction, stats: { unitsBuilt: 0, unitsLost: 0, unitsKilled: 0, structuresBuilt: 0, structuresLost: 0, structuresKilled: 0, moneyEarned: 0 }, moneySpent: 0, income: {}, built: {}, firstAttackTick: null, upgrades: 0, upgradeList: {}, sciences: 0, rank: 1, powersFired: 0, powerList: {}, brownOuts: 0, brownOutEntries: 0, brownOutTicks: 0, brownOutTier3Ticks: 0, minutes: [],
      templates: {}, damageDealt: 0, valueKilled: 100, valueLost: 0, structureDamage: 0, lastStructureHitTick: null, waves: [], standing: null, use: emptyUse(), ...over,
    });
    const s = spec({ simSeed: seed, minutes: 30 });
    return {
      id: `timeout-${seed}`, spec: s, command: commandFor(s), map: { id: 'm', logicHash: 'h' }, outcome: { winner: 1, how: 'timeout' }, ended: false, ticks: 54000, seconds: 1800,
      recording: { sides: [side(1, 'Kiln', s1), side(2, 'NullDirective', s2)], matrix: {}, gameOverTick: null, winners: null, defeatedAt: {}, templates: {} }, stateHash: '0',
    };
  };

  it('a timed-out game shows the armies by minute, the wave sizes, the last structure hit and the standing structures', () => {
    const g = timeoutGame(1,
      { minutes: [{ minute: 10, supply: 0, income: {}, centres: 1, harvesters: 1, stock: true, bank: 0, excess: 0, army: 4000, victoryStructures: 9 }], waves: [{ tick: 300, size: 1, orders: 1 }, { tick: 9000, size: 4, orders: 2 }, { tick: 20000, size: 8, orders: 1 }], lastStructureHitTick: 1800 * 12, standing: { army: 5200, victoryStructures: 7 } },
      { minutes: [{ minute: 10, supply: 0, income: {}, centres: 1, harvesters: 1, stock: true, bank: 0, excess: 0, army: 3100, victoryStructures: 8 }], waves: [], lastStructureHitTick: null, standing: { army: 3100, victoryStructures: 8 } });
    const md = endgameSection([g]).join('\n');
    expect(md).toContain('## Endgame: games that reached the time limit');
    expect(md).toContain('### Kiln v NullDirective: 1 timed-out game');
    // Kiln: one wave of 1, one of 4 (3-5), one of 8 (6+)
    expect(md).toMatch(/\| Kiln \| 1 \| 4000 \| - \| - \| 3\.0 \| 1 \/ 0 \/ 1 \/ 1 \| 8 \| 0 of 1 \| minute 12\.0 \| 7 \| 5200 \|/);
    // NullDirective: no wave, never hit a structure, so the section says so
    expect(md).toMatch(/\| NullDirective \| 1 \| 3100 \| - \| - \| 0\.0 \| 0 \/ 0 \/ 0 \/ 0 \| 0 \| 1 of 1 \| never \| 8 \| 3100 \|/);
    // the per-game rows: the last structure hit at 21600 ticks is 12:00
    expect(md).toContain('| timeout-1 | start 1 Kiln | 4000 | - | - | 3 | 8 | 12:00 | 7 | 5200 | 100 | value lead |');
    expect(md).toContain('| timeout-1 | start 2 NullDirective | 3100 | - | - | 0 | 0 | never | 8 | 3100 | 100 | value deficit |');
  });
  it('a run with no time-limit game says so', () => {
    expect(endgameSection([])).toContain('No game reached the time limit.');
  });
  it('the report carries the section and the report writes', () => {
    const rs = [timeoutGame(2, {}, {})];
    const a = aggregate({ results: rs });
    const md = markdownReport(a, parseOptions(['--pairings', 'Kiln-NullDirective']), rs, 'test');
    expect(md).toContain('## Endgame: games that reached the time limit');
  });
});

describe('compare two runs (A2)', () => {
  const game = (id: string, winner: 1 | 2, factions: [string, string] = ['Kiln', 'Argent']): MatchResult => ({
    id, spec: spec({ factions: factions as MatchSpec['factions'] }), command: '', map: { id: 'm', logicHash: 'h' }, outcome: { winner, how: 'elimination' }, ended: true, ticks: 600, seconds: 20,
    recording: { sides: [], matrix: {}, gameOverTick: 600, winners: [winner], defeatedAt: {}, templates: {} }, stateHash: '0',
  });
  /** `k` Kiln wins out of `n` Kiln v Argent games (Kiln on start 1 in all, so the Kiln rate is the start-1 rate). */
  const kilnRun = (prefix: string, n: number, k: number): MatchResult[] => Array.from({ length: n }, (_, i) => game(`${prefix}${i}`, i < k ? 1 : 2));

  it('two copies of one run show no move, every row', () => {
    const run = kilnRun('x', 40, 22);
    const c = compareResults(run, run.map((r) => ({ ...r })));
    expect(c.shared).toBe(40);
    for (const row of [...c.factions, ...c.pairings]) {
      expect(row.diff).toBe(0);
      expect(row.verdict).toBe('no measurable effect');
    }
  });
  it('the standard error is the two rates\' standard errors in quadrature, and a change beyond 2 of them is a move', () => {
    // Kiln 60 of 100 against 80 of 100: change 20 points, SE sqrt(2 x 0.24/100) = 6.9 points, 2 SE = 13.9 points: moved up
    const a = kilnRun('a', 100, 60);
    const b = kilnRun('b', 100, 80);
    const row = compareResults(a, b).factions.find((r) => r.label === 'Kiln');
    // the standard error uses the Agresti-Coull centre (z = 1.96): p = (k + z²/2) / (n + z²)
    const z2 = 1.96 * 1.96;
    const ac = (k: number, n: number): number => (k + z2 / 2) / (n + z2);
    const se = (k: number, n: number): number => Math.sqrt((ac(k, n) * (1 - ac(k, n))) / n);
    expect(row?.diff).toBeCloseTo(0.2, 10);
    expect(row?.se).toBeCloseTo(Math.sqrt(se(60, 100) ** 2 + se(80, 100) ** 2), 10);
    expect(row?.verdict).toBe('moved up');
    expect(MOVE_SE).toBe(2);
  });
  it('the plan\'s case: Kiln at 21 of 36 (58%) against 124 of 288 (43%) is within noise: the change is 15 points against 2 SE of about 17', () => {
    const row = compareRate('Kiln', { wins: 21, n: 36, rate: 21 / 36, lo: 0.42, hi: 0.73 }, { wins: 124, n: 288, rate: 124 / 288, lo: 0.37, hi: 0.49 });
    expect(row.diff).toBeCloseTo(124 / 288 - 21 / 36, 10);
    expect(Math.abs(row.diff as number)).toBeLessThan(MOVE_SE * (row.se as number));
    expect(row.verdict).toBe('no measurable effect');
  });
  it('a rate of 0 or 1 on one game still has a standard error, so a single game cannot show a move', () => {
    const row = compareRate('Kiln', { wins: 0, n: 1, rate: 0, lo: 0, hi: 0.79 }, { wins: 1, n: 1, rate: 1, lo: 0.21, hi: 1 });
    expect(row.se).toBeGreaterThan(0.5);
    expect(row.verdict).toBe('no measurable effect');
  });
  it('a timeouts row per pairing and overall counts the games that never ended, in both runs', () => {
    const stuck = (id: string): MatchResult => ({ ...game(id, 1), ended: false, outcome: { winner: null, how: 'draw' } });
    const a = [...kilnRun('a', 10, 5), stuck('s1'), stuck('s2'), stuck('s3'), stuck('s4')]; // 4 of 14 unfinished
    const b = [...kilnRun('b', 10, 5), stuck('t1')]; // 1 of 11 unfinished
    const c = compareResults(a, b);
    expect(c.timeouts[0]).toEqual({ label: 'all games', a: { timeouts: 4, games: 14 }, b: { timeouts: 1, games: 11 } });
    expect(c.timeouts).toHaveLength(2);
    expect(c.timeouts[1]?.a).toEqual({ timeouts: 4, games: 14 });
    const md = comparisonMarkdown(c, 'run-a', 'run-b');
    expect(md).toContain('| all games | 4 of 14 (28.6%) | 1 of 11 (9.1%) |');
  });
  it('a pairing or a faction in only one run is listed as such, and a row with no decided games has no verdict', () => {
    const a = [...kilnRun('a', 4, 2), game('f', 1, ['Fray', 'Argent'])];
    const b = kilnRun('a', 4, 2); // the same four games as the first four of run A
    const c = compareResults(a, b);
    expect(c.shared).toBe(4);
    expect(c.onlyA).toEqual(['Argent:normal-Fray:normal']);
    expect(c.onlyB).toEqual([]);
    expect(c.factions.find((r) => r.label === 'Fray')?.verdict).toBe('n/a');
    const md = comparisonMarkdown(c, 'run-a', 'run-b');
    expect(md).toContain('Shared matches (same id, so the same game): 4');
    expect(md).toContain('Pairings only in run A: Argent:normal-Fray:normal');
  });
});

describe('release check: report movement, gate only 15/85 and the timeout doubling', () => {
  const result = (id: string, winner: 1 | 2 | null, ended = true): MatchResult => ({
    id, spec: spec({ factions: ['Argent', 'Kiln'] }), command: '', map: { id: 'm', logicHash: 'h' },
    outcome: { winner, how: ended ? (winner === null ? 'draw' : 'elimination') : winner === null ? 'draw' : 'timeout' },
    ended, ticks: 600, seconds: 20,
    recording: { sides: [], matrix: {}, gameOverTick: 600, winners: winner === null ? [] : [winner], defeatedAt: {}, templates: {} }, stateHash: '0',
  });
  /** `n` Argent v Kiln recipes, the same ids in both runs; the first `unfinished` reach the limit (the first `unfinishedDraws` of them without a winner); the ended games give Argent the first `wins`. */
  const run = (n: number, wins: number, unfinished = 0, unfinishedDraws = 0, prefix = 'r'): MatchResult[] =>
    Array.from({ length: n }, (_, i) => {
      if (i < unfinished) return result(`${prefix}${i}`, i < unfinishedDraws ? null : 1, false);
      return result(`${prefix}${i}`, i - unfinished < wins ? 1 : 2);
    });

  it('15% and 85% exactly pass, and a candidate below or above them blocks', () => {
    expect(RELEASE_RATE_MIN).toBe(0.15);
    expect(RELEASE_RATE_MAX).toBe(0.85);
    const base = run(200, 100);
    for (const [wins, gate] of [[30, 'pass'], [170, 'pass'], [29, 'blocked'], [171, 'blocked']] as const) {
      const c = releaseCheckResults(base, run(200, wins));
      expect(c.matchups[0]?.candidate?.rate).toBeCloseTo(wins / 200, 12);
      expect(c.matchups[0]?.gate).toBe(gate);
      expect(c.status).toBe(gate === 'pass' ? 'pass' : 'blocked');
      expect(c.exitCode).toBe(gate === 'pass' ? 0 : 1);
    }
  });

  it('exactly double the baseline unfinished games is allowed; one more blocks, and both draws at the limit and timeout wins count', () => {
    expect(RELEASE_TIMEOUT_MULTIPLE).toBe(2);
    // baseline 5 unfinished; the candidate's 10 = 6 draws at the limit + 4 games scored on value, all `ended: false`.
    const base = run(20, 8, 5, 2);
    const exact = releaseCheckResults(base, run(20, 4, 10, 6));
    expect(exact.timeoutGate.base).toEqual({ timeouts: 5, games: 20 });
    expect(exact.timeoutGate.candidate).toEqual({ timeouts: 10, games: 20 });
    expect(exact.timeoutGate.limit).toBe(10);
    expect(exact.timeoutGate.gate).toBe('pass');
    expect(exact.timeouts[0]).toEqual({ label: 'all games', a: { timeouts: 5, games: 20 }, b: { timeouts: 10, games: 20 } });
    expect(exact.status).toBe('pass');
    // the per-pairing row still carries both runs' unfinished counts
    expect(exact.timeouts[1]).toEqual({ label: 'Argent v Kiln normal', a: { timeouts: 5, games: 20 }, b: { timeouts: 10, games: 20 } });
    const over = releaseCheckResults(base, run(20, 4, 11, 6));
    expect(over.timeoutGate.candidate.timeouts).toBe(11);
    expect(over.timeoutGate.limit).toBe(10);
    expect(over.timeoutGate.gate).toBe('blocked');
    expect(over.status).toBe('blocked');
    expect(over.exitCode).toBe(1);
    expect(releaseCheckMarkdown(over, 'a', 'b')).toContain('above the limit of 10');
  });

  it('movement and the 40-60% band are reported but never gate', () => {
    const base = run(100, 50);
    const down = releaseCheckResults(base, run(100, 30));
    expect(down.matchups[0]?.movement).toBeCloseTo(-0.2, 12);
    expect(down.matchups[0]?.withinBand).toBe(false);
    expect(down.matchups[0]?.gate).toBe('pass');
    expect(down.status).toBe('pass');
    const up = releaseCheckResults(base, run(100, 80));
    expect(up.matchups[0]?.movement).toBeCloseTo(0.3, 12);
    expect(up.matchups[0]?.withinBand).toBe(false);
    expect(up.status).toBe('pass');
    // the ordinary compare still calls this a move: only the release exit stops gating on it
    expect(compareResults(base, run(100, 80)).pairings[0]?.verdict).toBe('moved up');
    const md = releaseCheckMarkdown(up, 'a', 'b');
    expect(md).toContain('| within 40-60% |');
    expect(md).toContain('never part of the exit code');
  });

  it('a run with no matched recipes, or a matchup with no decided candidate games, is no evidence rather than a pass', () => {
    const disjoint = releaseCheckResults(run(5, 2), run(5, 3, 0, 0, 'other'));
    expect(disjoint.matchedRecipes).toBe(0);
    expect(disjoint.status).toBe('no evidence');
    expect(disjoint.exitCode).toBe(2);
    expect(disjoint.timeoutGate.gate).toBe('no evidence');
    expect(releaseCheckMarkdown(disjoint, 'a', 'b')).toContain('NO EVIDENCE');
    // the same ids, but every candidate game is a draw: there is no win rate to check
    const allDraws = Array.from({ length: 5 }, (_, i) => result(`r${i}`, null));
    const drawn = releaseCheckResults(run(5, 2), allDraws);
    expect(drawn.matchups[0]?.candidate?.n).toBe(0);
    expect(drawn.matchups[0]?.gate).toBe('no evidence');
    expect(drawn.status).toBe('no evidence');
    expect(drawn.exitCode).toBe(2);
  });

  it('an unmatched recipe makes the run incomplete, not a release pass', () => {
    const base = run(20, 10);
    const candidate = [...run(20, 10), result('extra-1', 1), result('extra-2', 2)];
    const c = releaseCheckResults(base, candidate);
    expect(c.matchedRecipes).toBe(20);
    expect(c.onlyBase).toBe(0);
    expect(c.onlyCandidate).toBe(2);
    expect(c.status).toBe('incomplete');
    expect(c.exitCode).toBe(2);
    expect(releaseCheckMarkdown(c, 'a', 'b')).toContain('INCOMPLETE');
  });

  it('duplicate recipe ids are counted once, so neither rates nor timeouts inflate', () => {
    const uniqueBase = run(10, 5, 1, 0);
    const base = [...uniqueBase, ...uniqueBase.slice(0, 3)];
    const uniqueCand = run(10, 5, 2, 1);
    const candidate = [...uniqueCand, ...uniqueCand.slice(0, 3)];
    const c = releaseCheckResults(base, candidate);
    expect(c.duplicates).toEqual({ base: 3, candidate: 3 });
    expect(c.baseRecipes).toBe(10);
    expect(c.candidateRecipes).toBe(10);
    expect(c.matchedRecipes).toBe(10);
    expect(c.timeoutGate.base.timeouts).toBe(1);
    expect(c.timeoutGate.candidate.timeouts).toBe(2);
    expect(c.timeoutGate.gate).toBe('pass');
    // two unfinished: one draw at the limit (out of the rate) and one scored on value (in it)
    expect(c.matchups[0]?.candidate?.n).toBe(9);
  });

  it('distinguishes unreadable match records from a failed balance floor at the CLI', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tc-release-check-'));
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const valid = join(dir, 'valid.json');
    const invalid = join(dir, 'invalid.json');
    try {
      const rows = run(4, 2);
      writeFileSync(valid, JSON.stringify(rows));
      for (const broken of [{ ...rows[0], recording: {} }, { ...rows[0], spec: null }]) {
        writeFileSync(invalid, JSON.stringify([broken, ...rows.slice(1)]));
        const check = spawnSync(process.execPath, ['--import', 'tsx', 'packages/mapkit/cli/balance.ts', 'compare', valid, invalid, '--release-check'], { cwd: root, encoding: 'utf8', timeout: 15_000 });
        expect(check.error).toBeUndefined();
        expect(check.status, check.stderr).toBe(2);
        expect(check.stderr).toContain('run B:');
        expect(check.stderr).toContain('entry 0 is not a balance match result');
        expect(check.stdout).not.toContain('BLOCKED');
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('the report keeps the ordinary per-pairing timeout table and names the gate lines', () => {
    const c = releaseCheckResults(run(20, 8, 5, 2), run(20, 4, 10, 6));
    const md = releaseCheckMarkdown(c, 'a', 'b');
    expect(md).toContain('## Per matchup (candidate 15/85 gate; movement and 40-60% report-only)');
    expect(md).toContain('## Unfinished games (reached the time limit without a winner)');
    expect(md).toContain('| all games | 5 of 20 (25.0%) | 10 of 20 (50.0%) |');
    expect(md).toContain('| Argent v Kiln normal | 5 of 20 (25.0%) | 10 of 20 (50.0%) |');
    expect(md).toContain('15.0%-85.0% inclusive');
    expect(md).toContain('may equal twice the baseline');
    expect(md).toContain('PASS:');
  });
});

describe('a real match carries the endgame signals (A3)', () => {
  it('samples the army and the victory structures each minute, and gives every side its standing at the end', async () => {
    const r = await playMatch(spec({ factions: ['Kiln', 'NullDirective'], minutes: 3 }));
    const [s1, s2] = r.recording.sides as [SideRecord, SideRecord];
    expect(s1.minutes.map((m) => m.minute)).toEqual([1, 2, 3]);
    expect(s1.minutes.some((m) => m.army > 0)).toBe(true);
    expect(s1.minutes.every((m) => m.victoryStructures > 0)).toBe(true);
    expect(s1.standing?.victoryStructures).toBeGreaterThan(0);
    expect(s2.standing?.victoryStructures).toBeGreaterThan(0);
    expect(Array.isArray(s1.waves)).toBe(true);
  }, 120_000);
});
