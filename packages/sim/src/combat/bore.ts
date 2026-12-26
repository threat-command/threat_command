// Owner: 2050 (FI-7 S2, docs/components/bore.md). `bore`: the Fusion Silo's Deep Bore. The power's target is a drawn line, `pos` (A) to `to` (B), at most the button's `needTargetLine:<max>` long.
//
//   press      a bore object (the trail, `template`, owned by the silo's owner) is made at A. Nothing else happens for `drillSeconds`: the charge drills in at A.
//   travel     then the charge moves along the line at `speed` units a second, and the trail follows it (placed on the ground at the charge's point each tick).
//   collapse   every structure whose footprint comes within `reach` of the path travelled so far takes one hit from the weapon `weapon` (its damage, its damage type), once per run. The path is
//              the segment each tick covers, so no structure is missed between two ticks. Structures of the silo's own owner and its allies are not hit.
//   crush      every unit whose footprint comes within `reach` of the segment loses `unitFraction` of its maximum health (unresistable), once per run, at the moment the head passes. Every owner's
//              units are hit, the silo's own and its allies' included. Not hit: a unit inside a building or a transport (the building takes the collapse), an aircraft in the air, and
//              the unattackable helpers (the trail, a cloud, decoys), wrecks, props and projectiles.
//   end        at B the trail is destroyed and the run is over. Its death (or the silo's) cancels the run and destroys the trail.
//
// The power is refused (`targetVerdict`, asked by the control bar, the sim and the AI alike) while a run is under way, while the silo is dead, disabled or inside another object, and for a line
// that is not finite or has no length. The line's length cap is the button's (`needTargetLine`). No random draw: the structures, then the units, are walked in ascending id order, distances are compared squared,
// and the only trig is `dmath.atan2` for the trail's facing. State (saved, hashed only while a run is under way): the line, the press tick, the trail's id, how far the charge has travelled
// and the structures and units already hit (object ids are unique, so one list holds both).

import type { BoreConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, ObjectView, Component, ComponentFactory, Ctx, HashWriter, ObjectId, PowerSlot, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { atan2 } from '../math/dmath';
import { groundHeight, placeObject } from '../ocl/runtime';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { makeDamageInfo } from './damage';
import { boundingCircleRadius } from './geom';
import { moduleKey } from './slots';
import type { StrikeCircle } from '../vision/strikeSight';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;
const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
/** What the bore collapses: a structure that is not a wreck (scrap), a prop (scenery) or unattackable. Units never count. */
export const isBoreTarget = (o: { readonly template: { readonly kinds: readonly string[] } }): boolean => {
  const kinds = o.template.kinds;
  return kinds.includes('structure') && !kinds.includes('wreck') && !kinds.includes('prop') && !kinds.includes('unattackable');
};
/** What the bore crushes for a percentage: a unit (not a structure) that is not a wreck, prop, projectile, inert or unattackable helper, is on the ground and is not inside a building or a transport. */
export const isBoreUnitTarget = (o: ObjectView): boolean => {
  const kinds = o.template.kinds;
  if (kinds.includes('structure') || kinds.includes('wreck') || kinds.includes('prop') || kinds.includes('unattackable') || kinds.includes('projectile') || kinds.includes('inert')) return false;
  if (o.containedBy !== null || o.slots.body === undefined || o.slots.body.maxHealth <= 0) return false;
  return !(o.slots.physics?.isAirborne() === true || hasStatus(o.status, 'airborneTarget'));
};
/** Dead or dying (a structure under construction still stands on the line, so it is hit). */
const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || (o.slots.body?.health ?? 0) <= 0;

/** One run under way. `done` is how far along the line the charge has travelled and collapsed what lies under it; `hit` the structures and units already hit. */
interface Run { ax: number; ay: number; ux: number; uy: number; len: number; start: number; bore: ObjectId; done: number; hit: ObjectId[] }

export class Bore implements Component, SpecialPowerUpdate {
  readonly type = 'bore';
  private run: Run | null = null;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: BoreConfig, private readonly world: World) {}

  /** A checkpoint load runs this on the rebuilt object: a run under way is polled again. */
  onCreate(_ctx: Ctx): void {
    if (this.run !== null) this.world.wake(this.obj, this);
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** True from the press until the trail reaches B. */
  running(): boolean {
    return this.run !== null;
  }

  /** Where the strike lands (vision/strikeSight.ts): from the press until the run ends, circles of `reach` along the whole drawn line, one every `reach` units from A and one at B; null otherwise. */
  strikeSight(): readonly StrikeCircle[] | null {
    const run = this.run;
    if (run === null) return null;
    const out: StrikeCircle[] = [];
    for (let d = 0; d < run.len; d += this.cfg.reach) out.push({ x: run.ax + run.ux * d, y: run.ay + run.uy * d, r: this.cfg.reach });
    out.push({ x: run.ax + run.ux * run.len, y: run.ay + run.uy * run.len, r: this.cfg.reach });
    return out;
  }

  /** Ticks of drill-in at A before the charge moves. */
  private drillTicks(): number {
    return Math.round(this.cfg.drillSeconds * TICKS_PER_SECOND);
  }

  /** Units along the line the charge has travelled at `tick`, clamped to the line. */
  private travelled(run: Run, tick: number): number {
    const elapsed = tick - run.start - this.drillTicks();
    if (elapsed <= 0) return 0;
    return Math.min(run.len, (elapsed * this.cfg.speed) / TICKS_PER_SECOND);
  }

  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { obj, world, cfg } = this;
    if (this.run !== null || gone(obj) || isDisabled(obj) || obj.containedBy !== null || world.content.template(cfg.template) === undefined) return 'invalidTarget';
    const a = target.pos;
    const b = target.to;
    if (a === undefined || b === undefined || target.obj !== undefined) return 'invalidTarget';
    if (typeof a.x !== 'number' || typeof a.y !== 'number' || typeof b.x !== 'number' || typeof b.y !== 'number' || !Number.isFinite(a.x + a.y + b.x + b.y)) return 'invalidTarget';
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return dx * dx + dy * dy > 0 && Number.isFinite(dx * dx + dy * dy) ? null : 'invalidTarget';
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    const { world, obj, cfg } = this;
    const a = target.pos as { x: number; y: number };
    const b = target.to as { x: number; y: number };
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const trail = world.create(cfg.template, obj.owner, { x: a.x, y: a.y, z: groundHeight(world, a.x, a.y) }, atan2(dy, dx));
    world.buildComplete(trail);
    trail.producer = obj.id;
    this.run = { ax: a.x, ay: a.y, ux: dx / len, uy: dy / len, len, start: world.tick, bore: trail.id, done: 0, hit: [] };
    // A and B ride on the launch event (public, like every superweapon's), so each client can draw the lane; the power has no view object, so `pos` changes nothing in the sim
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered({ x: a.x, y: a.y }, undefined, { x: b.x, y: b.y });
    world.wake(obj, this);
    return true;
  }

  /** Ends the run: the trail is destroyed. */
  private stop(): void {
    const run = this.run;
    this.run = null;
    if (run !== null) this.world.destroy(run.bore);
  }

  update(ctx: UpdateContext): Sleep {
    const run = this.run;
    if (run === null) return SLEEP_FOREVER;
    if (gone(this.obj)) { this.stop(); return SLEEP_FOREVER; }
    const trail = this.world.get(run.bore);
    if (trail === undefined) { this.stop(); return SLEEP_FOREVER; }
    const now = this.travelled(run, ctx.tick);
    if (now > run.done) {
      const from = run.done;
      run.done = now;
      const x = run.ax + run.ux * now;
      const y = run.ay + run.uy * now;
      placeObject(this.world, trail, x, y, groundHeight(this.world, x, y));
      this.collapseAlong(run, from, now);
    }
    if (run.done >= run.len) { this.stop(); return SLEEP_FOREVER; }
    return 1;
  }

  /** Collapses every structure the segment from `from` to `to` (distances along the line) passes within `reach` of, once each, in ascending id order. */
  private collapseAlong(run: Run, from: number, to: number): void {
    const { world, obj, cfg } = this;
    const weapon = world.content.weapons?.get(cfg.weapon);
    const tip = { x: run.ax + run.ux * to, y: run.ay + run.uy * to, z: 0 };
    // every structure whose footprint is within reach of the segment has its centre within reach + its radius + the segment's length of the tip
    const near = world.services.partition.inRange(tip, cfg.reach + (to - from), 'boundingCircle2d', (o) => isBoreTarget(o) && !dead(o));
    const reach = cfg.reach;
    if (weapon !== undefined) {
      for (const o of [...near].sort((p, q) => p.id - q.id)) {
        if (run.hit.includes(o.id)) continue;
        if (o.owner === obj.owner || world.relationship(o.owner, obj.owner) === 'allies') continue;
        if (distanceToSegment(o.pos.x, o.pos.y, run, from, to) - boundingCircleRadius(o.geometry) > reach) continue;
        run.hit.push(o.id);
        world.damage(o.id, makeDamageInfo({ source: obj.id, sourcePlayer: obj.owner, damageType: weapon.damageType, deathType: weapon.deathType, amount: weapon.primaryDamage, weapon: weapon.id }));
      }
    }
    if (!(cfg.unitFraction > 0)) return;
    const units = world.services.partition.inRange(tip, cfg.reach + (to - from), 'boundingCircle2d', (o) => isBoreUnitTarget(o) && !dead(o));
    for (const o of [...units].sort((p, q) => p.id - q.id)) {
      if (run.hit.includes(o.id)) continue;
      if (distanceToSegment(o.pos.x, o.pos.y, run, from, to) - boundingCircleRadius(o.geometry) > reach) continue;
      run.hit.push(o.id);
      world.damage(o.id, makeDamageInfo({ source: obj.id, sourcePlayer: obj.owner, damageType: 'unresistable', amount: (o.slots.body as { maxHealth: number }).maxHealth * cfg.unitFraction, weapon: cfg.weapon }));
    }
  }

  onDie(): void {
    this.stop();
  }

  /** A silo that is disabled (EMP, Blackout, Contagion, Trojan, no power) loses the run: its update does not run, so the charge would otherwise stand still and then catch up on the whole line. */
  onDisabledEdge(_ctx: Ctx, becomingDisabled: boolean): void {
    if (!becomingDisabled) return;
    if (this.run !== null && this.cfg.specialPower !== null) this.world.emit({ type: 'specialPowerRunLost', player: this.obj.owner, power: this.cfg.specialPower, source: this.obj.id });
    this.stop();
  }

  /** `world.destroy` passes through `onDestroy`, not `onDie`: a silo removed outright still takes its trail with it. */
  onDestroy(): void {
    this.stop();
  }

  writeHash(h: HashWriter): void {
    const run = this.run;
    if (run === null) return;
    h.f64(run.ax); h.f64(run.ay); h.f64(run.ux); h.f64(run.uy); h.f64(run.len);
    h.f64(run.start); h.u32(run.bore); h.f64(run.done);
    h.u32(run.hit.length);
    for (const id of run.hit) h.u32(id);
  }
}

/** Distance from a point to the part of the line from `from` to `to` (distances along it) that the point projects onto, as a plain distance. */
function distanceToSegment(px: number, py: number, run: Run, from: number, to: number): number {
  const along = (px - run.ax) * run.ux + (py - run.ay) * run.uy;
  const s = along < from ? from : along > to ? to : along;
  const qx = run.ax + run.ux * s - px;
  const qy = run.ay + run.uy * s - py;
  return Math.sqrt(qx * qx + qy * qy);
}

export const boreFactory: ComponentFactory = {
  type: 'bore',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const bore = new Bore(moduleKey(obj, ctx, 'bore'), obj, config as BoreConfig, ctx.world);
    addSpecialPowerUpdate(obj, bore);
    return bore;
  },
};

export const boreFactories: readonly ComponentFactory[] = [boreFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The run is its own state; the trail is an ordinary object saved with the world.
persistClasses(Bore);
