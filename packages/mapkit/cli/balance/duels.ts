// `npm run balance -- duels` (docs/tools/balance.md "Unit duels"): options, the duel plan, the aggregate (a score per unit, the matrix, the flags) and the report. Pure apart from the roster read;
// the duel itself is duel.ts and the child-process runner is duelRun.ts.
import { duelRoster } from './duel';
import type { ArenaLimit, DuelResult, DuelSpec, DuelUnit } from './duel';
import { U2050_FACTION_NAMES } from '../u2050Host';
import type { U2050FactionName } from '../u2050Host';

export interface DuelOptions {
  factions: U2050FactionName[];
  /** Template ids (or bare names, `Sabre`) to restrict the roster to; empty for every combat unit of the chosen factions. */
  units: string[];
  budget: number;
  seeds: number;
  seconds: number;
  jobs: number;
  out: string | null;
  /** Also duel units of the same faction (a unit never meets itself). */
  sameFaction: boolean;
  check: boolean;
  /** The stock duel: groups of `floor(budget / cost)`, money only, every unit in the faction cells. Off (the default): the corrected duel (equal-value groups, upkeep priced in, judged units only in the cells). */
  stock: boolean;
  /** Upgrade ids (or bare names, `TungstenRounds`) both sides hold from the start. The stock duel has none (docs/tools/balance.md). */
  upgrades: string[];
  /** Group size per unit id (or bare name) in place of the equal-cost size: `--sizes Dart=3,Sabre=1`. */
  sizes: Record<string, number>;
}

export function parseDuelOptions(argv: readonly string[]): DuelOptions {
  const o: DuelOptions = { factions: [...U2050_FACTION_NAMES], units: [], budget: 3000, seeds: 1, seconds: 180, jobs: 1, out: null, sameFaction: false, check: true, stock: false, upgrades: [], sizes: {} };
  const num = (flag: string, v: string | undefined, min: number): number => {
    const n = Number(v);
    if (v === undefined || !Number.isFinite(n) || n < min) throw new Error(`${flag} needs a number >= ${min}`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    const v = argv[i + 1];
    switch (a) {
      case '--factions': {
        const names = (v ?? '').split(',').filter((s) => s !== '');
        const bad = names.filter((n) => !(U2050_FACTION_NAMES as string[]).includes(n));
        if (names.length === 0 || bad.length > 0) throw new Error(`--factions takes ${U2050_FACTION_NAMES.join(', ')} (got ${bad.join(', ') || 'nothing'})`);
        o.factions = names as U2050FactionName[];
        i++;
        break;
      }
      case '--units': o.units = (v ?? '').split(',').filter((s) => s !== '').map((s) => (s.startsWith('u2050.') ? s : `u2050.${s}`)); if (o.units.length === 0) throw new Error('--units needs a list'); i++; break;
      case '--budget': o.budget = num(a, v, 1); i++; break;
      case '--seeds': o.seeds = Math.floor(num(a, v, 1)); i++; break;
      case '--seconds': o.seconds = num(a, v, 5); i++; break;
      case '--jobs': o.jobs = Math.floor(num(a, v, 1)); i++; break;
      case '--out': if (v === undefined) throw new Error('--out needs a directory'); o.out = v; i++; break;
      case '--same-faction': o.sameFaction = true; break;
      case '--upgrades': o.upgrades = (v ?? '').split(',').filter((s) => s !== '').map((s) => (s.startsWith('u2050.') ? s : `u2050.Upgrade_${s}`)); if (o.upgrades.length === 0) throw new Error('--upgrades needs a list'); i++; break;
      case '--sizes': {
        const pairs = (v ?? '').split(',').filter((s) => s !== '').map((s) => s.split('='));
        if (pairs.length === 0 || pairs.some((p) => p.length !== 2 || !Number.isInteger(Number(p[1])) || Number(p[1]) < 1)) throw new Error('--sizes takes Unit=N pairs, N a whole number >= 1 (Dart=3,Sabre=1)');
        o.sizes = Object.fromEntries(pairs.map(([k, n]) => [(k as string).startsWith('u2050.') ? k as string : `u2050.${k}`, Number(n)]));
        i++;
        break;
      }
      case '--no-check': o.check = false; break;
      case '--stock': o.stock = true; break;
      default: throw new Error(`unknown option ${a}`);
    }
  }
  return o;
}

/** The roster the options select. An unknown unit name is an error, not a silent skip. */
export function selectRoster(o: Pick<DuelOptions, 'factions' | 'units'>, roster: readonly DuelUnit[] = duelRoster()): DuelUnit[] {
  const known = new Set(roster.map((u) => u.id));
  const missing = o.units.filter((u) => !known.has(u));
  if (missing.length > 0) throw new Error(`not a 2050 combat unit: ${missing.join(', ')}`);
  return roster.filter((u) => o.factions.includes(u.faction) && (o.units.length === 0 || o.units.includes(u.id)));
}

/** Every ordered pair (the first unit on the west side) of different factions, or of any two different units with `sameFaction`, once per seed. */
export function planDuels(units: readonly DuelUnit[], o: Pick<DuelOptions, 'budget' | 'seeds' | 'seconds' | 'sameFaction'> & Partial<Pick<DuelOptions, 'stock' | 'upgrades' | 'sizes'>>): DuelSpec[] {
  const specs: DuelSpec[] = [];
  for (const a of units) {
    for (const b of units) {
      if (a.id === b.id || (!o.sameFaction && a.faction === b.faction)) continue;
      for (let s = 1; s <= o.seeds; s++) {
        const spec: DuelSpec = { a: a.id, b: b.id, budget: o.budget, simSeed: s, seconds: o.seconds, ...(o.stock === true ? {} : { corrected: true }) };
        if (o.upgrades !== undefined && o.upgrades.length > 0) spec.upgrades = [...o.upgrades];
        const nA = o.sizes?.[a.id];
        const nB = o.sizes?.[b.id];
        if (nA !== undefined) spec.countA = nA;
        if (nB !== undefined) spec.countB = nB;
        specs.push(spec);
      }
    }
  }
  return specs;
}

// ---- aggregate

export interface Matchup {
  /** The opponent's template id. */
  vs: string;
  /** Duels played against it (seeds, and both starts). */
  n: number;
  /** Score in [0, 1]: wins plus half the draws over the contested duels, or null when none was contested. */
  winRate: number | null;
  noContest: number;
}
export interface UnitScore {
  id: string;
  faction: U2050FactionName;
  cost: number;
  /** Group size at the budget (the stock duel), or the median group size over its duels (the corrected duel, where it depends on the opponent). */
  count: number;
  /** Cost with power upkeep priced in (equal to `cost` when the unit draws none, and in the stock duel's own sizing it is not used). */
  value: number;
  /** Kept out of the faction cells for an arena reason (no rearm, needs a Mesh node), whatever its duels showed. */
  arenaLimited: ArenaLimit | null;
  /** Duels with a real fight (both sides hurt the other). */
  contested: number;
  wins: number;
  draws: number;
  losses: number;
  /** Duels in which one side or both could not hurt the other. */
  noContest: number;
  /** Of those, the ones in which THIS unit dealt no damage: what it cannot counter. */
  cantHit: number;
  /** No-contest duels in which only THIS unit could hurt the other, and the mean share of the other group's value it destroyed in them (null when none): what it beats for free. */
  unopposed: number;
  unopposedKill: number | null;
  /** Too many opponents it cannot hurt to be judged against the all-rounders: scored and listed, but kept out of the medians and the strong/weak flags. */
  specialist: boolean;
  /** Wins plus half the draws over the contested duels, or null when none was contested. */
  winRate: number | null;
  /** Mean (own value left - their value left) / (both groups' starting value), x2: +1 is a clean sweep with nothing lost, -1 the reverse. Null when none was contested. */
  efficiency: number | null;
  /** The mean of the win rate and (efficiency + 1) / 2: one number to rank by. Null when none was contested. */
  score: number | null;
  best: Matchup[];
  worst: Matchup[];
}
export type FlagKind = 'strong-vs-game' | 'weak-vs-game' | 'strong-in-faction' | 'weak-in-faction' | 'counters-little' | 'never-contests';
export interface DuelFlag { kind: FlagKind; unit: string; faction: U2050FactionName; measured: string; /** How far it is from the norm, for ranking. */ magnitude: number }
export interface FactionSummary { faction: U2050FactionName; units: number; meanScore: number | null; medianScore: number | null; winRate: number | null; best: string | null; worst: string | null; noContestRate: number }
export interface DuelAggregate {
  duels: number;
  units: UnitScore[];
  /** `matrix[a][b]` is a's win rate against b (null: nothing was contested), for the units in roster order. */
  matrix: Record<string, Record<string, number | null>>;
  /** Faction against faction, over contested duels: the row faction's win rate against the column faction. */
  factionMatrix: Record<string, Record<string, number | null>>;
  factions: FactionSummary[];
  gameMedianScore: number | null;
  flags: DuelFlag[];
  /** The units furthest from the norm, most extreme first: the people-readable "these are the imbalances" list. */
  /** How the groups were sized, and how well it matched. */
  sizing: { mode: 'stock' | 'corrected'; /** Largest relative gap between the two groups' values over all duels, with the duel. */ maxMismatch: number; maxMismatchDuel: string | null; medianMismatch: number };
  /** Units listed apart: kept out of the faction cells (and the medians). Corrected duel only; the stock cells count everyone. */
  apart: { unit: string; faction: U2050FactionName; why: 'specialist' | ArenaLimit }[];
  outliers: { unit: string; faction: U2050FactionName; score: number; vsGame: number; vsFaction: number; reasons: FlagKind[] }[];
}

/** Units this far (in score) from the game median are flagged, as are units this far from their faction's median. */
export const FLAG_VS_GAME = 0.12;
export const FLAG_VS_FACTION = 0.15;
/** Contested duels a unit needs before it is judged. */
export const MIN_CONTESTED = 8;
/** A unit that cannot hurt this share of its opponents counters almost nothing. */
export const CANT_HIT_SHARE = 0.5;

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}
const round = (x: number, d = 3): number => Math.round(x * 10 ** d) / 10 ** d;

/** One duel as seen from one side: what that unit scored, or that it was no contest. */
export interface Side { unit: string; opp: string; outcome: 'win' | 'draw' | 'loss' | 'noContest'; cantHit: boolean; margin: number; /** Share of the other group's value this side destroyed, when only this side could hurt the other. */ unopposedKill: number | null }
export function sidesOf(r: DuelResult): [Side, Side] {
  const a: Side = { unit: r.spec.a, opp: r.spec.b, outcome: 'noContest', cantHit: r.why === 'a-cannot-hit' || r.why === 'neither-can-hit', margin: 0, unopposedKill: r.why === 'b-cannot-hit' ? (r.valueB - r.leftB) / r.valueB : null };
  const b: Side = { unit: r.spec.b, opp: r.spec.a, outcome: 'noContest', cantHit: r.why === 'b-cannot-hit' || r.why === 'neither-can-hit', margin: 0, unopposedKill: r.why === 'a-cannot-hit' ? (r.valueA - r.leftA) / r.valueA : null };
  if (r.winner !== 'noContest') {
    const total = r.valueA + r.valueB;
    a.outcome = r.winner === 'a' ? 'win' : r.winner === 'b' ? 'loss' : 'draw';
    b.outcome = r.winner === 'b' ? 'win' : r.winner === 'a' ? 'loss' : 'draw';
    a.margin = ((r.leftA - r.leftB) / total) * 2;
    b.margin = -a.margin;
  }
  return [a, b];
}

export function aggregateDuels(results: readonly DuelResult[], roster: readonly DuelUnit[], budget: number, mode: 'stock' | 'corrected' = 'stock'): DuelAggregate {
  const by = new Map<string, { wins: number; draws: number; losses: number; nc: number; cant: number; margin: number; unop: number; unopKill: number; vs: Map<string, { w: number; d: number; l: number; nc: number }> }>();
  for (const u of roster) by.set(u.id, { wins: 0, draws: 0, losses: 0, nc: 0, cant: 0, margin: 0, unop: 0, unopKill: 0, vs: new Map() });
  const sideRecs: { unit: string; opp: string; score: number }[] = [];
  const sizes = new Map<string, number[]>();
  const facOf = new Map(roster.map((u) => [u.id, u.faction]));
  for (const r of results) {
    for (const [id, n] of [[r.spec.a, r.countA], [r.spec.b, r.countB]] as const) { const l = sizes.get(id) ?? []; sizes.set(id, l); l.push(n); }
    for (const s of sidesOf(r)) {
      const t = by.get(s.unit);
      if (t === undefined) continue;
      const cell = t.vs.get(s.opp) ?? { w: 0, d: 0, l: 0, nc: 0 };
      t.vs.set(s.opp, cell);
      if (s.outcome === 'noContest') { t.nc++; cell.nc++; if (s.cantHit) t.cant++; if (s.unopposedKill !== null) { t.unop++; t.unopKill += s.unopposedKill; } continue; }
      if (s.outcome === 'win') { t.wins++; cell.w++; } else if (s.outcome === 'draw') { t.draws++; cell.d++; } else { t.losses++; cell.l++; }
      t.margin += s.margin;
      sideRecs.push({ unit: s.unit, opp: s.opp, score: s.outcome === 'win' ? 1 : s.outcome === 'draw' ? 0.5 : 0 });
    }
  }
  const rateOf = (c: { w: number; d: number; l: number }): number | null => (c.w + c.d + c.l === 0 ? null : (c.w + c.d / 2) / (c.w + c.d + c.l));
  const units: UnitScore[] = roster.map((u) => {
    const t = by.get(u.id)!;
    const contested = t.wins + t.draws + t.losses;
    const winRate = contested === 0 ? null : (t.wins + t.draws / 2) / contested;
    const efficiency = contested === 0 ? null : t.margin / contested;
    const matchups: Matchup[] = [...t.vs.entries()].map(([vs, c]) => ({ vs, n: c.w + c.d + c.l + c.nc, winRate: rateOf(c) === null ? null : round(rateOf(c) as number), noContest: c.nc })).sort((x, y) => (x.vs < y.vs ? -1 : 1));
    const ranked = matchups.filter((m) => m.winRate !== null).sort((x, y) => (x.winRate as number) - (y.winRate as number) || (x.vs < y.vs ? -1 : 1));
    return {
      id: u.id, faction: u.faction, cost: u.cost, value: u.value ?? u.cost, arenaLimited: u.arenaLimited ?? null,
      count: mode === 'stock' ? Math.max(1, Math.floor(budget / u.cost)) : Math.round(median(sizes.get(u.id) ?? [1]) ?? 1), contested, wins: t.wins, draws: t.draws, losses: t.losses, noContest: t.nc, cantHit: t.cant,
      unopposed: t.unop, unopposedKill: t.unop === 0 ? null : round(t.unopKill / t.unop), specialist: contested + t.nc > 0 && t.cant / (contested + t.nc) >= CANT_HIT_SHARE,
      winRate: winRate === null ? null : round(winRate), efficiency: efficiency === null ? null : round(efficiency),
      score: winRate === null || efficiency === null ? null : round((winRate + (efficiency + 1) / 2) / 2),
      best: ranked.slice(-3).reverse(), worst: ranked.slice(0, 3),
    };
  });
  const matrix: DuelAggregate['matrix'] = {};
  for (const u of roster) {
    const row: Record<string, number | null> = {};
    for (const [vs, c] of by.get(u.id)!.vs) row[vs] = rateOf(c) === null ? null : round(rateOf(c) as number);
    matrix[u.id] = row;
  }
  // Faction cells: the stock duel counts every unit; the corrected one only the judged ones (not a specialist, not held back by the arena), on both sides of a duel.
  const unitById = new Map(units.map((u) => [u.id, u]));
  const judged = (id: string): boolean => { const u = unitById.get(id); return u !== undefined && (mode === 'stock' || (!u.specialist && u.arenaLimited === null)); };
  const fac = new Map<string, Map<string, { w: number; n: number }>>();
  for (const r of sideRecs) {
    if (!judged(r.unit) || !judged(r.opp)) continue;
    const fa = facOf.get(r.unit) as string;
    const fb = facOf.get(r.opp) as string;
    const row = fac.get(fa) ?? new Map<string, { w: number; n: number }>();
    fac.set(fa, row);
    const fc = row.get(fb) ?? { w: 0, n: 0 };
    row.set(fb, fc);
    fc.n++;
    fc.w += r.score;
  }
  const factionMatrix: DuelAggregate['factionMatrix'] = {};
  for (const [fa, row] of fac) {
    factionMatrix[fa] = {};
    for (const [fb, c] of row) factionMatrix[fa]![fb] = round(c.w / c.n);
  }
  const kept = (u: UnitScore): boolean => !u.specialist && (mode === 'stock' || u.arenaLimited === null);
  const scored = units.filter((u) => u.score !== null && u.contested >= MIN_CONTESTED && kept(u));
  const gameMedian = median(scored.map((u) => u.score as number));
  const factionMedian = new Map<string, number | null>();
  for (const f of new Set(roster.map((u) => u.faction))) factionMedian.set(f, median(scored.filter((u) => u.faction === f).map((u) => u.score as number)));
  const flags: DuelFlag[] = [];
  for (const u of units) {
    const total = u.contested + u.noContest;
    if (u.contested === 0 && total > 0) { flags.push({ kind: 'never-contests', unit: u.id, faction: u.faction, measured: `${u.noContest} of ${total} duels no contest, none fought`, magnitude: 1 }); continue; }
    if (total > 0 && u.cantHit / total >= CANT_HIT_SHARE) flags.push({ kind: 'counters-little', unit: u.id, faction: u.faction, measured: `cannot hurt ${u.cantHit} of ${total} opponents (${Math.round((u.cantHit / total) * 100)}%)`, magnitude: u.cantHit / total });
    if (!kept(u) || u.score === null || u.contested < MIN_CONTESTED || gameMedian === null) continue;
    const dg = u.score - gameMedian;
    if (Math.abs(dg) >= FLAG_VS_GAME) flags.push({ kind: dg > 0 ? 'strong-vs-game' : 'weak-vs-game', unit: u.id, faction: u.faction, measured: `score ${u.score.toFixed(3)} against the game median ${gameMedian.toFixed(3)} (${dg > 0 ? '+' : ''}${dg.toFixed(3)}), win rate ${Math.round((u.winRate ?? 0) * 100)}% over ${u.contested}`, magnitude: Math.abs(dg) });
    const fm = factionMedian.get(u.faction);
    if (fm !== null && fm !== undefined && scored.filter((x) => x.faction === u.faction).length >= 3) {
      const df = u.score - fm;
      if (Math.abs(df) >= FLAG_VS_FACTION) flags.push({ kind: df > 0 ? 'strong-in-faction' : 'weak-in-faction', unit: u.id, faction: u.faction, measured: `score ${u.score.toFixed(3)} against the ${u.faction} median ${fm.toFixed(3)} (${df > 0 ? '+' : ''}${df.toFixed(3)})`, magnitude: Math.abs(df) });
    }
  }
  flags.sort((a, b) => b.magnitude - a.magnitude || (a.unit < b.unit ? -1 : 1));
  const outliers = scored
    .map((u) => {
      const vsGame = u.score! - (gameMedian ?? u.score!);
      const vsFaction = u.score! - (factionMedian.get(u.faction) ?? u.score!);
      return { unit: u.id, faction: u.faction, score: u.score!, vsGame: round(vsGame), vsFaction: round(vsFaction), reasons: flags.filter((f) => f.unit === u.id).map((f) => f.kind) };
    })
    .filter((o) => o.reasons.length > 0)
    .sort((a, b) => Math.abs(b.vsGame) - Math.abs(a.vsGame) || (a.unit < b.unit ? -1 : 1));
  const factions: FactionSummary[] = [...new Set(roster.map((u) => u.faction))].map((f) => {
    const mine = units.filter((u) => u.faction === f);
    const sc = mine.filter((u) => u.score !== null);
    const total = mine.reduce((s, u) => s + u.contested + u.noContest, 0);
    const fr = fac.get(f);
    let w = 0;
    let n = 0;
    if (fr !== undefined) for (const c of fr.values()) { w += c.w; n += c.n; }
    const sorted = [...sc].sort((a, b) => (a.score as number) - (b.score as number));
    return {
      faction: f, units: mine.length, meanScore: sc.length === 0 ? null : round(sc.reduce((s, u) => s + (u.score as number), 0) / sc.length), medianScore: median(sc.map((u) => u.score as number)) === null ? null : round(median(sc.map((u) => u.score as number)) as number),
      winRate: n === 0 ? null : round(w / n), best: sorted.length === 0 ? null : (sorted[sorted.length - 1] as UnitScore).id, worst: sorted.length === 0 ? null : (sorted[0] as UnitScore).id,
      noContestRate: total === 0 ? 0 : round(mine.reduce((s, u) => s + u.noContest, 0) / total),
    };
  });
  const gaps = results.map((r) => ({ id: r.id, gap: Math.abs(r.valueA - r.valueB) / Math.max(r.valueA, r.valueB) }));
  const worst = gaps.reduce<{ id: string; gap: number } | null>((m, g) => (m === null || g.gap > m.gap ? g : m), null);
  const sizing = { mode, maxMismatch: round(worst?.gap ?? 0), maxMismatchDuel: worst?.id ?? null, medianMismatch: round(median(gaps.map((g) => g.gap)) ?? 0) };
  const apart = mode === 'stock' ? [] : units.filter((u) => u.specialist || u.arenaLimited !== null).map((u) => ({ unit: u.id, faction: u.faction, why: u.arenaLimited ?? ('specialist' as const) }));
  return { duels: results.length, units, matrix, factionMatrix, factions, gameMedianScore: gameMedian === null ? null : round(gameMedian), flags, sizing, apart, outliers };
}

/** A hash of what a duel decided, for the determinism check. */
export const duelFingerprint = (r: DuelResult): string => `${r.id}|${r.winner}|${r.how}|${r.leftA}|${r.leftB}|${r.damageA}|${r.damageB}|${r.ticks}|${r.stateHash}`;

// ---- report

const pct = (x: number | null): string => (x === null ? '-' : `${Math.round(x * 100)}%`);
const unitName = (id: string): string => id.replace(/^u2050\./, '');

export function duelConsole(agg: DuelAggregate, top = 12): string {
  const lines = [`outliers (score vs the game median ${agg.gameMedianScore ?? '-'}):`];
  for (const o of agg.outliers.slice(0, top)) lines.push(`  ${unitName(o.unit).padEnd(12)} ${o.faction.padEnd(14)} score ${o.score.toFixed(3)}  vs game ${o.vsGame >= 0 ? '+' : ''}${o.vsGame.toFixed(3)}  vs faction ${o.vsFaction >= 0 ? '+' : ''}${o.vsFaction.toFixed(3)}  ${o.reasons.join(', ')}`);
  lines.push('factions:');
  for (const f of agg.factions) lines.push(`  ${f.faction.padEnd(14)} units ${String(f.units).padStart(2)}  mean score ${f.meanScore ?? '-'}  win rate ${pct(f.winRate)}  no-contest ${pct(f.noContestRate)}`);
  const names = Object.keys(agg.factionMatrix).sort();
  lines.push(`faction against faction (row's win rate), ${agg.sizing.mode} duel, largest value gap between the groups ${pct(agg.sizing.maxMismatch)}:`, `  ${''.padEnd(14)}${names.map((n) => n.padStart(14)).join('')}`);
  for (const a of names) lines.push(`  ${a.padEnd(14)}${names.map((b) => (a === b ? '' : pct(agg.factionMatrix[a]?.[b] ?? null)).padStart(14)).join('')}`);
  if (agg.apart.length > 0) lines.push(`apart (not in the cells): ${agg.apart.map((x) => `${unitName(x.unit)} (${x.why})`).join(', ')}`);
  return lines.join('\n');
}

export function duelReport(agg: DuelAggregate, o: DuelOptions, stamp: string, wallSeconds: number): string {
  const L: string[] = [];
  L.push(`# Unit duels ${stamp}`, '');
  L.push(`${agg.duels} duels, ${agg.units.length} units, budget ${o.budget}, ${o.seeds} seed(s), ${o.seconds} s limit, factions ${o.factions.join(', ')}${o.sameFaction ? ' (same-faction pairs included)' : ' (cross-faction pairs only)'}. ${wallSeconds.toFixed(0)} s wall with ${o.jobs} job(s).`, '');
  L.push(agg.sizing.mode === 'stock'
    ? 'Sizing: **stock** (`--stock`): `floor(budget / cost)` of each unit, money only; every unit counts in the faction cells.'
    : `Sizing: **corrected**: the two groups are sized to equal value (cost plus power upkeep at the faction's price per power point), as near the budget as that allows. Largest gap between the groups' values ${pct(agg.sizing.maxMismatch)} (${agg.sizing.maxMismatchDuel === null ? '-' : agg.sizing.maxMismatchDuel}), median ${pct(agg.sizing.medianMismatch)}. The faction cells count judged units only; units listed under "Apart" are kept out of them.`, '');
  L.push('Each duel: equal-value groups (the stock duel: floor(budget / cost), at least one) on a flat open arena, attack-moved at each other, no structures, no AI, the sim\'s own rules. A **no contest** is a duel in which a side never hurt the other (anti-air against ground, a suicide unit shot down on the way, a support weapon). Score = mean of the win rate and the value-efficiency, over contested duels only. Method and limits: `docs/tools/balance.md`.', '');
  L.push('Read with care: this is an open-field fight with no airfield, no repair, no veterancy, no upgrades, no cover and no support. Aircraft (they cannot rearm), artillery and single heavy units (a group of one) are the least trustworthy rows; treat an outlier as a place to look, then confirm it in a full match (`npm run balance`).', '');
  L.push(`## The imbalances, ranked`, '');
  L.push(`Units at least ${FLAG_VS_GAME} from the game median score (${agg.gameMedianScore ?? '-'}) or ${FLAG_VS_FACTION} from their faction's, with at least ${MIN_CONTESTED} contested duels. Furthest from the norm first.`, '');
  L.push('| unit | faction | score | vs game | vs faction | win | eff | n | flags |', '|---|---|---|---|---|---|---|---|---|');
  const byId = new Map(agg.units.map((u) => [u.id, u]));
  for (const x of agg.outliers.slice(0, 25)) {
    const u = byId.get(x.unit)!;
    L.push(`| ${unitName(x.unit)} | ${x.faction} | ${x.score.toFixed(3)} | ${x.vsGame >= 0 ? '+' : ''}${x.vsGame.toFixed(3)} | ${x.vsFaction >= 0 ? '+' : ''}${x.vsFaction.toFixed(3)} | ${pct(u.winRate)} | ${u.efficiency?.toFixed(2) ?? '-'} | ${u.contested} | ${x.reasons.join(', ')} |`);
  }
  if (agg.outliers.length === 0) L.push('| none | | | | | | | | |');
  const specs = agg.units.filter((u) => u.specialist);
  L.push('', `## Specialists (cannot hurt ${Math.round(CANT_HIT_SHARE * 100)}% or more of the field)`, '');
  L.push('Anti-air, support and suicide units fight few opponents, and the fights they have are the ones they were built for, so their score is kept out of the medians and the strong/weak flags. What matters for them is the share of the field they counter and what they do to it.', '');
  L.push('| unit | faction | cost | cannot hit | contested | score (their own fights) | free kills (opponent could not answer) |', '|---|---|---|---|---|---|---|');
  for (const u of specs) L.push(`| ${unitName(u.id)} | ${u.faction} | ${u.cost} | ${u.cantHit} of ${u.contested + u.noContest} | ${u.contested} | ${u.score?.toFixed(3) ?? '-'} | ${u.unopposed === 0 ? '-' : `${u.unopposed} duels, ${pct(u.unopposedKill)} of their value destroyed`} |`);
  if (specs.length === 0) L.push('| none | | | | | | |');
  if (agg.sizing.mode === 'corrected') {
    L.push('', '## Apart (not in the faction cells, medians or flags)', '', 'Specialists as above; `noRearm` aircraft (the arena has no airfield); `needsStructure` units whose weapon or drones need a Mesh node.', '', '| unit | faction | why |', '|---|---|---|');
    for (const x of agg.apart) L.push(`| ${unitName(x.unit)} | ${x.faction} | ${x.why} |`);
    if (agg.apart.length === 0) L.push('| none | | |');
  }
  L.push('', '## Flags', '');
  if (agg.flags.length === 0) L.push('None.');
  for (const f of agg.flags) L.push(`- **${f.kind}**: ${unitName(f.unit)} (${f.faction}): ${f.measured}`);
  L.push('', '## Factions', '');
  L.push('| faction | units | mean score | median score | win rate | no-contest | best | worst |', '|---|---|---|---|---|---|---|---|');
  for (const f of agg.factions) L.push(`| ${f.faction} | ${f.units} | ${f.meanScore ?? '-'} | ${f.medianScore ?? '-'} | ${pct(f.winRate)} | ${pct(f.noContestRate)} | ${f.best === null ? '-' : unitName(f.best)} | ${f.worst === null ? '-' : unitName(f.worst)} |`);
  const names = Object.keys(agg.factionMatrix).sort();
  L.push('', 'Faction against faction (row\'s win rate over contested duels):', '', `| | ${names.join(' | ')} |`, `|---|${names.map(() => '---').join('|')}|`);
  for (const a of names) L.push(`| ${a} | ${names.map((b) => (a === b && agg.factionMatrix[a]?.[b] === undefined ? '' : pct(agg.factionMatrix[a]?.[b] ?? null))).join(' | ')} |`);
  L.push('', '## Every unit', '');
  L.push('| unit | faction | cost | x | score | win | eff | W-D-L | no contest | cannot hit | free kills | best against | worst against |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const u of [...agg.units].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (a.id < b.id ? -1 : 1))) {
    const list = (ms: Matchup[]): string => ms.map((m) => `${unitName(m.vs)} ${pct(m.winRate)}`).join(', ');
    L.push(`| ${unitName(u.id)} | ${u.faction} | ${u.cost} | ${u.count} | ${u.score?.toFixed(3) ?? '-'} | ${pct(u.winRate)} | ${u.efficiency?.toFixed(2) ?? '-'} | ${u.wins}-${u.draws}-${u.losses} | ${u.noContest} | ${u.cantHit} | ${u.unopposed === 0 ? '-' : `${u.unopposed} (${pct(u.unopposedKill)})`} | ${list(u.best)} | ${list(u.worst)} |`);
  }
  L.push('', 'The full unit-by-unit matrix is in `duels.json` (`matrix[a][b]` = a\'s win rate against b); every duel is in `duel-results.json`.', '');
  return L.join('\n');
}
