// Owner: WP-B (Models in motion, shadows, special draws and road junctions). The procedural motion of a unit as pure functions (docs/plans/milestone-look.md 5.5), ported from EA:
//   * tread scroll       W3DTankDraw::doDrawModule / updateTreadPositions
//   * wheels             W3DTruckDraw::doDrawModule and Drawable::calcPhysicsXformWheels' steering
//   * chassis tilt       Drawable::calcPhysicsXformTreads / calcPhysicsXformWheels (the spring and damper of pitch and roll, and the acceleration pitch)
//   * recoil and flash   W3DModelDraw::handleClientRecoil / handleWeaponFireFX
//   * turrets            W3DModelDraw::handleClientTurretPositioning
// EA runs all of it once per draw at about 30 a second, in units per LOGIC FRAME. The functions here take `frames` (the elapsed time in logic frames, `dt * 30`) so the result does not depend
// on the render rate; the chassis and recoil integrators step whole frames (`FrameClock`), as the original's loop did.
import type { ProceduralV1, RecoilV1 } from '@threat-command/packs';

export const LOGIC_FPS = 30;

type TankMotion = Extract<ProceduralV1, { kind: 'tank' }>;
type TruckMotion = Extract<ProceduralV1, { kind: 'truck' }>;

/** `offset - floor(offset)`: texture offsets stay in [0, 1). */
export const wrap01 = (x: number): number => x - Math.floor(x);

// ---- tread scroll ----

export interface TreadOffsets { left: number; right: number; mid: number }
export interface TreadInput {
  /** Current speed over the locomotor's maximum speed (EA: `physics->getVelocityMagnitude() / maxSpeed`). */
  speedFraction: number;
  /** The unit is driving (EA `physics->isMotive()`). */
  motive: boolean;
  /** +1 turning left (EA TURN_POSITIVE), -1 turning right (TURN_NEGATIVE), 0 not turning. */
  turn: -1 | 0 | 1;
  /** The heading changed since the last draw (EA compares the direction cosines with 0.00001). */
  turnedThisDraw: boolean;
  /** Logic frames since the last call. */
  frames: number;
}

/**
 * The tread UV offsets after one draw. When the tank pivots (turning, and slower than `treadPivotFraction` of its top speed) the left tread scrolls one way and the right the other, only
 * while it is actually turning; otherwise, driving at `treadDriveFraction` of top speed or more, every tread scrolls by `-treadRate`; slower than that the treads stand still (EA: "we stop
 * scrolling when tank slows down to reduce the appearance of sliding"). The middle tread (TREADS without an L or R) only follows the drive branch.
 */
export function stepTreads(m: Pick<TankMotion, 'treadRate' | 'treadDriveFraction' | 'treadPivotFraction'>, o: TreadOffsets, i: TreadInput): TreadOffsets {
  if (m.treadRate === 0) return o;
  const step = m.treadRate * i.frames;
  if (i.turn !== 0 && i.speedFraction < m.treadPivotFraction) {
    if (!i.turnedThisDraw) return o;
    const d = i.turn === -1 ? -step : step; // turning right is updateTreadPositions(-rate)
    return { left: wrap01(o.left + d), right: wrap01(o.right - d), mid: o.mid };
  }
  if (i.motive && i.speedFraction >= m.treadDriveFraction) return { left: wrap01(o.left - step), right: wrap01(o.right - step), mid: wrap01(o.mid - step) };
  return o;
}

/** The tread side of a mesh named `TANK.TREADSL01` (the part after the dot starts with TREADS, then L or R), or null for a mesh that is not a tread. */
export function treadSideOf(meshName: string): 'left' | 'right' | 'mid' | null {
  const dot = meshName.indexOf('.');
  if (dot < 0) return null;
  const rest = meshName.slice(dot + 1);
  if (rest.length < 6 || rest.slice(0, 6).toUpperCase() !== 'TREADS') return null;
  const c = rest.charAt(6).toUpperCase();
  return c === 'L' ? 'left' : c === 'R' ? 'right' : 'mid';
}

/**
 * A 2050 belt (`docs/formats/unit-asset-contract.md`: a `TREADSL`/`TREADSR` node with `extras.gen.tread = { side, metresPerU }`, no Zero Hour draw module): the change of its albedo
 * `uOffset` for one draw, from how far the unit moved. `forward` is the distance driven along the heading and `turn` the heading change (radians, counter-clockwise positive), both this
 * draw; `lateral` is the belt's offset to the left of the centre line; all lengths in model units. The belt's surface runs at the hull's speed plus the turn's (`forward - turn * lateral`:
 * pivoting left, the left belt runs back and the right one forward). U runs forward along the top, so a belt that moves forward samples a smaller U. The step is capped at `BELT_MAX_STEP`.
 */
export function beltStep(forward: number, turn: number, lateral: number, metresPerU: number): number {
  if (!(metresPerU > 0)) return 0;
  const du = -(forward - turn * lateral) / metresPerU;
  return Math.max(-BELT_MAX_STEP, Math.min(BELT_MAX_STEP, du));
}

/**
 * The most a belt moves in one draw, in U: a third of a link (the tread texture has one link per U, `tools/skin-art/tread_texture.py`). Faster than that the links strobe and read
 * as standing still or running backwards, so a faster belt shows as a steady crawl in the right direction. At 60 draws a second that is 20 links a second, about a Mason's top speed.
 */
export const BELT_MAX_STEP = 1 / 3;

/** The side of a 2050 belt node (`TREADSL`, `TREADSR`, and `TREADSL2`, ... for a vehicle on several pods: the node that carries the extras; its meshes are below it), or null. */
export function beltSideOf(nodeName: string): 'left' | 'right' | null {
  const m = /^TREADS([LR])\d*$/i.exec(nodeName);
  return m === null ? null : m[1]!.toUpperCase() === 'L' ? 'left' : 'right';
}

// ---- wheels ----

export interface WheelState { front: number; rear: number; steer: number; cab: number; trailer: number }
export interface WheelInput {
  /** Signed speed along the heading, in world units per logic frame (negative when reversing). */
  speed: number;
  /** +1 left, -1 right, 0 straight. */
  turn: -1 | 0 | 1;
  powersliding: boolean;
  frames: number;
}

/** Drawable's `WHEEL_SMOOTHNESS`: the steering angle closes a tenth of the gap per frame. */
export const WHEEL_SMOOTHNESS = 10;

/**
 * One draw of the wheels: both axles spin by `TireRotationMultiplier * speed` (the rear adds `PowerslideRotationAddition` while powersliding, negated when reversing); the front
 * wheels steer toward `frontWheelTurnAngle` (flipped when reversing), a tenth of the way per frame; the cab and the trailer follow the steering by their factors with `RotationDamping`.
 */
export function stepWheels(m: Pick<TruckMotion, 'rotationMultiplier' | 'powerslideRotationAddition' | 'rotationDamping' | 'cab' | 'trailer'>, wheelTurnAngle: number, s: WheelState, i: WheelInput): WheelState {
  const reverse = i.speed < 0;
  const slide = i.powersliding ? (reverse ? -m.powerslideRotationAddition : m.powerslideRotationAddition) : 0;
  const front = s.front + m.rotationMultiplier * i.speed * i.frames;
  const rear = s.rear + m.rotationMultiplier * (i.speed + slide) * i.frames;
  let target = i.turn === 0 ? 0 : i.turn === -1 ? -wheelTurnAngle : wheelTurnAngle;
  if (reverse) target = -target;
  const k = 1 - Math.pow(1 - 1 / WHEEL_SMOOTHNESS, i.frames);
  const steer = s.steer + (target - s.steer) * k;
  const damp = 1 - Math.pow(1 - m.rotationDamping, i.frames);
  const cab = m.cab === null ? s.cab : s.cab + (steer * m.cab.factor - s.cab) * damp;
  const trailer = m.trailer === null ? s.trailer : s.trailer + (-steer * m.trailer.factor - s.trailer) * damp;
  return { front, rear, steer, cab, trailer };
}

export const newWheels = (): WheelState => ({ front: 0, rear: 0, steer: 0, cab: 0, trailer: 0 });

/**
 * A 2050 tyre (`docs/formats/unit-asset-contract.md`: a `TIRE_FL`/`TIRE_MRR`... node with `extras.gen.wheel = { radius }`, no Zero Hour draw module). `front` tyres (the F and MF axles)
 * steer; every tyre spins. Null for a node that is not a tyre. A Zero Hour model never matches (its bones are `TIREFL01`-style, driven by the truck module).
 */
export function tireOf(nodeName: string): { front: boolean } | null {
  const m = /^TIRE_(F|MF|MM|MR|R)[LR]$/i.exec(nodeName);
  if (m === null) return null;
  const axle = m[1]!.toUpperCase();
  return { front: axle === 'F' || axle === 'MF' };
}

/** The spin (radians, about the tyre's local Y) of a 2050 tyre of `radius` for `forward` driven along the heading, in the same unit as the radius: it rolls without slipping. */
export function wheelSpinStep(forward: number, radius: number): number {
  if (!(radius > 0)) return 0;
  return forward / radius;
}

/** The steering angle of a 2050 tyre set after `frames` logic frames: the same closing of a tenth of the gap per frame as `stepWheels`, toward `angle` (flipped when reversing). */
export function tireSteerStep(steer: number, turn: -1 | 0 | 1, signedSpeed: number, angle: number, frames: number): number {
  let target = turn === 0 ? 0 : turn === -1 ? -angle : angle;
  if (signedSpeed < 0) target = -target;
  const k = 1 - Math.pow(1 - 1 / WHEEL_SMOOTHNESS, frames);
  return steer + (target - steer) * k;
}

/** The front-wheel lock of a 2050 wheeled unit whose locomotor names none (the ruleset's `frontWheelTurnAngleDeg` is 0): about 20 degrees. */
export const DEFAULT_TIRE_LOCK = 0.35;

// ---- chassis tilt ----

/** The locomotor's presentation fields (`LocoLookData` of the importer): the angles in radians. */
export interface ChassisParams {
  accelPitchLimit: number; decelPitchLimit: number; bounceKick: number;
  pitchStiffness: number; rollStiffness: number; pitchDamping: number; rollDamping: number;
  forwardAccelCoef: number; lateralAccelCoef: number; uniformAxialDamping: number;
}
export interface ChassisState { pitch: number; roll: number; pitchRate: number; rollRate: number; accelPitch: number; accelRoll: number; accelPitchRate: number; accelRollRate: number }
export interface ChassisInput {
  /** Slope of the ground under the chassis along the heading and across it, radians (`dot(normal, dir) * PI/2`). */
  groundPitch: number; groundRoll: number;
  motive: boolean;
  /** Acceleration along and across the heading, in units per frame squared. */
  forwardAccel: number; lateralAccel: number;
  /** Treads or wheels: wheels bounce and halve a positive pitch rate. */
  kind: 'treads' | 'wheels';
  airborne: boolean;
  /** Speed and top speed, units per frame (the bounce of wheels). */
  speed: number; maxSpeed: number;
  /** A uniform random 0..1 (the wheels' bounce picks one of four kicks); injected so the result repeats. */
  random: () => number;
}
export const newChassis = (): ChassisState => ({ pitch: 0, roll: 0, pitchRate: 0, rollRate: 0, accelPitch: 0, accelRoll: 0, accelPitchRate: 0, accelRollRate: 0 });

/** One logic frame of `Drawable::calcPhysicsXformTreads` / `...Wheels`. Returns the total pitch and roll (radians) to draw. Mutates `s`. */
export function stepChassis(p: ChassisParams, s: ChassisState, i: ChassisInput): { pitch: number; roll: number } {
  // a wheeled vehicle in the air keeps the orientation it had (EA returns before the dynamics)
  if (i.kind === 'wheels' && i.airborne) return { pitch: s.pitch + s.accelPitch, roll: s.roll + s.accelRoll };
  if (i.kind === 'wheels' && !i.airborne && i.maxSpeed > 0 && i.speed > i.maxSpeed / 10) {
    // bouncy: a random kick while the rates are small
    const factor = i.speed / i.maxSpeed;
    if (Math.abs(s.pitchRate) < (factor * p.bounceKick) / 4 && Math.abs(s.rollRate) < (factor * p.bounceKick) / 8) {
      const k = Math.min(3, Math.floor(i.random() * 4));
      const a = p.bounceKick * factor;
      s.pitchRate += k === 0 || k === 2 ? -a : a;
      s.rollRate += (k === 0 || k === 1 ? -a : a) / 2;
    }
  }
  if (!i.airborne) {
    s.pitchRate += -p.pitchStiffness * (s.pitch - i.groundPitch) + -p.pitchDamping * s.pitchRate;
    if (s.pitchRate > 0) s.pitchRate *= 0.5;
    s.rollRate += -p.rollStiffness * (s.roll - i.groundRoll) + -p.rollDamping * s.rollRate;
  }
  s.pitch += s.pitchRate * p.uniformAxialDamping;
  s.roll += s.rollRate * p.uniformAxialDamping;
  s.accelPitchRate += -p.pitchStiffness * s.accelPitch + -p.pitchDamping * s.accelPitchRate;
  s.accelPitch += s.accelPitchRate;
  s.accelRollRate += -p.rollStiffness * s.accelRoll + -p.rollDamping * s.accelRollRate;
  s.accelRoll += s.accelRollRate;
  const total = { pitch: s.pitch + s.accelPitch, roll: s.roll + s.accelRoll };
  if (i.motive) {
    s.accelPitchRate += -(p.forwardAccelCoef * i.forwardAccel);
    s.accelRollRate += -(p.lateralAccelCoef * i.lateralAccel);
  }
  s.accelPitch = Math.max(-p.accelPitchLimit, Math.min(p.decelPitchLimit, s.accelPitch));
  s.accelRoll = Math.max(-p.accelPitchLimit, Math.min(p.decelPitchLimit, s.accelRoll));
  return total;
}

/** Whole logic frames out of a stream of render frames: `take(dtSeconds)` is how many 1/30 s steps to run now (at most `max`, so a stall does not replay seconds). */
export class FrameClock {
  private acc = 0;
  constructor(private readonly max = 5) {}
  take(dtSeconds: number): number {
    this.acc += dtSeconds * LOGIC_FPS;
    const n = Math.min(this.max, Math.floor(this.acc));
    this.acc -= Math.floor(this.acc);
    return n;
  }
}

// ---- recoil and the muzzle flash ----

export type RecoilPhase = 'idle' | 'start' | 'recoil' | 'settle';
export interface RecoilState { phase: RecoilPhase; shift: number; rate: number }
export const newRecoil = (): RecoilState => ({ phase: 'idle', shift: 0, rate: 0 });

const TINY_RECOIL = 0.01;

/** `handleWeaponFireFX`: the barrel starts to recoil at the module's initial speed. */
export function fireRecoil(s: RecoilState, r: Pick<RecoilV1, 'initialSpeed'>): void {
  s.phase = 'start';
  s.rate = r.initialSpeed;
}

/**
 * One logic frame of `handleClientRecoil` for a barrel. `hasRecoilBone` is false for a barrel that only has a muzzle flash: it leaves the start phase at once, so its flash shows for one
 * draw. The flash is visible exactly while the phase is `start` (EA: `hidden = state != RECOIL_START`), which for a recoiling barrel lasts until the barrel has travelled `maxDistance` or its
 * speed has damped below 0.01.
 */
export function stepRecoil(s: RecoilState, r: RecoilV1, hasRecoilBone: boolean): void {
  if (!hasRecoilBone) { s.phase = 'idle'; s.shift = 0; return; }
  switch (s.phase) {
    case 'idle': break;
    case 'start':
    case 'recoil':
      s.shift += s.rate;
      s.rate *= r.damping;
      if (s.shift >= r.maxDistance) { s.shift = r.maxDistance; s.phase = 'settle'; } else if (Math.abs(s.rate) < TINY_RECOIL) s.phase = 'settle';
      break;
    case 'settle':
      s.shift -= r.settleSpeed;
      if (s.shift <= 0) { s.shift = 0; s.phase = 'idle'; }
      break;
  }
}

export const flashVisible = (s: RecoilState): boolean => s.phase === 'start';

/** The barrel offset along its axis `ticksSinceShot` logic frames after a shot (the closed form of `stepRecoil` over its frames; 0 when it has settled). */
export function recoilOffset(r: RecoilV1, ticksSinceShot: number): number {
  const s = newRecoil();
  fireRecoil(s, r);
  for (let t = 0; t < ticksSinceShot && s.phase !== 'idle'; t++) stepRecoil(s, r, true);
  return s.shift;
}

// ---- turrets ----

export interface TurretAim { yaw: number; pitch: number }
/** `handleClientTurretPositioning`: the yaw bone turns by the aim plus the art angle (about Z); the pitch bone by the aim plus the art pitch, negated (about Y). */
export function turretRotation(aimYaw: number, aimPitch: number, artYawDeg: number, artPitchDeg: number): TurretAim {
  return { yaw: aimYaw + (artYawDeg * Math.PI) / 180, pitch: -(aimPitch + (artPitchDeg * Math.PI) / 180) };
}

// ---- helpers the unit layer shares ----

/** Shortest signed angle from `a` to `b`, radians in (-PI, PI]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** The slope of the ground under a unit, as EA reads it from the terrain normal: `normal.xy . dir * PI/2` along the heading and across it. `h(x, y)` is the terrain height. */
export function groundTilt(h: (x: number, y: number) => number, x: number, y: number, yaw: number, step = 5): { pitch: number; roll: number } {
  const nx = -(h(x + step, y) - h(x - step, y)) / (2 * step);
  const ny = -(h(x, y + step) - h(x, y - step)) / (2 * step);
  const len = Math.hypot(nx, ny, 1);
  const dx = Math.cos(yaw);
  const dy = Math.sin(yaw);
  return { pitch: ((nx / len) * dx + (ny / len) * dy) * (Math.PI / 2), roll: ((nx / len) * -dy + (ny / len) * dx) * (Math.PI / 2) };
}
