// Physics (plan 6.2 `physics`; EA `PhysicsBehavior`): forces, friction, gravity and ground contact.
//
// One tick of `update` (phase `physics`, which runs before the AI phase, so forces applied during tick N move the
// object in tick N + 1):
//   1. gravity is added to the acceleration;
//   2. friction: on the ground (or airborne with `Apply2DFrictionWhenAirborne`) lateral friction always acts and
//      forward friction acts only while no locomotor drove the object in the last 10 ticks; in the air the
//      aerodynamic friction damps the velocity instead;
//   3. velocity += acceleration, components under 0.001 clamp to zero;
//   4. position += velocity, except x and y while the `braking` status is set (the locomotor then places the
//      object exactly);
//   5. ground contact: below the terrain the excess is removed from the Z velocity and the object is put on
//      the ground; `stickToGround` objects that are above it are put back unless they were allowed to fall.
// Not ported (M6+): bounce, stun and shock waves, falling damage, yaw/pitch/roll rates, collision forces.
//
// Quirk kept from EA: `forwardSpeed2D` multiplies velocity and heading component by component
// (vx * dx, vy * dy) instead of projecting, so on a diagonal heading the measured forward speed is
// speed * sqrt(cos^4 + sin^4), 0.707 of the true value at 45 degrees. Locomotors steer on that measure.

import type { Component, ComponentFactory, HashWriter, PhysicsSlot, SimObject, Sleep, Vec3, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { standHeight } from '../bridge/stand';
import { restHeight } from '../airfield/deck';
import { hasStatus } from '../core/status';
import { cos, sin } from './trig';
import { withState } from '../persist/registry';

/** Motive force stays "driving" this long after the last application (EA `MOTIVE_FRAMES = 30 / 3`). */
export const MOTIVE_TICKS = 10;

export const DEFAULT_MASS = 1;
export const DEFAULT_FORWARD_FRICTION = 0.15;
export const DEFAULT_LATERAL_FRICTION = 0.15;
export const DEFAULT_Z_FRICTION = 0.8;
export const DEFAULT_AERO_FRICTION = 0;
const MIN_AERO_FRICTION = 0;
const MIN_NON_AERO_FRICTION = 0.01;
const MAX_FRICTION = 0.99;

/** Friction values are per tick (EA parses INI values per second and divides by 30). */
export interface PhysicsConfig {
  mass: number;
  forwardFriction: number;
  lateralFriction: number;
  zFriction: number;
  aerodynamicFriction: number;
}

export const DEFAULT_PHYSICS: PhysicsConfig = {
  mass: DEFAULT_MASS,
  forwardFriction: DEFAULT_FORWARD_FRICTION,
  lateralFriction: DEFAULT_LATERAL_FRICTION,
  zFriction: DEFAULT_Z_FRICTION,
  aerodynamicFriction: DEFAULT_AERO_FRICTION,
};

/**
 * Reads a (possibly partial, possibly opaque) component config into a full one. The config is what `compileContent` hands
 * over: the ruleset's `forwardFrictionPerSec` etc. after unit conversion, so the keys are `*PerTick`.
 */
export function physicsConfigOf(config: unknown): PhysicsConfig {
  const c = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    mass: num(c.mass, DEFAULT_MASS),
    forwardFriction: num(c.forwardFrictionPerTick, DEFAULT_FORWARD_FRICTION),
    lateralFriction: num(c.lateralFrictionPerTick, DEFAULT_LATERAL_FRICTION),
    zFriction: num(c.zFrictionPerTick, DEFAULT_Z_FRICTION),
    aerodynamicFriction: num(c.aerodynamicFrictionPerTick, DEFAULT_AERO_FRICTION),
  };
}

export type Turning = -1 | 0 | 1;

/** The physics slot plus what locomotors use. */
export interface PhysicsImpl extends PhysicsSlot {
  readonly config: PhysicsConfig;
  readonly accel: Vec3;
  turning: Turning;
  /** Applies a force and marks the object as driven for the next 10 ticks (EA `applyMotiveForce`). */
  applyMotiveForce(f: Vec3): void;
  isMotive(): boolean;
  velocityMagnitude(): number;
  /** Signed speed along the heading, with EA's component-wise quirk (see the file comment). */
  forwardSpeed2D(): number;
  /** Caps the horizontal speed at `v`; zero stops it. */
  scrubVelocity2D(v: number): void;
  scrubVelocityZ(v: number): void;
  setExtraFriction(f: number): void;
  setAllowAirborneFriction(b: boolean): void;
  setStickToGround(b: boolean): void;
  /** Height above the terrain beyond which the object counts as significantly airborne (9 x |gravity|). */
  readonly airborneHeight: number;
}

function clampFriction(f: number, lo: number): number {
  return f < lo ? lo : f > MAX_FRICTION ? MAX_FRICTION : f;
}

export function createPhysics(obj: SimObject, config: unknown, world: World, key = 'physics'): Component & PhysicsImpl {
  const cfg = physicsConfigOf(config);
  const vel: Vec3 = { x: 0, y: 0, z: 0 };
  const accel: Vec3 = { x: 0, y: 0, z: 0 };
  const gravity = world.gameData.gravity;
  const airborneHeight = -9 * gravity;
  const st = {
    motiveUntil: 0,
    extraFriction: 0,
    allowAirborneFriction: false,
    stickToGround: false,
    allowToFall: false,
    updateEverRun: false,
    self: { turning: 0 } as { turning: Turning },
    component: null as Component | null,
  };

  // a ground object on a bridge rests on its deck (EA `getLayerHeight(obj->getLayer())`); everything else on the terrain
  // 2050: an aircraft over its airfield's deck rests on the deck (`airfield/deck.ts`); a Zero Hour airfield has no deck
  const surfaceHeight = (): number => restHeight(world, obj, standHeight(world.services.terrain, obj.pos.x, obj.pos.y, obj.pathLayer));
  const heightAbove = (): number => obj.pos.z - surfaceHeight();
  const isSignificantlyAbove = (): boolean => heightAbove() > airborneHeight;
  const wake = (): void => {
    if (st.component !== null) world.wake(obj, st.component);
  };

  const impl: PhysicsImpl = withState({
    config: cfg,
    velocity: vel,
    accel,
    get turning() { return st.self.turning; },
    set turning(t: Turning) { st.self.turning = t; },
    get mass() { return cfg.mass; },
    isAirborne: () => isSignificantlyAbove(),
    airborneHeight,
    applyForce(f) {
      if (Number.isNaN(f.x) || Number.isNaN(f.y) || Number.isNaN(f.z)) return;
      let fx = f.x;
      let fy = f.y;
      if (impl.isMotive()) {
        // a driven object accepts only the sideways part of an outside force
        const dx = cos(obj.yaw);
        const dy = sin(obj.yaw);
        const lateral = f.x * -dy + f.y * dx;
        fx = lateral * -dy;
        fy = lateral * dx;
      }
      const inv = 1 / cfg.mass;
      accel.x += fx * inv;
      accel.y += fy * inv;
      accel.z += f.z * inv;
      wake();
    },
    applyMotiveForce(f) {
      st.motiveUntil = 0;
      impl.applyForce(f);
      st.motiveUntil = world.tick + MOTIVE_TICKS;
    },
    isMotive: () => st.motiveUntil > world.tick,
    scrub() {
      vel.x = 0;
      vel.y = 0;
      vel.z = 0;
    },
    velocityMagnitude: () => Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z),
    forwardSpeed2D() {
      const dx = cos(obj.yaw);
      const dy = sin(obj.yaw);
      const vx = vel.x * dx;
      const vy = vel.y * dy;
      const dot = vx + vy;
      const speed = Math.sqrt(vx * vx + vy * vy);
      return dot >= 0 ? speed : -speed;
    },
    scrubVelocity2D(v) {
      if (v < 0.001) {
        vel.x = 0;
        vel.y = 0;
        return;
      }
      const cur = Math.sqrt(vel.x * vel.x + vel.y * vel.y);
      if (v > cur) return;
      const k = v / cur;
      vel.x *= k;
      vel.y *= k;
    },
    scrubVelocityZ(v) {
      if (Math.abs(v) < 0.001) vel.z = 0;
      else if ((v < 0 && vel.z < v) || (v > 0 && vel.z > v)) vel.z = v;
    },
    setExtraFriction(f) { st.extraFriction = f; },
    setAllowAirborneFriction(b) { st.allowAirborneFriction = b; },
    setStickToGround(b) { st.stickToGround = b; },
  }, st);

  const forwardFriction = (): number => clampFriction(cfg.forwardFriction + st.extraFriction, MIN_NON_AERO_FRICTION);
  const lateralFriction = (): number => clampFriction(cfg.lateralFriction + st.extraFriction, MIN_NON_AERO_FRICTION);
  const aeroFriction = (): number => clampFriction(cfg.aerodynamicFriction + st.extraFriction, MIN_AERO_FRICTION);

  function applyFriction(): void {
    if (st.allowAirborneFriction || !isSignificantlyAbove()) {
      if (vel.x !== 0 || vel.y !== 0) {
        const dx = cos(obj.yaw);
        const dy = sin(obj.yaw);
        const lateralDot = vel.x * -dy + vel.y * dx;
        const latX = lateralDot * -dy;
        const latY = lateralDot * dx;
        const lf = cfg.mass * lateralFriction();
        let ax = -(lf * latX);
        let ay = -(lf * latY);
        if (!impl.isMotive()) {
          const forwardDot = vel.x * dx + vel.y * dy;
          const ff = cfg.mass * forwardFriction();
          ax += -(ff * (forwardDot * dx));
          ay += -(ff * (forwardDot * dy));
        }
        impl.applyForce({ x: ax, y: ay, z: 0 });
      }
    } else {
      const aero = -aeroFriction();
      accel.x += vel.x * aero;
      accel.y += vel.y * aero;
      accel.z += vel.z * aero;
    }
  }

  function update(): Sleep {
    accel.z += gravity;
    applyFriction();
    vel.x += accel.x;
    vel.y += accel.y;
    vel.z += accel.z;
    if (Math.abs(vel.x) < 0.001) vel.x = 0;
    if (Math.abs(vel.y) < 0.001) vel.y = 0;
    if (Math.abs(vel.z) < 0.001) vel.z = 0;
    if (hasStatus(obj.status, 'braking')) {
      obj.pos.z += vel.z;
    } else {
      obj.pos.x += vel.x;
      obj.pos.y += vel.y;
      obj.pos.z += vel.z;
    }
    const groundZ = surfaceHeight();
    if (obj.pos.z <= groundZ) {
      const dz = groundZ - obj.pos.z;
      vel.z += dz;
      if (vel.z > 0) vel.z = 0;
      obj.pos.z = groundZ;
      st.allowToFall = false;
    } else if (st.stickToGround && !st.allowToFall) {
      obj.pos.z = groundZ;
    }
    accel.x = 0;
    accel.y = 0;
    accel.z = 0;
    st.updateEverRun = true;
    const atRest = vel.x === 0 && vel.y === 0 && vel.z === 0 && !impl.isMotive() && obj.layer === 'ground' && heightAbove() <= 0;
    return atRest ? SLEEP_FOREVER : 1;
  }

  const comp: Component & PhysicsImpl = Object.assign(impl, {
    type: 'physics',
    key,
    update,
    writeHash(h: HashWriter) {
      h.f64(vel.x); h.f64(vel.y); h.f64(vel.z);
      h.f64(accel.x); h.f64(accel.y); h.f64(accel.z);
      h.f64(st.motiveUntil);
      h.f64(st.extraFriction);
      h.u8((st.allowAirborneFriction ? 1 : 0) | (st.stickToGround ? 2 : 0) | (st.allowToFall ? 4 : 0) | (st.updateEverRun ? 8 : 0));
      h.i32(st.self.turning);
    },
  });
  st.component = comp;
  obj.slots.physics = comp;
  return comp;
}

/** Registry factory for the `physics` component type. */
export const physicsFactory: ComponentFactory = {
  type: 'physics',
  phase: 'physics',
  status: 'partial',
  disabledTypesToProcess: 'all', // PhysicsBehavior updates under every disabled flag (UpdateModule.h)
  create(obj, config, ctx) {
    return createPhysics(obj, config, ctx.world);
  },
};

