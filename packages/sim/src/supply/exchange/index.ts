// Owner: 2050 (FI-6a-12, docs/components/exchange.md). `exchange`: a building's conversion of something its owner has into money, every `periodSeconds`, reason `exchange`, telling the `cashReceived`
// event. One file for each source: `power.ts` (the Drop Pad, the owner's power surplus), `scrap.ts` (the Chop Shop, its scrap), `heat.ts` (the Fusion Furnace's Overdrive, which pays while it heats the building) and `lease.ts` (the Null Directive Reactor, its own power); `toggle.ts` is the toggle they share. This file is the component:
// the clock, the gates and the state.
//
// No payment comes from a disabled building, one still under construction or one with no owner; the next period starts all the same. A `power` exchange with no `specialPower` is automatic (solar.io's answer,
// design FI-6 section 10). A toggled exchange (`scrap` and `lease` always, any source with a `specialPower`) starts off and pays only while on; one press turns it on, the next off. The toggle may carry a
// `limit` (the most toggles on at once for one owner, over all its exchange buildings) and a `requiresUpgrade` lock (no turning on until the owner holds the upgrade). A capture turns it off.
//
// A `lease` also holds its building's power off the owner's grid while it is on (`leased`, saved and hashed; the totals the lease changed are in the saved player). It lets go when the toggle goes off,
// the building is disabled (restored with it), destroyed or sold (`releaseEconomy`), or captured.
//
// A pay is an integer sum from two integers: no random draw, nothing to decide on a quiet tick. State (saved, hashed): the tick of the next period and, for a toggled exchange, the toggle. A capture
// starts the period again for the new owner, as the autoDeposit of a supply building does. Only 2050 content configures `exchange` (parts/u2050.ts), so no Zero Hour world is touched.

import type { ExchangeConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, PlayerIndex, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../../contracts';
import type { EconomyContributor } from '../../player/economy';
import { moduleKey } from '../../combat/slots';
import { hasStatus } from '../../core/status';
import { persistClasses } from '../../persist/registry';
import { addSpecialPowerUpdate } from '../../power/updateSlot';
import type { SpecialPowerUpdate } from '../../power/updateSlot';
import { heatPayment } from './heat';
import { leasedPower, leasePayment, producing } from './lease';
import { powerPayment } from './power';
import { scrapPayment } from './scrap';
import { hasToggle, markTriggered, pressRefusal } from './toggle';
import type { PressRefusal } from './toggle';

const offline = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0 || hasStatus(o.status, 'underConstruction');

export class Exchange implements Component, SpecialPowerUpdate, EconomyContributor {
  readonly type = 'exchange';
  /** The tick the next payment is due. */
  private next: number;
  /** The toggle is on. Always false for an automatic exchange. */
  private on = false;
  /** A `lease` is holding its building's power off the owner's grid. Always false for the other sources. */
  private leased = false;
  /** The lease is holding the building's power off the grid now (the Null power ledger's seed reads it). */
  get isLeased(): boolean { return this.leased; }

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: ExchangeConfig, private readonly world: World, createTick: number) {
    this.next = createTick + this.period();
  }

  private period(): number {
    return Math.max(1, Math.round(this.cfg.periodSeconds * TICKS_PER_SECOND));
  }

  serves(power: string): boolean {
    return hasToggle(this.cfg) && this.cfg.specialPower != null && power === this.cfg.specialPower;
  }

  /** Whether the toggle is on. */
  selling(): boolean {
    return this.on;
  }

  /** The toggles of the owner's other live exchange buildings that are on (a dying or destroyed building's toggle no longer pays, so it does not hold a slot). */
  private othersOn(): number {
    let n = 0;
    for (const o of this.world.objects()) {
      if (o.owner !== this.obj.owner || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying')) continue;
      for (const c of o.components) if (c !== this && c instanceof Exchange && c.on) n++;
    }
    return n;
  }

  /** Why a press would be refused now, or null. The order, the cursor and the AI ask the same question. */
  refusal(): PressRefusal | null {
    return pressRefusal(this.obj, this.cfg, this.world, !this.on, () => this.othersOn());
  }

  /** The press: on when off, off when on. Refused as `refusal` says. */
  initiate(power: string, _target: PowerTarget): boolean {
    const { obj, world } = this;
    if (this.refusal() !== null) return false;
    this.on = !this.on;
    this.syncLease();
    if (this.on) {
      this.next = world.tick + this.period();
      world.wake(obj, this);
    }
    markTriggered(world, obj, power);
    return true;
  }

  /** What this period pays the owner, in whole money units. */
  private payment(): number {
    switch (this.cfg.source) {
      case 'scrap': return scrapPayment(this.world, this.obj.owner, this.cfg, this.period());
      case 'heat': return heatPayment(this.obj, this.cfg, this.period());
      case 'lease': return leasePayment(this.cfg);
      default: return powerPayment(this.world, this.obj, this.cfg);
    }
  }

  update(ctx: UpdateContext): Sleep {
    const { obj, world } = this;
    if (hasStatus(obj.status, 'destroyed') || hasStatus(obj.status, 'dying')) return SLEEP_FOREVER;
    if (hasToggle(this.cfg) && !this.on) return SLEEP_FOREVER;
    if (ctx.tick < this.next) return this.next - ctx.tick;
    this.next = ctx.tick + this.period();
    if (obj.owner !== 0 && !offline(obj)) {
      const money = this.payment();
      if (money > 0) {
        world.services.economy.deposit(obj.owner, money, 'exchange');
        world.emit({ type: 'cashReceived', player: obj.owner, source: obj.id, amount: money });
      }
    }
    return this.next - ctx.tick;
  }

  /** A lease holds the power off the grid exactly while its toggle is on and the building makes the power. Puts the grid in line with that (the same owner takes and gives back). */
  private syncLease(): void {
    if (this.cfg.source !== 'lease') return;
    const want = this.on && producing(this.obj);
    if (want === this.leased) return;
    this.leased = want;
    this.world.services.economy.leaseProduction(this.obj.owner, leasedPower(this.obj), want);
  }

  /** The disable of a hacked or blacked-out Reactor lifts the lease (the grid has lost the power already), the end of it puts it back. */
  onDisabledEdge(_ctx: Ctx, _becomingDisabled: boolean): void { this.syncLease(); }

  /** `Economy.objectEnergy(obj, false)`: the building is destroyed or sold, or about to change owner; the power goes back to the owner that lost it (before the template's own is taken). */
  releaseEconomy(): void {
    if (!this.leased) return;
    this.leased = false;
    this.world.services.economy.leaseProduction(this.obj.owner, leasedPower(this.obj), false);
  }

  /** A new owner starts a full period. (The capture's `releaseEconomy` has already given the lease back to the old owner.) */
  onOwnerChanged(ctx: Ctx, _from: PlayerIndex, _to: PlayerIndex): void {
    this.next = ctx.tick + this.period();
    this.on = false;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.next);
    if (hasToggle(this.cfg)) h.u8(this.on ? 1 : 0);
    if (this.cfg.source === 'lease') h.u8(this.leased ? 1 : 0);
  }
}

export const exchangeFactory: ComponentFactory = {
  type: 'exchange',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const ex = new Exchange(moduleKey(obj, ctx, 'exchange'), obj, config as ExchangeConfig, ctx.world, ctx.tick);
    addSpecialPowerUpdate(obj, ex);
    return ex;
  },
};

export const exchangeFactories: readonly ComponentFactory[] = [exchangeFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The tick of the next payment and the toggle are its own state and are saved.
persistClasses(Exchange);

/** The exchange of an object, or undefined. */
export function exchangeOf(o: SimObject): Exchange | undefined {
  return o.components.find((c): c is Exchange => c instanceof Exchange);
}
