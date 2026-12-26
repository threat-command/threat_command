// The Null Directive's Lease Power toggle (docs/plans/2050-long-term-income.md section 4, Track E; the engine is supply/exchange/, docs/components/exchange.md). One press of a Reactor's power turns
// its lease on and the next turns it off. A leased Reactor gives its 6 power up and pays 40 money every 10 seconds, so the rule is about power the side can spare. A pass of the seam (doctrine/passes.ts).
//
//   lease  one more Reactor when the side's spare power (output less demand) is at least `LEASE_ON_SPARE`: the 6 the lease takes, plus `TEAM_MARGIN` (12, the largest minimum of the build order's teams),
//          so the next team does not wait for power because of it. The sim's own refusal (the Grid Lease upgrade, the limit of three, a dead or unfinished Reactor) is asked first.
//   end    one lease when the side is in deficit (any brown-out tier): money or army, and the army is behind. While a card is about to answer the deficit (`cardPending`, doctrine/nullCards.ts) it waits
//          at most `END_HOLD_TICKS` for the card (Lean Draw is pressed after a brown-out of `LEAN_HOLD_TICKS`): ending the lease at the first tick cured every brown-out before a card could answer it, and the
//          cards were bought and never used. With no card to fire, the lease ends at once.
//
// At most one press per `PRESS_GAP_TICKS` (10 s) for the side, so power that swings across a threshold cannot make the toggle chatter. The toggle is read from the sim (the Reactor's exchange
// component), not kept here, so a capture, a rebuild or a refused press cannot leave the pass believing the wrong state. The pass draws nothing and scans the Reactors in ascending id order (the
// lowest leases first, the highest ends first). Its one piece of state is the tick of its last press (saved; hashed while set).

import { SPECIAL_POWER_NEUTRAL } from '@threat-command/packs/sim';
import { TICKS_PER_SECOND } from '../../contracts';
import type { HashWriter, ObjectView, PowerSlot } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { LEAN_HOLD_TICKS, cardPending } from './nullCards';

/** The power one lease takes off the grid (a Reactor's). */
export const LEASED_POWER = 6;
/** The spare power a lease leaves for the next team: the largest `minExcessPower` of the Null Directive build order. */
export const TEAM_MARGIN = 12;
/** A lease is started at this much spare power or more. */
export const LEASE_ON_SPARE = LEASED_POWER + TEAM_MARGIN;
/** At most one press in this many ticks (10 s). */
export const PRESS_GAP_TICKS = 10 * TICKS_PER_SECOND;
/** A lease is ended only once the deficit has lasted this long: a tick after the cards' hold, so a card that is going to be pressed has been. */
export const END_HOLD_TICKS = LEAN_HOLD_TICKS + TICKS_PER_SECOND;

/** The special-power mechanic of the toggle (`specialPowers.json` `power`, after the neutral mapping of the sim). */
const LEASE_KIND = 'gridLease';
const kindOf = (power: string): string => (Object.hasOwn(SPECIAL_POWER_NEUTRAL, power) ? SPECIAL_POWER_NEUTRAL[power]! : power);

/** The side's power modules that are a lease toggle, in ascending object id. */
function leaseModules(ai: AiPlayer): readonly PowerSlot[] {
  const out: PowerSlot[] = [];
  for (const def of ai.w.content.specialPowers.values()) {
    if (kindOf(def.power) === LEASE_KIND) out.push(...ai.w.powers.modulesOf(ai.player, def.id));
  }
  return out.sort((a, b) => a.object.id - b.object.id);
}

const disabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;

interface LeaseView { selling(): boolean; refusal(): string | null }
/** The lease as the sim holds it: the Reactor's exchange component, or undefined for an object without one. */
const leaseOf = (o: ObjectView): LeaseView | undefined => o.components.find((c) => c.type === 'exchange') as unknown as LeaseView | undefined;

export class LeasePass implements DoctrinePass {
  readonly name = 'lease';
  /** The tick of the last press, or null before the first (saved; hashed while set). */
  private lastPress: number | null = null;
  /** The tick the current deficit began, or null while the side has none (saved; hashed while set). */
  private deficitSince: number | null = null;

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    // a side without a lease toggle keeps no state and hashes nothing: only the Null Directive's game carries this pass's saved tick
    const player = ai.w.players[ai.player];
    if (player !== undefined && player.energyProduction - player.energyConsumption < 0 && leaseModules(ai).length > 0) this.deficitSince ??= tick;
    else this.deficitSince = null;
    if (this.lastPress !== null && tick - this.lastPress < PRESS_GAP_TICKS) return;
    const me = ai.w.players[ai.player];
    if (me === undefined) return;
    const spare = me.energyProduction - me.energyConsumption;
    const wantEnd = spare < 0 && this.deficitSince !== null && (tick - this.deficitSince >= END_HOLD_TICKS || !cardPending(ai, tick, ctx.backedOff));
    const wantOn = spare >= LEASE_ON_SPARE;
    if (!wantEnd && !wantOn) return;
    const slots = leaseModules(ai);
    for (const slot of wantEnd ? [...slots].reverse() : slots) {
      const obj = ai.tv.mineById.get(slot.object.id);
      if (obj === undefined || !isAlive(obj) || isUnderConstruction(obj) || !slot.isReady() || ctx.backedOff(obj.id)) continue;
      const lease = leaseOf(obj);
      if (lease === undefined) continue;
      if (disabled(obj) || (wantEnd ? !lease.selling() : lease.selling() || lease.refusal() !== null)) continue;
      ctx.issue({ type: 'specialPower', player: ai.player, objects: [obj.id], power: slot.def.id });
      this.lastPress = tick;
      return;
    }
  }

  writeHash(h: HashWriter): void {
    if (this.lastPress !== null) h.u32(this.lastPress);
    if (this.deficitSince !== null) h.u32(this.deficitSince);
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

persistClasses(LeasePass);
