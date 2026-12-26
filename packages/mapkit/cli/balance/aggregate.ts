// The balance harness's statistics: Wilson intervals, the pooled numbers per pairing, faction and template, and the flags. Pure functions over `MatchResult`s.
import type { MatchResult } from './match';
import { IDLE_BANK_FROM, STALL_FROM, IDLE_BANK_TO, isEarningMinute, isIdleBank, isStallMinute } from './record';
import type { PairCell, SideRecord } from './record';
import { incomeOf } from './income';
import type { FactionHomeOut } from './income';
import type { FactionAfterStash, FactionIncome } from './income';

export const FLAG_PAIRING_RATE = 0.65;
export const FLAG_DAMAGE_SHARE = 0.4;
/** A unit with fewer objects than this across the whole run is too thin to rank. */
export const MIN_RANK_SAMPLE = 5;

export interface Rate { wins: number; n: number; rate: number | null; lo: number; hi: number }

/** Wilson score interval for `k` of `n` at 95 % (z = 1.96). An empty sample is the whole range [0, 1] with no rate. */
export function wilson(k: number, n: number, z = 1.96): Rate {
  if (n <= 0) return { wins: k, n: 0, rate: null, lo: 0, hi: 1 };
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { wins: k, n, rate: p, lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

const mean = (xs: number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

export interface SideView { start: 1 | 2; faction: string; difficulty: string; won: boolean }
export function sidesOf(r: MatchResult): [SideView, SideView] {
  const v = (i: 0 | 1): SideView => ({ start: (i + 1) as 1 | 2, faction: r.spec.factions[i], difficulty: r.spec.difficulties[i], won: r.outcome.winner === i + 1 });
  return [v(0), v(1)];
}

export interface PairingStats {
  key: string;
  label: string;
  mirror: boolean;
  a: { faction: string; difficulty: string };
  b: { faction: string; difficulty: string };
  games: number;
  aWins: number;
  bWins: number;
  draws: number;
  /** Games that reached the time limit instead of ending by the victory rule. */
  timeouts: number;
  /** a's wins out of the games that had a winner. For a mirror, a is the player on start 1. */
  aRate: Rate;
  /** The player on start 1 winning, out of decided games: the map-bias indicator. */
  start1Rate: Rate;
  meanSeconds: number;
  medianSeconds: number;
}

export interface FactionStats { faction: string; games: number; wins: number; losses: number; draws: number; rate: Rate; meanSeconds: number }

export interface TemplateStats {
  faction: string;
  template: string;
  cls: 'unit' | 'structure';
  cost: number;
  /** Objects of it that appeared (start objects included) over all the faction's games. */
  created: number;
  /** Games the faction played in the run. */
  factionGames: number;
  /** Average number built per game (produced or constructed; start objects not counted). */
  builtPerGame: number;
  /** Games in which it was built at least once. */
  gamesBuilt: number;
  /** Games in which the side began the match with at least one (a starting headquarters): fielded without being built. */
  gamesStarted: number;
  damageDealt: number;
  kills: number;
  valueKilled: number;
  deaths: number;
  valueLost: number;
  /** Value killed per unit of cost fielded (cost x created). */
  valueKilledPerCost: number | null;
  damagePerCost: number | null;
  /** Its share of the faction's damage over the run. */
  damageShare: number;
  /** Its share of every faction's damage over the run. */
  damageShareAll: number;
  deathsPerCreated: number | null;
  /** Who killed it most: killer template and kills. */
  killedBy: { template: string; kills: number }[];
  /** 1 = highest value killed per cost among ranked units (created >= MIN_RANK_SAMPLE); null when too thin to rank. */
  rank: number | null;
}

/** A side whose supply stopped for at least this share of the minutes it had a centre and a harvester is "stalled" (the 2050 AI economy plan's definition). */
export const STALLED_SIDE_SHARE = 0.25;
/** The timeout rule (gate 7): at most this share of all games reach the limit, with the Wilson upper bound under `TIMEOUT_UPPER`. */
export const TIMEOUT_MAX_SHARE = 0.03;
export const TIMEOUT_UPPER = 0.08;

/** The economy and power signals of one faction over its sides in cross-faction games (a mirror says nothing about a faction against another). */
export interface FactionEconomy {
  faction: string;
  sides: number;
  /** Supply delivered per minute, over the minutes a side had a centre and a harvester. */
  supplyPerMinute: number;
  /** Sides that delivered nothing in at least STALLED_SIDE_SHARE of their active minutes (a centre and a harvester). */
  stalledSides: number;
  /** Minutes with a centre, a harvester and stock within reach and not one delivery, and the minutes with all three. */
  stallMinutes: number;
  earningMinutes: number;
  /** Sides with at least one stall minute. */
  sidesWithStallMinute: number;
  /** Harvesters alive at the minute marks while a centre stood, free spawns included: mean, and the most at once. */
  harvestersMean: number;
  harvestersMax: number;
  /** Brown-out transitions per game, and the share of game time browned out and at tier 3. */
  brownOutEntries: number;
  brownOutShare: number;
  brownOutTier3Share: number;
  /** Of the minutes 2 to 8 sampled: the share with under 10 excess power and over 1,000 banked. */
  idleBankShare: number;
  valueKilled: number;
  valueLost: number;
  /** Value killed per value lost. */
  killRatio: number | null;
  /** Wins out of games with a winner, for the table next to the economy. */
  winRate: Rate;
}

export interface Flag { kind: 'mirror' | 'pairing' | 'damage-share' | 'unfinished' | 'spotlight'; subject: string; measured: string }

export interface Aggregate {
  matches: number;
  decided: number;
  timeouts: number;
  timeoutShare: number;
  meanSeconds: number;
  medianSeconds: number;
  pairings: PairingStats[];
  factions: FactionStats[];
  /** The stronger difficulty winning against the weaker one, over every game that paired unequal difficulties. */
  ladder: { stronger: string; weaker: string; rate: Rate }[];
  templates: TemplateStats[];
  rankedUnits: number;
  neverBuilt: { faction: string; templates: string[] }[];
  economy: FactionEconomy[];
  /** Money per minute by reason, and income after the in-reach stock ran out, per faction (income.ts). */
  income: FactionIncome[];
  afterStash: FactionAfterStash[];
  afterSupplyStop: FactionAfterStash[];
  afterHomeOut: FactionHomeOut[];
  timing: { faction: string; meanFirstAttackSeconds: number | null; meanMoneyEarned: number; meanIncome: number; meanSpent: number; meanUnitsBuilt: number; meanStructuresBuilt: number; meanUpgrades: number; meanSciences: number; meanRank: number; meanPowers: number; meanBrownOuts: number }[];
  matrix: Record<string, PairCell>;
  flags: Flag[];
  spotlight: { template: string; faction: string | null; stats: TemplateStats | null; totalUnits: number; flagged: boolean }[];
}

const DIFF_ORDER = ['easy', 'normal', 'hard'];
const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;
export const fmtRate = (r: Rate): string => (r.rate === null ? 'n/a (n=0)' : `${pct(r.rate)} [${pct(r.lo)}, ${pct(r.hi)}] n=${r.n}`);

export interface AggregateInput {
  results: readonly MatchResult[];
  /** Every buildable unit and structure of each faction in the ruleset (for "never built"). */
  roster?: Record<string, readonly string[]>;
  spotlight?: readonly string[];
}

export function aggregate(inp: AggregateInput): Aggregate {
  const results = inp.results;
  // ---- pairings
  const groups = new Map<string, MatchResult[]>();
  const meta = new Map<string, { a: { faction: string; difficulty: string }; b: { faction: string; difficulty: string }; mirror: boolean }>();
  const orderOf = (r: MatchResult): [SideView, SideView] => {
    const [s1, s2] = sidesOf(r);
    const same = s1.faction === s2.faction && s1.difficulty === s2.difficulty;
    if (same) return [s1, s2];
    const k = (s: SideView): string => `${s.faction}|${DIFF_ORDER.indexOf(s.difficulty)}`;
    return k(s1) <= k(s2) ? [s1, s2] : [s2, s1];
  };
  for (const r of results) {
    // a mixed mirror (one faction, two generals: `--versus`) is not a mirror and not a faction pairing: it is a row of the Generals section (generalPairings), not of this table
    if (r.spec.factions[0] === r.spec.factions[1] && r.recording.sides[0]?.general !== r.recording.sides[1]?.general) continue;
    const [a, b] = orderOf(r);
    const mirror = a.faction === b.faction && a.difficulty === b.difficulty;
    const key = `${a.faction}:${a.difficulty}-${b.faction}:${b.difficulty}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
    if (!meta.has(key)) meta.set(key, { a: { faction: a.faction, difficulty: a.difficulty }, b: { faction: b.faction, difficulty: b.difficulty }, mirror });
  }
  const pairings: PairingStats[] = [...groups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([key, rs]) => {
    const m = meta.get(key)!;
    let aWins = 0; let bWins = 0; let draws = 0; let timeouts = 0; let s1Wins = 0;
    for (const r of rs) {
      const [a] = orderOf(r);
      if (r.outcome.winner === null) draws++;
      else { if (r.outcome.winner === 1) s1Wins++; if (a.won) aWins++; else bWins++; }
      if (!r.ended) timeouts++;
    }
    const equal = m.a.difficulty === m.b.difficulty;
    const label = `${m.a.faction}${equal ? '' : ` (${m.a.difficulty})`} v ${m.b.faction}${equal ? '' : ` (${m.b.difficulty})`}${equal ? ` ${m.a.difficulty}` : ''}${m.mirror ? ' mirror' : ''}`;
    const secs = rs.map((r) => r.seconds);
    return { key, label, mirror: m.mirror, a: m.a, b: m.b, games: rs.length, aWins, bWins, draws, timeouts, aRate: wilson(aWins, aWins + bWins), start1Rate: wilson(s1Wins, aWins + bWins), meanSeconds: mean(secs), medianSeconds: median(secs) };
  });

  // ---- factions (cross pairings at equal difficulty)
  const fmap = new Map<string, { games: number; wins: number; losses: number; draws: number; secs: number[] }>();
  for (const r of results) {
    const [s1, s2] = sidesOf(r);
    if (s1.faction === s2.faction || s1.difficulty !== s2.difficulty) continue;
    for (const s of [s1, s2]) {
      const f = fmap.get(s.faction) ?? { games: 0, wins: 0, losses: 0, draws: 0, secs: [] };
      f.games++; f.secs.push(r.seconds);
      if (r.outcome.winner === null) f.draws++; else if (s.won) f.wins++; else f.losses++;
      fmap.set(s.faction, f);
    }
  }
  const factions: FactionStats[] = [...fmap.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([faction, f]) => ({ faction, games: f.games, wins: f.wins, losses: f.losses, draws: f.draws, rate: wilson(f.wins, f.wins + f.losses), meanSeconds: mean(f.secs) }));

  // ---- the AI ladder
  const lad = new Map<string, { stronger: string; weaker: string; wins: number; n: number }>();
  for (const r of results) {
    const [s1, s2] = sidesOf(r);
    if (s1.difficulty === s2.difficulty || r.outcome.winner === null) continue;
    const [hi, lo] = DIFF_ORDER.indexOf(s1.difficulty) > DIFF_ORDER.indexOf(s2.difficulty) ? [s1, s2] : [s2, s1];
    const k = `${hi.difficulty}>${lo.difficulty}`;
    const l = lad.get(k) ?? { stronger: hi.difficulty, weaker: lo.difficulty, wins: 0, n: 0 };
    l.n++; if (hi.won) l.wins++;
    lad.set(k, l);
  }
  const ladder = [...lad.values()].map((l) => ({ stronger: l.stronger, weaker: l.weaker, rate: wilson(l.wins, l.n) }));

  // ---- templates, per faction
  type Acc = { cost: number; cls: 'unit' | 'structure'; created: number; built: number; gamesBuilt: number; gamesStarted: number; damage: number; kills: number; vk: number; deaths: number; vl: number };
  const tmap = new Map<string, Map<string, Acc>>();
  const gamesOf = new Map<string, number>();
  const factionDamage = new Map<string, number>();
  let allDamage = 0;
  for (const r of results) {
    for (let i = 0; i < 2; i++) {
      const side = r.recording.sides[i];
      const faction = r.spec.factions[i as 0 | 1];
      if (side === undefined) continue;
      gamesOf.set(faction, (gamesOf.get(faction) ?? 0) + 1);
      const m = tmap.get(faction) ?? new Map<string, Acc>();
      tmap.set(faction, m);
      for (const [t, tt] of Object.entries(side.templates)) {
        const info = r.recording.templates[t];
        const a = m.get(t) ?? { cost: info?.cost ?? 0, cls: info?.cls ?? 'unit', created: 0, built: 0, gamesBuilt: 0, gamesStarted: 0, damage: 0, kills: 0, vk: 0, deaths: 0, vl: 0 };
        a.created += tt.created; a.damage += tt.damageDealt; a.kills += tt.kills; a.vk += tt.valueKilled; a.deaths += tt.deaths; a.vl += tt.valueLost;
        const b = side.built[t];
        if (b !== undefined) { a.built += b.count; a.gamesBuilt++; }
        if ((tt.started ?? 0) > 0) a.gamesStarted++;
        m.set(t, a);
      }
      factionDamage.set(faction, (factionDamage.get(faction) ?? 0) + side.damageDealt);
      allDamage += side.damageDealt;
    }
  }
  const matrix: Record<string, PairCell> = {};
  for (const r of results) for (const [k, c] of Object.entries(r.recording.matrix)) { const x = (matrix[k] ??= { kills: 0, damage: 0 }); x.kills += c.kills; x.damage += c.damage; }
  const killedByOf = (template: string): { template: string; kills: number }[] => {
    const out: { template: string; kills: number }[] = [];
    for (const [k, c] of Object.entries(matrix)) { const [killer, victim] = k.split('>'); if (victim === template && c.kills > 0) out.push({ template: killer as string, kills: c.kills }); }
    return out.sort((a, b) => b.kills - a.kills || (a.template < b.template ? -1 : 1)).slice(0, 3);
  };
  const templates: TemplateStats[] = [];
  for (const [faction, m] of [...tmap.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    const games = gamesOf.get(faction) ?? 1;
    const fd = factionDamage.get(faction) ?? 0;
    for (const [template, a] of [...m.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
      const fielded = a.cost * a.created;
      templates.push({
        faction, template, cls: a.cls, cost: a.cost, created: a.created, factionGames: games, builtPerGame: a.built / games, gamesBuilt: a.gamesBuilt, gamesStarted: a.gamesStarted, damageDealt: a.damage, kills: a.kills, valueKilled: a.vk, deaths: a.deaths, valueLost: a.vl,
        valueKilledPerCost: fielded > 0 ? a.vk / fielded : null, damagePerCost: fielded > 0 ? a.damage / fielded : null, damageShare: fd > 0 ? a.damage / fd : 0, damageShareAll: allDamage > 0 ? a.damage / allDamage : 0,
        deathsPerCreated: a.created > 0 ? a.deaths / a.created : null, killedBy: killedByOf(template), rank: null,
      });
    }
  }
  // a template id belongs to one faction, so rank units across all of them
  const ranked = templates.filter((t) => t.cls === 'unit' && t.created >= MIN_RANK_SAMPLE && t.valueKilledPerCost !== null && t.cost > 0).sort((x, y) => (y.valueKilledPerCost as number) - (x.valueKilledPerCost as number) || (x.template < y.template ? -1 : 1));
  ranked.forEach((t, i) => { t.rank = i + 1; });

  // ---- never built
  const neverBuilt: Aggregate['neverBuilt'] = [];
  for (const [faction, list] of Object.entries(inp.roster ?? {}).sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    if (!gamesOf.has(faction)) continue;
    // an object a side starts the match with (its headquarters) is fielded, not "never built"
    const built = new Set(templates.filter((t) => t.faction === faction && (t.gamesBuilt > 0 || t.gamesStarted > 0)).map((t) => t.template));
    neverBuilt.push({ faction, templates: list.filter((t) => !built.has(t)).sort() });
  }

  // ---- economy and timing per faction
  const timing: Aggregate['timing'] = [];
  for (const faction of [...gamesOf.keys()].sort()) {
    const sides = results.flatMap((r) => [0, 1].map((i) => ({ r, s: r.recording.sides[i] })).filter((x) => x.s !== undefined && x.r.spec.factions[x.s.player - 1 as 0 | 1] === faction));
    const fa = sides.map((x) => x.s!.firstAttackTick).filter((t): t is number => t !== null).map((t) => t / 30);
    const avg = (f: (s: NonNullable<typeof sides[number]['s']>) => number): number => mean(sides.map((x) => f(x.s!)));
    timing.push({ faction, meanFirstAttackSeconds: fa.length === 0 ? null : mean(fa), meanMoneyEarned: avg((s) => s.stats.moneyEarned), meanIncome: avg((s) => Object.values(s.income).reduce((n, v) => n + v, 0)), meanSpent: avg((s) => s.moneySpent), meanUnitsBuilt: avg((s) => s.stats.unitsBuilt), meanStructuresBuilt: avg((s) => s.stats.structuresBuilt), meanUpgrades: avg((s) => s.upgrades), meanSciences: avg((s) => s.sciences), meanRank: avg((s) => s.rank), meanPowers: avg((s) => s.powersFired), meanBrownOuts: avg((s) => s.brownOuts) });
  }

  // ---- totals
  const secs = results.map((r) => r.seconds);
  const timeouts = results.filter((r) => !r.ended).length;
  const agg: Aggregate = {
    matches: results.length, decided: results.filter((r) => r.outcome.winner !== null).length, timeouts, timeoutShare: results.length === 0 ? 0 : timeouts / results.length,
    meanSeconds: mean(secs), medianSeconds: median(secs), pairings, factions, ladder, templates, rankedUnits: ranked.length, neverBuilt, economy: economyOf(results), ...incomeOf(results), timing, matrix, flags: [], spotlight: [],
  };

  // ---- spotlight (a named template, reported on its own line; flagged when it stands out)
  const unitsMedian = median(ranked.map((t) => t.valueKilledPerCost as number));
  for (const name of inp.spotlight ?? []) {
    const stats = templates.find((t) => t.template === name) ?? null;
    const flagged = stats !== null && stats.rank !== null && (stats.rank <= 3 || ((stats.valueKilledPerCost as number) > 2 * unitsMedian && unitsMedian > 0));
    agg.spotlight.push({ template: name, faction: stats?.faction ?? null, stats, totalUnits: ranked.length, flagged });
  }
  agg.flags = flagsOf(agg);
  return agg;
}

const activeMinute = (m: SideRecord['minutes'][number]): boolean => m.minute >= STALL_FROM && m.centres > 0 && m.harvesters > 0;

export function economyOf(results: readonly MatchResult[]): FactionEconomy[] {
  const acc = new Map<string, { sides: number; supply: number; active: number; zero: number; stalledSides: number; stall: number; earning: number; sidesStall: number; hSum: number; hN: number; hMax: number; entries: number; ticks: number; brown: number; tier3: number; idle: number; idleN: number; vk: number; vl: number; wins: number; losses: number }>();
  for (const r of results) {
    const [s1, s2] = sidesOf(r);
    if (s1.faction === s2.faction) continue;
    for (const i of [0, 1] as const) {
      const side = r.recording.sides[i];
      if (side === undefined) continue;
      const faction = r.spec.factions[i];
      const a = acc.get(faction) ?? { sides: 0, supply: 0, active: 0, zero: 0, stalledSides: 0, stall: 0, earning: 0, sidesStall: 0, hSum: 0, hN: 0, hMax: 0, entries: 0, ticks: 0, brown: 0, tier3: 0, idle: 0, idleN: 0, vk: 0, vl: 0, wins: 0, losses: 0 };
      acc.set(faction, a);
      a.sides++;
      const act = side.minutes.filter(activeMinute);
      a.active += act.length;
      a.supply += act.reduce((n, m) => n + m.supply, 0);
      const zero = act.filter((m) => m.supply === 0).length;
      a.zero += zero;
      if (act.length > 0 && zero >= STALLED_SIDE_SHARE * act.length) a.stalledSides++;
      const stall = side.minutes.filter(isStallMinute).length;
      a.stall += stall;
      a.earning += side.minutes.filter(isEarningMinute).length;
      if (stall > 0) a.sidesStall++;
      for (const m of side.minutes) if (m.centres > 0) { a.hSum += m.harvesters; a.hN++; a.hMax = Math.max(a.hMax, m.harvesters); }
      a.entries += side.brownOutEntries; a.ticks += r.ticks; a.brown += side.brownOutTicks; a.tier3 += side.brownOutTier3Ticks;
      for (const m of side.minutes) if (m.minute >= IDLE_BANK_FROM && m.minute <= IDLE_BANK_TO) { a.idleN++; if (isIdleBank(m)) a.idle++; }
      a.vk += side.valueKilled; a.vl += side.valueLost;
      if (r.outcome.winner !== null) { if (r.outcome.winner === i + 1) a.wins++; else a.losses++; }
    }
  }
  return [...acc.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([faction, a]) => ({
    faction, sides: a.sides, supplyPerMinute: a.active === 0 ? 0 : a.supply / a.active, stalledSides: a.stalledSides, stallMinutes: a.stall, earningMinutes: a.earning, sidesWithStallMinute: a.sidesStall,
    harvestersMean: a.hN === 0 ? 0 : a.hSum / a.hN, harvestersMax: a.hMax, brownOutEntries: a.sides === 0 ? 0 : a.entries / a.sides, brownOutShare: a.ticks === 0 ? 0 : a.brown / a.ticks, brownOutTier3Share: a.ticks === 0 ? 0 : a.tier3 / a.ticks,
    idleBankShare: a.idleN === 0 ? 0 : a.idle / a.idleN, valueKilled: a.vk, valueLost: a.vl, killRatio: a.vl > 0 ? a.vk / a.vl : null, winRate: wilson(a.wins, a.wins + a.losses),
  }));
}

/** Gate 7's timeout rule: not a count per pairing but a rate over the whole run. Null when the run is within it. */
export function timeoutFlag(timeouts: number, games: number): Flag | null {
  if (games === 0 || timeouts === 0) return null;
  const w = wilson(timeouts, games);
  if (w.rate !== null && w.rate <= TIMEOUT_MAX_SHARE && w.hi < TIMEOUT_UPPER) return null;
  return { kind: 'unfinished', subject: 'all games', measured: `${timeouts} of ${games} games (${pct(timeouts / games)}) reached the time limit without a winner by the victory rule; the rule is at most ${pct(TIMEOUT_MAX_SHARE)} with the Wilson upper bound under ${pct(TIMEOUT_UPPER)} (upper bound ${pct(w.hi)})` };
}

export function flagsOf(a: Aggregate): Flag[] {
  const flags: Flag[] = [];
  for (const p of a.pairings) {
    const excludes50 = p.aRate.n > 0 && (p.aRate.lo > 0.5 || p.aRate.hi < 0.5);
    if (p.mirror) {
      if (excludes50) flags.push({ kind: 'mirror', subject: p.label, measured: `the start-1 player won ${fmtRate(p.aRate)} of a mirror (should be about 50%: the interval excludes 50%, so a start position or the order of play favours a side)` });
    } else if (p.aRate.rate !== null && excludes50 && (p.aRate.rate > FLAG_PAIRING_RATE || p.aRate.rate < 1 - FLAG_PAIRING_RATE)) {
      flags.push({ kind: 'pairing', subject: p.label, measured: `${p.a.faction}${p.a.difficulty === p.b.difficulty ? '' : ` (${p.a.difficulty})`} won ${fmtRate(p.aRate)} (beyond 65/35 with an interval that excludes 50%)` });
    }
  }
  const to = timeoutFlag(a.timeouts, a.matches);
  if (to !== null) flags.push(to);
  for (const t of a.templates) {
    if (t.damageShareAll > FLAG_DAMAGE_SHARE) flags.push({ kind: 'damage-share', subject: t.template, measured: `${pct(t.damageShareAll)} of all damage dealt in the run (above ${pct(FLAG_DAMAGE_SHARE)}); ${pct(t.damageShare)} of ${t.faction}'s own` });
  }
  for (const s of a.spotlight) {
    if (s.flagged && s.stats !== null) flags.push({ kind: 'spotlight', subject: s.template, measured: `rank ${s.stats.rank} of ${s.totalUnits} units by value killed per cost (${(s.stats.valueKilledPerCost as number).toFixed(2)}); ${pct(s.stats.damageShare)} of ${s.stats.faction}'s damage` });
  }
  return flags;
}

/** The part of a result that must be identical when the same options are run again (everything except wall-clock time, which a result does not carry). */
export const fingerprint = (r: MatchResult): string => JSON.stringify([r.id, r.map, r.outcome, r.ticks, r.stateHash, r.recording]);
