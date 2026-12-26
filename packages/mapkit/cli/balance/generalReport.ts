// The generals part of the balance report (docs/plans/2050-generals-build.md section 5, "Harness"): win rates per general against each opposing faction, the game time each promotion rank was
// reached per side, and per general the units and structures never built, the abilities and powers never fired, and the cards (sciences) never bought. Pure over the results and a
// `GeneralEnv` (the ruleset's facts, passed in so a test hands in its own); `generalEnvOf` reads the committed ruleset. Nothing here is tuned: it measures.
import { TICKS_PER_SECOND } from './match';
import type { MatchResult } from './match';
import { wilson, fmtRate, sidesOf } from './aggregate';
import type { PairingStats } from './aggregate';
import { U2050_FACTIONS, U2050_FACTION_NAMES, readU2050Rules } from '../u2050Host';
import { generalEntries } from './generals';
import { rosterIndexOf, rosterInfoOf } from './rosterUse';
import type { RosterInfo } from './rosterUse';
import { HELD_TICKS } from './useTrack';
import type { SideRecord } from './record';

/** The ranks the plan times (docs/plans/2050-generals-build.md and the track's brief): ranks 2 to 5 at about these game minutes. */
export const PLANNED_RANK_MINUTES: Readonly<Record<number, number>> = { 2: 3, 3: 7, 4: 12, 5: 18 };
export const RANKS = [2, 3, 4, 5] as const;

/** What the report needs to know about the ruleset to say what a general could have built and bought. */
export interface GeneralEnv {
  info: RosterInfo;
  /** Per template: the upgrades it needs (`upgrade` prerequisites), the upgrades that remove it (`withoutUpgrade`) and the sciences it needs (`science`: its card). */
  gates: Record<string, { needs: string[]; without: string[]; sciences: string[] }>;
  /** The upgrade of each general, by `Faction/key`. */
  upgrades: Record<string, string>;
  /** The sciences a faction can buy with purchase points (grantable, with a cost, under the faction's own root science). */
  cards: Record<string, string[]>;
}

export function generalEnvOf(info: RosterInfo = rosterInfoOf(rosterIndexOf())): GeneralEnv {
  const rules = readU2050Rules();
  const gates: GeneralEnv['gates'] = {};
  for (const e of (rules['objects']?.entries ?? []) as { id: string; prerequisites?: { upgrade?: string; withoutUpgrade?: string; science?: string }[] }[]) {
    const p = e.prerequisites ?? [];
    gates[e.id] = { needs: p.flatMap((x) => (x.upgrade === undefined ? [] : [x.upgrade])), without: p.flatMap((x) => (x.withoutUpgrade === undefined ? [] : [x.withoutUpgrade])), sciences: p.flatMap((x) => (x.science === undefined ? [] : [x.science])) };
  }
  const upgrades: Record<string, string> = {};
  for (const g of generalEntries()) { const f = U2050_FACTION_NAMES.find((n) => U2050_FACTIONS[n] === g.faction); if (f !== undefined) upgrades[`${f}/${g.key}`] = g.upgrade; }
  const cards: Record<string, string[]> = {};
  const sciences = (rules['sciences']?.entries ?? []) as { id: string; prerequisites?: string[]; purchaseCost?: number; grantable?: boolean }[];
  for (const f of U2050_FACTION_NAMES) cards[f] = sciences.filter((s) => s.grantable === true && (s.purchaseCost ?? 0) > 0 && (s.prerequisites ?? []).includes(`u2050.Science_${f}`)).map((s) => s.id).sort();
  return { info, gates, upgrades, cards };
}

/** The side a record names: `Argent/skyward` for a faction with generals, the plain faction name otherwise. Records without a general (older runs, or factions without generals) are the plain name. */
export const sideLabel = (faction: string, general: string | undefined): string => (general === undefined ? faction : `${faction}/${general}`);
const generalOfSide = (r: MatchResult, i: 0 | 1): string | undefined => r.recording.sides[i]?.general;

const median = (xs: readonly number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

// ---- (a) win rates per general against each opposing faction
export interface GeneralPairing extends PairingStats {
  /** The general of side A and of side B (undefined: the faction has none). */
  aGeneral?: string;
  bGeneral?: string;
}

/**
 * The pairing table of the gate (`aggregate().pairings`: A, B, draws, A's win rate over decided games with its Wilson interval, timeouts, median length), with each side named by its general:
 * `Argent/skyward v Kiln normal` is one row with its game count. Only pairings in which a side has a general are listed; A is the side first in alphabetical order, as in the gate's table.
 */
export function generalPairings(results: readonly MatchResult[]): GeneralPairing[] {
  const groups = new Map<string, { rs: MatchResult[]; a: { label: string; faction: string; general: string | undefined; difficulty: string }; b: { label: string; faction: string; general: string | undefined; difficulty: string }; mirror: boolean }>();
  const flip = new Map<MatchResult, boolean>();
  for (const r of results) {
    const [s1, s2] = sidesOf(r);
    const g1 = generalOfSide(r, 0);
    const g2 = generalOfSide(r, 1);
    if (g1 === undefined && g2 === undefined) continue;
    const v1 = { label: sideLabel(s1.faction, g1), faction: s1.faction, general: g1, difficulty: s1.difficulty };
    const v2 = { label: sideLabel(s2.faction, g2), faction: s2.faction, general: g2, difficulty: s2.difficulty };
    const k = (v: typeof v1): string => `${v.label}|${['easy', 'normal', 'hard'].indexOf(v.difficulty)}`;
    const swap = !(v1.label === v2.label && v1.difficulty === v2.difficulty) && k(v1) > k(v2);
    const [a, b] = swap ? [v2, v1] : [v1, v2];
    flip.set(r, swap);
    const key = `${a.label}:${a.difficulty}-${b.label}:${b.difficulty}`;
    const g = groups.get(key) ?? { rs: [], a, b, mirror: a.label === b.label && a.difficulty === b.difficulty };
    g.rs.push(r);
    groups.set(key, g);
  }
  return [...groups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([key, g]) => {
    let aWins = 0; let bWins = 0; let draws = 0; let timeouts = 0; let s1Wins = 0;
    for (const r of g.rs) {
      const aStart = flip.get(r) === true ? 2 : 1;
      if (r.outcome.winner === null) draws++;
      else { if (r.outcome.winner === 1) s1Wins++; if (r.outcome.winner === aStart) aWins++; else bWins++; }
      if (!r.ended) timeouts++;
    }
    const equal = g.a.difficulty === g.b.difficulty;
    const label = `${g.a.label}${equal ? '' : ` (${g.a.difficulty})`} v ${g.b.label}${equal ? '' : ` (${g.b.difficulty})`}${equal ? ` ${g.a.difficulty}` : ''}${g.mirror ? ' mirror' : ''}`;
    const secs = g.rs.map((r) => r.seconds);
    return {
      key, label, mirror: g.mirror, a: { faction: g.a.label, difficulty: g.a.difficulty }, b: { faction: g.b.label, difficulty: g.b.difficulty }, games: g.rs.length, aWins, bWins, draws, timeouts, aRate: wilson(aWins, aWins + bWins), start1Rate: wilson(s1Wins, aWins + bWins),
      meanSeconds: secs.reduce((n, x) => n + x, 0) / secs.length, medianSeconds: median(secs) as number,
      ...(g.a.general === undefined ? {} : { aGeneral: g.a.general }), ...(g.b.general === undefined ? {} : { bGeneral: g.b.general }),
    };
  });
}

// ---- (b) the game time each promotion rank was reached
export interface RankRow {
  /** `Argent/skyward`, or the faction. */
  side: string;
  sides: number;
  /** Per rank 2 to 5: the sides that reached it, and the median game tick they reached it at (null when none did). */
  ranks: { rank: number; reached: number; medianTick: number | null }[];
}

export function rankTimes(results: readonly MatchResult[]): RankRow[] {
  const by = new Map<string, SideRecord[]>();
  for (const r of results) r.recording.sides.forEach((s, i) => { const k = sideLabel(r.spec.factions[i] as string, s.general); (by.get(k) ?? by.set(k, []).get(k)!).push(s); });
  return [...by.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([side, ss]) => ({
    side, sides: ss.length,
    ranks: RANKS.map((rank) => { const ticks = ss.flatMap((s) => (s.rankAt?.[rank] === undefined ? [] : [s.rankAt[rank] as number])); return { rank, reached: ticks.length, medianTick: median(ticks) }; }),
  }));
}

// ---- (c) per general: never built, never fired, cards never bought
export interface GeneralCoverage {
  faction: string;
  general: string;
  sides: number;
  /** The player upgrades every side of the general owned before the first tick: its general's upgrade and no mode's. */
  startUpgrades: string[];
  /** Units and structures the general could build (its removed units left out, other generals' additions left out, exempt objects left out) that no side of it ever built. */
  neverBuilt: string[];
  /** Unit abilities held for two unit-minutes by some side and used by none, and structure or science powers some side had and none fired. */
  neverFired: string[];
  /** Cards (sciences bought with purchase points) the general could buy that no side bought, and how many it could. */
  cardsNeverBought: string[];
  cards: number;
}

export function generalCoverage(results: readonly MatchResult[], env: GeneralEnv): GeneralCoverage[] {
  const groups = new Map<string, { faction: string; general: string; sides: SideRecord[] }>();
  for (const r of results) r.recording.sides.forEach((s, i) => {
    if (s.general === undefined) return;
    const faction = r.spec.factions[i] as string;
    const key = sideLabel(faction, s.general);
    (groups.get(key) ?? groups.set(key, { faction, general: s.general, sides: [] }).get(key)!).sides.push(s);
  });
  const unitPowers = new Set(env.info.unitPowers);
  return [...groups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([, g]) => {
    const own = env.upgrades[`${g.faction}/${g.general}`];
    const allGeneralUpgrades = new Set(Object.values(env.upgrades));
    /** Could a side of this general ever have the object: the general's own upgrade is owned and no other general's is. */
    const reachable = (t: string): boolean => {
      const gate = env.gates[t];
      return gate === undefined || (!gate.without.some((u) => u === own) && gate.needs.every((u) => !allGeneralUpgrades.has(u) || u === own));
    };
    const ros = env.info.factions[g.faction] ?? { units: [], structures: [], exempt: [], abilities: [], hasDetector: false };
    const exempt = new Set(ros.exempt);
    const built = new Set(g.sides.flatMap((s) => Object.keys(s.built)));
    const neverBuilt = [...ros.units, ...ros.structures].filter((t) => !exempt.has(t) && reachable(t) && !built.has(t)).sort();
    const fired: string[] = [];
    for (const a of ros.abilities) {
      if (!reachable(a.template)) continue;
      const held = g.sides.filter((s) => (s.use.heldTicks[a.template] ?? 0) >= HELD_TICKS);
      if (held.length > 0 && !held.some((s) => (s.use.firedBy[a.template] ?? 0) > 0)) fired.push(a.template);
    }
    for (const power of new Set(g.sides.flatMap((s) => Object.keys(s.use.powers)))) {
      if (unitPowers.has(power)) continue;
      if (!g.sides.some((s) => (s.use.powers[power]?.fired ?? 0) > 0)) fired.push(power);
    }
    const cards = [...new Set([...(env.cards[g.faction] ?? []), ...[...ros.units, ...ros.structures].filter(reachable).flatMap((t) => env.gates[t]?.sciences ?? [])])].sort();
    const bought = new Set(g.sides.flatMap((s) => Object.keys(s.scienceList ?? {})));
    const startUpgrades = (g.sides[0]?.startUpgrades ?? []).filter((u) => g.sides.every((s) => s.startUpgrades?.includes(u) === true));
    return { faction: g.faction, general: g.general, sides: g.sides.length, startUpgrades, neverBuilt, neverFired: fired.sort(), cardsNeverBought: cards.filter((c) => !bought.has(c)), cards: cards.length };
  });
}

export interface GeneralReport { pairings: GeneralPairing[]; ranks: RankRow[]; coverage: GeneralCoverage[] }

export function generalReport(results: readonly MatchResult[], env: GeneralEnv): GeneralReport {
  return { pairings: generalPairings(results), ranks: rankTimes(results), coverage: generalCoverage(results, env) };
}

// ---- text
const clock = (ticks: number): string => { const s = Math.floor(ticks / TICKS_PER_SECOND); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const short = (t: string): string => t.replace(/^u2050\./, '');
const listText = (xs: readonly string[]): string => (xs.length === 0 ? 'none' : xs.map(short).join(', '));
const rankCell = (c: RankRow['ranks'][number], sides: number): string => (c.medianTick === null ? `never (0/${sides})` : `${clock(c.medianTick)} (${c.reached}/${sides})`);

/** The report's Generals section. Empty when the run had no side with a general. */
export function generalSection(rep: GeneralReport): string[] {
  if (rep.pairings.length === 0 && rep.coverage.length === 0) return [];
  const L: string[] = ['', '## Generals', '', 'Each side is named by its general (`Argent/skyward`; `Argent/standard` is the faction with none). The computer plays every general, so a number is what the computer does with it (docs/plans/2050-generals-build.md).', ''];
  L.push('### Win rate per general against each opposing faction', '', 'The same table as "Win rate per pairing": A is the side first in alphabetical order; rate = A wins / games with a winner, 95% Wilson interval with its game count.', '');
  L.push('| matchup | games | A | B | draws | A win rate | timeouts | median |', '|---|---|---|---|---|---|---|---|');
  for (const p of rep.pairings) L.push(`| ${p.label} | ${p.games} | ${p.aWins} | ${p.bWins} | ${p.draws} | ${fmtRate(p.aRate)} | ${p.timeouts} | ${mmss(p.medianSeconds)} |`);
  L.push('', '### Game time each promotion rank was reached', '', `Median game time over the sides that reached it, then how many of the side's games did (reached/sides). A game ends when a side falls, so a rank later than the game is not counted. Planned: ${RANKS.map((r) => `rank ${r} at about ${PLANNED_RANK_MINUTES[r]} min`).join(', ')}.`, '');
  L.push(`| side | sides | ${RANKS.map((r) => `rank ${r}`).join(' | ')} |`, `|---|---|${RANKS.map(() => '---').join('|')}|`);
  for (const r of rep.ranks) L.push(`| ${r.side} | ${r.sides} | ${r.ranks.map((c) => rankCell(c, r.sides)).join(' | ')} |`);
  L.push('', '### Per general: never built, never fired, cards never bought', '', 'Never built: the units and structures the general can build (units it gives up and other generals\' additions are left out) that no side of it built. Never fired: abilities held two unit-minutes and not used, and powers a side had that none fired. Cards: sciences bought with purchase points.', '');
  for (const c of rep.coverage) {
    L.push(`- **${sideLabel(c.faction, c.general)}** (${c.sides} sides)`, `  - owned from tick 0: ${listText(c.startUpgrades)}`, `  - never built (${c.neverBuilt.length}): ${listText(c.neverBuilt)}`, `  - never fired (${c.neverFired.length}): ${listText(c.neverFired)}`, `  - cards never bought (${c.cardsNeverBought.length} of ${c.cards}): ${listText(c.cardsNeverBought)}`);
  }
  L.push('');
  return L;
}

/** A few lines for the console: each general's win rates and its rank times. */
export function generalConsole(rep: GeneralReport): string {
  if (rep.pairings.length === 0 && rep.coverage.length === 0) return '';
  const lines = ['generals:', ...rep.pairings.map((p) => `  ${p.label}: ${fmtRate(p.aRate)}`)];
  for (const r of rep.ranks.filter((x) => x.side.includes('/'))) lines.push(`  ${r.side} ranks: ${r.ranks.map((c) => `${c.rank} ${c.medianTick === null ? 'never' : clock(c.medianTick)} (${c.reached}/${r.sides})`).join(', ')}`);
  for (const c of rep.coverage) lines.push(`  ${sideLabel(c.faction, c.general)}: never built ${c.neverBuilt.length}, never fired ${c.neverFired.length}, cards never bought ${c.cardsNeverBought.length} of ${c.cards}`);
  return lines.join('\n');
}
