// Owner: 2050 (Fray pass item 2, docs/components/eat-wreck.md). Eat Wreck: the Fray Magpie drives up to a wreck, works on it, and the wreck is gone and the Magpie is mended. The `eatWreck`
// component is an object power served by `specialPower`, in two phases:
//
//   - the verdict (`targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI alike) takes a visible wreck that a Tinker could strip (`usableWreck`: it still holds
//     scrap, is not gone and is not on a tow hitch), and refuses a caster that is at full health, dead, disabled, inside a container, still under construction or already busy with a wreck. There
//     is no range in the verdict: the order drives the caster to the wreck.
//   - `initiate` records the wreck and sends the caster to a point `reach` from its edge (the Tinker's stand point). On arrival the caster is stopped and works for `workSeconds`. At the end tick the
//     wreck is destroyed (its scrap is lost, not banked) and the caster regains `healthFraction` of its FULL health, capped at full. The power fires (`specialPowerFired`) and its reload starts then.
//
// Cancelled, with the wreck left standing and the reload not started, by another order (the caster's goal is no longer the walk to the wreck, or no longer idle while it works), a move off the
// spot, a disable, the caster's death, or the wreck going or being hitched. The walk is given up after `APPROACH_SECONDS`. No random draw: the only lookup is the wreck's own id.

import type { EatWreckConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PowerSlot, PowerTarget, SimObject, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { boundingCircleRadius } from '../spatial/geometry';
import { gone, wreckOf } from './index';

/** How long the walk to the wreck may last before it is given up, in seconds. */
export const APPROACH_SECONDS = 25;

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

function anyDisabled(o: SimObject): boolean {
  for (let i = 0; i < o.disabled.length; i++) if ((o.disabled[i] ?? 0) !== 0) return true;
  return false;
}

/** A wreck a Tinker could strip: still standing, still holding scrap, not on a hitch. */
export function usableWreck(w: SimObject): boolean {
  const b = wreckOf(w);
  return b !== undefined && !gone(w) && b.scrap > 0 && b.towedBy === 0;
}

export class EatWreckBody implements Component, SpecialPowerUpdate {
  readonly type = 'eatWreck';
  /** The wreck being eaten, or 0 when nothing is under way. */
  target: ObjectId = 0;
  /** The tick the work completes, or -1 while the caster is still driving up. */
  endTick = -1;
  /** The tick the walk is given up. */
  private giveUp = 0;
  /** Where the caster was sent. */
  private approach: Vec2 = { x: 0, y: 0 };
  /** Where the caster stood when the work began. */
  private startX = 0;
  private startY = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: EatWreckConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** Whether a wreck is being driven to or worked on now. */
  busy(): boolean {
    return this.target !== 0;
  }

  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { world, obj } = this;
    if (obj.containedBy !== null || dead(obj) || hasStatus(obj.status, 'underConstruction') || anyDisabled(obj) || this.target !== 0 || target.obj === undefined) return 'invalidTarget';
    const body = obj.slots.body;
    if (body === undefined || body.health >= body.maxHealth) return 'invalidTarget';
    const w = world.get(target.obj);
    if (w === undefined || !usableWreck(w)) return 'invalidTarget';
    if (!world.vision.isVisible(obj.owner, w)) return 'invalidTarget';
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    const { obj, world } = this;
    const w = world.get(target.obj as ObjectId) as SimObject;
    this.target = w.id;
    this.endTick = -1;
    this.giveUp = world.tick + APPROACH_SECONDS * TICKS_PER_SECOND;
    if (this.gap(w) <= this.cfg.reach) this.beginWork();
    else this.walkTo(w);
    world.wake(obj, this);
    return true;
  }

  /** Distance between the edges of the caster and the wreck. */
  private gap(w: SimObject): number {
    const dx = this.obj.pos.x - w.pos.x;
    const dy = this.obj.pos.y - w.pos.y;
    return Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(w.geometry) - boundingCircleRadius(this.obj.geometry);
  }

  private walkTo(w: SimObject): void {
    const dx = this.obj.pos.x - w.pos.x;
    const dy = this.obj.pos.y - w.pos.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const stand = boundingCircleRadius(w.geometry) + boundingCircleRadius(this.obj.geometry) + this.cfg.reach * 0.5;
    this.approach = { x: w.pos.x + (len > 0 ? dx / len : 1) * stand, y: w.pos.y + (len > 0 ? dy / len : 0) * stand };
    const ai = this.obj.slots.ai;
    ai?.clearQueue?.();
    ai?.moveTo(this.approach);
  }

  private beginWork(): void {
    this.obj.slots.ai?.stop();
    this.startX = this.obj.pos.x;
    this.startY = this.obj.pos.y;
    this.endTick = this.world.tick + Math.max(1, Math.round(this.cfg.workSeconds * TICKS_PER_SECOND));
  }

  private cancel(): void {
    this.target = 0;
    this.endTick = -1;
  }

  private finish(w: SimObject): void {
    const { obj, world, cfg } = this;
    const pos = { x: w.pos.x, y: w.pos.y };
    world.destroy(w.id);
    const body = obj.slots.body;
    if (body !== undefined) body.heal(body.maxHealth * cfg.healthFraction);
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === cfg.specialPower)?.markTriggered(pos, w.id);
  }

  update(_ctx: UpdateContext): Sleep {
    if (this.target === 0) return SLEEP_FOREVER;
    const { obj, world } = this;
    const w = world.get(this.target);
    if (dead(obj) || obj.containedBy !== null || anyDisabled(obj) || w === undefined || !usableWreck(w)) { this.cancel(); return SLEEP_FOREVER; }
    const goal = obj.slots.ai?.goal();
    if (this.endTick < 0) {
      // driving up: its own walk is the only goal it may hold
      if (this.gap(w) <= this.cfg.reach) { this.beginWork(); return 1; }
      if (goal !== undefined && goal.kind === 'move' && goal.to.x === this.approach.x && goal.to.y === this.approach.y) {
        if (world.tick >= this.giveUp) { this.cancel(); return SLEEP_FOREVER; }
        return 1;
      }
      if (goal !== undefined && goal.kind !== 'idle') { this.cancel(); return SLEEP_FOREVER; } // another order
      if (world.tick >= this.giveUp) { this.cancel(); return SLEEP_FOREVER; }
      this.walkTo(w); // the walk ended short of the wreck (a blocked path): try again
      return 1;
    }
    if ((goal !== undefined && goal.kind !== 'idle') || obj.pos.x !== this.startX || obj.pos.y !== this.startY) { this.cancel(); return SLEEP_FOREVER; }
    if (world.tick >= this.endTick) {
      this.finish(w);
      this.cancel();
      return SLEEP_FOREVER;
    }
    return 1;
  }

  onDie(_ctx: Ctx, _info: DeathInfo): void { this.cancel(); }

  writeHash(h: HashWriter): void {
    if (this.target === 0) return;
    h.u32(this.target);
    h.f64(this.endTick);
    h.f64(this.startX);
    h.f64(this.startY);
    h.f64(this.giveUp);
    h.f64(this.approach.x);
    h.f64(this.approach.y);
  }
}

export const eatWreckFactory: ComponentFactory = {
  type: 'eatWreck',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new EatWreckBody(moduleKey(obj, ctx, 'eatWreck'), obj, config as EatWreckConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const eatWreckFactories: readonly ComponentFactory[] = [eatWreckFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The order in progress (wreck, end tick, spots) is the component's own state and is saved.
persistClasses(EatWreckBody);
