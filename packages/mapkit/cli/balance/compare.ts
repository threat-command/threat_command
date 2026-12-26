// `npm run balance -- compare <run> <run> [--out file]` (FI-8 step A2): two runs of the AI-against-AI table, per faction and per pairing: both win rates with their 95% intervals, the difference (second run minus first), its standard error and a verdict.
// A run is a folder written by `npm run balance` (its matches.json), or a matches.json path. Pure comparison in `compareResults`; the file reading is in `compareMain`.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { aggregate, fmtRate } from './aggregate';
import type { Aggregate, Rate } from './aggregate';
import type { MatchResult } from './match';

/** A change is a move when the difference exceeds this many standard errors of the difference (docs/plans/2050-fi8-balance.md §3.1). */
export const MOVE_SE = 2;

export interface CompareRow {
  label: string;
  a: Rate | null;
  b: Rate | null;
  /** Second run's rate minus the first's, in rate points (0.05 = five points); null when either run has no decided games. */
  diff: number | null;
  /** Standard error of the difference: the two rates' standard errors added in quadrature (see `seOf`). */
  se: number | null;
  verdict: 'moved up' | 'moved down' | 'no measurable effect' | 'n/a';
}

/** Unfinished games (reached the time limit without a winner by the victory rule) of one pairing, or of the whole run, in both runs. */
export interface TimeoutRow { label: string; a: { timeouts: number; games: number } | null; b: { timeouts: number; games: number } | null }

export interface Comparison {
  matchesA: number;
  matchesB: number;
  /** Games in both runs (the same match id). They are the same games twice, not two samples. */
  shared: number;
  factions: CompareRow[];
  pairings: CompareRow[];
  /** The overall row first, then one row per pairing. */
  timeouts: TimeoutRow[];
  onlyA: string[];
  onlyB: string[];
}

/** Standard error of a rate: sqrt(p(1-p)/n) with the Agresti-Coull centre p = (k + z²/2) / (n + z²), so a rate of 0 or 1 on a few games still has an error (the plain p would give zero). */
const seOf = (r: Rate | undefined): number | null => {
  if (r === undefined || r.rate === null || r.n === 0) return null;
  const z2 = 1.96 * 1.96;
  const p = (r.wins + z2 / 2) / (r.n + z2);
  return Math.sqrt((p * (1 - p)) / r.n);
};

/** One rate compared across the two runs. */
export function compareRate(label: string, a: Rate | undefined, b: Rate | undefined): CompareRow {
  const sa = seOf(a);
  const sb = seOf(b);
  if (a === undefined || b === undefined || sa === null || sb === null || a.rate === null || b.rate === null) return { label, a: a ?? null, b: b ?? null, diff: null, se: null, verdict: 'n/a' };
  const diff = b.rate - a.rate;
  const se = Math.sqrt(sa * sa + sb * sb);
  const verdict = Math.abs(diff) > MOVE_SE * se ? (diff > 0 ? 'moved up' : 'moved down') : 'no measurable effect';
  return { label, a, b, diff, se, verdict };
}

/** Both runs' aggregates, lined up by faction and by pairing key. */
export function compareAggregates(a: Aggregate, b: Aggregate, shared: number): Comparison {
  const fa = new Map(a.factions.map((f) => [f.faction, f.rate] as const));
  const fb = new Map(b.factions.map((f) => [f.faction, f.rate] as const));
  const factions = [...new Set([...fa.keys(), ...fb.keys()])].sort().map((f) => compareRate(f, fa.get(f), fb.get(f)));
  const pa = new Map(a.pairings.map((p) => [p.key, p] as const));
  const pb = new Map(b.pairings.map((p) => [p.key, p] as const));
  const pairings = [...new Set([...pa.keys(), ...pb.keys()])].sort().map((k) => compareRate((pa.get(k) ?? pb.get(k))!.label, pa.get(k)?.aRate, pb.get(k)?.aRate));
  const cell = (p: { timeouts: number; games: number } | undefined): { timeouts: number; games: number } | null => (p === undefined ? null : { timeouts: p.timeouts, games: p.games });
  const timeouts: TimeoutRow[] = [
    { label: 'all games', a: { timeouts: a.timeouts, games: a.matches }, b: { timeouts: b.timeouts, games: b.matches } },
    ...[...new Set([...pa.keys(), ...pb.keys()])].sort().map((k) => ({ label: (pa.get(k) ?? pb.get(k))!.label, a: cell(pa.get(k)), b: cell(pb.get(k)) })),
  ];
  return {
    matchesA: a.matches, matchesB: b.matches, shared, factions, pairings, timeouts,
    onlyA: [...pa.keys()].filter((k) => !pb.has(k)), onlyB: [...pb.keys()].filter((k) => !pa.has(k)),
  };
}

/** Compares two lists of match results (each a run's matches.json). */
export function compareResults(ra: readonly MatchResult[], rb: readonly MatchResult[]): Comparison {
  const ids = new Set(ra.map((r) => r.id));
  const shared = rb.filter((r) => ids.has(r.id)).length;
  return compareAggregates(aggregate({ results: ra }), aggregate({ results: rb }), shared);
}

const pts = (x: number | null): string => (x === null ? 'n/a' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`);
const rateCell = (r: Rate | null): string => (r === null ? 'n/a' : fmtRate(r));

function table(title: string, rows: readonly CompareRow[]): string[] {
  return [`## ${title}`, '', '| | run A (95% Wilson) | run B (95% Wilson) | change (B minus A, points) | standard error of change (points) | change beyond 2 SE | verdict |', '|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.label} | ${rateCell(r.a)} | ${rateCell(r.b)} | ${pts(r.diff)} | ${r.se === null ? 'n/a' : (r.se * 100).toFixed(1)} | ${r.diff === null || r.se === null || r.se === 0 ? 'n/a' : `${(Math.abs(r.diff) / r.se).toFixed(1)} SE`} | ${r.verdict} |`), ''];
}

const timeoutCell = (c: { timeouts: number; games: number } | null): string => (c === null ? 'n/a' : `${c.timeouts} of ${c.games} (${c.games === 0 ? 'n/a' : `${((c.timeouts / c.games) * 100).toFixed(1)}%`})`);

function timeoutTable(rows: readonly TimeoutRow[]): string[] {
  return ['## Unfinished games (reached the time limit without a winner)', '', '| | run A | run B |', '|---|---|---|', ...rows.map((r) => `| ${r.label} | ${timeoutCell(r.a)} | ${timeoutCell(r.b)} |`), ''];
}

export function comparisonMarkdown(c: Comparison, nameA: string, nameB: string): string {
  const L: string[] = [`# Balance compare: ${nameA} against ${nameB}`, '',
    `Run A: ${c.matchesA} matches. Run B: ${c.matchesB} matches. Shared matches (same id, so the same game): ${c.shared}.`, ''];
  if (c.shared > 0) L.push(`The shared games are counted once in each run, so the two samples are not independent. The standard errors treat them as independent, which overstates the error of the change; a "no measurable effect" verdict is therefore the safer call, and a "moved" verdict needs more than the stated margin.`, '');
  L.push(`A verdict is "moved" when the change exceeds ${MOVE_SE} standard errors of the change (docs/plans/2050-fi8-balance.md §3.1); otherwise "no measurable effect". Rates are over decided games (draws out). Pairing rates are the first-listed faction's.`, '');
  L.push(...table('Per faction (cross pairings, equal difficulty)', c.factions));
  L.push(...table('Per pairing', c.pairings));
  L.push(...timeoutTable(c.timeouts));
  if (c.onlyA.length > 0) L.push(`Pairings only in run A: ${c.onlyA.join(', ')}`, '');
  if (c.onlyB.length > 0) L.push(`Pairings only in run B: ${c.onlyB.join(', ')}`, '');
  return L.join('\n');
}

const runFile = (p: string): string => (p.endsWith('.json') ? p : join(p, 'matches.json'));
const optionsOf = (p: string): Record<string, unknown> | null => {
  try { return JSON.parse(readFileSync(join(p, 'options.json'), 'utf8')) as Record<string, unknown>; } catch { return null; }
};

// ---- release check (a policy on top of the same comparison, not a change to the ordinary report)

/** The release check's rate lines: a candidate matchup below the first or above the second fails; 15% and 85% exactly are inside. */
export const RELEASE_RATE_MIN = 0.15;
export const RELEASE_RATE_MAX = 0.85;
/** The report-only band: a matchup inside it is worth a note, but neither side of it changes the exit code. */
export const RELEASE_BAND_MIN = 0.4;
export const RELEASE_BAND_MAX = 0.6;
/** The whole-run unfinished games may reach twice the baseline's, no more (exactly double is allowed). */
export const RELEASE_TIMEOUT_MULTIPLE = 2;

export type ReleaseGate = 'pass' | 'blocked' | 'no evidence';

export interface ReleaseMatchup {
  label: string;
  base: Rate | null;
  candidate: Rate | null;
  /** Candidate minus base, in rate points. Report-only. */
  movement: number | null;
  /** Report-only: the candidate rate is inside 40-60%, inclusive. Null when there is no candidate rate. */
  withinBand: boolean | null;
  gate: ReleaseGate;
  /** Why the gate says what it says; null for a pass with evidence. */
  reason: string | null;
}

export interface ReleaseTimeoutGate {
  base: { timeouts: number; games: number };
  candidate: { timeouts: number; games: number };
  /** Twice the baseline's unfinished games: the candidate may equal it, not exceed it. */
  limit: number;
  gate: ReleaseGate;
  reason: string | null;
}

export interface ReleaseCheck {
  /** Unique recipes (match ids) in each run, matched by id, and the counts on each side of the match. */
  baseRecipes: number;
  candidateRecipes: number;
  matchedRecipes: number;
  onlyBase: number;
  onlyCandidate: number;
  /** Repeated recipe ids, counted once. */
  duplicates: { base: number; candidate: number };
  matchups: ReleaseMatchup[];
  /** Unfinished games per pairing over the matched recipes (all games first), unchanged from the ordinary comparison. */
  timeouts: TimeoutRow[];
  timeoutGate: ReleaseTimeoutGate;
  /** Pairings named only by recipes that did not match: reported, never certified. */
  onlyBasePairings: string[];
  onlyCandidatePairings: string[];
  status: 'pass' | 'blocked' | 'no evidence' | 'incomplete';
  /** 0 pass, 1 a gate blocked, 2 no release pass can be claimed (no evidence or an incomplete recipe match). */
  exitCode: 0 | 1 | 2;
}

const pctOf = (x: number): string => `${(x * 100).toFixed(1)}%`;
const decided = (r: Rate | null): boolean => r !== null && r.rate !== null && r.n > 0;
const uniqueById = (rs: readonly MatchResult[]): { unique: MatchResult[]; duplicates: number } => {
  const seen = new Set<string>();
  const unique: MatchResult[] = [];
  let duplicates = 0;
  for (const r of rs) {
    if (seen.has(r.id)) { duplicates++; continue; }
    seen.add(r.id);
    unique.push(r);
  }
  return { unique, duplicates };
};
/** The pairing labels of a set of recipes, in the aggregate's own order and naming. */
const pairingLabelsOf = (rs: readonly MatchResult[]): string[] => (rs.length === 0 ? [] : aggregate({ results: rs }).pairings.map((p) => p.label));

/**
 * The release check: the same comparison over matched unique recipes only, gated by two rules (solar.io, 2026-12-14): a candidate matchup below 15% or above 85%, and candidate whole-run unfinished games above twice the baseline's.
 * Movement (the ordinary comparison's change) and the 40-60% band are reported, never gated. A matchup with no candidate decided games, a run with no matched recipes, or unmatched recipes are not a pass.
 */
export function releaseCheckResults(ra: readonly MatchResult[], rb: readonly MatchResult[]): ReleaseCheck {
  const ua = uniqueById(ra);
  const ub = uniqueById(rb);
  const idsA = new Set(ua.unique.map((r) => r.id));
  const idsB = new Set(ub.unique.map((r) => r.id));
  const matchedA = ua.unique.filter((r) => idsB.has(r.id));
  const matchedB = ub.unique.filter((r) => idsA.has(r.id));
  const comparison = compareResults(matchedA, matchedB);
  const matchups: ReleaseMatchup[] = comparison.pairings.map((row) => {
    const rate = row.b?.rate ?? null;
    const withinBand = rate === null ? null : rate >= RELEASE_BAND_MIN && rate <= RELEASE_BAND_MAX;
    let gate: ReleaseGate = 'pass';
    let reason: string | null = null;
    if (!decided(row.b)) { gate = 'no evidence'; reason = `the candidate has no decided games for this matchup (n=${row.b?.n ?? 0})`; }
    else if (rate !== null && rate < RELEASE_RATE_MIN) { gate = 'blocked'; reason = `the candidate rate ${pctOf(rate)} is under 15%`; }
    else if (rate !== null && rate > RELEASE_RATE_MAX) { gate = 'blocked'; reason = `the candidate rate ${pctOf(rate)} is over 85%`; }
    return { label: row.label, base: row.a, candidate: row.b, movement: row.diff, withinBand, gate, reason };
  });
  const overall = comparison.timeouts[0]!;
  const baseTimeouts = overall.a ?? { timeouts: 0, games: 0 };
  const candidateTimeouts = overall.b ?? { timeouts: 0, games: 0 };
  const limit = baseTimeouts.timeouts * RELEASE_TIMEOUT_MULTIPLE;
  const timeoutGate: ReleaseTimeoutGate = comparison.matchesA === 0 || comparison.matchesB === 0
    ? { base: baseTimeouts, candidate: candidateTimeouts, limit, gate: 'no evidence', reason: 'the runs have no matched recipes, so there is no baseline to double' }
    : candidateTimeouts.timeouts > limit
      ? { base: baseTimeouts, candidate: candidateTimeouts, limit, gate: 'blocked', reason: `${candidateTimeouts.timeouts} of ${candidateTimeouts.games} candidate games unfinished, above the limit of ${limit} (twice the baseline's ${baseTimeouts.timeouts})` }
      : { base: baseTimeouts, candidate: candidateTimeouts, limit, gate: 'pass', reason: null };
  const onlyA = ua.unique.filter((r) => !idsB.has(r.id));
  const onlyB = ub.unique.filter((r) => !idsA.has(r.id));
  const matchedLabels = new Set(comparison.pairings.map((p) => p.label));
  const unmatchedLabels = (rs: readonly MatchResult[]): string[] => [...new Set(pairingLabelsOf(rs).filter((l) => !matchedLabels.has(l)))].sort();
  const blocked = matchups.some((m) => m.gate === 'blocked') || timeoutGate.gate === 'blocked';
  const noEvidence = comparison.shared === 0 || matchups.length === 0 || matchups.some((m) => m.gate === 'no evidence') || timeoutGate.gate === 'no evidence';
  const incomplete = onlyA.length > 0 || onlyB.length > 0;
  const status: ReleaseCheck['status'] = blocked ? 'blocked' : noEvidence ? 'no evidence' : incomplete ? 'incomplete' : 'pass';
  return {
    baseRecipes: ua.unique.length, candidateRecipes: ub.unique.length, matchedRecipes: comparison.shared,
    onlyBase: onlyA.length, onlyCandidate: onlyB.length, duplicates: { base: ua.duplicates, candidate: ub.duplicates },
    matchups, timeouts: comparison.timeouts, timeoutGate,
    onlyBasePairings: unmatchedLabels(onlyA), onlyCandidatePairings: unmatchedLabels(onlyB),
    status, exitCode: status === 'blocked' ? 1 : status === 'pass' ? 0 : 2,
  };
}

const bandCell = (b: boolean | null): string => (b === null ? 'n/a' : b ? 'yes' : 'no');

export function releaseCheckMarkdown(c: ReleaseCheck, nameA: string, nameB: string): string {
  const L: string[] = [`# Balance release check: ${nameA} against ${nameB}`, '',
    `Matched unique recipes: ${c.matchedRecipes}. Run A: ${c.baseRecipes} recipes; run B: ${c.candidateRecipes}. Only in A: ${c.onlyBase}; only in B: ${c.onlyCandidate}.`];
  if (c.duplicates.base > 0 || c.duplicates.candidate > 0) L.push(`Repeated recipe ids counted once: ${c.duplicates.base} in A, ${c.duplicates.candidate} in B.`);
  L.push('');
  const result = c.status === 'pass'
    ? `PASS: every matched matchup's candidate rate is within ${pctOf(RELEASE_RATE_MIN)}-${pctOf(RELEASE_RATE_MAX)}, and the candidate did not more than double the whole-run unfinished games.`
    : c.status === 'blocked'
      ? `BLOCKED: the candidate fails a release rule; the reasons are listed below.`
      : c.status === 'no evidence'
        ? `NO EVIDENCE: the runs do not have a decided candidate result for every matched matchup, so this is not a balance pass.`
        : `INCOMPLETE: the matched recipes pass, but the runs do not cover the same recipe set (${c.onlyBase} only in A, ${c.onlyCandidate} only in B), so this is not a release pass.`;
  L.push(...[`## Release rules`, '',
    `- **Matchup (gate):** the candidate's win rate is inside ${pctOf(RELEASE_RATE_MIN)}-${pctOf(RELEASE_RATE_MAX)} inclusive; ${pctOf(RELEASE_RATE_MIN)} and ${pctOf(RELEASE_RATE_MAX)} exactly are allowed.`,
    `- **Unfinished games (gate):** over all matched recipes, the candidate's games that did not end by the victory rule (\`!ended\`, including draws and games scored on value at the limit) may equal twice the baseline's count, not exceed it.`,
    `- **Movement and the 40-60% band (report only):** shown per matchup, never part of the exit code.`,
    '', `## Result`, '', result, '', `Exit code: ${c.exitCode} (0 pass, 1 blocked, 2 no evidence or incomplete).`, '']);
  if (c.matchups.some((m) => m.gate !== 'pass') || c.timeoutGate.gate !== 'pass') {
    L.push('Reasons:', '');
    for (const m of c.matchups) if (m.reason !== null) L.push(`- ${m.label}: ${m.reason}`);
    if (c.timeoutGate.reason !== null) L.push(`- all games: ${c.timeoutGate.reason}`);
    L.push('');
  }
  L.push(...tableRows('Per matchup (candidate 15/85 gate; movement and 40-60% report-only)', c.matchups));
  L.push(`Unfinished games over the matched recipes: ${c.timeoutGate.candidate.timeouts} of ${c.timeoutGate.candidate.games} in the candidate, limit ${c.timeoutGate.limit} (twice the baseline's ${c.timeoutGate.base.timeouts}); ${c.timeoutGate.gate}.`, '');
  L.push(...timeoutTable(c.timeouts));
  if (c.onlyBasePairings.length > 0) L.push(`Pairings only in A's unmatched recipes: ${c.onlyBasePairings.join(', ')}`, '');
  if (c.onlyCandidatePairings.length > 0) L.push(`Pairings only in B's unmatched recipes: ${c.onlyCandidatePairings.join(', ')}`, '');
  return L.join('\n');
}

function tableRows(title: string, rows: readonly ReleaseMatchup[]): string[] {
  return [`## ${title}`, '', '| matchup | run A (95% Wilson) | run B (95% Wilson) | movement (B minus A, points) | within 40-60% | gate |', '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.label} | ${rateCell(r.base)} | ${rateCell(r.candidate)} | ${pts(r.movement)} | ${bandCell(r.withinBand)} | ${r.gate} |`), ''];
}

const isMatchResult = (r: unknown): r is MatchResult => {
  const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const pair = (v: unknown): boolean => Array.isArray(v) && v.length === 2 && v.every((s) => typeof s === 'string');
  return record(r) && typeof r.id === 'string' && r.id !== '' && record(r.spec) && pair(r.spec.factions) && pair(r.spec.difficulties)
    && record(r.outcome) && (r.outcome.winner === null || r.outcome.winner === 1 || r.outcome.winner === 2) && typeof r.ended === 'boolean'
    && record(r.recording) && Array.isArray(r.recording.sides) && record(r.recording.matrix) && record(r.recording.templates);
};

/** Reads a run's matches.json for the release check, refusing a file that is not balance output (ordinary compare keeps its old reading). */
function readReleaseResults(p: string, label: string): MatchResult[] {
  const file = runFile(p);
  let parsed: unknown;
  try { parsed = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`${label}: cannot read ${file}: ${(e as Error).message}`); process.exit(2); }
  if (!Array.isArray(parsed)) { console.error(`${label}: ${file} is not a matches.json array`); process.exit(2); }
  const bad = parsed.findIndex((r) => !isMatchResult(r));
  if (bad >= 0) { console.error(`${label}: ${file} entry ${bad} is not a balance match result (id, spec.factions, spec.difficulties, outcome.winner, ended and recording are required)`); process.exit(2); }
  return parsed as MatchResult[];
}

/** The `compare` command. Usage: `compare <run> <run> [--release-check] [--out file]`. */
export function compareMain(argv: readonly string[]): void {
  const paths: string[] = [];
  let out: string | undefined;
  let releaseCheck = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') { out = argv[++i]; continue; }
    if (argv[i] === '--release-check') { releaseCheck = true; continue; }
    paths.push(argv[i] as string);
  }
  if (paths.length !== 2) { console.error(`usage: npm run balance -- compare <run folder or matches.json> <run folder or matches.json>${releaseCheck ? ' --release-check' : ''} [--out file]`); process.exit(2); }
  const [pa, pb] = paths as [string, string];
  const oa = optionsOf(pa);
  const ob = optionsOf(pb);
  if (oa !== null && ob !== null) {
    const strip = (o: Record<string, unknown>): Record<string, unknown> => { const { out: _o, jobs: _j, ...rest } = o; return rest; };
    if (JSON.stringify(strip(oa)) !== JSON.stringify(strip(ob))) console.warn('warning: the two runs were made with different options (compare them only when that difference is the change under test)');
  }
  if (!releaseCheck) {
    const ra = JSON.parse(readFileSync(runFile(pa), 'utf8')) as MatchResult[];
    const rb = JSON.parse(readFileSync(runFile(pb), 'utf8')) as MatchResult[];
    const md = comparisonMarkdown(compareResults(ra, rb), pa, pb);
    console.log(md);
    if (out !== undefined) { writeFileSync(out, `${md}\n`); console.log(`\nwritten to ${out}`); }
    return;
  }
  const ra = readReleaseResults(pa, 'run A');
  const rb = readReleaseResults(pb, 'run B');
  let check: ReleaseCheck;
  try { check = releaseCheckResults(ra, rb); }
  catch (e) { console.error(`cannot compare balance match results: ${(e as Error).message}`); process.exit(2); }
  const md = releaseCheckMarkdown(check, pa, pb);
  console.log(md);
  if (out !== undefined) { writeFileSync(out, `${md}\n`); console.log(`\nwritten to ${out}`); }
  process.exitCode = check.exitCode;
}
