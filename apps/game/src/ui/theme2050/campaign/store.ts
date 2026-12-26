// The campaign's progress (docs/plans/campaign.md section 4): `gen.2050.campaign` = `{ v: 1, last?, missions: { [id]: { done, difficulty, bestTime, at, side? } } }`. `last` is the
// difficulty the player last started a mission on (the briefing opens on it). `side` is the side a mission that lets you pick one (`sides`, the finale) was won with
// (docs/plans/campaign-act4.md section 3, E3): optional, so progress written before it reads as it did, and a reader that does not know it keeps the rest of the entry. The decoder
// and the merge are pure; `loadCampaign` / `saveCampaign` in `src/settings.ts` do the storage. A damaged value reads as nothing played, and one bad entry never costs the others.
// Only a win is written.
import { MISSION_DIFFICULTIES } from '@threat-command/packs';
import type { MissionDifficulty } from '@threat-command/packs';

export interface MissionProgress {
  done: true;
  /** The hardest difficulty the mission was won on. */
  difficulty: MissionDifficulty;
  /** The fastest win on that difficulty, in game seconds. */
  bestTime: number;
  /** When that result was set (ms since the epoch). */
  at: number;
  /** The side that result was won with, for a mission that lets you pick one (`sides`); absent for every other mission. */
  side?: string;
}

export interface CampaignStore {
  v: 1;
  /** The difficulty last started; absent before the first mission. */
  last?: MissionDifficulty;
  missions: Record<string, MissionProgress>;
}

export const emptyCampaign = (): CampaignStore => ({ v: 1, missions: {} });

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
/** A side as the store keeps it: a faction key (`kiln`, `null-directive`). Anything else is dropped from the entry, never the entry itself. */
const isSide = (x: unknown): x is string => typeof x === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(x);
export const isDifficulty = (x: unknown): x is MissionDifficulty => typeof x === 'string' && (MISSION_DIFFICULTIES as readonly string[]).includes(x);

/** The stored text as a store: bad JSON, the wrong `v`, a malformed entry or an unknown difficulty are dropped. Ids are kept as they are (a mission removed later simply never shows). */
export function decodeCampaign(text: string | null): CampaignStore {
  if (text === null) return emptyCampaign();
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return emptyCampaign(); }
  if (raw === null || typeof raw !== 'object' || (raw as { v?: unknown }).v !== 1) return emptyCampaign();
  const { last, missions } = raw as { last?: unknown; missions?: unknown };
  const out: CampaignStore = { v: 1, missions: {} };
  if (isDifficulty(last)) out.last = last;
  if (missions === null || typeof missions !== 'object' || Array.isArray(missions)) return out;
  for (const [id, e] of Object.entries(missions)) {
    if (id === '' || e === null || typeof e !== 'object') continue;
    const { done, difficulty, bestTime, at, side } = e as Record<string, unknown>;
    if (done !== true || !isDifficulty(difficulty) || !isNum(bestTime) || !isNum(at)) continue;
    out.missions[id] = { done: true, difficulty, bestTime, at, ...(isSide(side) ? { side } : {}) };
  }
  return out;
}

export const encodeCampaign = (s: CampaignStore): string => JSON.stringify({ v: 1, ...(s.last === undefined ? {} : { last: s.last }), missions: s.missions });

const rank = (d: MissionDifficulty): number => MISSION_DIFFICULTIES.indexOf(d);

/** The better of the stored win and a new one: the harder difficulty, or on the same one the faster time; a slower or easier win never overwrites a better one. The record is kept whole, its side with it. */
export function mergeProgress(old: MissionProgress | undefined, win: MissionProgress): MissionProgress {
  if (old === undefined) return win;
  if (rank(win.difficulty) !== rank(old.difficulty)) return rank(win.difficulty) > rank(old.difficulty) ? win : old;
  return win.bestTime < old.bestTime ? win : old;
}

/** The store with a win recorded; `side` is the side it was won with, for a mission that lets you pick one. */
export function withWin(s: CampaignStore, id: string, difficulty: MissionDifficulty, seconds: number, at: number, side?: string): CampaignStore {
  const win: MissionProgress = { done: true, difficulty, bestTime: Math.max(0, Math.floor(seconds)), at, ...(side === undefined ? {} : { side }) };
  return { ...s, missions: { ...s.missions, [id]: mergeProgress(s.missions[id], win) } };
}

/** The store with the difficulty last started. */
export const withLast = (s: CampaignStore, difficulty: MissionDifficulty): CampaignStore => ({ ...s, last: difficulty });
