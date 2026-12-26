// The shared contract of the challenge slices (docs/plans/challenges.md sections 3, 4 and 6).
// Slice A (defs, facts, judge, store) implements it; slice B (shell wiring, list screen, panel)
// and slice C (the look) build against it. Change it only with all three in mind.
import type { MissionDifficulty } from '@threat-command/packs';
import type { FactionKey as ThemeFaction } from '../factions';

export type Medal = 'bronze' | 'silver' | 'gold';

export const MEDALS: readonly Medal[] = ['bronze', 'silver', 'gold'];

export type ChallengeId =
  | 'argent-clean-sweep'
  | 'argent-overwatch'
  | 'kiln-iron-tide'
  | 'kiln-three-fronts'
  | 'fray-headhunter'
  | 'fray-five-finger'
  | 'null-grid-discipline'
  | 'null-consensus';

export type FactionKey = 'argent' | 'kiln' | 'fray' | 'null';

/** The contract's faction as the theme's: `null` is the Null Directive, `null-directive` in the sides and the look. The one mapping for the setup's side, the list and the panel. */
export const themeFaction = (k: FactionKey): ThemeFaction => (k === 'null' ? 'null-directive' : k);

/** The goal kinds of section 3; thresholds are [bronze, silver, gold]. */
export type ChallengeGoal =
  | { kind: 'winMetric'; metric: 'trainedLost' | 'structuresLost' | 'machinesTaken' | 'brownoutSeconds'; better: 'lower' | 'higher'; tiers: readonly [number | null, number, number] }
  | { kind: 'winBy'; tiersSeconds: readonly [number, number, number] }
  | { kind: 'survive'; tiersSeconds: readonly [number, number, number] }
  | { kind: 'killHq'; tiersSeconds: readonly [number, number, number] }
  | { kind: 'hold'; holdSeconds: number; tiersSeconds: readonly [number, number, number] };

/** One challenge. Words (brief, goal line, tier lines) live in content/help/u2050/challenges.md as card `challenge.<id>`. */
export interface ChallengeDef {
  id: ChallengeId;
  /** Menu order, 1..8. */
  order: number;
  faction: FactionKey;
  /** Display name, e.g. "Clean Sweep". */
  name: string;
  /** Difficulty pips, 1..3. */
  pips: 1 | 2 | 3;
  /** Committed core/hero map slug. */
  map: string;
  /** Help card id, `challenge.<id>`. */
  card: string;
  goal: ChallengeGoal;
}

/** What the judge says about the run so far. `earned` only goes up. */
export interface ChallengeVerdict {
  id: ChallengeId;
  earned: Medal | null;
  failed: boolean;
  /** True once nothing more can change (gold reached, the goal's final moment, failure or game over). */
  final: boolean;
  /** The best medal still reachable, or null. */
  reachable: Medal | null;
  /** The value the medal is judged on (count, or game seconds), for the panel and storage. */
  metric: number;
  /** Game seconds elapsed. */
  seconds: number;
  /** A mod changed this game: it earns no medal (`earned` and `reachable` are null). Absent in a stock game. */
  unranked?: true;
}

/** One stored best result. */
export interface ChallengeBest { medal: Medal; metric: number; tick: number; at: number }

/** `gen.2050.challenges`. */
export interface ChallengeStore { v: 1; best: Partial<Record<ChallengeId, ChallengeBest>> }

/** The in-game panel, restyled by slice C. */
export interface ChallengeView {
  show(def: ChallengeDef, verdict: ChallengeVerdict): void;
  collapse(): void;
  /** The result card when the run is final (Keep playing / End). */
  result(def: ChallengeDef, verdict: ChallengeVerdict, best: ChallengeBest | null): void;
  hide(): void;
}

/**
 * What the shell carries to the next launch (replaces D1's `guided` flag). A campaign mission (docs/plans/campaign.md section 4) carries its id and the difficulty chosen, and the
 * general picked when the mission lets you pick one (docs/plans/campaign-act1.md section 5), and the side picked when it lets you pick that (the finale, docs/plans/campaign-act4.md
 * section 3), so Restart and Play again compile the same mission.
 */
export type RunKind = { kind: 'guided' } | { kind: 'challenge'; id: ChallengeId } | { kind: 'mission'; id: string; difficulty: MissionDifficulty; general?: string; side?: string };
