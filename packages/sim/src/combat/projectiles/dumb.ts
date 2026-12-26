// Owner: WP-C. Dumb projectiles: shells that fly a cubic Bezier arc to their aim point and detonate there
// (EA DumbProjectileBehavior.cpp `calcFlightPath` 407, `update` 581, `detonate` 533; BezierSegment.cpp).
// Component type `dumbProjectile`. Spec: docs/components/projectile-dumb.md

import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec3, World } from '../../contracts';
import { SLEEP_FOREVER } from '../../contracts';
import { computeBonus } from '../bonuses';
import { DEATH_DETONATED, DAMAGE_UNRESISTABLE, makeDamageInfo } from '../damage';
import type { WeaponDef } from '../../contracts';
import { distance3d, groundHeight } from '../geom';
import { dealWeaponDamage } from '../radiusDamage';
import { emitWeaponDetonated, runDetonationOcl } from '../detonation';
import type { CombatRuntime } from '../runtime';
import { bodyOf, moduleKey } from '../slots';
import type { LaunchableProjectile, ProjectileLaunch } from '../slots';
import { atan2 } from '../../math/dmath';
import { judgeCollision, stopColliding } from '../projectileCollide';
import type { GarrisonHitKill } from '../projectileCollide';
import { persistClasses } from '../../persist/registry';

export interface DumbProjectileConfig {
  /** Detonates in the air after this long. EA default 10 s. */
  maxLifespanTicks?: number;
  /** Heights of the two inner Bezier control points above the highest terrain between start and end. */
  firstHeight?: number;
  secondHeight?: number;
  /** How far along the start-to-end line (percent of the distance) the inner control points sit. */
  firstPercentIndent?: number;
  secondPercentIndent?: number;
  /** Kill the projectile through its body (death type `detonated`) instead of destroying it. */
  detonateCallsKill?: boolean;
  /** How far per second the aim point may follow a moving victim. 0 = it does not follow. */
  flightPathAdjustDistPerTick?: number;
  /** Kill up to `count` occupants of a garrisoned building it hits, instead of exploding (EA `GarrisonHitKill*`, the flash-bang grenade). */
  garrisonHitKill?: GarrisonHitKill;
}

const DEFAULT_LIFESPAN_TICKS = 300; // 10000 ms

// ---- Bezier (BezierSegment.cpp) ----

function bez(p: readonly Vec3[], t: number): Vec3 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  const [p0, p1, p2, p3] = p as [Vec3, Vec3, Vec3, Vec3];
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    z: a * p0.z + b * p1.z + c * p2.z + d * p3.z,
  };
}

function lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

/** EA `getApproximateLength`: (chord + control polygon) / 2, splitting at 0.5 until the two differ by <= tolerance. */
export function bezierLength(p: readonly Vec3[], tolerance = 1): number {
  const [p0, p1, p2, p3] = p as [Vec3, Vec3, Vec3, Vec3];
  const l0 = distance3d(p0, p3);
  const l1 = distance3d(p0, p1) + distance3d(p1, p2) + distance3d(p2, p3);
  if (l1 - l0 > tolerance) {
    const a = lerp(p0, p1, 0.5);
    const b = lerp(p1, p2, 0.5);
    const c = lerp(p2, p3, 0.5);
    const ab = lerp(a, b, 0.5);
    const bc = lerp(b, c, 0.5);
    const mid = lerp(ab, bc, 0.5);
    return bezierLength([p0, a, ab, mid], tolerance) + bezierLength([mid, bc, c, p3], tolerance);
  }
  return (l0 + l1) / 2;
}

/** The flight path: `segments` points from start to end inclusive (EA `getSegmentPoints`). */
export function bezierPoints(p: readonly Vec3[], segments: number): Vec3[] {
  const out: Vec3[] = [];
  if (segments <= 0) return out;
  if (segments === 1) return [{ ...(p[3] as Vec3) }];
  for (let i = 0; i < segments; i++) out.push(bez(p, i / (segments - 1)));
  return out;
}

/** Control points per EA `calcFlightPath` (DumbProjectileBehavior.cpp:407). `highestTerrain` is the tallest ground between the ends. */
export function flightControlPoints(start: Vec3, end: Vec3, highestTerrain: number, cfg: DumbProjectileConfig): Vec3[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const ux = dist > 0 ? dx / dist : 0;
  const uy = dist > 0 ? dy / dist : 0;
  const first = (cfg.firstPercentIndent ?? 0) / 100;
  const second = (cfg.secondPercentIndent ?? 0) / 100;
  const hi = Math.max(highestTerrain, start.z, end.z);
  return [
    { ...start },
    { x: start.x + ux * dist * first, y: start.y + uy * dist * first, z: hi + (cfg.firstHeight ?? 0) },
    { x: start.x + ux * dist * second, y: start.y + uy * dist * second, z: hi + (cfg.secondHeight ?? 0) },
    { ...end },
  ];
}

function highestTerrainAlong(world: World, a: Vec3, b: Vec3): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / 10));
  let hi = -Infinity;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    hi = Math.max(hi, groundHeight(world, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 0));
  }
  return hi;
}

class DumbProjectile implements Component, LaunchableProjectile {
  readonly type = 'dumbProjectile';
  launcher: ObjectId | null = null;
  weaponId = '';

  private weaponDef: WeaponDef | null = null;
  private victim: ObjectId | null = null;
  private aimedAt: ObjectId | null = null;
  private bonusConditions: readonly string[] = [];
  private launched = false;
  private hasDetonated = false;
  private lifespanTick = 0;
  private start: Vec3 = { x: 0, y: 0, z: 0 };
  private end: Vec3 = { x: 0, y: 0, z: 0 };
  private path: Vec3[] = [];
  private segments = 0;
  private step = 0;
  private speed = 0;
  private readonly maxLifespanTicks: number;
  private readonly adjustPerTick: number;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: DumbProjectileConfig,
    private readonly rt: CombatRuntime, private readonly world: World) {
    this.maxLifespanTicks = (cfg.maxLifespanTicks ?? DEFAULT_LIFESPAN_TICKS);
    this.adjustPerTick = cfg.flightPathAdjustDistPerTick ?? 0;
  }

  get aimPoint(): Vec3 | null {
    return this.launched ? { ...this.end } : null;
  }

  /** `ProjectileSlot.weapon`: ruleset id of the weapon this projectile belongs to. */
  get weapon(): string {
    return this.weaponId;
  }

  /** The object the shooter chose, scattered or not (`ProjectileLaunch.aimedAt`); not hashed, not used by the flight. */
  get intendedVictim(): ObjectId | null {
    return this.aimedAt;
  }

  launch(a: ProjectileLaunch): void {
    this.launcher = a.launcher;
    this.aimedAt = a.aimedAt ?? a.victim;
    this.weaponDef = a.weapon;
    this.weaponId = a.weapon.id;
    this.victim = a.victim;
    this.bonusConditions = a.bonusConditions;
    this.speed = a.weapon.projectileSpeed;
    this.lifespanTick = this.world.tick + this.maxLifespanTicks;
    this.start = { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z };
    this.end = { ...a.destination };
    this.launched = true;
    if (!this.calcFlightPath(true)) {
      this.world.destroy(this.obj.id);
      return;
    }
    this.step = 0;
    this.world.wake(this.obj, this);
  }

  private calcFlightPath(recalcSegments: boolean): boolean {
    if (!(this.speed > 0)) return false;
    const hi = highestTerrainAlong(this.world, this.start, this.end);
    const ctrl = flightControlPoints(this.start, this.end, hi, this.cfg);
    if (recalcSegments) this.segments = Math.ceil(bezierLength(ctrl) / this.speed);
    this.path = bezierPoints(ctrl, this.segments);
    return true;
  }

  update(ctx: UpdateContext): Sleep {
    if (!this.launched || this.hasDetonated) return SLEEP_FOREVER;
    if (this.lifespanTick !== 0 && ctx.tick >= this.lifespanTick) { this.detonate(); return SLEEP_FOREVER; }
    if (this.step >= this.path.length) { this.detonate(); return SLEEP_FOREVER; }

    if (this.victim !== null && this.adjustPerTick > 0) {
      const v = this.world.get(this.victim);
      if (v !== undefined) {
        const c: Vec3 = { x: v.pos.x, y: v.pos.y, z: v.pos.z + (v.geometry.shape === 'sphere' ? 0 : v.geometry.height / 2) };
        const dx = c.x - this.end.x;
        const dy = c.y - this.end.y;
        const dz = c.z - this.end.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 0.1) {
          const d = Math.sqrt(d2);
          const m = Math.min(d, this.adjustPerTick);
          this.end = { x: this.end.x + (m * dx) / d, y: this.end.y + (m * dy) / d, z: this.end.z + (m * dz) / d };
          this.calcFlightPath(false);
          if (this.step >= this.path.length) { this.detonate(); return SLEEP_FOREVER; }
        }
      }
    }

    const p = this.path[this.step] as Vec3;
    if (this.step > 0) {
      const q = this.path[this.step - 1] as Vec3;
      if (p.x !== q.x || p.y !== q.y) this.obj.yaw = atan2(p.y - q.y, p.x - q.x);
    }
    this.obj.pos.x = p.x;
    this.obj.pos.y = p.y;
    this.obj.pos.z = p.z;
    this.step++;
    return 1;
  }

  /**
   * EA `DumbProjectileBehavior::projectileHandleCollision` (DumbProjectileBehavior.cpp:467): touching something the weapon collides with, the shell kills garrisoned occupants
   * (`GarrisonHitKill`) or explodes where it is, and takes no further part in the collide pass. Spec: docs/components/projectile-dumb.md P7.
   */
  onCollide(_ctx: Ctx, other: SimObject): void {
    if (!this.launched || this.hasDetonated) return;
    const outcome = judgeCollision(this.world, this.weaponDef, this.launcher, this.obj, other, this.victim, this.cfg.garrisonHitKill);
    if (outcome === 'ignore') return;
    if (outcome === 'consumed') {
      this.world.destroy(this.obj.id);
      return;
    }
    this.detonate();
    stopColliding(this.obj);
  }

  /** Radius damage at the projectile's position, attributed to the launcher; then the projectile is gone (DumbProjectileBehavior.cpp:533). */
  detonate(): void {
    if (this.hasDetonated) return;
    this.hasDetonated = true;
    const w = this.weaponDef;
    const bonus = w === null ? null : computeBonus(this.rt.data.globalBonuses, w, new Set(this.bonusConditions));
    if (w !== null && bonus !== null) {
      const launcher = this.launcher === null ? undefined : this.world.get(this.launcher);
      dealWeaponDamage(this.world, {
        weapon: w,
        bonus,
        sourceId: this.launcher,
        sourcePlayer: launcher === undefined ? this.obj.owner : launcher.owner,
        victimId: null,
        pos: { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z },
        selfIds: this.launcher === null ? [this.obj.id] : [this.launcher, this.obj.id],
      });
      emitWeaponDetonated(this.world, w.id, this.launcher, this.obj.pos);
      runDetonationOcl(this.world, w, this.obj);
    }
    const body = bodyOf(this.obj);
    if (this.cfg.detonateCallsKill === true && body !== undefined) {
      body.attemptDamage(makeDamageInfo({
        source: null, sourcePlayer: null, damageType: DAMAGE_UNRESISTABLE, deathType: DEATH_DETONATED, amount: body.maxHealth,
      }));
    } else this.world.destroy(this.obj.id);
  }

  writeHash(h: HashWriter): void {
    h.bool(this.launched);
    h.bool(this.hasDetonated);
    h.u32(this.launcher ?? 0);
    h.u32(this.victim ?? 0);
    h.u32(this.step);
    h.u32(this.segments);
    h.f64(this.lifespanTick);
    h.f64(this.end.x);
    h.f64(this.end.y);
    h.f64(this.end.z);
  }
}

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function dumbProjectileFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'dumbProjectile',
    phase: 'normal',
    status: 'partial', // tumbling and scale-weapon-speed are not ported
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      const p = new DumbProjectile(moduleKey(obj, ctx, 'dumbProjectile'), obj, (config ?? {}) as DumbProjectileConfig, rt, ctx.world);
      obj.slots.projectile = p;
      return p;
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(DumbProjectile);
