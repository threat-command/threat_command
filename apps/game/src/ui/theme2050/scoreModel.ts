// The score screen as data (WP-4F): the App's end rows (`EndRow`: the stats `StatsTracker` counted, who won, who you are) joined with the setup the game started from (each
// player's faction, difficulty and team), in the columns the screen shows, with the best figure of each "more is better" column marked. Pure.
import type { PlayerStats, Outcome } from '@threat-command/client/ui/endStats';
import { gameClock } from '@threat-command/client/ui/endStats';
import type { SkirmishSlotSetup } from '../../sim/protocol';
import { VICTORY_RULES } from '@threat-command/sim';
import type { VictoryCause } from '@threat-command/sim';
import { factionLookOf } from './factions';
import type { FactionLook } from './factions';

export interface ScoreColumn { key: Exclude<keyof PlayerStats, 'mvp'>; group: 'Units' | 'Structures' | 'Money'; label: string; /** A bigger number is the better one (Lost is not). */ more: boolean }

export const COLUMNS: readonly ScoreColumn[] = [
  { key: 'unitsBuilt', group: 'Units', label: 'Built', more: true },
  { key: 'unitsLost', group: 'Units', label: 'Lost', more: false },
  { key: 'unitsKilled', group: 'Units', label: 'Destroyed', more: true },
  { key: 'structuresBuilt', group: 'Structures', label: 'Built', more: true },
  { key: 'structuresLost', group: 'Structures', label: 'Lost', more: false },
  { key: 'structuresKilled', group: 'Structures', label: 'Destroyed', more: true },
  { key: 'moneyEarned', group: 'Money', label: 'Earned', more: true },
];

export interface EndRowLike { player: number; name: string; color: string; stats: PlayerStats; winner: boolean; you: boolean }

export interface ScoreRow {
  player: number;
  /** "You", or the AI's difficulty ("Hard AI"). */
  who: string;
  faction: FactionLook | null;
  team: number;
  color: string;
  you: boolean;
  winner: boolean;
  values: number[];
  /** Per column: this row has the column's best figure (only "more is better" columns, and only above zero). */
  best: boolean[];
}

/**
 * Built counts what a side produced (units trained, structures its builders finished) and Lost counts everything it lost, so a side that lost its first builder and headquarters has more
 * lost than built. The score screen says so under the table when a row of it does.
 */
export const LOST_NOTE = 'Built does not count what a side started with, captured or was given, so Lost can be higher.';
export const lostOverBuilt = (rows: readonly EndRowLike[]): boolean => rows.some(({ stats: s }) => s.unitsLost > s.unitsBuilt || s.structuresLost > s.structuresBuilt);

const DIFFICULTY: Readonly<Record<string, string>> = { easiest: 'Easiest AI', easy: 'Easy AI', normal: 'Medium AI', hard: 'Hard AI' };
/** An AI player by its level, as the setup names it ("Medium AI"); "AI" when the level is not known. */
export const aiName = (difficulty: string | null | undefined): string => (difficulty === null || difficulty === undefined ? 'AI' : DIFFICULTY[difficulty] ?? 'AI');

/** Rows in player order. `slots` is the game's setup (player n is slot n - 1); without it the App's own name stands. */
export function scoreRows(rows: readonly EndRowLike[], slots: readonly SkirmishSlotSetup[] | null): ScoreRow[] {
  const out = rows.map((r): ScoreRow => {
    const slot = slots?.[r.player - 1];
    const who = r.you ? 'You' : slot !== undefined ? aiName(slot.difficulty) : r.name;
    return {
      player: r.player, who, faction: factionLookOf(slot?.faction ?? null), team: slot?.team ?? 0, color: r.color, you: r.you, winner: r.winner,
      values: COLUMNS.map((c) => r.stats[c.key]), best: COLUMNS.map(() => false),
    };
  });
  COLUMNS.forEach((c, k) => {
    if (!c.more) return;
    const top = Math.max(0, ...out.map((r) => r.values[k] ?? 0));
    if (top <= 0) return;
    for (const r of out) if (r.values[k] === top) r.best[k] = true;
  });
  return out;
}

/** How a match ended, in the score screen's words (ways to win): one line for a victory and one for a defeat per cause. The hold time is the sim's (`VICTORY_RULES`). */
export const CAUSE_LINES: Readonly<Record<VictoryCause, { victory: string; defeat: string }>> = {
  annihilation: { victory: 'Every enemy base is destroyed', defeat: 'Your last base building fell' },
  surrender: { victory: 'The enemy surrendered', defeat: 'You surrendered' },
  decapitation: { victory: 'Every enemy headquarters is destroyed', defeat: 'Your headquarters was destroyed' },
  mission: { victory: 'Mission complete', defeat: 'Mission failed' },
  domination: { victory: `Your side held every objective for ${gameClock(VICTORY_RULES.dominationHoldSeconds * 30)}`, defeat: `The enemy held every objective for ${gameClock(VICTORY_RULES.dominationHoldSeconds * 30)}` },
};

/**
 * The score screen's title and the line under it: Victory or Defeat, then how it ended (`cause`, ways to win) and the game time: "You surrendered · Game time 9:12". With no cause (the
 * Zero Hour game, and every path from before ways to win) the line is the game time alone, as it always was.
 */
export function headline(outcome: Outcome, tick: number, cause?: VictoryCause): { title: string; tone: 'victory' | 'defeat'; sub: string } {
  const how = cause === undefined ? null : CAUSE_LINES[cause]?.[outcome] ?? null;
  return { title: outcome === 'victory' ? 'Victory' : 'Defeat', tone: outcome, sub: `${how === null ? '' : `${how} · `}Game time ${gameClock(tick)}` };
}

/**
 * The cause the score screen words: the game's, except that a person who fell before the game ended keeps their own (a player who surrendered and whose ally then fell reads "You
 * surrendered", not how the ally fell). `own` is the person's own defeat when one was reported before the game ended, null when none was; its cause may be absent like the game's.
 */
export function causeShown(outcome: Outcome, game: VictoryCause | undefined, own: { cause: VictoryCause | undefined } | null): VictoryCause | undefined {
  return outcome === 'defeat' && own !== null ? own.cause : game;
}

/** `$12,400` style money and plain counts. */
export const formatValue = (c: ScoreColumn, v: number): string => (c.key === 'moneyEarned' ? `$${Math.trunc(v).toLocaleString('en-US')}` : String(v));
