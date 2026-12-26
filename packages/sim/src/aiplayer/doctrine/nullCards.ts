// The Null Directive's power cards (FI-7 slice N, docs/plans/2050-fi7-powers.md section 4 N; the engine is upkeep/cards.ts and player/economy.ts, docs/components/null-cards.md). A pass of
// the seam (doctrine/passes.ts). Each card is a no-target power on the Core, so each rule is one `specialPower` order, given only for a module that is finished, enabled, ready and whose
// science the side holds. The sim has no verdict for a no-target press beyond that, and refuses an Overclock while the last one runs; the pass does not press then either.
//
//   Lean Draw  at brown-out tier 1 or worse that has held for `LEAN_HOLD_TICKS` (5 s). Not again while it runs.
//   Overclock  in deficit (demand above output) while engaged, and not within `BLACKOUT_QUIET_TICKS` (30 s) of the side's own Blackout launch. Not while an Overclock or its offline time runs.
//
// One press per tick at most, cards in the order Lean Draw, Overclock (a side holds one card per level, so two of these are never held together unless level 1 is Lean Draw). Reroute went with
// the 2026-11-25 card removal (docs/components/null-cards.md).
// No random draw; modules and units are scanned in ascending id order. State (saved with the class, each hashed only while set): the tick the current brown-out began, and the tick of the
// side's last Blackout launch.

import { SPECIAL_POWER_NEUTRAL } from '@threat-command/packs/sim';
import { TICKS_PER_SECOND } from '../../contracts';
import type { HashWriter, ObjectView, PowerSlot, SpecialPowerDef } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { nullCardEffectOf } from './nullShared';

/** Lean Draw waits until the brown-out has lasted this long (5 s). */
export const LEAN_HOLD_TICKS = 5 * TICKS_PER_SECOND;
/** Overclock is not pressed this soon (30 s) after the side's own Blackout launch. */
export const BLACKOUT_QUIET_TICKS = 30 * TICKS_PER_SECOND;

type Card = 'leanDraw' | 'overclock';
const CARDS: readonly Card[] = ['leanDraw', 'overclock'];
const kindOf = (power: string): string => (Object.hasOwn(SPECIAL_POWER_NEUTRAL, power) ? SPECIAL_POWER_NEUTRAL[power]! : power);
const disabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;

/** The side's value (build cost) of its own units that have a victim now. */
export function engagedValue(ai: AiPlayer): number {
  let sum = 0;
  for (const u of ai.tv.mine) {
    if (!isAlive(u) || isUnderConstruction(u) || !isUnit(u) || u.containedBy !== null) continue;
    const brain = u.slots.ai;
    const victim = brain?.engagedVictim !== undefined ? brain.engagedVictim() : (brain?.currentVictim?.() ?? null);
    if (victim !== null) sum += ai.w.queries.calcCostToBuild(ai.player, u.template);
  }
  return sum;
}

/** The power defs of each card, in ascending id. The content's table never changes, so each is built once per table (the pass runs every tick). */
// persist: cache - per content table, the card power lists derived from it
const defsByTable = new WeakMap<object, Map<Card, readonly SpecialPowerDef[]>>();
function defsOfCard(ai: AiPlayer, card: Card): readonly SpecialPowerDef[] {
  const table = ai.w.content.specialPowers;
  let cards = defsByTable.get(table);
  if (cards === undefined) defsByTable.set(table, (cards = new Map()));
  let defs = cards.get(card);
  if (defs === undefined) cards.set(card, (defs = [...table.values()].filter((d) => kindOf(d.power) === card).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))));
  return defs;
}

/** The ready module of a card on a finished, enabled object of the side (lowest object id), or null. */
function readyModule(ai: AiPlayer, card: Card, refused: (id: number) => boolean): { slot: PowerSlot; def: SpecialPowerDef } | null {
  const sciences = ai.w.players[ai.player]?.sciences;
  for (const def of defsOfCard(ai, card)) {
    if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue;
    for (const slot of [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id)) {
      const obj = ai.tv.mineById.get(slot.object.id);
      if (obj === undefined || !isAlive(obj) || isUnderConstruction(obj) || disabled(obj) || !slot.isReady() || refused(obj.id)) continue;
      const effect = nullCardEffectOf(obj, def.id); // a module of another card (Rapid Print Surge, Foreclosure, Final Notice) is not pressed by these rules, whatever its power's kind
      if (effect !== card) continue;
      return { slot, def };
    }
  }
  return null;
}

/**
 * Whether a card of the side is about to answer the current brown-out: a ready Lean Draw that is not running. The lease pass waits for it before it ends a lease, so a card that can fire
 * is not cured away; with no such card the lease ends at once.
 */
export function cardPending(ai: AiPlayer, tick: number, refused: (id: number) => boolean): boolean {
  const me = ai.w.players[ai.player];
  if (me === undefined) return false;
  const cards = me.powerCards;
  if (cards === undefined || tick >= cards.leanUntil) { if (readyModule(ai, 'leanDraw', refused) !== null) return true; }
  return false;
}

export class NullCardsPass implements DoctrinePass {
  readonly name = 'nullCards';
  /** The tick the current brown-out (tier 1 or worse) began, or null while there is none (saved; hashed while set). */
  private brownSince: number | null = null;
  /** The tick of the side's last Blackout launch, or null before the first (saved; hashed while set). */
  private blackoutAt: number | null = null;

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const me = ai.w.players[ai.player];
    if (me === undefined) return;
    // a side that holds no card has nothing to decide, keeps no state and hashes nothing: a Null Directive game without the cards hashes as before
    const sciences = me.sciences;
    const owned = CARDS.filter((c) => defsOfCard(ai, c).some((d) =>(d.requiredScience === null || sciences.has(d.requiredScience))));
    if (owned.length === 0) { this.brownSince = null; this.blackoutAt = null; return; }
    for (const e of ai.ctx.events ?? []) if (e.type === 'blackoutStarted' && e.by === ai.player) this.blackoutAt = e.tick;
    const tier = me.brownoutTier ?? 0;
    if (tier >= 1) this.brownSince ??= tick;
    else this.brownSince = null;
    const cards = me.powerCards;
    const leaning = cards !== undefined && tick < cards.leanUntil;
    const overclocking = cards !== undefined && tick < cards.offlineUntil;
    for (const card of owned) {
      if (card === 'leanDraw' ? leaning || this.brownSince === null || tick - this.brownSince < LEAN_HOLD_TICKS : overclocking) continue;
      if (card === 'overclock') {
        if (me.energyConsumption <= me.energyProduction || engagedValue(ai) <= 0) continue;
        if (this.blackoutAt !== null && tick - this.blackoutAt < BLACKOUT_QUIET_TICKS) continue;
      }
      const m = readyModule(ai, card, ctx.backedOff);
      if (m === null) continue;
      ctx.issue({ type: 'specialPower', player: ai.player, objects: [m.slot.object.id], power: m.def.id });
      return;
    }
  }

  writeHash(h: HashWriter): void {
    if (this.brownSince !== null) { h.u8(1); h.u32(this.brownSince); }
    if (this.blackoutAt !== null) { h.u8(2); h.u32(this.blackoutAt); }
  }

  /** The pass reserves no unit: a press is one order to a structure. */
  holds(): boolean {
    return false;
  }

  /** A press is instantaneous, so the pass has no open mission. */
  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(NullCardsPass);
