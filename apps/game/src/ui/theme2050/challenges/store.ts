// The stored best results of the challenges (docs/plans/challenges.md section 3): `gen.2050.challenges` = `{ v: 1, best: { [id]: { medal, metric, tick, at } } }`. The decoder, the merge and
// the totals are pure; `loadChallenges` / `saveChallenges` in `src/settings.ts` do the storage. A damaged value reads as nothing earned, and one bad entry never costs the others.
import { CHALLENGES } from './defs';
import { MEDALS } from './types';
import type { ChallengeBest, ChallengeDef, ChallengeId, ChallengeStore, Medal } from './types';

const KNOWN = new Set<string>(CHALLENGES.map((c) => c.id));
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

export const emptyChallenges = (): ChallengeStore => ({ v: 1, best: {} });

/** The stored text as a store: bad JSON, the wrong `v`, an unknown id, an unknown medal or a malformed entry are dropped. */
export function decodeChallenges(text: string | null): ChallengeStore {
  if (text === null) return emptyChallenges();
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return emptyChallenges(); }
  if (raw === null || typeof raw !== 'object' || (raw as { v?: unknown }).v !== 1) return emptyChallenges();
  const best = (raw as { best?: unknown }).best;
  if (best === null || typeof best !== 'object' || Array.isArray(best)) return emptyChallenges();
  const out: ChallengeStore['best'] = {};
  for (const [id, e] of Object.entries(best)) {
    if (!KNOWN.has(id) || e === null || typeof e !== 'object') continue;
    const { medal, metric, tick, at } = e as Record<string, unknown>;
    if (typeof medal !== 'string' || !MEDALS.includes(medal as Medal) || !isNum(metric) || !isNum(tick) || !isNum(at)) continue;
    out[id as ChallengeId] = { medal: medal as Medal, metric, tick, at };
  }
  return { v: 1, best: out };
}

export const encodeChallenges = (s: ChallengeStore): string => JSON.stringify({ v: 1, best: s.best });

/** Whether a smaller metric is the better one: win-by-count goals say so themselves, and a time to reach is better shorter; the time survived is better longer. */
const lowerIsBetter = (def: ChallengeDef): boolean => (def.goal.kind === 'winMetric' ? def.goal.better === 'lower' : def.goal.kind !== 'survive');

/** The better of the stored result and a new one: the higher medal, or on a tie the better metric; a worse run never overwrites a better one, and an equal one keeps the old. */
export function mergeBest(def: ChallengeDef, old: ChallengeBest | undefined, result: ChallengeBest): ChallengeBest {
  if (old === undefined) return result;
  const a = MEDALS.indexOf(old.medal);
  const b = MEDALS.indexOf(result.medal);
  if (b !== a) return b > a ? result : old;
  const better = lowerIsBetter(def) ? result.metric < old.metric : result.metric > old.metric;
  return better ? result : old;
}

export interface ChallengeTotals { gold: number; silver: number; bronze: number; tried: number; total: number }

/** The medal count of a store (the profile's one row, and the list screen's header). */
export function challengeTotals(best: ChallengeStore['best']): ChallengeTotals {
  const t: ChallengeTotals = { gold: 0, silver: 0, bronze: 0, tried: 0, total: CHALLENGES.length };
  for (const c of CHALLENGES) {
    const b = best[c.id];
    if (b === undefined) continue;
    t[b.medal]++;
    t.tried++;
  }
  return t;
}
