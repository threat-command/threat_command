// The power shortcut bar as data (Milestone 6b plan 7): one cell per button of the faction's `powerShortcutSet` (ten slots), with the sim's verdict, the cameo and the
// recharge readout of the player's best module of that power. A ready power flashes once when `specialPowerReady` arrives. Pure.
import type { BattlePlanKind, PowerView, SimEvent } from '@threat-command/sim';
import type { ImageRef } from './atlas';
import type { CameoBook, Label } from './cameoBook';
import { fallbackName, parseLabel } from './cameoBook';
import type { ButtonClick, ButtonInfo } from './controlBarModel';
import { clickFor } from './controlBarModel';
import { battlePlanOf, readoutOf } from './powerModel';
import type { PowerReadout } from './powerModel';
import type { PanelState } from './promotionModel';
import { rankLabel } from './promotionModel';

export const SHORTCUT_SLOTS = 10;

export interface ShortcutCell {
  slot: number;
  command: string;
  power: string | null;
  label: Label;
  image: ImageRef | null;
  state: ButtonInfo['state'];
  reason: ButtonInfo['reason'] | null;
  /** Clickable: the sim says the power can be fired now. */
  enabled: boolean;
  readout: PowerReadout;
  tooltip: string | null;
  click: ButtonClick;
  /** A doctrine (battle plan) button: its plan is active now (`lit`) or chosen and on its way (`pending`). */
  lit: boolean;
  pending: boolean;
  /** The plan a doctrine button chooses (a click commands the player's `battlePlan` objects), else null. */
  plan: BattlePlanKind | null;
  /** The power needs a science the player does not hold yet (its promotion card): the rank that opens the card and the card's name. Null once it is held, and for every other button. */
  locked: ShortcutLock | null;
  /** The building it needs before it can be used, when the player has none that fires it. */
  needs?: string | null;
}

/**
 * Why a power is locked, from the promotion sets: `rank` while the rank that opens its card is not reached (the rank's name), `take` once it is (the card waits on the panel),
 * `rival` when the player took the card's rival (it stays locked for the game). `card` is the card's name, `rival` the name of the one taken; nulls where the panel does not say.
 */
export interface ShortcutLock { why: 'rank' | 'take' | 'rival' | 'unknown'; rank: string | null; card: string | null; rival: string | null }

/** What the bar needs to tell a power the player has not unlocked: the player's rank and sciences (`PlayerBlock`) and the promotion sets that sell them (`PanelState.purchase`). */
export interface ShortcutUnlocks { rank: number; sciences: readonly string[]; purchase: PanelState['purchase'] }

/** The tile's tag for a locked power: the rank that opens it, "Take card" once that rank is reached, "Locked" for good. */
export function lockTag(l: ShortcutLock): string {
  return l.why === 'rank' && l.rank !== null ? l.rank : l.why === 'take' ? 'Take card' : 'Locked';
}

function lockOf(science: string, unlocks: ShortcutUnlocks, book: CameoBook): ShortcutLock {
  const nameOf = (id: string): string | null => {
    for (const set of unlocks.purchase) { const b = set.buttons.find((x) => x.science?.id === id); if (b !== undefined) return book.command(b.command).label?.text ?? null; }
    return null;
  };
  for (const set of unlocks.purchase) {
    const b = set.buttons.find((x) => x.science?.id === science);
    if (b === undefined) continue;
    const card = book.command(b.command).label?.text ?? null;
    const rank = rankLabel(book, set.rank);
    const taken = (b.science?.excludes ?? []).find((x) => unlocks.sciences.includes(x));
    if (taken !== undefined) return { why: 'rival', rank, card, rival: nameOf(taken) };
    return { why: unlocks.rank >= set.rank ? 'take' : 'rank', rank, card, rival: null };
  }
  return { why: 'unknown', rank: null, card: null, rival: null };
}

/**
 * The cells in slot order; a hidden button (a power whose science is missing) has no cell. `powers` is the local player's block `powers`; the best (most advanced) module of a power reads out.
 * A button the sim shows for a power whose science the player lacks (`unlocks`; a 2050 promotion card not yet taken) shows no countdown: its module's clock runs from the building's
 * completion, but the power cannot be used, and taking the card makes it ready at once (EA Player.cpp:2562). It reads the rank that opens the card instead.
 */
export function buildShortcuts(buttons: readonly ButtonInfo[], book: CameoBook, powers: readonly PowerView[], tick: number, unlocks?: ShortcutUnlocks, nameOf: (ref: string) => string = (ref) => ref.replace(/^[a-z0-9]+\./i, '')): ShortcutCell[] {
  return buttons
    .filter((b) => b.state !== 'hidden' && b.slot >= 1 && b.slot <= SHORTCUT_SLOTS)
    .map((b): ShortcutCell => {
      const art = book.command(b.command);
      const click = clickFor(b);
      const power = b.power?.power ?? null;
      const best = power === null ? undefined : powers.filter((p) => p.power === power).sort((p, q) => p.readyTick - q.readyTick)[0];
      const science = b.power?.science ?? null;
      const locked = science !== null && unlocks !== undefined && !unlocks.sciences.includes(science) ? lockOf(science, unlocks, book) : null;
      // no building of the player's carries it (it was lost, or never built): say which, on the tile and in the tooltip
      const needs = locked !== null ? null : needsOf(b, nameOf);
      return {
        slot: b.slot, command: b.command, power, needs,
        label: art.label ?? parseLabel(fallbackName(b.command.replace(/^.*?Command_/, ''))),
        image: art.image, state: b.state, reason: b.reason ?? null,
        enabled: locked === null && b.state === 'active' && click.kind !== 'none',
        readout: locked !== null ? { percent: 0, ready: false, label: lockTag(locked) } : needs !== null ? { percent: 0, ready: false, label: `No ${needs.split(' ').pop()}` } : readoutOf(best, tick),
        tooltip: art.tooltip, click, lit: b.lit === true, pending: b.pending === true, plan: battlePlanOf(b.options ?? []), locked,
      };
    })
    .sort((a, b) => a.slot - b.slot);
}

/** The building a shortcut with no source waits for ("Command Hub"), or null. */
function needsOf(b: ButtonInfo, nameOf: (ref: string) => string): string | null {
  const ids = (b.missing ?? []).flatMap((m) => (m.kind === 'objects' ? m.ids : []));
  return ids.length === 0 ? null : [...new Set(ids.map(nameOf))].join(' or ');
}

/** The powers that became ready in `events` for `player` (the "Ready" flash). */
export function readyPowers(events: readonly SimEvent[], player: number): string[] {
  const out: string[] = [];
  for (const e of events) if (e.type === 'specialPowerReady' && e.player === player && !out.includes(e.power)) out.push(e.power);
  return out;
}
