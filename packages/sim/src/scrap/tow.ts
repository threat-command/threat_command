// Owner: 2050 (Fray's Defensive mode, docs/plans/2050-faction-identity.md section 6 and task FI-5f). `wreckTow`: the Tinker drags wrecks into lines. Spec: docs/components/wreck-tow.md.
//
// While the owner holds `requiresUpgrade` (the Defensive grant; the Bandit's tow has none), `towWreck {objects, target}` walks the Tinker to the wreck and, within `reach` of the wreck's edge, hitches it: the wreck's footprint
// leaves the pathfinder (`removeObstacle`), the wreck takes the status `noCollisions` and hangs `gap` behind the Tinker, following it every tick, and the Tinker's locomotors are capped at
// `speedPercent` of their speed (`winchSpeedPercent` once the owner holds `winchUpgrade`: Tow Winch). `releaseWreck {objects}` sets the wreck down where it hangs: the footprint is put back (`addObstacle`) if the ground is clear (terrain, and no other object
// in it but the Tinker), and the command is refused with `illegalLocation` otherwise, the wreck staying hitched. The wreck keeps its own rot timer (solar.io, 2026-11-12): hitching and setting down
// restart nothing. A towed wreck that rots, breaks or is emptied is gone and the Tinker comes free; a Tinker that dies or boards something sets the wreck down where it hangs, clear or not.
//
// The wreck's side of the hitch is `WreckBody.towedBy` (hashed and saved while set); the Tinker's is `hitched` here. The speed cap is the locomotor's own saved override, put back every tick.
// The arithmetic is + - * / and comparisons of squared distances; the yaw goes through the sim's trig.

import type { WreckTowConfig } from '@threat-command/packs/sim';
import type { Command, CommandRejectReason, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { disabledBit } from '@threat-command/packs/sim';
import { hasStatus, setStatus } from '../core/status';
import { isLegalToBuild, potentialCollisions } from '../construction/placement';
import { pathfinderOf } from '../construction/queries';
import type { LocomotionImpl } from '../move/locomotion';
import { cos, sin } from '../move/trig';
import { moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';
import { boundingCircleRadius } from '../spatial/geometry';
import { bankScrap, gone, wreckOf } from './index';
import type { WreckBody } from './index';

/**
 * The config as the component receives it: `convertUnits` has turned every `*Percent` key of the pack into a `*Fraction` (content/units.ts), so `speedPercent: 50` arrives as `speedFraction: 0.5`.
 * Reading `speedPercent` here was the FI-6b-3 bug: the cap was NaN and slowed nothing (docs/plans/fi-6c-fray.md section 3).
 */
export type TowConfig = Omit<WreckTowConfig, 'speedPercent' | 'winchSpeedPercent'> & { speedFraction: number; winchSpeedFraction?: number };

/** Ticks between looks while the Tinker walks to its wreck. */
const WALK_TICKS = 5;

export function towOf(o: SimObject): WreckTow | undefined {
  return o.components.find((c): c is WreckTow => c.type === 'wreckTow');
}

/** True while any disabled flag of the object is set, ignoring `held` (an object inside a building or transport is not a tow target). */
function isDisabledNow(o: SimObject): boolean {
  const held = 1 << disabledBit('held');
  for (let i = 0; i < o.disabled.length; i++) {
    const word = o.disabled[i] ?? 0;
    if ((i === 0 ? word & ~held : word) !== 0) return true;
  }
  return false;
}

export class WreckTow implements Component {
  readonly type = 'wreckTow';
  /** The wreck on the hitch, or 0. */
  hitched: ObjectId = 0;
  /** The wreck being walked to, or 0. */
  target: ObjectId = 0;
  /** The point the Tinker was sent to, to tell its own walk from another order. */
  private approach: Vec2 = { x: 0, y: 0 };

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: TowConfig, private readonly world: World) {}

  /** The owner holds the grant the tow needs; a tow with no `requiresUpgrade` (the Bandit's) needs none. */
  granted(): boolean {
    const need = this.cfg.requiresUpgrade;
    return need === undefined || need === '' || this.world.players[this.obj.owner]?.upgrades.has(need) === true;
  }

  /** The speed the hitched unit is held to, in percent of its top speed: the winch's when the owner holds the winch upgrade, else the plain cap. */
  capPercent(): number {
    const winch = this.cfg.winchUpgrade;
    const fast = winch !== undefined && this.cfg.winchSpeedFraction !== undefined && this.world.players[this.obj.owner]?.upgrades.has(winch) === true;
    return (fast ? (this.cfg.winchSpeedFraction as number) : this.cfg.speedFraction) * 100;
  }

  /** Orders the Tinker to the wreck; the refusal, or null when it set off. */
  order(target: ObjectId): CommandRejectReason | null {
    if (gone(this.obj)) return 'invalidTarget';
    if (!this.granted()) return 'prerequisites';
    if (this.hitched !== 0) return 'busy';
    const w = this.world.get(target);
    if (w === undefined || !this.canTake(w)) return 'invalidTarget';
    this.target = target;
    this.walkTo(w);
    this.world.wake(this.obj, this);
    return null;
  }

  /** A free wreck, or (`ownDisabled`) one of the owner's own ground vehicles that is disabled and not already on a hitch. */
  private canTake(w: SimObject): boolean {
    if (gone(w)) return false;
    const body = wreckOf(w);
    if (body !== undefined) return body.towedBy === 0;
    return this.isTowableVehicle(w);
  }

  /** The ownDisabled target class: an own, finished, ground vehicle (not this tower) that is disabled by any type but `held`, and that no tower has hitched. */
  private isTowableVehicle(w: SimObject): boolean {
    if (this.cfg.ownDisabled !== true || w.id === this.obj.id || w.owner !== this.obj.owner) return false;
    if (!w.template.kinds.includes('vehicle') || w.layer !== 'ground' || w.containedBy !== null || !isDisabledNow(w)) return false;
    if (w.slots.physics?.isAirborne() === true) return false;
    for (const o of this.world.objects()) {
      if (o.id !== this.obj.id && towOf(o)?.hitched === w.id) return false;
    }
    return true;
  }

  private walkTo(w: SimObject): void {
    const dx = this.obj.pos.x - w.pos.x;
    const dy = this.obj.pos.y - w.pos.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const stand = boundingCircleRadius(w.geometry) + boundingCircleRadius(this.obj.geometry) + this.cfg.reach * 0.5;
    this.approach = len > 0 ? { x: w.pos.x + (dx / len) * stand, y: w.pos.y + (dy / len) * stand } : { x: w.pos.x + stand, y: w.pos.y };
    const ai = this.obj.slots.ai;
    ai?.clearQueue?.();
    ai?.moveTo(this.approach);
  }

  /** Sets the hitched wreck down where it hangs. `forced` skips the clear-ground test (the Tinker died or boarded something). The refusal, or null. */
  release(forced: boolean): CommandRejectReason | null {
    const w = this.world.get(this.hitched);
    const body = w === undefined ? undefined : wreckOf(w);
    if (w === undefined || gone(w)) { this.free(); return null; }
    if (body === undefined) { this.setDownVehicle(w); return null; } // a vehicle is set down anywhere, its disable running on
    if (!forced && this.breakUp(w, body)) { this.free(); return null; }
    if (!forced && !this.groundClear(w)) return 'illegalLocation';
    setStatus(w.status, 'noCollisions', false);
    body.towedBy = 0;
    body.setDownBy = this.obj.owner; // the owner's gatherers leave it standing as a wall (scrap/index.ts `nearest`)
    pathfinderOf(this.world)?.addObstacle(w);
    this.free();
    return null;
  }

  /** The vehicle on the hitch is let go where it hangs: it moves again by itself once its disable has run out. */
  private setDownVehicle(w: SimObject): void {
    setStatus(w.status, 'noCollisions', false);
    this.free();
  }

  /**
   * Yield (FI-6c-4): a wreck set down within `deliverRange` (from its edge) of a finished `deliverAt` structure of the owner's is broken up there: `yieldFactor` times its remaining scrap goes to the owner's scrap
   * and `moneyPerScrap` of that amount again as money, and the wreck is gone. No ground test: nothing is put back. True when it was broken up.
   */
  private breakUp(w: SimObject, body: WreckBody): boolean {
    const at = this.cfg.deliverAt;
    const range = this.cfg.deliverRange;
    if (at === undefined || range === undefined || at.length === 0) return false;
    let near = false;
    for (const o of this.world.objects()) {
      if (o.owner !== this.obj.owner || !at.includes(o.template.id) || gone(o)) continue;
      const dx = o.pos.x - w.pos.x;
      const dy = o.pos.y - w.pos.y;
      const edge = Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(o.geometry); // from the structure's edge, as a big building's centre is far from where a truck can stop
      if (edge <= range) { near = true; break; }
    }
    if (!near) return false;
    const amount = Math.floor(body.scrap * (this.cfg.yieldFactor ?? 1));
    if (amount > 0) bankScrap(this.world, this.obj.owner, amount, body, this.cfg.moneyPerScrap ?? 0); // the player's `scrap.yield` multiplies the delivery's own yield
    body.scrap = 0;
    body.towedBy = 0;
    this.world.destroy(w.id);
    return true;
  }

  /** The Tinker is off the hitch. */
  private free(): void {
    this.hitched = 0;
    this.capSpeed(null);
  }

  /** The wreck may stand where it hangs: the terrain is open and nothing but the Tinker is in the footprint. */
  private groundClear(w: SimObject): boolean {
    if (isLegalToBuild(this.world, null, w.template.id, { x: w.pos.x, y: w.pos.y }, w.yaw, ['terrain']) !== 'ok') return false;
    for (const o of potentialCollisions(this.world, w.geometry, w.pos.x, w.pos.y, w.yaw)) {
      if (o.id === w.id || o.id === this.obj.id || hasStatus(o.status, 'noCollisions') || o.containedBy !== null || o.slots.physics?.isAirborne() === true) continue;
      return false;
    }
    return true;
  }

  private hitch(w: SimObject, body: WreckBody | undefined): void {
    if (body !== undefined) {
      pathfinderOf(this.world)?.removeObstacle(w);
      body.towedBy = this.obj.id;
    }
    setStatus(w.status, 'noCollisions');
    this.hitched = w.id;
    this.target = 0;
    this.follow(w);
  }

  /** The wreck hangs `gap` behind the Tinker's edge, facing the way the Tinker does. */
  private follow(w: SimObject): void {
    const d = boundingCircleRadius(this.obj.geometry) + boundingCircleRadius(w.geometry) + this.cfg.gap;
    w.pos.x = this.obj.pos.x - cos(this.obj.yaw) * d;
    w.pos.y = this.obj.pos.y - sin(this.obj.yaw) * d;
    w.pos.z = this.obj.pos.z;
    w.yaw = this.obj.yaw;
    this.world.services.partition.update(w);
  }

  private capSpeed(percent: number | null): void {
    const loco = this.obj.slots.locomotion as LocomotionImpl | undefined;
    if (loco === undefined) return;
    for (const l of loco.set.locomotors) l.capSpeedPercent(percent);
  }

  onDie(_c: Ctx, _info: DeathInfo): void {
    if (this.hitched !== 0) this.release(true);
  }

  update(_ctx: UpdateContext): Sleep {
    if (gone(this.obj)) return SLEEP_FOREVER;
    if (this.hitched !== 0) {
      const w = this.world.get(this.hitched);
      const body = w === undefined ? undefined : wreckOf(w);
      if (w !== undefined && body === undefined && !gone(w) && this.cfg.ownDisabled === true) { // an own disabled vehicle: let go when its disable ends, it changes hands, or it is taken inside something
        if (!isDisabledNow(w) || w.owner !== this.obj.owner || w.containedBy !== null) { this.setDownVehicle(w); return SLEEP_FOREVER; }
      } else if (w === undefined || body === undefined || gone(w) || body.towedBy !== this.obj.id) { this.free(); return SLEEP_FOREVER; } // it rotted, broke or was emptied
      if (this.obj.containedBy !== null) { this.release(true); return SLEEP_FOREVER; }
      this.follow(w);
      this.capSpeed(this.capPercent());
      return 1;
    }
    if (this.target === 0) return SLEEP_FOREVER;
    const w = this.world.get(this.target);
    if (w === undefined || !this.canTake(w)) { this.target = 0; return SLEEP_FOREVER; }
    const body = wreckOf(w);
    const dx = w.pos.x - this.obj.pos.x;
    const dy = w.pos.y - this.obj.pos.y;
    const gap = Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(w.geometry) - boundingCircleRadius(this.obj.geometry);
    const ai = this.obj.slots.ai;
    const goal = ai?.goal();
    const ownWalk = goal !== undefined && goal.kind === 'move' && goal.to.x === this.approach.x && goal.to.y === this.approach.y;
    if (gap <= this.cfg.reach) {
      if (goal !== undefined && goal.kind !== 'idle' && !ownWalk) { this.target = 0; return SLEEP_FOREVER; } // another order
      if (ownWalk) ai?.stop();
      this.hitch(w, body);
      return 1;
    }
    if (goal === undefined || goal.kind === 'idle') this.walkTo(w);
    else if (!ownWalk) { this.target = 0; return SLEEP_FOREVER; } // another order
    return WALK_TICKS;
  }

  writeHash(h: HashWriter): void {
    if (this.hitched === 0 && this.target === 0) return;
    h.f64(this.hitched);
    h.f64(this.target);
  }
}

export const wreckTowFactory: ComponentFactory = {
  type: 'wreckTow',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new WreckTow(moduleKey(obj, ctx, 'wreckTow'), obj, config as unknown as TowConfig, ctx.world),
};

export const towFactories: readonly ComponentFactory[] = [wreckTowFactory];

const refuse = (world: World, command: Command, id: ObjectId, reason: CommandRejectReason): void => {
  world.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: [id], reason });
};

/** `towWreck`: each object with `wreckTow` goes to the wreck and hitches it (in ascending id; a refused one is reported). */
export function towWreckOrders(world: World, command: Extract<Command, { type: 'towWreck' }>): void {
  for (const id of [...command.objects].sort((a, b) => a - b)) {
    const obj = world.get(id);
    const tow = obj === undefined ? undefined : towOf(obj);
    if (tow === undefined) continue;
    const refusal = tow.order(command.target);
    if (refusal !== null) refuse(world, command, id, refusal);
  }
}

/** `releaseWreck`: each object that tows a wreck sets it down where it hangs, or is refused `illegalLocation`. */
export function releaseWreckOrders(world: World, command: Extract<Command, { type: 'releaseWreck' }>): void {
  for (const id of [...command.objects].sort((a, b) => a - b)) {
    const obj = world.get(id);
    const tow = obj === undefined ? undefined : towOf(obj);
    if (tow === undefined || tow.hitched === 0) continue;
    const refusal = tow.release(false);
    if (refusal !== null) refuse(world, command, id, refusal);
  }
}

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The hitched wreck, the walk target and the approach point are saved; the speed cap is the locomotor's saved override.
persistClasses(WreckTow);
