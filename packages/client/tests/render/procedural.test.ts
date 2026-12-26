// The procedural motion maths (WP-B): vectors worked by hand from W3DTankDraw, W3DTruckDraw, Drawable::calcPhysicsXform* and W3DModelDraw::handleClientRecoil.
import { describe, expect, it } from 'vitest';
import {
  FrameClock, angleDelta, fireRecoil, flashVisible, groundTilt, newChassis, newRecoil, recoilOffset, stepChassis, stepRecoil, stepTreads, stepWheels, treadSideOf, turretRotation, wrap01, newWheels, beltStep, beltSideOf, tireOf, wheelSpinStep, tireSteerStep,
} from '../../src/render/procedural';
import type { ChassisInput, ChassisParams } from '../../src/render/procedural';

const tank = { treadRate: 0.02, treadDriveFraction: 0.3, treadPivotFraction: 0.6 };
const zero = { left: 0, right: 0, mid: 0 };
const drive = { speedFraction: 0.5, motive: true, turn: 0 as const, turnedThisDraw: false, frames: 1 };

describe('tread scroll', () => {
  it('driving at or above the drive fraction scrolls every tread by -rate per frame, wrapped into [0, 1)', () => {
    const o = stepTreads(tank, zero, drive);
    expect(o.left).toBeCloseTo(0.98, 12);
    expect(o.right).toBeCloseTo(0.98, 12);
    expect(o.mid).toBeCloseTo(0.98, 12);
    const two = stepTreads(tank, zero, { ...drive, frames: 2 });
    expect(two.left).toBeCloseTo(0.96, 12);
  });

  it('the tread rate is used: a tank whose rate is 0 never scrolls (B-1)', () => {
    expect(stepTreads({ ...tank, treadRate: 0 }, zero, drive)).toEqual(zero);
  });

  it('below the drive fraction the treads stand still, and a stopped tank does not scroll', () => {
    expect(stepTreads(tank, zero, { ...drive, speedFraction: 0.2 })).toEqual(zero);
    expect(stepTreads(tank, zero, { ...drive, speedFraction: 0.9, motive: false })).toEqual(zero);
  });

  it('pivoting: turning left scrolls the left tread forward and the right back; turning right the other way; the middle stays', () => {
    const left = stepTreads(tank, zero, { speedFraction: 0.1, motive: true, turn: 1, turnedThisDraw: true, frames: 1 });
    expect(left.left).toBeCloseTo(0.02, 12);
    expect(left.right).toBeCloseTo(0.98, 12);
    expect(left.mid).toBe(0);
    const right = stepTreads(tank, zero, { speedFraction: 0.1, motive: true, turn: -1, turnedThisDraw: true, frames: 1 });
    expect(right.left).toBeCloseTo(0.98, 12);
    expect(right.right).toBeCloseTo(0.02, 12);
  });

  it('pivoting without a change of heading since the last draw does not move the treads; turning fast enough is just driving', () => {
    expect(stepTreads(tank, zero, { speedFraction: 0.1, motive: true, turn: 1, turnedThisDraw: false, frames: 1 })).toEqual(zero);
    const fast = stepTreads(tank, zero, { speedFraction: 0.7, motive: true, turn: 1, turnedThisDraw: true, frames: 1 });
    expect(fast.left).toBeCloseTo(0.98, 12);
    expect(fast.right).toBeCloseTo(0.98, 12);
  });

  it('names the tread sides from the mesh name (the part after the dot starts with TREADS, then L or R)', () => {
    expect(treadSideOf('AVTANK.TREADSL01')).toBe('left');
    expect(treadSideOf('AVTANK.treadsr')).toBe('right');
    expect(treadSideOf('AVTANK.TREADS')).toBe('mid');
    expect(treadSideOf('AVTANK.BODY')).toBeNull();
    expect(treadSideOf('TREADSL')).toBeNull();
  });

  it('a 2050 belt runs at the ground speed under it: forward drive scrolls both belts back, a pivot runs them opposite ways', () => {
    // 0.012 model units forward with 0.6 per U: a fiftieth of a tile back
    expect(beltStep(0.012, 0, 1.5, 0.6)).toBeCloseTo(-0.02, 12);
    expect(beltStep(0.012, 0, -1.5, 0.6)).toBeCloseTo(-0.02, 12);
    // pivot left (counter-clockwise) on the spot: the left belt (lateral +1.5) runs back, the right one forward, by turn x lateral
    expect(beltStep(0, 0.004, 1.5, 0.6)).toBeCloseTo(0.01, 12);
    expect(beltStep(0, 0.004, -1.5, 0.6)).toBeCloseTo(-0.01, 12);
    // a fast belt is capped at a third of a link (1/3 U) a draw, in its own direction: the links never strobe backwards
    expect(beltStep(1.2, 0, 1.5, 0.6)).toBeCloseTo(-1 / 3, 12);
    expect(beltStep(-1.2, 0, 1.5, 0.6)).toBeCloseTo(1 / 3, 12);
    expect(beltStep(1.2, 0, 1.5, 0)).toBe(0);
    expect(beltSideOf('TREADSL')).toBe('left');
    expect(beltSideOf('treadsr')).toBe('right');
    expect(beltSideOf('TREADSL2')).toBe('left'); // a vehicle on four pods has a belt per pod
    expect(beltSideOf('TREADSR3')).toBe('right');
    expect(beltSideOf('TREADSL_MESH')).toBeNull();
    expect(beltSideOf('AVTANK.TREADSL01')).toBeNull();
  });

  it('wrap keeps offsets in [0, 1)', () => {
    expect(wrap01(-0.25)).toBeCloseTo(0.75, 12);
    expect(wrap01(2.5)).toBeCloseTo(0.5, 12);
    expect(wrap01(1)).toBe(0);
  });
});

describe('wheels', () => {
  const m = { rotationMultiplier: 0.5, powerslideRotationAddition: 0.4, rotationDamping: 0.5, cab: null, trailer: null };

  it('both axles spin by multiplier x speed; the rear adds the powerslide while sliding, negated in reverse', () => {
    const a = stepWheels(m, 0.4, newWheels(), { speed: 2, turn: 0, powersliding: false, frames: 1 });
    expect(a.front).toBeCloseTo(1, 12);
    expect(a.rear).toBeCloseTo(1, 12);
    const slide = stepWheels(m, 0.4, newWheels(), { speed: 2, turn: 0, powersliding: true, frames: 1 });
    expect(slide.rear).toBeCloseTo(0.5 * 2.4, 12);
    const back = stepWheels(m, 0.4, newWheels(), { speed: -2, turn: 0, powersliding: true, frames: 1 });
    expect(back.rear).toBeCloseTo(0.5 * -2.4, 12);
    expect(back.front).toBeCloseTo(-1, 12);
  });

  it('steers a tenth of the way to the turn angle per frame, and the other way when reversing', () => {
    const s = stepWheels(m, 0.4, newWheels(), { speed: 1, turn: 1, powersliding: false, frames: 1 });
    expect(s.steer).toBeCloseTo(0.04, 12);
    const again = stepWheels(m, 0.4, s, { speed: 1, turn: 1, powersliding: false, frames: 1 });
    expect(again.steer).toBeCloseTo(0.04 + (0.4 - 0.04) * 0.1, 12);
    const rev = stepWheels(m, 0.4, newWheels(), { speed: -1, turn: 1, powersliding: false, frames: 1 });
    expect(rev.steer).toBeCloseTo(-0.04, 12);
  });

  it('the cab follows the steering by its factor and its damping', () => {
    const cab = { ...m, cab: { bone: 'cab', factor: 2 } };
    const s = stepWheels(cab, 0.4, { ...newWheels(), steer: 0.2 }, { speed: 1, turn: 1, powersliding: false, frames: 1 });
    // steer -> 0.2 + (0.4 - 0.2) / 10 = 0.22; the cab goes half way (damping 0.5) to 0.44
    expect(s.steer).toBeCloseTo(0.22, 12);
    expect(s.cab).toBeCloseTo(0.22, 12);
  });
});

describe('chassis tilt (calcPhysicsXformTreads)', () => {
  const p: ChassisParams = { accelPitchLimit: 0.1, decelPitchLimit: 0.1, bounceKick: 0.02, pitchStiffness: 0.1, rollStiffness: 0.1, pitchDamping: 0.9, rollDamping: 0.9, forwardAccelCoef: 1, lateralAccelCoef: 1, uniformAxialDamping: 1 };
  const base: ChassisInput = { groundPitch: 0, groundRoll: 0, motive: false, forwardAccel: 0, lateralAccel: 0, kind: 'treads', airborne: false, speed: 0, maxSpeed: 1, random: () => 0 };

  it('a resting tank on flat ground stays level', () => {
    const s = newChassis();
    expect(stepChassis(p, s, base)).toEqual({ pitch: 0, roll: 0 });
  });

  it('accelerating pitches the nose up (negative) one frame later, then the damper brings it back: -0.001 on the second frame', () => {
    const s = newChassis();
    stepChassis(p, s, { ...base, motive: true, forwardAccel: 0.01 });
    expect(s.accelPitchRate).toBeCloseTo(-0.01, 12);
    // frame 2: rate += -0.1 * 0 + -0.9 * -0.01 = -0.001
    const t = stepChassis(p, s, base);
    expect(t.pitch).toBeCloseTo(-0.001, 12);
  });

  it('the acceleration pitch is limited by the locomotor', () => {
    const s = newChassis();
    stepChassis(p, s, { ...base, motive: true, forwardAccel: 1 });
    stepChassis(p, s, base);
    expect(s.accelPitch).toBeCloseTo(-0.1, 12);
    // the other direction uses the deceleration limit
    const d = newChassis();
    stepChassis(p, d, { ...base, motive: true, forwardAccel: -1 });
    stepChassis(p, d, base);
    expect(d.accelPitch).toBeCloseTo(0.1, 12);
  });

  it('a slope pulls the chassis toward the ground pitch; a positive pitch rate is halved', () => {
    const s = newChassis();
    stepChassis(p, s, { ...base, groundPitch: 0.2 });
    // rate = -0.1 * (0 - 0.2) + 0 = 0.02, halved to 0.01; pitch = 0.01
    expect(s.pitch).toBeCloseTo(0.01, 12);
  });

  it('a wheeled vehicle bounces at speed with a kick picked by the random number, and keeps its orientation in the air', () => {
    const w = newChassis();
    stepChassis(p, w, { ...base, kind: 'wheels', speed: 1, maxSpeed: 1, random: () => 0 });
    // kick 0: pitch rate -0.02, roll rate -0.01; the damper (0.9) then gives 90 percent of that back in the same frame: -0.002 and -0.001
    expect(w.pitchRate).toBeCloseTo(-0.002, 12);
    expect(w.rollRate).toBeCloseTo(-0.001, 12);
    const air = newChassis();
    air.pitch = 0.3;
    expect(stepChassis(p, air, { ...base, kind: 'wheels', airborne: true })).toEqual({ pitch: 0.3, roll: 0 });
  });
});

describe('recoil and the muzzle flash (handleClientRecoil)', () => {
  const r = { initialSpeed: 2, maxDistance: 3, damping: 0.4, settleSpeed: 0.065 };

  it('the barrel slides back 2.0, 2.8, then stops at the maximum 3.0 and settles 0.065 a frame back to 0', () => {
    expect(recoilOffset(r, 0)).toBe(0);
    expect(recoilOffset(r, 1)).toBeCloseTo(2, 12);
    expect(recoilOffset(r, 2)).toBeCloseTo(2.8, 12);
    expect(recoilOffset(r, 3)).toBeCloseTo(3, 12);
    expect(recoilOffset(r, 4)).toBeCloseTo(3 - 0.065, 12);
    expect(recoilOffset(r, 60)).toBe(0);
  });

  it('the flash shows while the barrel is in its start phase: from the shot until it reaches its maximum travel', () => {
    const s = newRecoil();
    expect(flashVisible(s)).toBe(false);
    fireRecoil(s, r);
    expect(flashVisible(s)).toBe(true);
    stepRecoil(s, r, true);
    stepRecoil(s, r, true);
    expect(flashVisible(s)).toBe(true);
    stepRecoil(s, r, true);
    expect(flashVisible(s)).toBe(false);
  });

  it('a barrel with a muzzle flash and no recoil bone is back to idle after its first frame (a one draw flash)', () => {
    const s = newRecoil();
    fireRecoil(s, r);
    expect(flashVisible(s)).toBe(true);
    stepRecoil(s, r, false);
    expect(flashVisible(s)).toBe(false);
    expect(s.shift).toBe(0);
  });
});

describe('turrets and helpers', () => {
  it('the yaw bone turns by the aim plus the art angle; the pitch bone by the aim plus the art pitch, negated', () => {
    const t = turretRotation(0.5, 0.1, 90, 10);
    expect(t.yaw).toBeCloseTo(0.5 + Math.PI / 2, 12);
    expect(t.pitch).toBeCloseTo(-(0.1 + (10 * Math.PI) / 180), 12);
  });

  it('angleDelta takes the short way round', () => {
    expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6, 12);
    expect(angleDelta(-3, 3)).toBeCloseTo(6 - 2 * Math.PI, 12);
    expect(angleDelta(0, 0.5)).toBeCloseTo(0.5, 12);
  });

  it('groundTilt reads the terrain normal like EA: nose down on a rise toward the heading? (a slope of 0.1 along x gives pitch -0.1563 heading +x, roll 0.1563 heading +y)', () => {
    const h = (x: number): number => x * 0.1;
    const a = groundTilt(h, 0, 0, 0);
    expect(a.pitch).toBeCloseTo((-0.1 / Math.hypot(0.1, 1)) * (Math.PI / 2), 9);
    expect(a.roll).toBeCloseTo(0, 9);
    const b = groundTilt(h, 0, 0, Math.PI / 2);
    expect(b.pitch).toBeCloseTo(0, 9);
    expect(b.roll).toBeCloseTo((0.1 / Math.hypot(0.1, 1)) * (Math.PI / 2), 9);
  });

  it('the frame clock turns render frames into whole logic frames, keeping the remainder', () => {
    const c = new FrameClock();
    expect(c.take(1 / 60)).toBe(0);
    expect(c.take(1 / 60)).toBe(1);
    expect(c.take(0.1)).toBe(3);
    expect(new FrameClock(5).take(10)).toBe(5);
  });
});

describe('2050 tyres (the contract\'s TIRE_* nodes, no Zero Hour truck module)', () => {
  it('finds a tyre by its node name and says which axle steers; Zero Hour bones and other nodes are not tyres', () => {
    for (const n of ['TIRE_FL', 'TIRE_FR', 'TIRE_MFL', 'TIRE_MFR']) expect(tireOf(n), n).toEqual({ front: true });
    for (const n of ['TIRE_RL', 'TIRE_RR', 'TIRE_MRL', 'TIRE_MRR', 'TIRE_MML', 'TIRE_MMR']) expect(tireOf(n), n).toEqual({ front: false });
    for (const n of ['TIRE_FL_MESH', 'TIREFL01', 'TREADSL', 'HULL', 'TURRET', 'node0']) expect(tireOf(n), n).toBeNull();
  });

  it('a tyre rolls without slipping: a tyre of radius 0.5 m turns two radians over one metre, backwards when reversing, and not at all with no radius', () => {
    expect(wheelSpinStep(1, 0.5)).toBeCloseTo(2, 12);
    expect(wheelSpinStep(-1, 0.5)).toBeCloseTo(-2, 12);
    expect(wheelSpinStep(1, 0)).toBe(0);
    expect(wheelSpinStep(0, 0.5)).toBe(0);
  });

  it('the front tyres steer a tenth of the way to the lock each frame, opposite when reversing, and straighten when the turn stops', () => {
    expect(tireSteerStep(0, 1, 1, 0.4, 1)).toBeCloseTo(0.04, 12);
    expect(tireSteerStep(0, -1, 1, 0.4, 1)).toBeCloseTo(-0.04, 12);
    expect(tireSteerStep(0, 1, -1, 0.4, 1)).toBeCloseTo(-0.04, 12);
    expect(tireSteerStep(0.4, 0, 1, 0.4, 1)).toBeCloseTo(0.36, 12);
    let s = 0;
    for (let i = 0; i < 60; i++) s = tireSteerStep(s, 1, 1, 0.4, 1);
    expect(s).toBeCloseTo(0.4, 2);
  });
});
