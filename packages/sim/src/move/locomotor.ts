// Locomotors (plan 6.2 `locomotor`; EA `Locomotor`, `LocomotorTemplate`): the functions that turn "go there at
// this speed" into forces on the physics body, one per appearance. Units are per tick, per tick^2 and radians
// per tick (the content compiler converts the ruleset's per-second values with `convertLocomotor`).
//
// Ported appearances: treads, wheels (four wheels, motorcycle), legs (two legs, with EA's wander offset), climber
// (its own function: slope-limited speed, backing down a slope), hover, wings (`wings.ts`), thrust (missiles: a 3-D
// forward direction the locomotor keeps itself, because `SimObject` carries yaw only) and other. Every appearance,
// surface and Z behaviour the Zero Hour data uses is covered by a named test (`docs/plans/locomotor-coverage.md`).

import type { DamageState, HashWriter, LocomotorDef as CompiledLocomotor, Surface } from '../contracts';
import { hasStatus, setCondition, setStatus } from '../core/status';
import type { SimObject, Vec3 } from '../contracts';
import type { PhysicsImpl, Turning } from './physics';
import type { TerrainQueries } from '../map/terrain';
import { acos, asin } from '../math/dmath';
import { atan2, cos, normalizeAngle, sin, stdAngleDiff } from './trig';
import { handleBehaviorZ, surfaceHeightAt } from './zBehaviour';
import { circlingGoal } from './wings';
import type { Rng } from '../contracts';
import { persistClasses } from '../persist/registry';

export type Appearance = 'treads' | 'fourWheels' | 'motorcycle' | 'twoLegs' | 'climber' | 'hover' | 'wings' | 'thrust' | 'other';
export type ZAxis =
  | 'noZMotiveForce' | 'seaLevel' | 'surfaceRelativeHeight' | 'absoluteHeight' | 'fixedSurfaceRelativeHeight'
  | 'fixedAbsoluteHeight' | 'fixedRelativeToGroundAndBuildings' | 'relativeToHighestLayer';

export const APPEARANCES: readonly Appearance[] = ['treads', 'fourWheels', 'motorcycle', 'twoLegs', 'climber', 'hover', 'wings', 'thrust', 'other'];
export const Z_AXES: readonly ZAxis[] = ['noZMotiveForce', 'seaLevel', 'surfaceRelativeHeight', 'absoluteHeight', 'fixedSurfaceRelativeHeight', 'fixedAbsoluteHeight', 'fixedRelativeToGroundAndBuildings', 'relativeToHighestLayer'];

/** A locomotor template in sim units. */
export interface LocomotorDef {
  id: string;
  surfaces: readonly Surface[];
  appearance: Appearance;
  zAxis: ZAxis;
  /** Distance per tick. */
  maxSpeed: number;
  maxSpeedDamaged: number;
  minSpeed: number;
  minTurnSpeed: number;
  /** Radians per tick. */
  maxTurnRate: number;
  maxTurnRateDamaged: number;
  /** Distance per tick^2. */
  acceleration: number;
  accelerationDamaged: number;
  braking: number;
  lift: number;
  liftDamaged: number;
  preferredHeight: number;
  preferredHeightDamping: number;
  speedLimitZ: number;
  /** Extra friction coefficient per tick added to the physics body's. */
  extra2DFriction: number;
  closeEnoughDist: number;
  /** Fraction of the bounding radius the object turns about, ahead of its centre (0 = turns in place). */
  turnPivotOffset: number;
  stickToGround: boolean;
  canMoveBackward: boolean;
  apply2DFrictionWhenAirborne: boolean;
  allowAirborneMotiveForce: boolean;
  /** Above this height over the terrain the object is an airborne target. */
  airborneTargetingHeight: number;
  /** `wings` only: radius of the circle flown while holding a position (0 = the minimum turn radius). Negative circles the other way. */
  circlingRadius: number;
  /** `thrust` only: the widest angle the thrust may point away from the heading, radians (0 = straight ahead). */
  maxThrustAngle: number;
  /** Legs: a non-zero width makes the walker weave about its line to the goal (civilians; EA `WanderWidthFactor`). */
  wanderWidthFactor: number;
  /** Legs: how long a weave is; the sweep rate is divided by it (EA `WanderLengthFactor`, default 1). */
  wanderLengthFactor: number;
  /** Radius a wandering unit stays within of its starting point, world units (EA `WanderAboutPointRadius`; read by the wander states). */
  wanderAboutPointRadius: number;
  /** Legs: refuses to move toward a goal higher than itself (EA `DownhillOnly`, the pinewood derby). */
  downhillOnly: boolean;
  /** Arrival is judged in 3-D, for objects that must come straight down (parachutes; EA `CloseEnoughDist3D`). */
  closeEnoughDist3D: boolean;
  /** Ultra-accurate slide: within `speed x factor` of the goal on both axes the object slides in instead of turning (EA `SlideIntoPlaceTime`, ticks). */
  slideIntoPlaceTicks: number;
}

/** A locomotor entry as the ruleset states it (per-second units, degrees); optional fields default as in EA. */
export interface LocomotorRules {
  id: string;
  surfaces: readonly string[];
  appearance?: string;
  zAxis?: string;
  speed: number;
  speedDamaged?: number;
  minSpeed?: number;
  minTurnSpeed?: number;
  acceleration: number;
  accelerationDamaged?: number;
  braking?: number;
  lift?: number;
  liftDamaged?: number;
  turnRateDegPerSec: number;
  turnRateDamagedDegPerSec?: number;
  preferredHeight?: number;
  preferredHeightDamping?: number;
  speedLimitZ?: number;
  extra2DFriction?: number;
  closeEnoughDist?: number;
  turnPivotOffset?: number;
  stickToGround?: boolean;
  canMoveBackward?: boolean;
  apply2DFrictionWhenAirborne?: boolean;
  allowAirborneMotiveForce?: boolean;
  airborneTargetingHeight?: number;
  circlingRadius?: number;
  maxThrustAngleDeg?: number;
  wanderWidthFactor?: number;
  wanderLengthFactor?: number;
  wanderAboutPointRadius?: number;
  downhillOnly?: boolean;
  closeEnoughDist3D?: boolean;
  slideIntoPlaceTimeMs?: number;
}

/** `Locomotor.cpp` BIGNUM as the importer keeps it (the default of Braking and MinTurnSpeed). */
export const RULES_BIGNUM = 99999;
const TICKS = 30;
const DEG_TO_RAD = Math.PI / 180;

function pick<T extends string>(value: string | undefined, names: readonly T[], fallback: T): T {
  return value !== undefined && (names as readonly string[]).includes(value) ? (value as T) : fallback;
}

const SURFACE_NAMES: readonly Surface[] = ['ground', 'water', 'cliff', 'air', 'rubble'];

/**
 * Per-second ruleset values to per-tick sim values (plan 5.10): speeds / 30, accelerations / 900, degrees per
 * second to radians per tick. A missing "damaged" value takes the undamaged one (EA `validate`).
 */
export function convertLocomotor(r: LocomotorRules): LocomotorDef {
  const turn = r.turnRateDegPerSec * DEG_TO_RAD / TICKS;
  const surfaces = r.surfaces.filter((s): s is Surface => (SURFACE_NAMES as readonly string[]).includes(s));
  return {
    id: r.id,
    surfaces,
    appearance: pick(r.appearance, APPEARANCES, 'other'),
    zAxis: pick(r.zAxis, Z_AXES, 'noZMotiveForce'),
    maxSpeed: r.speed / TICKS,
    maxSpeedDamaged: (r.speedDamaged ?? r.speed) / TICKS,
    minSpeed: (r.minSpeed ?? 0) / TICKS,
    minTurnSpeed: (r.minTurnSpeed ?? RULES_BIGNUM) / TICKS,
    maxTurnRate: turn,
    maxTurnRateDamaged: (r.turnRateDamagedDegPerSec ?? r.turnRateDegPerSec) * DEG_TO_RAD / TICKS,
    acceleration: r.acceleration / (TICKS * TICKS),
    accelerationDamaged: (r.accelerationDamaged ?? r.acceleration) / (TICKS * TICKS),
    braking: (r.braking ?? RULES_BIGNUM) / (TICKS * TICKS),
    lift: (r.lift ?? 0) / (TICKS * TICKS),
    liftDamaged: (r.liftDamaged ?? r.lift ?? 0) / (TICKS * TICKS),
    preferredHeight: r.preferredHeight ?? 0,
    preferredHeightDamping: r.preferredHeightDamping ?? 1,
    speedLimitZ: (r.speedLimitZ ?? 999999) / TICKS,
    extra2DFriction: (r.extra2DFriction ?? 0) / TICKS,
    closeEnoughDist: r.closeEnoughDist ?? 1,
    turnPivotOffset: r.turnPivotOffset ?? 0,
    stickToGround: r.stickToGround ?? false,
    canMoveBackward: r.canMoveBackward ?? false,
    apply2DFrictionWhenAirborne: r.apply2DFrictionWhenAirborne ?? false,
    allowAirborneMotiveForce: r.allowAirborneMotiveForce ?? false,
    airborneTargetingHeight: r.airborneTargetingHeight ?? Number.MAX_SAFE_INTEGER,
    circlingRadius: r.circlingRadius ?? 0,
    maxThrustAngle: (r.maxThrustAngleDeg ?? 0) * DEG_TO_RAD,
    wanderWidthFactor: r.wanderWidthFactor ?? 0,
    wanderLengthFactor: r.wanderLengthFactor ?? 1,
    wanderAboutPointRadius: r.wanderAboutPointRadius ?? 0,
    downhillOnly: r.downhillOnly ?? false,
    closeEnoughDist3D: r.closeEnoughDist3D ?? false,
    slideIntoPlaceTicks: ((r.slideIntoPlaceTimeMs ?? 0) * TICKS) / 1000,
  };
}

/**
 * Adapts a compiled locomotor (`SimContent.locomotors`, WP-A's per-tick units with `native` extras) to the movement
 * definition. Native extras (`extra2DFrictionPerTick`, `closeEnoughDist`, `stickToGround` ...) are read by name when present.
 */
export function locomotorFromContent(c: CompiledLocomotor): LocomotorDef {
  const n = c.native as Record<string, unknown>;
  const num = (k: string, d: number): number => (typeof n[k] === 'number' ? (n[k] as number) : d);
  const bool = (k: string, d: boolean): boolean => (typeof n[k] === 'boolean' ? (n[k] as boolean) : d);
  return {
    id: c.id,
    surfaces: c.surfaces.filter((s): s is Surface => (SURFACE_NAMES as readonly string[]).includes(s)),
    appearance: pick(c.appearance, APPEARANCES, 'other'),
    zAxis: pick(c.zAxis, Z_AXES, 'noZMotiveForce'),
    maxSpeed: c.speed,
    maxSpeedDamaged: c.speedDamaged,
    minSpeed: c.minSpeed,
    minTurnSpeed: c.minTurnSpeed,
    maxTurnRate: c.turnRate,
    maxTurnRateDamaged: c.turnRateDamaged,
    acceleration: c.acceleration,
    accelerationDamaged: c.accelerationDamaged,
    braking: c.braking,
    lift: c.lift,
    liftDamaged: c.liftDamaged,
    preferredHeight: c.preferredHeight,
    preferredHeightDamping: num('preferredHeightDamping', 1),
    // the pack's field is `speedLimitZ`, per second, with no unit suffix, so it arrives as a native of that name (`speedLimitZPerTick` is the spelling for hand-built content)
    speedLimitZ: typeof n['speedLimitZPerTick'] === 'number' ? (n['speedLimitZPerTick'] as number) : typeof n['speedLimitZ'] === 'number' ? (n['speedLimitZ'] as number) / TICKS : 999999,
    extra2DFriction: num('extra2DFrictionPerTick', 0),
    closeEnoughDist: num('closeEnoughDist', 1),
    turnPivotOffset: num('turnPivotOffset', 0),
    stickToGround: bool('stickToGround', false),
    canMoveBackward: bool('canMoveBackwards', false),
    apply2DFrictionWhenAirborne: bool('apply2DFrictionWhenAirborne', false),
    // An aircraft locomotor that does not say otherwise may drive itself while airborne (every Zero Hour air
    // locomotor sets AllowAirborneMotiveForce; without it a helicopter would stall the moment it left the ground).
    allowAirborneMotiveForce: bool('allowAirborneMotiveForce', c.surfaces.includes('air')),
    airborneTargetingHeight: num('airborneTargetingHeight', Number.MAX_SAFE_INTEGER),
    circlingRadius: num('circlingRadius', 0),
    maxThrustAngle: num('maxThrustAngleRad', 0),
    wanderWidthFactor: num('wanderWidthFactor', 0),
    wanderLengthFactor: num('wanderLengthFactor', 1),
    wanderAboutPointRadius: num('wanderAboutPointRadius', 0),
    downhillOnly: bool('downhillOnly', false),
    closeEnoughDist3D: bool('closeEnoughDist3D', false),
    slideIntoPlaceTicks: num('slideIntoPlaceTimeTicks', 0),
  };
}

const DAMAGE_ORDER: readonly DamageState[] = ['pristine', 'damaged', 'reallyDamaged', 'rubble'];

/** EA `MovementPenaltyDamageState` default: damaged values apply from `reallyDamaged` on. */
export function usesDamagedValues(state: DamageState): boolean {
  return DAMAGE_ORDER.indexOf(state) >= DAMAGE_ORDER.indexOf('reallyDamaged');
}

/** What a locomotor needs about the object it drives. */
export interface MoveEnv {
  obj: SimObject;
  physics: PhysicsImpl;
  terrain: TerrainQueries;
  tick: number;
  /** Negative, per tick^2. */
  gravity: number;
  damageState: DamageState;
  /** Whether a ground position is valid terrain for this mover (wheels look ahead before turning). */
  validTerrain: ((x: number, y: number) => boolean) | null;
}

export interface GoalPoint {
  x: number;
  y: number;
  z: number;
}

const MAX_BRAKING_FACTOR = 5;
const DONUT_TIME_TICKS = 75; // 2.5 s
const DONUT_DISTANCE = 40;
const MIN_VEL = 10 / TICKS;

function calcSlowDownDist(curSpeed: number, desiredSpeed: number, maxBraking: number): number {
  const delta = curSpeed - desiredSpeed;
  if (delta <= 0) return 0;
  return ((delta * delta) / Math.abs(maxBraking)) * 0.5 * 1.05;
}

function nearlyZero(a: number): boolean {
  return Math.abs(a) < 0.001;
}

/** Radius of the object's bounding circle. */
function boundingRadius(obj: SimObject): number {
  const g = obj.geometry;
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

/** EA `LocomotorTemplate::validate`: WINGS must have positive minSpeed and minTurnSpeed (otherwise they would hover); the repair value is 0.01 per tick. */
export const WINGS_MIN_REPAIR = 0.01;

/** A WINGS locomotor needs a positive minimum speed and turn speed (EA `LocomotorTemplate::validate`); the rest of the definition is used as it is. */
function repairWings(defIn: LocomotorDef): LocomotorDef {
  const def = withDefaults(defIn);
  return def.appearance === 'wings' && (def.minSpeed <= 0 || def.minTurnSpeed <= 0)
    ? { ...def, minSpeed: def.minSpeed <= 0 ? WINGS_MIN_REPAIR : def.minSpeed, minTurnSpeed: def.minTurnSpeed <= 0 ? WINGS_MIN_REPAIR : def.minTurnSpeed }
    : def;
}

/** A definition built by hand (a test fixture, an older caller) may leave out the fields added for the rarer appearances; they take EA's defaults. */
function withDefaults(def: LocomotorDef): LocomotorDef {
  if (def.maxThrustAngle !== undefined && def.wanderWidthFactor !== undefined && def.wanderLengthFactor !== undefined && def.wanderAboutPointRadius !== undefined
    && def.downhillOnly !== undefined && def.closeEnoughDist3D !== undefined && def.slideIntoPlaceTicks !== undefined) return def;
  return {
    ...def,
    maxThrustAngle: def.maxThrustAngle ?? 0,
    wanderWidthFactor: def.wanderWidthFactor ?? 0,
    wanderLengthFactor: def.wanderLengthFactor ?? 1,
    wanderAboutPointRadius: def.wanderAboutPointRadius ?? 0,
    downhillOnly: def.downhillOnly ?? false,
    closeEnoughDist3D: def.closeEnoughDist3D ?? false,
    slideIntoPlaceTicks: def.slideIntoPlaceTicks ?? 0,
  };
}

function normalize3(a: Vec3): Vec3 {
  const l = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  return l === 0 ? { x: a.x, y: a.y, z: a.z } : { x: a.x / l, y: a.y / l, z: a.z / l };
}

/** EA `getForwardSpeed3D`: the component-wise product with the heading (the same quirk as the 2-D measure), signed by its dot product. */
function forwardSpeed3D(v: Vec3, dir: Vec3): number {
  const vx = v.x * dir.x;
  const vy = v.y * dir.y;
  const vz = v.z * dir.z;
  const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
  return vx + vy + vz >= 0 ? speed : -speed;
}

/**
 * EA `tryToRotateVector3D`: rotates `cur` toward `goal` by at most `maxAngle` (negative: that fraction of the angle between them) about the axis
 * perpendicular to both. `out` receives the new unit direction (the unchanged `cur` when the angle is nearly zero); returns the angle turned.
 */
export function rotateVector3D(maxAngleIn: number, cur: Vec3, goal: Vec3, out: Vec3): number {
  let maxAngle = maxAngleIn;
  if (Math.abs(maxAngle) < 0.001) {
    out.x = cur.x; out.y = cur.y; out.z = cur.z;
    return 0;
  }
  const c = normalize3(cur);
  const g = normalize3(goal);
  const cosine = Math.min(1, Math.max(-1, c.x * g.x + c.y * g.y + c.z * g.z));
  let angleBetween = acos(cosine);
  if (maxAngle < 0) {
    maxAngle = -maxAngle * angleBetween;
    if (Math.abs(maxAngle) < 0.001) {
      out.x = cur.x; out.y = cur.y; out.z = cur.z;
      return 0;
    }
  }
  if (Math.abs(angleBetween) <= maxAngle) {
    out.x = g.x; out.y = g.y; out.z = g.z;
    return angleBetween;
  }
  // rotate about the normalised cross product (Rodrigues; the axis is perpendicular to `c`, so the k.v term vanishes)
  let kx = c.y * g.z - c.z * g.y;
  let ky = c.z * g.x - c.x * g.z;
  let kz = c.x * g.y - c.y * g.x;
  const kl = Math.sqrt(kx * kx + ky * ky + kz * kz);
  if (kl === 0) {
    out.x = c.x; out.y = c.y; out.z = c.z;
    return 0;
  }
  kx /= kl; ky /= kl; kz /= kl;
  angleBetween = maxAngle;
  const co = cos(maxAngle);
  const si = sin(maxAngle);
  out.x = c.x * co + (ky * c.z - kz * c.y) * si;
  out.y = c.y * co + (kz * c.x - kx * c.z) * si;
  out.z = c.z * co + (kx * c.y - ky * c.x) * si;
  return angleBetween;
}

/**
 * EA `calcDirectionToApplyThrust`: the direction to push so that the velocity error toward the goal shrinks fastest, solved from the time `t` at which
 * a push of `maxAccel` could close the distance given the velocity (gravity counted in). Null when the goal is where the object already is (keep the heading).
 */
export function thrustDirection(pos: Vec3, goal: Vec3, vel: Vec3, gravity: number, maxAccel: number): Vec3 | null {
  const vx = goal.x - pos.x;
  const vy = goal.y - pos.y;
  const vz = goal.z - pos.z;
  const distSqr = vx * vx + vy * vy + vz * vz;
  if (Math.abs(distSqr) < 0.001) return null;
  const cx = vel.x;
  const cy = vel.y;
  const cz = vel.z + gravity;
  const dist = Math.sqrt(distSqr);
  const velMagSqr = cx * cx + cy * cy + cz * cz;
  const velMag = Math.sqrt(velMagSqr);
  const denom = velMagSqr - maxAccel * maxAccel;
  if (Math.abs(denom) >= 0.001) {
    let t = (dist * (velMag + maxAccel)) / denom;
    const t2 = (dist * (velMag - maxAccel)) / denom;
    if (t >= 0 || t2 >= 0) {
      if (t < 0 || (t2 >= 0 && t2 < t)) t = t2;
      if (Math.abs(t) >= 0.001) {
        return normalize3({ x: vx / t - cx, y: vy / t - cy, z: vz / t - cz });
      }
    }
  }
  return normalize3({ x: vx, y: vy, z: vz });
}

export class Locomotor {
  def: LocomotorDef;
  preferredHeight: number;
  preferredHeightDamping: number;
  /** Aim at the goal's Z instead of the preferred height (EA `PRECISE_Z_POS`). */
  preciseZ = false;
  ultraAccurate = false;
  noSlowDownAsApproaching = false;
  /** Brake exactly onto the goal: the physics step stops moving x and y and the locomotor places the object. */
  isBraking = false;
  private brakingFactor = 1;
  private movingBackwards = false;
  private threePointTurn = false;
  private overWater = false;
  private maintainValid = false;
  private maintainX = 0;
  private maintainY = 0;
  private maintainZ = 0;
  private donutTimer: number;
  // Legs that weave (`wanderWidthFactor`): the sweep of the heading about the line to the goal (EA `m_angleOffset`, `m_offsetIncrement`, `OFFSET_INCREASING`).
  private angleOffset = 0;
  private offsetIncrement = 0;
  private offsetIncreasing = false;
  /** Climber: the goal is more than a cell above or below, so the speed falls with the slope (EA `CLIMBING`). */
  private climbing = false;
  /** Inside `moveTowardsPosition`: a leg's `moveTowardsAngle` then only turns (EA would recurse for a legs locomotor with a minimum speed; stock has none). */
  private steering = false;
  // Per-instance caps on the template (EA `setMaxLift`, `setMaxSpeed`, `setMaxTurnRate`, `setMaxBraking`; the value used is the smaller of the
  // template's and the cap, Locomotor.cpp:792-867): jets take off with no lift and land at their minimum speed, a dying jet or helicopter gets
  // a lift that lets it fall and no turning. Null = no cap (EA's BIGNUM).
  private liftOverride: number | null = null;
  private speedOverride: number | null = null;
  /** 2050 tether pin: holds the locomotor still, independent of `speedOverride` (the wreck tow's cap), so ending one keeps the other. */
  private pinned = false;
  /** 2050 Ram charge: the template's top speed is multiplied by this before the caps above apply, so a cap (a pin, a tow) still wins. 1 = none. */
  private speedFactor = 1;
  /** 2050 `upgrade.speed` (a general's speed tilt): another multiplier on the top speed, kept apart from the Ram charge's so each sets and clears its own. 1 = none. */
  private upgradeSpeedFactor = 1;
  private turnRateOverride: number | null = null;
  private brakingOverride: number | null = null;
  private accelOverride: number | null = null;
  /** Thrust: elevation of the heading above the ground plane, radians (`SimObject` has yaw only; the locomotor keeps the rest of the 3-D orientation). */
  pitch = 0;

  /** `rng` is drawn from only by a locomotor that weaves (EA draws three values for every locomotor; here the stream is left alone for the rest). */
  constructor(def: LocomotorDef, tick = 0, rng?: Rng) {
    this.def = repairWings(def);
    this.preferredHeight = def.preferredHeight;
    this.preferredHeightDamping = def.preferredHeightDamping;
    this.donutTimer = tick + DONUT_TIME_TICKS;
    if (this.def.wanderWidthFactor !== 0 && rng !== undefined) {
      this.angleOffset = rng.real(-Math.PI / 6, Math.PI / 6);
      this.offsetIncrement = (Math.PI / 40) * (rng.real(0.8, 1.2) / (this.def.wanderLengthFactor === 0 ? 1 : this.def.wanderLengthFactor));
      this.offsetIncreasing = rng.int(0, 1) === 1;
    }
  }

  /**
   * Milestone 7 (live content, docs/components/live-content.md): the locomotor reads `def` from now on, because the definition it was derived from changed
   * or the object's set now names another. Velocity, the caps (`setMaxLift` ...), the braking state, the donut timer and the instance's height all stay.
   */
  rebind(def: LocomotorDef): void {
    this.def = repairWings(def);
  }

  get surfaces(): readonly Surface[] {
    return this.def.surfaces;
  }

  get closeEnoughDist(): number {
    return this.def.closeEnoughDist;
  }

  get isMovingBackwards(): boolean {
    return this.movingBackwards;
  }

  maxSpeed(ds: DamageState): number {
    if (this.pinned) return 0;
    let v = usesDamagedValues(ds) ? this.def.maxSpeedDamaged : this.def.maxSpeed;
    if (this.speedFactor !== 1) v *= this.speedFactor;
    if (this.upgradeSpeedFactor !== 1) v *= this.upgradeSpeedFactor;
    return this.speedOverride !== null && v > this.speedOverride ? this.speedOverride : v;
  }

  maxTurnRate(ds: DamageState): number {
    let t = usesDamagedValues(ds) ? this.def.maxTurnRateDamaged : this.def.maxTurnRate;
    if (this.turnRateOverride !== null && t > this.turnRateOverride) t = this.turnRateOverride;
    return this.ultraAccurate ? t * 2 : t;
  }

  /** Braking deceleration per tick^2 (the template's, capped by `setMaxBraking`). */
  get braking(): number {
    const b = this.def.braking;
    return this.brakingOverride !== null && b > this.brakingOverride ? this.brakingOverride : b;
  }

  /** Minimum speed per tick (wings never go below it while airborne). */
  get minSpeed(): number {
    return this.def.minSpeed;
  }

  /** Caps (EA `setMaxLift` ...); `null` removes the cap, which is what EA's `BIGNUM` does. */
  setMaxLift(v: number | null): void {
    this.liftOverride = v;
  }

  setMaxSpeed(v: number | null): void {
    this.speedOverride = v;
  }

  /** 2050 wreck tow: caps the speed at `percent` of the template's top speed (`null` lifts the cap). The cap is the saved per-instance one, so it needs no state of its own. */
  capSpeedPercent(percent: number | null): void {
    this.speedOverride = percent === null ? null : (this.def.maxSpeed * percent) / 100;
  }

  /** 2050 tether pin: the locomotor's top speed is 0 while on; the tow cap under it is untouched. */
  pinSpeed(on: boolean): void {
    this.pinned = on;
  }

  /** 2050 Ram charge: runs at `factor` times the top speed (1 = back to normal). A cap set by `capSpeedPercent` or `setMaxSpeed` is applied after it, so the charge never runs through a pin or a tow. */
  setSpeedFactor(factor: number): void {
    this.speedFactor = factor;
  }

  /** 2050 `upgrade.speed`: the top speed is multiplied by `factor` for good (1 = none). Applied before the caps like the charge, so a pin or a tow still wins. */
  setUpgradeSpeedFactor(factor: number): void {
    this.upgradeSpeedFactor = factor;
  }

  get upgradeSpeed(): number {
    return this.upgradeSpeedFactor;
  }

  setMaxTurnRate(v: number | null): void {
    this.turnRateOverride = v;
  }

  setMaxBraking(v: number | null): void {
    this.brakingOverride = v;
  }

  maxAcceleration(ds: DamageState): number {
    const v = usesDamagedValues(ds) ? this.def.accelerationDamaged : this.def.acceleration;
    return this.accelOverride !== null && v > this.accelOverride ? this.accelOverride : v;
  }

  /** Cap on acceleration (EA `setMaxAcceleration`; a missile is held at 0 before ignition). */
  setMaxAcceleration(v: number | null): void {
    this.accelOverride = v;
  }

  maxLift(ds: DamageState): number {
    const v = usesDamagedValues(ds) ? this.def.liftDamaged : this.def.lift;
    return this.liftOverride !== null && v > this.liftOverride ? this.liftOverride : v;
  }

  /** Resets the donut timer (EA `startMove`). */
  startMove(tick: number): void {
    this.donutTimer = tick + DONUT_TIME_TICKS;
  }

  /** Pushes this locomotor's friction options onto the physics body (EA `setPhysicsOptions`). */
  setPhysicsOptions(physics: PhysicsImpl): void {
    physics.setExtraFriction(this.def.extra2DFriction + (this.ultraAccurate ? 0.5 : 0));
    physics.setAllowAirborneFriction(this.def.apply2DFrictionWhenAirborne);
    physics.setStickToGround(this.def.stickToGround);
  }

  /** Turns toward a goal point by at most `maxTurnRate`; returns the turn direction and the remaining angle. */
  private rotateAroundPivot(env: MoveEnv, gx: number, gy: number, maxTurnRate: number): { turn: Turning; rel: number } {
    const obj = env.obj;
    const angle = obj.yaw;
    let offset = this.def.turnPivotOffset;
    if (this.isBraking) offset = 0;
    let turn: Turning = 0;
    if (offset !== 0) {
      const radius = boundingRadius(obj);
      const pivot = offset * radius;
      const tx = obj.pos.x + cos(angle) * pivot;
      const ty = obj.pos.y + sin(angle) * pivot;
      const dx = gx - tx;
      const dy = gy - ty;
      if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) return { turn: 0, rel: 0 };
      const desired = atan2(dy, dx);
      let amount = stdAngleDiff(desired, angle);
      const rel = amount;
      if (amount > maxTurnRate) { amount = maxTurnRate; turn = 1; }
      else if (amount < -maxTurnRate) { amount = -maxTurnRate; turn = -1; }
      // rotate the position about the pivot, and the heading with it
      const c = cos(amount);
      const s = sin(amount);
      const px = obj.pos.x - tx;
      const py = obj.pos.y - ty;
      obj.pos.x = tx + px * c - py * s;
      obj.pos.y = ty + px * s + py * c;
      obj.yaw = normalizeAngle(angle + amount);
      return { turn, rel };
    }
    const desired = atan2(gy - obj.pos.y, gx - obj.pos.x);
    let amount = stdAngleDiff(desired, angle);
    const rel = amount;
    if (amount > maxTurnRate) { amount = maxTurnRate; turn = 1; }
    else if (amount < -maxTurnRate) { amount = -maxTurnRate; turn = -1; }
    obj.yaw = normalizeAngle(angle + amount);
    return { turn, rel };
  }

  private rotateTowards(env: MoveEnv, gx: number, gy: number): { turn: Turning; rel: number } {
    return this.rotateAroundPivot(env, gx, gy, this.maxTurnRate(env.damageState));
  }

  /**
   * Turn in place toward a heading and stay put (EA `locoUpdate_moveTowardsAngle`, minimum speed 0). Returns
   * whether the object is still turning.
   */
  moveTowardsAngle(env: MoveEnv, goalAngle: number): boolean {
    this.maintainValid = false;
    const obj = env.obj;
    if (this.def.minSpeed > 0 && !this.steering) {
      // Cannot stay in one place: move toward the heading at the minimum speed. A far-off "distance to go" keeps it from slowing for an arrival
      // (EA `locoUpdate_moveTowardsAngle`; `moveTowardsPosition` does the Z behaviour).
      const blocked = { value: false };
      this.moveTowardsPosition(env, { x: obj.pos.x + cos(goalAngle) * this.def.minSpeed * 2, y: obj.pos.y + sin(goalAngle) * this.def.minSpeed * 2, z: obj.pos.z }, 99999, this.def.minSpeed, blocked);
      return Math.abs(stdAngleDiff(goalAngle, obj.yaw)) > 1e-9;
    }
    const gx = obj.pos.x + cos(goalAngle) * 1000;
    const gy = obj.pos.y + sin(goalAngle) * 1000;
    const r = this.rotateTowards(env, gx, gy);
    env.physics.turning = r.turn;
    handleBehaviorZ(this, env, obj.pos.z);
    return r.turn !== 0;
  }

  /**
   * Drives the object toward `goal` (EA `locoUpdate_moveTowardsPosition`). `onPathDistToGoal` is the distance
   * left along the path; `blocked.value` says a unit is in the way (the locomotor then stops and turns).
   */
  moveTowardsPosition(env: MoveEnv, goal: GoalPoint, onPathDistToGoal: number, desiredSpeed: number, blocked: { value: boolean }): void {
    this.maintainValid = false;
    const { obj, physics } = env;
    const maxSpeed = this.maxSpeed(env.damageState);
    const desired = desiredSpeed > maxSpeed ? maxSpeed : desiredSpeed;
    const distToStopAtMaxSpeed = (maxSpeed / this.braking) * maxSpeed / 2;
    if (onPathDistToGoal > 10 && onPathDistToGoal > distToStopAtMaxSpeed) {
      this.isBraking = false;
      this.brakingFactor = 1;
    }
    const dx = goal.x - obj.pos.x;
    const dy = goal.y - obj.pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    let pathDist = onPathDistToGoal;
    if (dist > pathDist) {
      if (dist > 2 * pathDist) this.isBraking = true;
      pathDist = dist;
    }
    const airborne = physics.isAirborne();
    physics.applyMotiveForce({ x: 0, y: 0, z: 0 });

    if (blocked.value) {
      if (desired > physics.velocityMagnitude()) blocked.value = false;
      if (airborne && this.def.surfaces.includes('air')) blocked.value = false;
    }
    if (blocked.value) {
      physics.scrubVelocity2D(desired);
      // a weaving walker keeps its heading while held (EA skips the turn when WanderWidthFactor is set)
      if (this.def.wanderWidthFactor === 0) blocked.value = this.rotateTowards(env, goal.x, goal.y).turn !== 0;
      handleBehaviorZ(this, env, goal.z);
      return;
    }

    if (this.def.appearance === 'wings') this.isBraking = false;
    const wasBraking = hasStatus(obj.status, 'braking');
    physics.turning = 0;
    this.steering = true;
    if (this.def.allowAirborneMotiveForce || !airborne) {
      switch (this.def.appearance) {
        case 'twoLegs':
          this.moveLegs(env, goal, pathDist, desired);
          break;
        case 'climber':
          this.moveClimb(env, goal, pathDist, desired);
          break;
        case 'fourWheels':
        case 'motorcycle':
          this.moveWheels(env, goal, pathDist, desired);
          break;
        case 'treads':
          this.moveTreads(env, goal, pathDist, desired);
          break;
        case 'hover':
          this.moveOther(env, goal, pathDist, desired);
          this.updateOverWater(env);
          break;
        case 'wings':
          this.moveWings(env, goal, pathDist, desired);
          break;
        case 'thrust':
          this.moveThrust(env, goal, pathDist, desired);
          break;
        default:
          this.moveOther(env, goal, pathDist, desired);
          break;
      }
    }
    this.steering = false;
    handleBehaviorZ(this, env, goal.z);
    setStatus(obj.status, 'braking', this.isBraking);
    if (wasBraking) {
      // Braking objects do not follow the physics: they glide straight onto the goal.
      if (dist > 0.001) {
        let vel = Math.abs(physics.forwardSpeed2D());
        if (vel < MIN_VEL) vel = MIN_VEL;
        if (vel > dist) vel = dist;
        obj.pos.x += (dx / dist) * vel;
        obj.pos.y += (dy / dist) * vel;
      }
    }
  }

  private updateOverWater(env: MoveEnv): void {
    const over = env.terrain.isUnderWater(env.obj.pos.x, env.obj.pos.y);
    if (over !== this.overWater) {
      this.overWater = over;
      setCondition(env.obj.conditions, 'overWater', over);
    }
  }

  /** Force that accelerates (or brakes) the object along its heading toward `goalSpeed`, no more than needed. */
  private driveToSpeed(env: MoveEnv, goalSpeed: number, actualSpeed: number, acceleration: number, brakingValue: number, backwards = false): void {
    let speedDelta = goalSpeed - actualSpeed;
    if (backwards) speedDelta = -goalSpeed + actualSpeed;
    if (speedDelta === 0) return;
    const mass = env.physics.mass;
    let accel: number;
    if (backwards) accel = speedDelta < 0 ? -acceleration : brakingValue;
    else accel = speedDelta > 0 ? acceleration : -brakingValue;
    let force = mass * accel;
    const maxNeeded = mass * speedDelta;
    if (Math.abs(force) > Math.abs(maxNeeded)) force = maxNeeded;
    const dx = cos(env.obj.yaw);
    const dy = sin(env.obj.yaw);
    env.physics.applyMotiveForce({ x: force * dx, y: force * dy, z: 0 });
  }

  /** EA `moveTowardsPositionTreads`: tanks. Speed falls linearly to 0 as the heading error reaches 45 degrees. */
  private moveTreads(env: MoveEnv, goal: GoalPoint, onPathDistToGoal: number, desiredIn: number): void {
    const { obj, physics } = env;
    const ds = env.damageState;
    const maxSpeed = this.maxSpeed(ds);
    const desired = desiredIn > maxSpeed ? maxSpeed : desiredIn;
    const maxAcceleration = this.maxAcceleration(ds);
    const r = this.rotateTowards(env, goal.x, goal.y);
    physics.turning = r.turn;
    let angleCoeff = Math.abs(r.rel) / (Math.PI / 4);
    if (angleCoeff > 1) angleCoeff = 1;
    const dx = obj.pos.x - goal.x;
    const dy = obj.pos.y - goal.y;
    let goalSpeed = (1 - angleCoeff) * desired;
    const actualSpeed = physics.forwardSpeed2D();
    const braking = this.braking;
    const slowDownTime = actualSpeed / braking;
    const slowDownDist = (actualSpeed / 1.5) * slowDownTime;
    if (dx * dx + dy * dy < 20 * 20 && angleCoeff > 0.05) goalSpeed = actualSpeed * 0.6;
    if (onPathDistToGoal < slowDownDist && !this.isBraking && !this.noSlowDownAsApproaching) {
      this.isBraking = true;
      this.brakingFactor = 1.1;
    }
    if (onPathDistToGoal > 10 && onPathDistToGoal > 2 * slowDownDist) this.isBraking = false;
    if (this.isBraking) {
      this.brakingFactor = slowDownDist / onPathDistToGoal;
      this.brakingFactor *= this.brakingFactor;
      if (this.brakingFactor > MAX_BRAKING_FACTOR) this.brakingFactor = MAX_BRAKING_FACTOR;
      if (slowDownDist > onPathDistToGoal) {
        goalSpeed = actualSpeed - braking;
        if (goalSpeed < 0) goalSpeed = 0;
      } else if (slowDownDist > onPathDistToGoal * 0.75) {
        goalSpeed = actualSpeed - braking / 2;
        if (goalSpeed < 0) goalSpeed = 0;
      } else {
        goalSpeed = actualSpeed;
      }
    }
    this.driveToSpeed(env, goalSpeed, actualSpeed, maxAcceleration, this.brakingFactor * braking);
  }

  /** EA `moveTowardsPositionWheels`: trucks. They can only turn while moving and slow to `minTurnSpeed` to turn. */
  private moveWheels(env: MoveEnv, goal: GoalPoint, onPathDistToGoal: number, desiredIn: number): void {
    const { obj, physics } = env;
    const ds = env.damageState;
    const maxSpeed = this.maxSpeed(ds);
    const maxTurnRate = this.maxTurnRate(ds);
    const maxAcceleration = this.maxAcceleration(ds);
    let desired = desiredIn > maxSpeed ? maxSpeed : desiredIn;
    let turnSpeed = this.def.minTurnSpeed;
    const angle = obj.yaw;
    const desiredAngle = atan2(goal.y - obj.pos.y, goal.x - obj.pos.x);
    let relAngle = stdAngleDiff(desiredAngle, angle);
    let moveBackwards = false;
    if (turnSpeed < maxSpeed / 4) turnSpeed = maxSpeed / 4;
    let actualSpeed = physics.forwardSpeed2D();
    let do3pointTurn = false;
    if (actualSpeed === 0) {
      this.movingBackwards = false;
      if (this.def.canMoveBackward && Math.abs(relAngle) > Math.PI / 2) {
        this.movingBackwards = true;
        this.threePointTurn = onPathDistToGoal > 5 * obj.geometry.majorRadius;
      }
    }
    if (this.movingBackwards) {
      if (Math.abs(relAngle) < Math.PI / 2) {
        moveBackwards = false;
        this.movingBackwards = false;
      } else {
        moveBackwards = true;
        this.threePointTurn = onPathDistToGoal > 5 * obj.geometry.majorRadius;
        do3pointTurn = this.threePointTurn;
        if (!do3pointTurn) {
          const flipped = stdAngleDiff(desiredAngle, Math.PI);
          relAngle = stdAngleDiff(flipped, angle);
        }
      }
    }
    if (Math.abs(relAngle) > Math.PI / 20 && desired > turnSpeed) desired = turnSpeed;
    let goalSpeed = desired;
    if (moveBackwards) actualSpeed = -actualSpeed;
    const braking = this.braking;
    const slowDownTime = actualSpeed / braking + 1;
    const slowDownDist = (actualSpeed / 1.5) * slowDownTime + actualSpeed;
    let effectiveSlowDownDist = slowDownDist;
    if (effectiveSlowDownDist < 10) effectiveSlowDownDist = 10;

    if (Math.abs(relAngle) > Math.PI / 12) {
      // turning hard: do not drive the next half second into impassable terrain
      const distance = 15 * (goalSpeed + actualSpeed) / 2;
      let targetAngle = angle;
      let tf = ((goalSpeed + actualSpeed) / 2) / turnSpeed;
      if (tf > 1) tf = 1;
      const turnAmount = 15 * tf * maxTurnRate / 4;
      targetAngle += relAngle < 0 ? -turnAmount : turnAmount;
      const offX = cos(targetAngle) * distance;
      const offY = sin(targetAngle) * distance;
      const valid = env.validTerrain;
      if (valid !== null && (!valid(obj.pos.x + offX / 2, obj.pos.y + offY / 2) || !valid(obj.pos.x + offX, obj.pos.y + offY))) {
        const r = this.rotateTowards(env, goal.x, goal.y);
        physics.turning = r.turn;
        physics.applyMotiveForce({ x: 0, y: 0, z: 0 });
        return;
      }
    }

    if (onPathDistToGoal < effectiveSlowDownDist && !this.isBraking && !this.noSlowDownAsApproaching) {
      this.isBraking = true;
      this.brakingFactor = 1.1;
    }
    if (onPathDistToGoal > 10 && onPathDistToGoal > 2 * slowDownDist) this.isBraking = false;
    if (onPathDistToGoal > DONUT_DISTANCE) this.donutTimer = env.tick + DONUT_TIME_TICKS;
    else if (this.donutTimer < env.tick) this.isBraking = true;

    if (this.isBraking) {
      this.brakingFactor = 1;
      if (slowDownDist > onPathDistToGoal) {
        goalSpeed = actualSpeed - braking;
        if (goalSpeed < 0) goalSpeed = 0;
      } else if (slowDownDist > onPathDistToGoal * 0.75) {
        goalSpeed = actualSpeed - braking / 2;
        if (goalSpeed < 0) goalSpeed = 0;
      } else {
        goalSpeed = actualSpeed;
      }
    }

    let turnFactor = actualSpeed / turnSpeed;
    if (turnFactor < 0) turnFactor = -turnFactor;
    if (turnFactor > 1) turnFactor = 1;
    const turnAmount = turnFactor * maxTurnRate;
    let rot: { turn: Turning; rel: number };
    if (moveBackwards && !do3pointTurn) {
      rot = this.rotateAroundPivot(env, obj.pos.x - (goal.x - obj.pos.x), obj.pos.y - (goal.y - obj.pos.y), turnAmount);
    } else {
      rot = this.rotateAroundPivot(env, goal.x, goal.y, turnAmount);
    }
    physics.turning = rot.turn;
    this.driveToSpeed(env, goalSpeed, actualSpeed, maxAcceleration, this.brakingFactor * braking, moveBackwards);
  }

  /** EA `moveTowardsPositionLegs`: infantry. Turn first (the speed drops with the heading error), stop at `minSpeed`. */
  private moveLegs(env: MoveEnv, goal: GoalPoint, onPathDistToGoal: number, desiredIn: number): void {
    const { obj, physics } = env;
    if (this.def.downhillOnly && obj.pos.z < goal.z) return;
    const ds = env.damageState;
    const maxAcceleration = this.maxAcceleration(ds);
    const maxSpeed = this.maxSpeed(ds);
    const desired = desiredIn > maxSpeed ? maxSpeed : desiredIn;
    const actualSpeed = physics.forwardSpeed2D();
    let desiredAngle = atan2(goal.y - obj.pos.y, goal.x - obj.pos.x);
    if (this.def.wanderWidthFactor !== 0) desiredAngle = this.weave(desiredAngle, actualSpeed);
    const relAngle = stdAngleDiff(desiredAngle, obj.yaw);
    this.moveTowardsAngle(env, desiredAngle);
    let angleCoeff = Math.abs(relAngle) / (Math.PI / 4);
    if (angleCoeff > 1) angleCoeff = 1;
    let goalSpeed = (1 - angleCoeff) * desired;
    const slowDownDist = calcSlowDownDist(actualSpeed, this.minSpeed, this.braking);
    if (onPathDistToGoal < slowDownDist && !this.noSlowDownAsApproaching) goalSpeed = this.minSpeed;
    this.driveToSpeed(env, goalSpeed, actualSpeed, maxAcceleration, this.braking);
  }

  /**
   * EA's wander offset (`moveTowardsPositionLegs`): the heading is pushed off the line to the goal by an angle that sweeps back and forth between
   * +-(pi / 8 x width), advancing with the walker's speed, so the walker zig-zags toward it.
   */
  private weave(desiredAngle: number, actualSpeed: number): number {
    const limit = (Math.PI / 8) * this.def.wanderWidthFactor;
    if (this.offsetIncreasing) {
      this.angleOffset += this.offsetIncrement * actualSpeed;
      if (this.angleOffset > limit) this.offsetIncreasing = false;
    } else {
      this.angleOffset -= this.offsetIncrement * actualSpeed;
      if (this.angleOffset < -limit) this.offsetIncreasing = true;
    }
    return normalizeAngle(desiredAngle + this.angleOffset);
  }

  /**
   * EA `moveTowardsPositionClimb`: infantry on a cliff. While the goal is more than a cell above or below (until within 1 unit of its height) the unit is
   * climbing: it backs down when the next step is lower, and its speed is divided by four times the slope of that step.
   */
  private moveClimb(env: MoveEnv, goal: GoalPoint, onPathDistToGoal: number, desiredIn: number): void {
    const { obj, physics } = env;
    const ds = env.damageState;
    const maxAcceleration = this.maxAcceleration(ds);
    const maxSpeed = this.maxSpeed(ds);
    let desired = desiredIn > maxSpeed ? maxSpeed : desiredIn;
    let moveBackwards = false;
    const dz = obj.pos.z - goal.z;
    if (dz * dz > 100) this.climbing = true;
    if (Math.abs(dz) < 1) this.climbing = false;
    if (this.climbing) {
      let nx = goal.x - obj.pos.x;
      let ny = goal.y - obj.pos.y;
      const len = Math.sqrt(nx * nx + ny * ny);
      if (len > 0) { nx /= len; ny /= len; }
      const stepX = nx + obj.pos.x;
      const stepY = ny + obj.pos.y;
      const stepZ = env.terrain.heightAt(stepX, stepY);
      if (stepZ < obj.pos.z - 0.1) moveBackwards = true;
      let slope = Math.abs(stepZ - obj.pos.z);
      if (slope < 1) slope = 1;
      if (slope > 1) desired /= slope * 4;
    }
    this.movingBackwards = moveBackwards;
    const angle = obj.yaw;
    let desiredAngle = atan2(goal.y - obj.pos.y, goal.x - obj.pos.x);
    let relAngle = stdAngleDiff(desiredAngle, angle);
    if (moveBackwards) {
      desiredAngle = stdAngleDiff(desiredAngle, Math.PI);
      relAngle = stdAngleDiff(desiredAngle, angle);
    }
    this.moveTowardsAngle(env, desiredAngle);
    let angleCoeff = Math.abs(relAngle) / (Math.PI / 4);
    if (angleCoeff > 1) angleCoeff = 1;
    let goalSpeed = (1 - angleCoeff) * desired;
    let actualSpeed = physics.forwardSpeed2D();
    if (moveBackwards) actualSpeed = -actualSpeed;
    const slowDownDist = calcSlowDownDist(actualSpeed, this.minSpeed, this.braking);
    if (onPathDistToGoal < slowDownDist && !this.noSlowDownAsApproaching) goalSpeed = this.minSpeed;
    this.driveToSpeed(env, goalSpeed, actualSpeed, maxAcceleration, this.braking, moveBackwards);
  }

  /** EA `moveTowardsPositionOther` (also used by hover): turn toward the goal and run at the desired speed. */
  private moveOther(env: MoveEnv, goal: GoalPoint, onPathDistToGoal: number, desiredIn: number): void {
    const { obj, physics } = env;
    const ds = env.damageState;
    const maxAcceleration = this.maxAcceleration(ds);
    const maxSpeed = this.maxSpeed(ds);
    const desired = desiredIn > maxSpeed ? maxSpeed : desiredIn;
    let goalSpeed = desired;
    const actualSpeed = physics.forwardSpeed2D();
    // EA copies the heading before it turns, so the force acts along last tick's heading (treads, wheels and
    // legs read it after turning).
    let dirX = cos(obj.yaw);
    let dirY = sin(obj.yaw);
    const slide = this.def.slideIntoPlaceTicks * goalSpeed;
    if (this.ultraAccurate && Math.abs(goal.y - obj.pos.y) <= slide && Math.abs(goal.x - obj.pos.x) <= slide) {
      // very close and ultra accurate: do not turn, push straight at the goal (EA `ULTRA_ACCURATE` + `SlideIntoPlaceTime`)
      physics.turning = 0;
      const sx = goal.x - obj.pos.x;
      const sy = goal.y - obj.pos.y;
      const sl = Math.sqrt(sx * sx + sy * sy);
      if (sl > 0) { dirX = sx / sl; dirY = sy / sl; }
    } else {
      const r = this.rotateTowards(env, goal.x, goal.y);
      physics.turning = r.turn;
    }
    if (!this.noSlowDownAsApproaching) {
      const slowDownDist = calcSlowDownDist(actualSpeed, this.minSpeed, this.braking);
      if (onPathDistToGoal < slowDownDist) goalSpeed = this.minSpeed;
    }
    const speedDelta = goalSpeed - actualSpeed;
    if (speedDelta !== 0) {
      const mass = physics.mass;
      let force = mass * (speedDelta > 0 ? maxAcceleration : -this.braking);
      const maxNeeded = mass * speedDelta;
      if (Math.abs(force) > Math.abs(maxNeeded)) force = maxNeeded;
      physics.applyMotiveForce({ x: force * dirX, y: force * dirY, z: 0 });
    }
  }

  /** The unit heading of the object in 3-D: the yaw on the ground plane, tipped up by `pitch`. */
  forwardDir(obj: SimObject): Vec3 {
    const cp = cos(this.pitch);
    return { x: cos(obj.yaw) * cp, y: sin(obj.yaw) * cp, z: sin(this.pitch) };
  }

  /** Turns `obj` toward the 3-D direction `dir` by at most `maxAngle` (EA `tryToOrientInThisDirection3D`); returns the angle turned. */
  private orientTowards(obj: SimObject, maxAngle: number, dir: Vec3): number {
    const cur = this.forwardDir(obj);
    const out = { x: 0, y: 0, z: 0 };
    const turned = rotateVector3D(maxAngle, cur, dir, out);
    if (turned !== 0) {
      obj.yaw = normalizeAngle(atan2(out.y, out.x));
      const horizontal = Math.sqrt(out.x * out.x + out.y * out.y);
      this.pitch = atan2(out.z, horizontal);
    }
    return turned;
  }

  /**
   * EA `moveTowardsPositionThrust`: missiles. Speed is held between the minimum and the top speed; the thrust is pointed (within `maxThrustAngle` of the
   * heading) at the direction that best cancels the velocity error toward the goal (`calcDirectionToApplyThrust`), and the heading itself follows the
   * velocity, turning at most the turn rate (three times that while braking onto the goal).
   */
  private moveThrust(env: MoveEnv, goal: GoalPoint, onPathDistToGoal: number, desiredIn: number): void {
    const { obj, physics } = env;
    const ds = env.damageState;
    let maxForwardSpeed = this.maxSpeed(ds);
    let desiredSpeed = desiredIn < this.def.minSpeed ? this.def.minSpeed : desiredIn > maxForwardSpeed ? maxForwardSpeed : desiredIn;
    const v = physics.velocity;
    const fwd = this.forwardDir(obj);
    const actualForward = forwardSpeed3D(v, fwd);
    const braking = this.braking;
    if (braking > 0) {
      const slowDownDist = calcSlowDownDist(actualForward, this.def.minSpeed, braking);
      if (onPathDistToGoal < slowDownDist && !this.noSlowDownAsApproaching) desiredSpeed = this.def.minSpeed;
    }
    const localGoal = { x: goal.x, y: goal.y, z: goal.z };
    if (this.preferredHeight !== 0 && !this.preciseZ) {
      localGoal.z = this.preferredHeight + surfaceHeightAt(env, obj.pos.x, obj.pos.y);
      const delta = (localGoal.z - obj.pos.z) * this.preferredHeightDamping;
      localGoal.z = obj.pos.z + delta;
    }
    const forwardSpeedDelta = desiredSpeed - actualForward;
    const maxAccel = forwardSpeedDelta > 0 || braking === 0 ? this.maxAcceleration(ds) : -braking;
    let maxTurnRate = this.maxTurnRate(ds);
    const thrustWanted = thrustDirection(obj.pos, localGoal, v, env.gravity, maxAccel);
    const maxThrustAngle = maxTurnRate > 0 ? this.def.maxThrustAngle : 0;
    const thrustDir = { x: 0, y: 0, z: 0 };
    const thrustAngle = rotateVector3D(maxThrustAngle, fwd, thrustWanted ?? fwd, thrustDir);
    const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    if (speed >= 0.001) {
      let aim: Vec3 = { x: v.x, y: v.y, z: v.z };
      let adjust = true;
      if (hasStatus(obj.status, 'braking')) {
        // align to the target, because that is where it is going anyway
        aim = { x: goal.x - obj.pos.x, y: goal.y - obj.pos.y, z: goal.z - obj.pos.z };
        if (aim.x * aim.x + aim.y * aim.y + aim.z * aim.z < 0.001) adjust = false;
        maxTurnRate = 3 * maxTurnRate;
      }
      if (adjust) this.orientTowards(obj, maxTurnRate, aim);
    }
    if (forwardSpeedDelta !== 0 || thrustAngle !== 0) {
      if (maxForwardSpeed <= 0) maxForwardSpeed = 0.01;
      const damping = Math.min(1, Math.max(0, maxAccel / maxForwardSpeed));
      const mass = physics.mass;
      physics.applyMotiveForce({
        x: mass * (thrustDir.x * maxAccel - v.x * damping),
        y: mass * (thrustDir.y * maxAccel - v.y * damping),
        z: mass * (thrustDir.z * maxAccel - v.z * damping),
      });
    }
  }

  /** EA `moveTowardsPositionWings`: the 2D part is `moveTowardsPositionOther` (the circle-to-change-altitude branch is compiled out in EA, `CIRCLE_FOR_LANDING`). */
  moveWings(env: MoveEnv, goal: GoalPoint, onPathDistToGoal: number, desiredSpeed: number): void {
    this.moveOther(env, goal, onPathDistToGoal, desiredSpeed);
  }

  /**
   * Holds position when there is no goal (EA `locoUpdate_maintainCurrentPosition`). Returns true when it must be
   * called every tick (hovering), false when resting is enough.
   */
  maintainCurrentPosition(env: MoveEnv): boolean {
    const { obj, physics } = env;
    if (!this.maintainValid) {
      this.maintainX = obj.pos.x;
      this.maintainY = obj.pos.y;
      this.maintainZ = obj.pos.z;
      this.maintainValid = true;
    }
    this.donutTimer = env.tick + DONUT_TIME_TICKS;
    this.isBraking = false;
    setStatus(obj.status, 'braking', false);
    let constant = true;
    physics.turning = 0;
    switch (this.def.appearance) {
      case 'twoLegs':
      case 'climber':
      case 'fourWheels':
      case 'motorcycle':
      case 'treads':
        if (physics.isMotive()) physics.scrubVelocity2D(0);
        constant = false;
        break;
      case 'hover': {
        if (physics.isMotive()) {
          const actual = physics.forwardSpeed2D();
          const minSpeed = Math.max(1e-10, this.minSpeed);
          const delta = minSpeed - actual;
          if (Math.abs(delta) > minSpeed) {
            const mass = physics.mass;
            let force = mass * (delta > 0 ? this.maxAcceleration(env.damageState) : -this.braking);
            const maxNeeded = mass * delta;
            if (Math.abs(force) > Math.abs(maxNeeded)) force = maxNeeded;
            physics.applyMotiveForce({ x: force * cos(obj.yaw), y: force * sin(obj.yaw), z: 0 });
          }
        }
        constant = true;
        break;
      }
      case 'thrust':
        // EA `maintainCurrentPositionThrust`: a missile cannot stop, it keeps flying at its minimum speed toward the point it was told to hold.
        this.moveThrust(env, { x: this.maintainX, y: this.maintainY, z: this.maintainZ }, 0, this.minSpeed);
        constant = true;
        break;
      case 'wings': {
        // EA `maintainCurrentPositionWings`: a flying wing cannot stop, it circles the position it was told to hold at its circling radius.
        if (physics.isMotive() && obj.pos.z > env.terrain.heightAt(obj.pos.x, obj.pos.y)) {
          const spot = circlingGoal(this.def.circlingRadius, this.turnRadius(env.damageState), { x: obj.pos.x, y: obj.pos.y, yaw: obj.yaw }, { x: this.maintainX, y: this.maintainY });
          this.moveWings(env, { x: spot.x, y: spot.y, z: this.maintainZ }, 0, this.minSpeed);
        }
        constant = true;
        break;
      }
      default:
        if (physics.isMotive()) physics.scrubVelocity2D(0);
        constant = true;
        break;
    }
    if (handleBehaviorZ(this, env, this.maintainZ)) constant = true;
    return constant;
  }

  /** EA `calcMinTurnRadius`: the radius of the tightest circle at minimum speed (a huge finite radius when the locomotor cannot turn). */
  turnRadius(ds: DamageState): number {
    const rate = this.maxTurnRate(ds);
    return rate > 0 ? this.minSpeed / rate : RULES_BIGNUM;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.preferredHeight);
    h.f64(this.brakingFactor);
    h.u8((this.isBraking ? 1 : 0) | (this.movingBackwards ? 2 : 0) | (this.threePointTurn ? 4 : 0) | (this.overWater ? 8 : 0) | (this.maintainValid ? 16 : 0) | (this.preciseZ ? 32 : 0) | (this.climbing ? 64 : 0));
    h.f64(this.donutTimer);
    h.f64(this.maintainX);
    h.f64(this.maintainY);
    // The 3-D heading of a thrust locomotor and the weave of a wandering walker are written only for the ones that have them.
    if (this.def.appearance === 'thrust') h.f64(this.pitch);
    if (this.def.wanderWidthFactor !== 0) {
      h.f64(this.angleOffset);
      h.f64(this.offsetIncrement);
      h.bool(this.offsetIncreasing);
    }
    // Overrides are written only while one is set, so a locomotor that never had one hashes as it always did.
    if (this.liftOverride !== null || this.speedOverride !== null || this.turnRateOverride !== null || this.brakingOverride !== null || this.accelOverride !== null || this.pinned) {
      h.u8((this.liftOverride !== null ? 1 : 0) | (this.speedOverride !== null ? 2 : 0) | (this.turnRateOverride !== null ? 4 : 0) | (this.brakingOverride !== null ? 8 : 0) | (this.ultraAccurate ? 16 : 0) | (this.accelOverride !== null ? 32 : 0) | (this.pinned ? 64 : 0));
      h.f64(this.liftOverride ?? 0);
      h.f64(this.speedOverride ?? 0);
      h.f64(this.turnRateOverride ?? 0);
      h.f64(this.brakingOverride ?? 0);
      if (this.accelOverride !== null) h.f64(this.accelOverride);
    }
    if (this.speedFactor !== 1) h.f64(this.speedFactor);
    if (this.upgradeSpeedFactor !== 1) h.f64(this.upgradeSpeedFactor);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Locomotor);
