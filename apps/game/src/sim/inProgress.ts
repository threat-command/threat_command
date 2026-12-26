// "Start in progress" (docs/decisions.md "Start in progress"): the 2050 skirmish setup's stage choice as data, and the rules for a fast-forward that ends before its tick. A start in progress
// plays the match headless with a controller on the person's side as well (`SkirmishSetup.prelude`), up to a stage, then hands the side over. Pure: no sim, no DOM.
import type { Difficulty } from '@threat-command/sim';
import type { AiLevel } from '@threat-command/client/ui/skirmishSetup';
import type { RestorePlan, SkirmishSlotSetup } from './protocol';

/** Game ticks in a game-minute. */
/** "Limit Superweapons" for every 2050 skirmish: one superweapon per player (Zero Hour's option, one of each limited superweapon). Zero Hour's stock setting is off; the 2050 setup has no toggle yet, so the 2050 game sets it. The page's start and the test-save script's start both read it: it is hashed into the game, so a start without it plays (and hashes) a different world. */
export const SUPERWEAPON_LIMIT_2050 = 1;

export const TICKS_PER_MINUTE = 1800;

/** The stage choices of the setup screen. `minutes` is how far the game is played before the person takes over. */
export const STAGES: readonly { id: 'early' | 'mid' | 'late'; label: string; minutes: number }[] = [
  { id: 'early', label: 'Early', minutes: 5 },
  { id: 'mid', label: 'Mid', minutes: 12 },
  { id: 'late', label: 'Late', minutes: 20 },
];

/** A custom stage's bounds, in game-minutes. */
export const MIN_STAGE_MINUTES = 2;
export const MAX_STAGE_MINUTES = 45;

/** A stage as the setup stores it: whole minutes within bounds, or null (a new game). */
export function stageOf(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const m = Math.round(v);
  return m >= MIN_STAGE_MINUTES && m <= MAX_STAGE_MINUTES ? m : null;
}

export const ticksOfMinutes = (minutes: number): number => Math.round(minutes * TICKS_PER_MINUTE);

/** "12:00" style clock of a tick count. */
export function clockOf(ticks: number): string {
  const s = Math.floor(ticks / 30);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The sim has three levels: the 2050 game's Easiest runs Easy's AI (its bonuses and smaller teams come from `SkirmishSetup.assist`). */
export const simLevel = (level: AiLevel | null): Difficulty | null => (level === 'easiest' ? 'easy' : level);

const RANK: Readonly<Record<AiLevel, number>> = { easiest: -1, easy: 0, normal: 1, hard: 2 };

/**
 * The controller that plays the person's side up to the handover is as strong as the strongest AI of the match, so the side arrives about level with the opponents (a Hard match gets a
 * Hard opening). A match with no AI slot (nobody to fight) gets Normal.
 */
export function preludeDifficulty(slots: readonly Pick<SkirmishSlotSetup, 'kind' | 'difficulty'>[]): Difficulty {
  let best: AiLevel | null = null;
  for (const s of slots) if (s.kind === 'ai' && s.difficulty !== null && (best === null || RANK[s.difficulty] > RANK[best])) best = s.difficulty;
  return simLevel(best) ?? 'normal';
}

/** What a start in progress is played with: the tick of the handover, the controller's difficulty and the sim seed (the seed decides what happens in the opening). */
export interface Opening { ticks: number; difficulty: Difficulty; seed: number; /** The AIs hold their attacks until the handover (`SkirmishSetup.prelude.quiet`). */ quiet?: boolean }

/** The `SkirmishSetup.prelude` of an opening (the seed is the game's, not the prelude's). */
export const preludeOf = (o: Opening): { ticks: number; difficulty: Difficulty; quiet?: boolean } => ({ ticks: o.ticks, difficulty: o.difficulty, ...(o.quiet === true ? { quiet: true } : {}) });

/** One fast-forward that ended before its tick (the person's side was defeated, or the game decided). */
export interface Wipe { seed: number; ticks: number; at: number }

/** Seeds tried at the chosen stage before the stage is shortened. */
export const SEED_TRIES = 3;
/** The shortest opening worth handing over. */
export const MIN_OPENING_TICKS = 3 * TICKS_PER_MINUTE;

/**
 * The next opening to try after `wipes` (every earlier attempt, in order), or null when none is worth trying. The first attempts keep the stage and change the seed; after `SEED_TRIES` of
 * them the stage is shortened to 70 % of the furthest any got, on that attempt's own seed (the game is the same up to that tick, so it cannot be wiped before it), rounded down to
 * 30 game-seconds. `earlier` says the stage was shortened.
 */
export function nextOpening(first: Opening, wipes: readonly Wipe[]): { opening: Opening; earlier: boolean } | null {
  if (wipes.length < SEED_TRIES) return { opening: { ...first, seed: first.seed + wipes.length }, earlier: false };
  if (wipes.length > SEED_TRIES) return null;
  const furthest = wipes.reduce((a, b) => (b.at > a.at ? b : a));
  const ticks = Math.floor((furthest.at * 0.7) / 900) * 900;
  if (ticks < MIN_OPENING_TICKS) return null;
  return { opening: { ...first, seed: furthest.seed, ticks }, earlier: true };
}

/** What the page tells the person when the opening had to be played again or shortened. Empty when it went first time. */
export function openingNote(first: Opening, final: Opening, wipes: readonly Wipe[]): string {
  if (wipes.length === 0) return '';
  const w = wipes.map((x) => clockOf(x.at)).join(', ');
  if (final.ticks < first.ticks) return `Your side was defeated at ${w} in the simulated opening, so the game starts at ${clockOf(final.ticks)} instead of ${clockOf(first.ticks)}.`;
  return `Your side was defeated at ${w} in the simulated opening; the game was simulated again from another seed.`;
}

/** The restore plan of a new game's fast-forward to `ticks` (nothing to verify, nothing to feed). */
export function freshPlan(ticks: number): RestorePlan {
  return { tick: ticks, log: [], pending: [], checkpoints: [], hash: '', controllersHash: '', contentHash: '', fresh: true };
}

/** The progress message of the fast-forward, tick counts as the load screen's model reads them back (`Playing the opening 8100/21600`). */
export const openingMessage = (tick: number, of: number): string => `Playing the opening ${tick}/${of}`;
