// Owner: WP-B (Models in motion, shadows, special draws and road junctions). Client-only debris from `CreateDebris` nuggets (473 in stock): the launch of `GenericObjectCreationNugget::create`
// (ObjectCreationList.cpp:960-1240: the dispositions, `calcRandomForce`, the spin) and the integration of `PhysicsBehavior::update` (PhysicsUpdate.cpp:627-830: gravity, the ground, the bounce),
// on a seeded client generator so a piece falls the same way every time. Time is in logic ticks (30 a second); speeds are units per tick.
import type { FxDebrisNuggetV0 } from '@threat-command/packs';

export interface DebrisPiece {
  model: string;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number; pitch: number; roll: number;
  yawRate: number; pitchRate: number; rollRate: number;
  bornTick: number; lifeTicks: number;
  /** Mass sets how hard a force pushes (velocity = force / mass). */
  mass: number;
  bounciness: number; friction: number;
  fadeIn: boolean; fadeOut: boolean; fadeTicks: number;
  /** True once the piece has come to rest on the ground. */
  resting: boolean;
  bounces: number;
}

/** EA's `Gravity` in the stock GameData.ini (-64 units/s^2), per tick squared. */
export const STOCK_GRAVITY_PER_TICK = -64 / (30 * 30);
/** `GroundStiffness` of GameData.ini; `handleBounce` clamps it to [0.01, 0.99] and gives back this share of the fall speed. */
export const STOCK_GROUND_STIFFNESS = 0.5;

/** A seeded generator (mulberry32): the same seed gives the same sequence on every machine. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (rnd: () => number, lo: number, hi: number): number => lo + (hi - lo) * rnd();

/** `calcRandomForce`: a random direction around z, a pitch in [minPitch, maxPitch] above the horizon, a magnitude in [minMag, maxMag]. */
export function randomForce(rnd: () => number, minMag: number, maxMag: number, minPitch: number, maxPitch: number): [number, number, number] {
  const angle = between(rnd, 0, 2 * Math.PI);
  const pitch = between(rnd, minPitch, maxPitch);
  const mag = between(rnd, minMag, maxMag);
  return [mag * Math.cos(angle) * Math.cos(pitch), mag * Math.sin(angle) * Math.cos(pitch), mag * Math.sin(pitch)];
}

/**
 * The pieces one nugget makes at `at` on tick `tick`. `seed` (the event's source and tick folded together by the caller) fixes every random choice. `groundAt` gives the terrain height.
 * An empty model list makes nothing.
 */
export function makeDebris(nugget: FxDebrisNuggetV0, at: { x: number; y: number; z: number }, seed: number, tick: number, groundAt: (x: number, y: number) => number = () => 0): DebrisPiece[] {
  if (nugget.models.length === 0 || nugget.count <= 0) return [];
  const rnd = seededRandom((seed ^ Math.imul(tick, 0x9e3779b1)) >>> 0);
  const out: DebrisPiece[] = [];
  const I = nugget.dispositionIntensity;
  const has = (d: FxDebrisNuggetV0['disposition'][number]): boolean => nugget.disposition.includes(d);
  const mass = nugget.mass > 0 ? nugget.mass : 1;
  for (let n = 0; n < nugget.count; n++) {
    const model = nugget.models[Math.min(nugget.models.length - 1, Math.floor(rnd() * nugget.models.length))] as string;
    const x = at.x + nugget.offset[0];
    const y = at.y + nugget.offset[1];
    let z = at.z + nugget.offset[2];
    let yaw = 0;
    let fx = 0, fy = 0, fz = 0;
    let yawRate = 0, pitchRate = 0, rollRate = 0;
    let moves = false;
    if (has('onGroundAligned')) { yaw = between(rnd, 0, 2 * Math.PI); z = groundAt(x, y); }
    if (has('sendItOut')) {
      yaw = between(rnd, 0, 2 * Math.PI);
      z = groundAt(x, y);
      const h = 4 * I;
      fx = between(rnd, -h, h); fy = between(rnd, -h, h); fz = 0;
      moves = true;
    }
    if (has('sendItFlying') || has('sendItUp') || has('randomForce')) {
      const spin = nugget.spinRate >= 0 ? nugget.spinRate : (Math.PI / 32) * I;
      const yr = nugget.yawRate >= 0 ? nugget.yawRate : spin;
      const rr = nugget.rollRate >= 0 ? nugget.rollRate : spin;
      const pr = nugget.pitchRate >= 0 ? nugget.pitchRate : spin;
      yawRate = between(rnd, -yr, yr); rollRate = between(rnd, -rr, rr); pitchRate = between(rnd, -pr, pr);
      if (has('sendItFlying')) {
        const h = 4 * I, v = 3 * I;
        fx = between(rnd, -h, h); fy = between(rnd, -h, h); fz = between(rnd, v * 0.33, v);
      } else if (has('sendItUp')) {
        const h = 2 * I, v = 4 * I;
        fx = between(rnd, -h, h); fy = between(rnd, -h, h); fz = between(rnd, v * 0.75, v);
      } else {
        [fx, fy, fz] = randomForce(rnd, nugget.minForceMagnitude, nugget.maxForceMagnitude, nugget.minForcePitch, nugget.maxForcePitch);
      }
      moves = true;
    }
    if (has('whirling')) { yawRate = between(rnd, -I, I); rollRate = between(rnd, -I, I); pitchRate = between(rnd, -I, I); }
    out.push({
      model, x, y, z, vx: fx / mass, vy: fy / mass, vz: fz / mass, yaw, pitch: 0, roll: 0, yawRate, pitchRate, rollRate,
      bornTick: tick, lifeTicks: Math.max(1, Math.round(between(rnd, nugget.minLifetime, nugget.maxLifetime))), mass, bounciness: nugget.bounciness, friction: nugget.friction,
      fadeIn: nugget.fadeIn, fadeOut: nugget.fadeOut, fadeTicks: Math.max(1, nugget.fadeTicks), resting: !moves, bounces: 0,
    });
  }
  return out;
}

/** The ground friction a piece loses speed by each tick it is on the ground: EA's default lateral friction of a debris object plus the nugget's extra. */
const BASE_GROUND_FRICTION = 0.15;

/** One tick of `PhysicsBehavior::update` for a piece: gravity, position, spin, the ground (a bounce while the fall is fast enough, then rest). */
export function stepDebris(p: DebrisPiece, groundZ: number, gravity = STOCK_GRAVITY_PER_TICK, stiffness = STOCK_GROUND_STIFFNESS): void {
  if (p.resting) return;
  p.vz += gravity;
  const oldZ = p.z;
  p.x += p.vx; p.y += p.vy; p.z += p.vz;
  p.yaw += p.yawRate; p.pitch += p.pitchRate; p.roll += p.rollRate;
  if (p.z <= groundZ) {
    const fall = p.vz;
    const stiff = Math.min(0.99, Math.max(0.01, stiffness + p.bounciness));
    p.z = groundZ;
    if (oldZ > groundZ && fall < -0.05 && p.bounces < 4) {
      p.vz = Math.abs(fall) * stiff; // handleBounce gives back `stiffness` of the fall speed as an upward force
      p.bounces++;
      p.pitchRate *= 0.7; p.rollRate *= 0.7; p.yawRate *= 0.7; // applyYPRDamping(0.7)
      p.pitch = 0; p.roll = 0; // "right the object after the bounce"
    } else {
      p.vz = 0;
    }
    const f = Math.max(0, 1 - (BASE_GROUND_FRICTION + p.friction));
    p.vx *= f; p.vy *= f;
    if (Math.abs(p.vx) < 0.01 && Math.abs(p.vy) < 0.01 && p.vz === 0) { p.vx = 0; p.vy = 0; p.resting = true; p.pitchRate = 0; p.rollRate = 0; p.yawRate = 0; p.pitch = 0; p.roll = 0; }
  }
}

/** The opacity of a piece at `tick`: fades in over `fadeTicks` after birth and out over `fadeTicks` before its end, as `W3DDebrisDraw` does with `FadeIn` and `FadeOut`. 0 once it is over. */
export function debrisAlpha(p: DebrisPiece, tick: number): number {
  const age = tick - p.bornTick;
  if (age < 0 || age >= p.lifeTicks) return 0;
  let a = 1;
  if (p.fadeIn) a = Math.min(a, age / p.fadeTicks);
  if (p.fadeOut) a = Math.min(a, (p.lifeTicks - age) / p.fadeTicks);
  return Math.max(0, Math.min(1, a));
}

export const debrisOver = (p: DebrisPiece, tick: number): boolean => tick - p.bornTick >= p.lifeTicks;
