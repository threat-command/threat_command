// Income by reason and income after the stashes run out (plan 2050-long-term-income §5, track A). Pure functions over the per-minute samples of `MatchResult`s.
import type { MatchResult } from './match';
import { STALL_FROM } from './record';
import type { MinuteSample } from './record';

/** The window after the stash runs out: the minutes after the one in which the side's in-reach stock read 0. */
export const POST_STASH_MINUTES = 5;

const median = (xs: readonly number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};
const sumOf = (m: MinuteSample): number => Object.values(m.income ?? {}).reduce((n, v) => n + v, 0);
const byName = (x: [string, number], y: [string, number]): number => (x[0] < y[0] ? -1 : 1);

/**
 * The first minute at whose end a side that had stock within reach earlier has a supply centre and none in reach: the minute its in-reach stock reached 0.
 * In reach = a stocked warehouse within a harvester's scan distance of one of the side's supply centres (`stockLeft`, which does not need a living harvester, so a side whose harvesters died is not "out" while a stash remains).
 * A run recorded without `stockLeft` falls back to the harvester-based `stock` flag, and then a side with no harvester left does not count. Null when the stock never ran out (or the side never had any).
 */
export function stockOutMinute(minutes: readonly MinuteSample[]): number | null {
  let had = false;
  for (const m of minutes) {
    if (m.stockLeft !== undefined && m.stockLeft !== null) {
      if (m.stockLeft > 0) had = true;
      else if (had && m.minute >= STALL_FROM && m.centres > 0) return m.minute;
      continue;
    }
    if (m.stock) had = true;
    else if (had && m.minute >= STALL_FROM && m.centres > 0 && m.harvesters > 0) return m.minute;
  }
  return null;
}

/**
 * The first minute at whose end a side with a supply centre has no stocked warehouse within the harvester's own (unscaled) scan distance of any centre, after a minute that had one: its home stock ran out (tuning plan step 0, §5.4).
 * The AI's scan distance is doubled and spans a small map, so `stockOutMinute` almost never fires; this one fires when the home dock is spent. Null for a run recorded without `homeStock`.
 */
export function homeStockOutMinute(minutes: readonly MinuteSample[]): number | null {
  let had = false;
  for (const m of minutes) {
    if (m.homeStock === undefined || m.homeStock === null) continue;
    if (m.homeStock > 0) had = true;
    else if (had && m.minute >= STALL_FROM && m.centres > 0) return m.minute;
  }
  return null;
}
/** The money reasons that are a faction's own long-term source: the Argent and Kiln exchange (Drop Pad, furnaces), the Null Directive's lease, and the Fray salvage. Not `ai`, `refund` or the rest. */
export const SOURCE_REASONS: readonly string[] = ['exchange', 'salvage'];

/** A side whose supply stays at 0 for at least this many sampled minutes at the end of its game counts as "supply stopped". */
export const DRY_MINUTES = 3;
/**
 * The last minute in which the side delivered any supply, when it delivered nothing in every later sampled minute (at least DRY_MINUTES of them): the minute its supply stopped for good.
 * It does not say why: the stock may be out, or the harvesters dead and not replaced (the scan distance of an AI harvester spans a whole small map, so stock in reach rarely reaches 0 while a contested dock is left). Null when the side still delivered at the end, or never did.
 */
export function supplyStopMinute(minutes: readonly MinuteSample[]): number | null {
  let last = -1;
  minutes.forEach((m, i) => { if (m.supply > 0) last = i; });
  if (last < 0 || minutes.length - 1 - last < DRY_MINUTES) return null;
  return (minutes[last] as MinuteSample).minute;
}

/** One side's source money per minute over the window after its home stock ran out (`SOURCE_REASONS` only), for a side that still held a victory structure at the end of its game. */
export interface HomeOutSide { outMinute: number; minutes: number; total: number; byReason: Record<string, number> }
export function homeOutOf(minutes: readonly MinuteSample[], standing: { victoryStructures: number } | null): HomeOutSide | null {
  const out = homeStockOutMinute(minutes);
  if (out === null) return null;
  const last = minutes[minutes.length - 1];
  if ((standing?.victoryStructures ?? last?.victoryStructures ?? 0) <= 0) return null;
  const win = minutes.filter((m) => m.minute > out && m.minute <= out + POST_STASH_MINUTES);
  if (win.length === 0) return null;
  const byReason: Record<string, number> = {};
  for (const r of SOURCE_REASONS) byReason[r] = win.reduce((n, m) => n + (m.income?.[r] ?? 0), 0) / win.length;
  return { outMinute: out, minutes: win.length, total: SOURCE_REASONS.reduce((n, r) => n + (byReason[r] as number), 0), byReason };
}
export interface FactionHomeOut {
  faction: string;
  sides: number;
  /** Sides whose home stock ran out, and of those the standing sides with a window. */
  emptied: number;
  withWindow: number;
  medianOutMinute: number | null;
  /** Median over the windows of the source's money per minute, and the sides whose window paid anything. */
  medianSource: number | null;
  paying: number;
  perMinute: Record<string, number>;
}

/** One side's income per minute over the window after its stash ran out. */
export interface PostStashSide { outMinute: number; minutes: number; total: number; supply: number; other: number; byReason: Record<string, number> }
/** Null when the stash did not run out or no sampled minute followed it. */
export function postStashOf(minutes: readonly MinuteSample[], at: (m: readonly MinuteSample[]) => number | null = stockOutMinute): PostStashSide | null {
  const out = at(minutes);
  if (out === null) return null;
  const win = minutes.filter((m) => m.minute > out && m.minute <= out + POST_STASH_MINUTES);
  if (win.length === 0) return null;
  const byReason: Record<string, number> = {};
  for (const m of win) for (const [r, v] of Object.entries(m.income ?? {})) byReason[r] = (byReason[r] ?? 0) + v / win.length;
  const total = win.reduce((n, m) => n + sumOf(m), 0) / win.length;
  const supply = byReason.supply ?? 0;
  return { outMinute: out, minutes: win.length, total, supply, other: total - supply, byReason };
}

export interface FactionIncome {
  faction: string;
  sides: number;
  /** Sampled minutes over all the faction's sides. */
  minutes: number;
  /** Mean money per sampled minute by reason, over every minute of every side, and the sum of them. */
  perMinute: Record<string, number>;
  total: number;
}
export interface FactionAfterStash {
  faction: string;
  sides: number;
  /** Sides whose in-reach stock reached 0 (in the supply-stopped table: whose supply stopped for good), and the median minute it did. */
  emptied: number;
  medianOutMinute: number | null;
  /** Of those, the sides with at least one sampled minute after it (the rest ended first). */
  withWindow: number;
  /** Median over those sides of income per minute in the window: all reasons, supply, and everything else. */
  medianTotal: number | null;
  medianSupply: number | null;
  medianOther: number | null;
  /** Sides whose window paid something besides supply. */
  payingSides: number;
  /** Mean money per minute in the window by reason, over the sides with a window. */
  perMinute: Record<string, number>;
}

/** Per faction, over its sides in cross-faction games (as `economyOf`): income by reason, income after the stock ran out, and income after the supply stopped. */
export function incomeOf(results: readonly MatchResult[]): { income: FactionIncome[]; afterStash: FactionAfterStash[]; afterSupplyStop: FactionAfterStash[]; afterHomeOut: FactionHomeOut[] } {
  type Acc = { sides: number; minutes: number; byReason: Record<string, number>; stash: PostStashSide[]; stashOut: number[]; stop: PostStashSide[]; stopAt: number[]; home: HomeOutSide[]; homeAt: number[] };
  const acc = new Map<string, Acc>();
  for (const r of results) {
    if (r.spec.factions[0] === r.spec.factions[1]) continue;
    for (const i of [0, 1] as const) {
      const side = r.recording.sides[i];
      if (side === undefined) continue;
      const a = acc.get(r.spec.factions[i]) ?? { sides: 0, minutes: 0, byReason: {}, stash: [], stashOut: [], stop: [], stopAt: [], home: [], homeAt: [] };
      acc.set(r.spec.factions[i], a);
      a.sides++;
      a.minutes += side.minutes.length;
      for (const m of side.minutes) for (const [k, v] of Object.entries(m.income ?? {})) a.byReason[k] = (a.byReason[k] ?? 0) + v;
      const out = stockOutMinute(side.minutes);
      if (out !== null) a.stashOut.push(out);
      const w = postStashOf(side.minutes);
      if (w !== null) a.stash.push(w);
      const homeOut = homeStockOutMinute(side.minutes);
      if (homeOut !== null) a.homeAt.push(homeOut);
      const h = homeOutOf(side.minutes, side.standing);
      if (h !== null) a.home.push(h);
      const stop = supplyStopMinute(side.minutes);
      if (stop !== null) a.stopAt.push(stop);
      const d = postStashOf(side.minutes, supplyStopMinute);
      if (d !== null) a.stop.push(d);
    }
  }
  const sorted = [...acc.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1));
  const income: FactionIncome[] = sorted.map(([faction, a]) => {
    const perMinute = Object.fromEntries(Object.entries(a.byReason).sort(byName).map(([k, v]) => [k, a.minutes === 0 ? 0 : v / a.minutes]));
    return { faction, sides: a.sides, minutes: a.minutes, perMinute, total: Object.values(perMinute).reduce((n, v) => n + v, 0) };
  });
  const table = (faction: string, sides: number, at: number[], windows: PostStashSide[]): FactionAfterStash => {
    const perMinute: Record<string, number> = {};
    for (const w of windows) for (const [k, v] of Object.entries(w.byReason)) perMinute[k] = (perMinute[k] ?? 0) + v / windows.length;
    return {
      faction, sides, emptied: at.length, medianOutMinute: median(at), withWindow: windows.length,
      medianTotal: median(windows.map((w) => w.total)), medianSupply: median(windows.map((w) => w.supply)), medianOther: median(windows.map((w) => w.other)),
      payingSides: windows.filter((w) => w.other > 0).length, perMinute: Object.fromEntries(Object.entries(perMinute).sort(byName)),
    };
  };
  const afterHomeOut: FactionHomeOut[] = sorted.map(([faction, a]) => {
    const perMinute: Record<string, number> = {};
    for (const r of SOURCE_REASONS) perMinute[r] = a.home.length === 0 ? 0 : a.home.reduce((n, w) => n + (w.byReason[r] ?? 0), 0) / a.home.length;
    return { faction, sides: a.sides, emptied: a.homeAt.length, withWindow: a.home.length, medianOutMinute: median(a.homeAt), medianSource: median(a.home.map((w) => w.total)), paying: a.home.filter((w) => w.total > 0).length, perMinute };
  });
  return { income, afterHomeOut, afterStash: sorted.map(([f, a]) => table(f, a.sides, a.stashOut, a.stash)), afterSupplyStop: sorted.map(([f, a]) => table(f, a.sides, a.stopAt, a.stop)) };
}
