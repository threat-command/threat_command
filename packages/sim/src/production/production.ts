// Owner: WP-A. `production`: a producer's queue of units and upgrades (EA `ProductionUpdate.cpp`, plan 3.2, 6.4).
// Money leaves at queue time and returns on cancel; the front entry advances one frame per update and its percent is
// recomputed from `Economy.calcTimeToBuild` every frame, so a power change mid-build changes the time left; at 100 percent the
// unit is created through the exit module, behind a door animation when the building has one. Spec: docs/components/production.md.

import { playerCostFactor } from '../player/factors';
import { costFactor } from '../tech/costModifiers';
import { chargeScrap, refundScrap, scrapPriceOf } from './scrapPrice';
import type {
  Component, ComponentFactory, Ctx, HashWriter, PlayerIndex, ProductionEntryView, ProductionResult, SimObject, Sleep, TemplateDef, UpdateContext, World,
} from '../contracts';
import { canMakeUnit, canResearch } from '../commands/availability';
import { setCondition, hasStatus } from '../core/status';
import { DOOR_COUNT_MAX, exitOf } from './runtime';
import type { ProductionRuntime } from './runtime';
import { persistClasses } from '../persist/registry';
import { ownedPlayerEffects, playerFactor } from '../player/factors';
import { tapSlowSkips } from '../tap/slow';

const f = Math.fround;
/** EA `DOOR_NONE_AVAILABLE`: the exit would not give a door. */
const NO_DOOR = -2;

export interface ProductionConfig {
  maxQueueEntries: number;
  numDoorAnimations: number;
  doorOpeningTimeTicks: number;
  doorWaitOpenTimeTicks: number;
  doorCloseTimeTicks: number;
  constructionCompleteDurationTicks: number;
  quantityModifiers: readonly { object: string; quantity: number }[];
  /** 2050: the player factor that scales this producer's build time (the Forge Crawler's `crawler.train`). Absent in Zero Hour. */
  trainFactor?: string;
  /** 2050 Rapid Print Surge: marks a producer that prints four times as fast while its owner's `printSurgeUntil` runs (units only). Absent in Zero Hour. */
  printSurge?: boolean;
  /** 2050: the factory's build rate (absent: 1). 1.25 builds in four fifths of the time the template names. Applies to what this producer builds, after the player's own build-time effects. */
  buildRate?: number;
}

/** Frames a surged unit entry gains per tick. */
const PRINT_SURGE_FRAMES = 4;

/** 2050: the batch size the owner's upgrades give `template` (the Host's Levy 3), the largest when several name it; `undefined` when none does, so the factory's own modifier applies. */
function playerQuantity(world: World, player: PlayerIndex, template: string): number | undefined {
  let best: number | undefined;
  for (const e of ownedPlayerEffects(world, player)) for (const q of e.quantity ?? []) if (q.object === template && (best === undefined || q.quantity > best)) best = q.quantity;
  return best;
}

/** 2050 Total Mobilisation (production/mobilise.ts): the batch size `producer` makes of `template` by its own queue's rule: the owner's quantity effect, else the factory's modifier, else 1. */
export function batchSize(world: World, producer: SimObject, template: string): number {
  const cfg = (producer.slots.production as { cfg?: ProductionConfig } | undefined)?.cfg;
  return playerQuantity(world, producer.owner, template) ?? cfg?.quantityModifiers.find((q) => q.object === template)?.quantity ?? 1;
}

/** 2050 Total Mobilisation: the player factor that scales `producer`'s build time, when its production has one. */
export function trainFactorOf(producer: SimObject): string | undefined {
  return (producer.slots.production as { cfg?: ProductionConfig } | undefined)?.cfg?.trainFactor;
}

/** True for a converted `gen.rules/2` production config; the unconverted `{}` of a v1 pack makes the component inert. */
export function isProductionConfig(c: unknown): c is ProductionConfig {
  return typeof c === 'object' && c !== null && typeof (c as ProductionConfig).maxQueueEntries === 'number';
}

interface Entry {
  id: number;
  kind: 'unit' | 'upgrade';
  ref: string;
  /** EA `m_framesUnderConstruction`. */
  frames: number;
  /** Float32 percent, EA `m_percentComplete`. */
  percent: number;
  quantityTotal: number;
  produced: number;
  exitDoor: number;
  started: boolean;
  /** The skirmish AI queued this worker as a dozer, not a gatherer: the exit's "start gathering" is taken back (EA `setForceWantingState(false)`). */
  noGather?: boolean;
  /** 2050: the owner's `playerEffects.cost` factor for this template when it was queued, absent when it was 1 (always, in Zero Hour). A cancel refunds at this factor, not today's; the hash carries it only while it differs from today's. */
  paidFactor?: number;
}

interface Door {
  openedFrame: number;
  waitOpenFrame: number;
  closedFrame: number;
}

const doorCondition = (door: number, phase: 'Opening' | 'WaitingOpen' | 'Closing'): string => `door${door + 1}${phase}`;

class Production implements Component, ProductionRuntime {
  readonly type = 'production';
  private readonly queue: Entry[] = [];
  private nextId = 1;
  private readonly doors: Door[] = Array.from({ length: DOOR_COUNT_MAX }, () => ({ openedFrame: 0, waitOpenFrame: 0, closedFrame: 0 }));
  private constructionCompleteFrame = 0;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: ProductionConfig, private readonly world: World) {
    obj.slots.production = this;
  }

  /** The game's build queue size when it sets one, else this producer's `MaxQueueEntries` (ProductionUpdate.cpp:109, :230, :253). */
  get maxQueue(): number { return this.world.queueLimit ?? this.cfg.maxQueueEntries; }

  // ---- slot ---------------------------------------------------------------------------------------------------------

  entries(): readonly ProductionEntryView[] {
    return this.queue.map((e) => ({ id: e.id, kind: e.kind, ref: e.ref, percent: e.percent, quantity: e.quantityTotal, remaining: e.quantityTotal - e.produced }));
  }

  isUpgradeQueued(upgrade: string): boolean {
    return this.queue.some((e) => e.kind === 'upgrade' && e.ref === upgrade);
  }

  countUnitInQueue(template: string): number {
    let n = 0;
    for (const e of this.queue) if (e.kind === 'unit' && e.ref === template) n++;
    return n;
  }

  queueUnit(template: string, opts?: { quantity?: number; noGather?: boolean }): ProductionResult {
    const def = this.world.content.template(template);
    if (def === undefined) return { ok: false, reason: 'notBuildable' };
    const refusal = canMakeUnit(this.world, this.obj, def);
    if (refusal !== null) return { ok: false, reason: refusal };
    const economy = this.world.services.economy;
    const scrap = scrapPriceOf(def);
    if (scrap !== undefined) chargeScrap(this.world, this.obj.owner, scrap); // 2050 Fray: scrap, no money (canMakeUnit has checked the bank)
    else economy.withdraw(this.obj.owner, economy.calcCostToBuild(this.obj.owner, def), 'train');
    const quantity = playerQuantity(this.world, this.obj.owner, template) ?? this.cfg.quantityModifiers.find((q) => q.object === template)?.quantity ?? 1;
    const entry = this.push({ kind: 'unit', ref: template, quantityTotal: quantity });
    const factor = scrap !== undefined ? 1 : playerCostFactor(this.world, this.obj.owner, def);
    if (factor !== 1) this.queue[this.queue.length - 1]!.paidFactor = factor;
    if (opts?.noGather === true) this.queue[this.queue.length - 1]!.noGather = true;
    return { ok: true, entry };
  }

  queueUpgrade(upgrade: string): ProductionResult {
    const def = this.world.content.upgrades.get(upgrade);
    if (def === undefined) return { ok: false, reason: 'notBuildable' };
    const refusal = canResearch(this.world, this.obj, def, undefined);
    if (refusal !== null && refusal !== 'prerequisites') return { ok: false, reason: refusal }; // sciences are the command layer's (EA checks them in the UI only)
    this.world.services.economy.withdraw(this.obj.owner, def.cost.money, 'upgrade');
    if (def.type === 'player') this.world.players[this.obj.owner]?.upgradesInProduction.add(upgrade);
    return { ok: true, entry: this.push({ kind: 'upgrade', ref: upgrade, quantityTotal: 1 }) };
  }

  cancel(entry: number): boolean {
    const e = this.queue.find((q) => q.id === entry);
    if (e === undefined) return false;
    this.drop(e, true);
    return true;
  }

  cancelAll(refund: boolean): void {
    while (this.queue.length > 0) this.drop(this.queue[0] as Entry, refund);
  }

  // ---- queue --------------------------------------------------------------------------------------------------------

  private push(e: Pick<Entry, 'kind' | 'ref' | 'quantityTotal'>): number {
    const entry: Entry = { id: this.nextId++, ...e, frames: 0, percent: 0, produced: 0, exitDoor: NO_DOOR, started: false };
    this.queue.push(entry);
    if (this.queue.length === 1) setCondition(this.obj.conditions, 'activelyConstructing', true);
    this.world.emit({ type: 'productionQueued', producer: this.obj.id, entry: entry.id, ref: entry.ref });
    return entry.id;
  }

  /** Removes an entry; with `refund`, returns its cost (EA `cancelUnitCreate` / `cancelUpgrade`). */
  private drop(e: Entry, refund: boolean): void {
    const economy = this.world.services.economy;
    const owner = this.obj.owner;
    if (refund) {
      if (e.kind === 'unit') {
        const def = this.world.content.template(e.ref);
        const scrap = def === undefined ? undefined : scrapPriceOf(def);
        if (scrap !== undefined) refundScrap(this.world, owner, scrap);
        else if (def !== undefined) economy.deposit(owner, this.refundOf(def, e), 'refund');
      } else {
        const def = this.world.content.upgrades.get(e.ref);
        if (def !== undefined) economy.deposit(owner, def.cost.money, 'refund');
      }
    }
    if (e.kind === 'upgrade' && this.world.content.upgrades.get(e.ref)?.type === 'player') this.world.players[owner]?.upgradesInProduction.delete(e.ref);
    this.remove(e);
    this.world.emit({ type: 'productionCancelled', producer: this.obj.id, entry: e.id, ref: e.ref });
  }

  /** What an entry's unit cost: today's price, with the 2050 owned-upgrade factor taken as it was at queue time (no `paidFactor` is a factor of 1 then). Zero Hour's is `calcCostToBuild` exactly. */
  private refundOf(def: TemplateDef, e: Entry): number {
    const economy = this.world.services.economy;
    const now = playerCostFactor(this.world, this.obj.owner, def);
    const paid = e.paidFactor ?? 1;
    if (paid === now) return economy.calcCostToBuild(this.obj.owner, def);
    return Math.trunc(Math.fround(def.cost.money * costFactor(this.world, this.obj.owner, def.kinds) * paid));
  }

  /** EA `removeFromProductionQueue`. */
  private remove(e: Entry): void {
    const i = this.queue.indexOf(e);
    if (i >= 0) this.queue.splice(i, 1);
    if (this.queue.length === 0) setCondition(this.obj.conditions, 'activelyConstructing', false);
  }

  // ---- doors --------------------------------------------------------------------------------------------------------

  /** EA `updateDoors`: opening to waiting-open to closing to closed, by elapsed frames. */
  private updateDoors(now: number): void {
    const c = this.obj.conditions;
    for (let i = 0; i < DOOR_COUNT_MAX; i++) {
      const d = this.doors[i] as Door;
      if (d.openedFrame !== 0) {
        if (now - d.openedFrame > this.cfg.doorOpeningTimeTicks) {
          d.openedFrame = 0;
          d.waitOpenFrame = now;
          setCondition(c, doorCondition(i, 'Opening'), false);
          setCondition(c, doorCondition(i, 'WaitingOpen'), true);
        }
      } else if (d.waitOpenFrame !== 0) {
        if (now - d.waitOpenFrame > this.cfg.doorWaitOpenTimeTicks) {
          d.waitOpenFrame = 0;
          d.closedFrame = now;
          setCondition(c, doorCondition(i, 'WaitingOpen'), false);
          setCondition(c, doorCondition(i, 'Closing'), true);
        }
      } else if (d.closedFrame !== 0) {
        if (now - d.closedFrame > this.cfg.doorCloseTimeTicks) {
          d.closedFrame = 0;
          setCondition(c, doorCondition(i, 'Closing'), false);
        }
      }
    }
  }

  /** The door state machine's reaction to a finished unit wanting out through `door` (ProductionUpdate.cpp:767-802). */
  private openDoor(door: Door, index: number, now: number): void {
    const c = this.obj.conditions;
    if (door.openedFrame === 0 && door.waitOpenFrame === 0 && door.closedFrame === 0) {
      door.openedFrame = now;
      setCondition(c, doorCondition(index, 'Opening'), true);
    } else if (door.waitOpenFrame !== 0) {
      door.waitOpenFrame = now; // keep it open while a unit waits
    } else if (door.closedFrame !== 0) {
      door.waitOpenFrame = now; // closing: pop it back to waiting-open
      door.closedFrame = 0;
      setCondition(c, doorCondition(index, 'Opening'), false);
      setCondition(c, doorCondition(index, 'Closing'), false);
      setCondition(c, doorCondition(index, 'WaitingOpen'), true);
    }
  }

  // ---- update -------------------------------------------------------------------------------------------------------

  update(ctx: UpdateContext): Sleep {
    const now = ctx.tick;
    if (this.cfg.numDoorAnimations > 0) this.updateDoors(now);
    if (this.constructionCompleteFrame !== 0 && now - this.constructionCompleteFrame > this.cfg.constructionCompleteDurationTicks) {
      this.constructionCompleteFrame = 0;
      setCondition(this.obj.conditions, 'constructionComplete', false);
    }
    const entry = this.queue[0];
    // EA never lets this update sleep (UPDATE_SLEEP_NONE), so a command that arrives this frame is worked on this frame.
    if (entry === undefined || hasStatus(this.obj.status, 'sold')) return 1;

    const economy = this.world.services.economy;
    if (!entry.started) {
      entry.started = true;
      this.world.emit({ type: 'productionStarted', producer: this.obj.id, entry: entry.id, ref: entry.ref });
    }
    // a Null Directive Tap in this building: it works a quarter of the ticks less. 2050 Rapid Print Surge: a marked producer's unit entry gains four frames a tick while its owner's power runs (from now on, no jump)
    if (!tapSlowSkips(this.obj, now)) entry.frames += this.cfg.printSurge === true && entry.kind === 'unit' && this.surgeOn(now) ? PRINT_SURGE_FRAMES : 1;
    const item = entry.kind === 'unit' ? this.world.content.template(entry.ref) : this.world.content.upgrades.get(entry.ref);
    if (item === undefined) {
      this.remove(entry);
      return 1;
    }
    let total = economy.calcTimeToBuild(this.obj.owner, item);
    if (this.cfg.trainFactor !== undefined && entry.kind === 'unit') total *= playerFactor(this.world, this.obj.owner, this.cfg.trainFactor);
    const rate = this.cfg.buildRate ?? 1; // 2050: a factory that builds faster than the stock rate (the Null Directive's Fabricator)
    if (rate !== 1) total = Math.max(1, Math.trunc(f(total / f(rate))));
    entry.percent = f(f(entry.frames / total) * 100);
    if (entry.percent < 100) return 1;

    if (entry.kind === 'unit') this.finishUnit(entry, now);
    else this.finishUpgrade(entry);
    return 1;
  }

  /** True while the owner's Rapid Print Surge runs (`PlayerState.printSurgeUntil` is the first tick it is over). */
  private surgeOn(now: number): boolean {
    const until = this.world.players[this.obj.owner]?.printSurgeUntil;
    return until !== undefined && now < until;
  }

  private finishUpgrade(entry: Entry): void {
    const upgrade = this.world.content.upgrades.get(entry.ref);
    this.remove(entry);
    if (upgrade === undefined) return;
    if (upgrade.type === 'player') {
      this.world.services.economy.addPlayerUpgrade(this.obj.owner, upgrade.id);
      this.world.emit({ type: 'upgradeCompleted', player: this.obj.owner, target: null, upgrade: upgrade.id });
    } else {
      this.world.giveObjectUpgrade(this.obj, upgrade.id);
      this.world.emit({ type: 'upgradeCompleted', player: this.obj.owner, target: this.obj.id, upgrade: upgrade.id });
    }
  }

  /** ProductionUpdate.cpp:730-895: try every unit of the entry's quantity; the exit and the door decide how many leave this frame. */
  private finishUnit(entry: Entry, now: number): void {
    const exit = exitOf(this.obj);
    const template = this.world.content.template(entry.ref);
    if (exit === undefined || template === undefined) {
      this.remove(entry); // no exit module: EA asserts and drops the entry
      return;
    }
    const tries = entry.quantityTotal - entry.produced;
    for (let i = 0; i < tries; i++) {
      if (entry.exitDoor === NO_DOOR) entry.exitDoor = exit.reserveDoor(template) ?? NO_DOOR;
      if (entry.exitDoor === NO_DOOR) continue;
      const index = entry.exitDoor;
      const door = index >= 0 && index < DOOR_COUNT_MAX ? (this.doors[index] as Door) : undefined;
      if (this.cfg.numDoorAnimations > 0 && door !== undefined) this.openDoor(door, index, now);
      if (this.constructionCompleteFrame === 0) {
        this.constructionCompleteFrame = now;
        setCondition(this.obj.conditions, 'constructionComplete', true);
      }
      if (this.cfg.numDoorAnimations === 0 || door === undefined || door.waitOpenFrame !== 0) {
        const created = this.world.create(template.id, this.obj.owner, exit.createPoint(), this.obj.yaw, { producer: this.obj.id });
        exit.exitObject(created, index);
        if (entry.noGather === true) created.slots.supplyTruck?.setForceWantingState(false); // the AI's dozer order: EA clears the exit's force in the same frame
        entry.exitDoor = NO_DOOR; // used: do not unreserve it when the entry goes
        this.world.buildComplete(created);
        this.world.emit({ type: 'unitProduced', producer: this.obj.id, id: created.id, template: template.id });
        entry.produced++;
      }
    }
    if (entry.produced >= entry.quantityTotal) this.remove(entry);
  }

  // ---- hooks --------------------------------------------------------------------------------------------------------

  onSold(_ctx: Ctx): void {
    this.cancelAll(true); // EA sellObject: cancelAndRefundAllProduction
  }

  onDie(): void {
    this.cancelAll(true); // ProductionUpdate::onDie
  }

  writeHash(h: HashWriter): void {
    h.u32(this.nextId);
    h.u32(this.queue.length);
    for (const e of this.queue) {
      h.u32(e.id);
      h.u8(e.kind === 'unit' ? 0 : 1);
      h.str(e.ref);
      h.u32(e.frames);
      h.f64(e.percent);
      h.u32(e.quantityTotal);
      h.u32(e.produced);
      h.i32(e.exitDoor);
      h.bool(e.started);
      if (e.kind === 'unit') { // the price paid joins the hash only once it differs from the price now, so Zero Hour (and a 2050 queue no price change has touched) hash as before
        const def = this.world.content.template(e.ref);
        const paid = e.paidFactor ?? 1;
        if (def !== undefined && paid !== playerCostFactor(this.world, this.obj.owner, def)) h.f64(paid);
      }
    }
    for (const d of this.doors) {
      h.f64(d.openedFrame);
      h.f64(d.waitOpenFrame);
      h.f64(d.closedFrame);
    }
    h.f64(this.constructionCompleteFrame);
  }
}

/** The component an unconverted (`{}`) production config gets: nothing to run, nothing to hash. */
export function inertComponent(type: string, key: string): Component {
  return { type, key, writeHash: () => {} };
}

export const productionFactory: ComponentFactory = {
  type: 'production',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx) {
    const key = ctx.template.components.find((c) => c.type === 'production')?.key ?? 'production';
    if (!isProductionConfig(config)) return inertComponent('production', key);
    const c = new Production(key, obj, config, ctx.world);
    return c;
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Production);
