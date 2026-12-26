// The general's promotion panel as data (Milestone 6b plan 7): the rank and the skill-point bar, the faction's three science-purchase sets by rank (1, 3, 5) with the real
// cameos, and the cell state each purchase button is in. The states are the sim's verdicts (`scienceStatus`) read back, never recomputed (decision M5-D1).
import type { BattlePlanKind, RankDef } from '@threat-command/sim';
import type { ImageRef } from './atlas';
import type { CameoBook, Label } from './cameoBook';
import { fallbackName, parseLabel } from './cameoBook';
import type { ButtonInfo } from './controlBarModel';

/** What the sim worker posts for the player-level buttons: the three purchase sets, the shortcut bar and the rank thresholds. */
export interface PanelState {
  purchase: { rank: 1 | 2 | 3 | 4 | 5; commandSet: string; buttons: ButtonInfo[] }[];
  shortcuts: ButtonInfo[];
  ranks: { level: number; skillPointsNeeded: number }[];
  /** The player's battle plan from the sim's modules (no `battlePlanChanged` event is emitted): the plan active, the one pending, the objects that hold the module. */
  battlePlan?: { active: BattlePlanKind | null; pending: BattlePlanKind | null; sources: number[] } | null;
}

export const EMPTY_PANEL: PanelState = { purchase: [], shortcuts: [], ranks: [] };

/** The player's numbers the panel draws (`PlayerBlock` of the snapshot). */
export interface PlayerRankFacts { rank: number; skillPoints: number; sciencePurchasePoints: number }

/**
 * `owned`: bought. `available`: buyable now. `locked`: a prerequisite is missing. `noPoints`: buyable but the player has too few points. `rankLocked`: the set opens at a higher rank.
 * `excluded` (2050 promotion cards, FI-7): the player took this card's rival, so the sim refuses it for the rest of the game.
 */
export type SciencePhase = 'owned' | 'available' | 'locked' | 'noPoints' | 'rankLocked' | 'excluded';

export function sciencePhase(b: Pick<ButtonInfo, 'state' | 'reason'>): SciencePhase {
  if (b.state === 'active') return 'available';
  if (b.state === 'hidden') return 'rankLocked';
  switch (b.reason) {
    case 'alreadyOwned': return 'owned';
    case 'noPurchasePoints': return 'noPoints';
    case 'excluded': return 'excluded';
    default: return 'locked';
  }
}

export interface PromotionCell {
  slot: number;
  command: string;
  science: string;
  label: Label;
  image: ImageRef | null;
  phase: SciencePhase;
  cost: number | null;
  /** Clickable: only an `available` science. A `noPoints` one is refused by the sim with a reason, so it is shown disabled. */
  enabled: boolean;
  tooltip: string | null;
  /** The names of the cards this one excludes, found on the panel (2050: its rival, which taking this one locks); empty for a Zero Hour science. */
  rivals: string[];
  /** On an `excluded` card: the name of the rival the player took ("you took Relay Drop"); null otherwise. */
  takenRival: string | null;
}

export interface PromotionSet {
  rank: 1 | 2 | 3 | 4 | 5;
  open: boolean;
  cells: PromotionCell[];
  /** The set's place on the panel, from 1: a 2050 promotion level ("Level 1" opens at Rank 2). */
  level: number;
  /** A choose-one set (2050 cards): its cells exclude each other, so the panel draws them as a choice. Never true for Zero Hour. */
  choice: boolean;
  /** The rank that opens the set, by name, and the skill points it needs (null when the ruleset has no threshold for it). */
  rankLabel: string;
  skillPointsNeeded: number | null;
}

export interface PromotionView {
  rank: number;
  rankLabel: string;
  skillPoints: number;
  /** Skill points where this rank started and where the next starts; `next` is null at the top rank. */
  from: number;
  next: number | null;
  /** The next rank's name, or null at the top rank. */
  nextRankLabel: string | null;
  /** 0..1 progress to the next rank; 1 at the top rank. */
  fraction: number;
  purchasePoints: number;
  sets: PromotionSet[];
  /** Every set is a choose-one set: the 2050 card panel. False for Zero Hour, whose panel stays the rank grid. */
  cards: boolean;
}

export function rankLabel(book: CameoBook, rank: number): string {
  return book.string(`INI:RankLevel${rank}`) ?? `Rank ${rank}`;
}

export function buildPromotion(panel: PanelState, facts: PlayerRankFacts, book: CameoBook): PromotionView {
  const byLevel = new Map<number, number>(panel.ranks.map((r) => [r.level, r.skillPointsNeeded]));
  const from = byLevel.get(facts.rank) ?? 0;
  const next = byLevel.get(facts.rank + 1) ?? null;
  const fraction = next === null ? 1 : Math.max(0, Math.min(1, (facts.skillPoints - from) / Math.max(1, next - from)));
  const excludesOf = new Map<string, readonly string[]>();
  const sets = panel.purchase.map((set, i): PromotionSet => {
    const cells = set.buttons.flatMap((b): PromotionCell[] => {
      const science = b.science?.id;
      if (science === undefined) return [];
      excludesOf.set(science, b.science?.excludes ?? []);
      const art = book.command(b.command);
      const phase = sciencePhase(b);
      return [{
        slot: b.slot, command: b.command, science, phase,
        label: art.label ?? parseLabel(fallbackName(science.replace(/^.*?\./, ''))),
        image: art.image, cost: b.science?.cost ?? null, enabled: phase === 'available', tooltip: art.tooltip, rivals: [], takenRival: null,
      }];
    });
    // a choose-one set: two or more cards, each excluding another card of the same set (the sim's `excludes`, symmetric by the rules validator)
    const ids = new Set(cells.map((c) => c.science));
    const choice = cells.length >= 2 && cells.every((c) => (excludesOf.get(c.science) ?? []).some((x) => x !== c.science && ids.has(x)));
    return { rank: set.rank, open: facts.rank >= set.rank, cells, level: i + 1, choice, rankLabel: rankLabel(book, set.rank), skillPointsNeeded: byLevel.get(set.rank) ?? null };
  });
  // each card's rivals by name, and on a refused card the rival the player holds (the sim said `excluded`; the panel only names it)
  const all = sets.flatMap((s) => s.cells);
  for (const c of all) {
    const rivals = all.filter((o) => o !== c && (excludesOf.get(c.science) ?? []).includes(o.science));
    c.rivals = rivals.map((o) => o.label.text);
    if (c.phase === 'excluded') c.takenRival = rivals.find((o) => o.phase === 'owned')?.label.text ?? null;
  }
  return {
    rank: facts.rank, rankLabel: rankLabel(book, facts.rank), skillPoints: facts.skillPoints, from, next, nextRankLabel: next === null ? null : rankLabel(book, facts.rank + 1),
    fraction, purchasePoints: facts.sciencePurchasePoints, sets, cards: sets.length > 0 && sets.every((s) => s.choice),
  };
}

/** The rank thresholds of a ruleset's `RankDef`s for the panel state. */
export const ranksOf = (defs: Iterable<RankDef>): PanelState['ranks'] => [...defs].map((r) => ({ level: r.level, skillPointsNeeded: r.skillPointsNeeded })).sort((a, b) => a.level - b.level);

/** The notice when a purchase point arrives (the count rose; `previous` null is the first look at it): it names the button that opens the panel, or null when nothing new. */
export function promotionPointNotice(book: CameoBook, rank: number, previous: number | null, points: number): string | null {
  return points > (previous ?? 0) ? `Promotion available \u2014 click ${rankLabel(book, rank)}` : null;
}

/** The toast text when the rank rose (`rankChanged`), or null when it did not. */
export function promotionToast(book: CameoBook, previous: number, current: number): string | null {
  return current > previous ? `Promoted to ${rankLabel(book, current)}` : null;
}
