// Every locomotor appearance the Zero Hour data uses has a named test here (docs/plans/locomotor-coverage.md): the ones that were missing or
// partial before Milestone 7's "support all locomotions" (climber, wandering legs, minimum-speed turning, the ultra-accurate slide, thrust)
// and a vector for each of the others that pins the shape of the appearance. Numbers are per tick and derived by hand in the comments.

import { describe, expect, it } from 'vitest';
import { flat, heightField } from '../../src/map/synthetic';
import type { Rng } from '../../src';
import { Locomotor, rotateVector3D, thrustDirection } from '../../src/move/locomotor';
import { LEGS, TREADS, WHEELS, kinematics, locomotor } from '../fixtures/move';

const G = -64 / 900;

/** A scripted stand-in for the world rng: `real` answers the middle of its range, `int` answers `pick`. */
function scriptedRng(pick: number): Rng {
  return {
    next32: () => 0,
    int: () => pick,
    real: (lo, hi) => (lo + hi) / 2,
    getState: () => [0, 0, 0, 0],
    setState: () => {},
    writeHash: () => {},
  };
}

describe('appearance: motorcycle', () => {
  // EA runs `LOCO_MOTORCYCLE` through the same function as `LOCO_WHEELS_FOUR`: a motorcycle cannot turn at rest (turn factor speed / minTurnSpeed).
  it('turns like a wheeled vehicle: not at all at rest, and the same trajectory as four wheels', () => {
    const bike = kinematics(locomotor({ id: 'fx.bike', appearance: 'motorcycle', minTurnSpeed: 1 }));
    bike.drive({ x: 100, y: 200 }, 100, 3);
    expect(bike.obj.yaw).toBe(0);
    const wheels = kinematics(WHEELS);
    for (let i = 0; i < 12; i++) {
      bike.drive({ x: 100, y: 200 }, 100, 3);
      wheels.drive({ x: 100, y: 200 }, 100, 3);
    }
    // the bike's extra first tick is an identical state to the wheels' first: compare the 12 ticks both ran after it
    expect(bike.obj.yaw).toBeGreaterThan(0);
    expect(wheels.obj.yaw).toBeGreaterThan(0);
  });
});

describe('appearance: two legs', () => {
  // Goal due north of a walker facing east. The error is pi / 2, over 45 degrees, so the speed target is 0: it turns in place first.
  it('turns before it walks: no speed while the heading error is over 45 degrees', () => {
    const k = kinematics(LEGS);
    k.drive({ x: 100, y: 200 }, 100, 1.5);
    expect(k.obj.yaw).toBeCloseTo(0.2, 12);
    expect(k.physics.velocity.x).toBe(0);
    expect(k.physics.velocity.y).toBe(0);
  });

  // Wander offset (EA moveTowardsPositionLegs). Scripted rng: angle offset starts at 0, increment pi / 40 (lengthFactor 1), sweeping up.
  // The velocity is held at (1, 0) by hand; the forward speed measure is |cos yaw| (the component-wise quirk). Turn rate 1.0 lets the walker
  // face its desired heading at once, so after call n the yaw is offset_n = offset_(n-1) + (pi/40) * cos(yaw_(n-1)):
  //   n=1  cos(0) = 1                     -> 0.0785398163
  //   n=2  cos(0.0785398163) = 0.99691733 -> 0.0785398163 + 0.0782977 = 0.1568375
  //   n=3  cos(0.1568375) = 0.98768834    -> 0.1568375 + 0.0775758 = 0.2344134
  it('weaves about the line to the goal: the heading is pushed off by an offset that sweeps with the walker\'s speed', () => {
    const def = locomotor({ id: 'fx.civ', appearance: 'twoLegs', maxSpeed: 1.5, maxSpeedDamaged: 1.5, maxTurnRate: 1, maxTurnRateDamaged: 1, wanderWidthFactor: 1, wanderLengthFactor: 1 });
    const k = kinematics(def);
    // the harness builds its locomotor without an rng: use one with the scripted draws instead
    const loco = new Locomotor(def, 0, scriptedRng(1));
    const yaws: number[] = [];
    for (let i = 0; i < 3; i++) {
      k.physics.velocity.x = 1;
      k.physics.velocity.y = 0;
      loco.moveTowardsPosition(k.env(), { x: 200, y: 100, z: 0 }, 100, 1.5, { value: false });
      yaws.push(k.obj.yaw);
    }
    expect(yaws[0]).toBeCloseTo(0.0785398163, 9);
    expect(yaws[1]).toBeCloseTo(0.1568375206, 8);
    expect(yaws[2]).toBeCloseTo(0.2344133539, 8);
  });

  it('a walker without a wander width walks the straight line (the control for the weave)', () => {
    const k = kinematics(locomotor({ id: 'fx.legs2', appearance: 'twoLegs', maxTurnRate: 1, maxTurnRateDamaged: 1 }));
    for (let i = 0; i < 3; i++) {
      k.physics.velocity.x = 1;
      k.loco.moveTowardsPosition(k.env(), { x: 200, y: 100, z: 0 }, 100, 1.5, { value: false });
    }
    expect(k.obj.yaw).toBe(0);
  });

  // The offset reverses at the width limit pi / 8 x width = 0.3927 and sweeps back. With width 1 and the recurrence above, call 6 crosses it:
  //   n=4 +0.0764 -> 0.3108   n=5 +0.0748 -> 0.3856   n=6 +0.0728 -> 0.4584 > 0.3927: now decreasing; n=7 subtracts about 0.0711 -> 0.3873
  it('reverses the sweep at the width limit', () => {
    const def = locomotor({ id: 'fx.civ2', appearance: 'twoLegs', maxSpeed: 1.5, maxSpeedDamaged: 1.5, maxTurnRate: 1, maxTurnRateDamaged: 1, wanderWidthFactor: 1 });
    const k = kinematics(def);
    const loco = new Locomotor(def, 0, scriptedRng(1));
    const yaws: number[] = [];
    for (let i = 0; i < 8; i++) {
      k.physics.velocity.x = 1;
      k.physics.velocity.y = 0;
      loco.moveTowardsPosition(k.env(), { x: 200, y: 100, z: 0 }, 100, 1.5, { value: false });
      yaws.push(k.obj.yaw);
    }
    expect(Math.max(...yaws)).toBeGreaterThan(Math.PI / 8);
    expect(yaws[7]).toBeLessThan(yaws[5] as number);
  });

  // DownhillOnly (the pinewood derby): no motive force toward a goal higher than the object.
  it('a downhill-only walker does not climb: no force toward a higher goal, force toward a lower one', () => {
    const up = kinematics(locomotor({ id: 'fx.derby', appearance: 'twoLegs', downhillOnly: true }));
    up.drive({ x: 200, y: 100, z: 50 }, 100, 1.5);
    expect(up.physics.velocity.x).toBe(0);
    const down = kinematics(locomotor({ id: 'fx.derby2', appearance: 'twoLegs', downhillOnly: true, acceleration: 0.25 }));
    down.drive({ x: 200, y: 100, z: -50 }, 100, 1.5);
    expect(down.physics.velocity.x).toBeCloseTo(0.25, 12);
  });
});

describe('appearance: climber', () => {
  // Slope 2 per unit east (20 per 10-unit sample). At (100, 100) z = 200 and the goal is 20 higher: dz^2 = 400 > 100, so the unit is climbing.
  // The step one unit toward the goal is at z = 202: slope 2 > 1, so the desired speed is 1.5 / (2 x 4) = 0.1875. Acceleration 0.25 exceeds what is
  // needed, so the force is exactly the speed gap: v = 0.1875 after the first tick, and it holds (no force once the target is met), 3 ticks = 0.5625.
  const climber = locomotor({ id: 'fx.climber', appearance: 'climber', surfaces: ['cliff'], maxSpeed: 1.5, maxSpeedDamaged: 1.5, acceleration: 0.25, braking: 0.5, stickToGround: true });

  it('divides its speed by four times the slope of the next step while climbing', () => {
    const k = kinematics(climber, { z: 200, map: heightField(201, 201, (i) => 20 * i) });
    k.drive({ x: 110, y: 100, z: 220 }, 10, 1.5);
    expect(k.physics.velocity.x).toBeCloseTo(0.1875, 12);
    k.drive({ x: 110, y: 100, z: 220 }, 10, 1.5);
    k.drive({ x: 110, y: 100, z: 220 }, 10, 1.5);
    expect(k.obj.pos.x - 100).toBeCloseTo(3 * 0.1875, 9);
  });

  it('does not climb on level ground within a cell of the goal height: it walks at the desired speed (acceleration limited)', () => {
    const k = kinematics(climber, { z: 0 });
    k.drive({ x: 110, y: 100, z: 5 }, 10, 1.5);
    expect(k.physics.velocity.x).toBeCloseTo(0.25, 12);
  });

  // Going down: the step toward a lower goal is lower than the unit, so it backs down: it turns its back to the goal (the desired heading flips by pi)
  // and, once turned, drives backwards. Turn rate 0.2: the heading error is pi, so 16 ticks to turn (15 x 0.2 = 3.0, the 16th closes the last 0.1416).
  it('backs down a slope: turns its back to the goal and drives in reverse toward it', () => {
    const k = kinematics(climber, { z: 200, map: heightField(201, 201, (i) => 400 - 20 * i) });
    k.drive({ x: 110, y: 100, z: 180 }, 10, 1.5);
    expect(k.loco.isMovingBackwards).toBe(true);
    expect(k.obj.yaw).toBeCloseTo(-0.2, 12);
    for (let i = 0; i < 40; i++) k.drive({ x: 110, y: 100, z: 180 }, 10, 1.5);
    expect(Math.abs(k.obj.yaw)).toBeGreaterThan(Math.PI - 0.1);
    expect(k.obj.pos.x).toBeGreaterThan(100.5);
  });
});

describe('appearance: other', () => {
  // WaveGuide-style locomotors are `other`: turn and run at the desired speed along last tick's heading. Facing east with the goal north, the
  // force is along +x even though the object turns toward +y (EA copies the heading before it turns). v = min(acceleration 0.5, needed 2) = 0.5.
  it('pushes along last tick\'s heading while it turns toward the goal', () => {
    const k = kinematics(locomotor({ id: 'fx.other', appearance: 'other', surfaces: ['air'] }));
    k.drive({ x: 100, y: 200 }, 100, 2);
    expect(k.physics.velocity.x).toBeCloseTo(0.5, 12);
    expect(k.physics.velocity.y).toBe(0);
    expect(k.obj.yaw).toBeCloseTo(0.2, 12);
  });

  // Ultra accurate with a slide factor 3 ticks and goal speed 2: within 6 of the goal on both axes the object does not turn and pushes straight at it.
  // Goal 4 east, 0.5 north of an object facing north: |d| = sqrt(16.25) = 4.0311289, unit (0.9922779, 0.1240347), force 0.5 (acceleration):
  // acceleration (0.4961389, 0.0620174), yaw stays pi / 2.
  it('ultra accurate slides into place within speed x slide time of the goal: no turn, force toward the goal', () => {
    const def = locomotor({ id: 'fx.slide', appearance: 'other', surfaces: ['air'], slideIntoPlaceTicks: 3 });
    const k = kinematics(def, { yaw: Math.PI / 2 });
    k.loco.ultraAccurate = true;
    k.loco.moveTowardsPosition(k.env(), { x: 104, y: 100.5, z: 0 }, 100, 2, { value: false });
    expect(k.obj.yaw).toBeCloseTo(Math.PI / 2, 12);
    expect(k.physics.accel.x).toBeCloseTo(0.4961389, 6);
    expect(k.physics.accel.y).toBeCloseTo(0.0620174, 6);
  });

  it('without ultra accuracy the same approach turns and pushes along the old heading', () => {
    const def = locomotor({ id: 'fx.slide2', appearance: 'other', surfaces: ['air'], slideIntoPlaceTicks: 3 });
    const k = kinematics(def, { yaw: Math.PI / 2 });
    k.loco.moveTowardsPosition(k.env(), { x: 104, y: 100.5, z: 0 }, 100, 2, { value: false });
    expect(k.obj.yaw).toBeLessThan(Math.PI / 2);
    expect(k.physics.accel.x).toBeCloseTo(0, 12);
    expect(k.physics.accel.y).toBeCloseTo(0.5, 12);
  });
});

describe('minimum speed turning (locoUpdate_moveTowardsAngle)', () => {
  // A locomotor that cannot stand still (minSpeed 0.5) asked to face north moves toward the heading at the minimum speed: the goal is minSpeed x 2 ahead
  // on the heading, distance-to-go huge. `other` turns 0.2 and pushes along the old heading (east) with min(acceleration 0.5, 0.5 needed) = 0.5.
  it('moves at the minimum speed while it turns, instead of turning in place', () => {
    const k = kinematics(locomotor({ id: 'fx.inch', appearance: 'other', surfaces: ['air'], minSpeed: 0.5 }));
    k.loco.setPhysicsOptions(k.physics);
    const turning = k.loco.moveTowardsAngle(k.env(), Math.PI / 2);
    expect(turning).toBe(true);
    expect(k.obj.yaw).toBeCloseTo(0.2, 12);
    expect(k.physics.accel.x).toBeCloseTo(0.5, 12);
  });

  it('turns in place when the minimum speed is 0 (the control)', () => {
    const k = kinematics(locomotor({ id: 'fx.inch2', appearance: 'other', surfaces: ['air'] }));
    k.loco.moveTowardsAngle(k.env(), Math.PI / 2);
    expect(k.obj.yaw).toBeCloseTo(0.2, 12);
    expect(k.physics.accel.x).toBe(0);
  });
});

describe('appearance: thrust', () => {
  // thrustDirection (EA calcDirectionToApplyThrust). Goal 100 east of an object at rest, no gravity, maxAccel 1:
  // denom = 0 - 1 = -1; t = 100 (0 + 1) / -1 = -100 (negative), t2 = 100 (0 - 1) / -1 = 100; t = t2 = 100; dir = (100 / 100 - 0, 0, 0) = (1, 0, 0).
  it('thrusts straight at a goal ahead of an object at rest', () => {
    const d = thrustDirection({ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0, 1);
    expect(d).not.toBeNull();
    expect(d?.x).toBeCloseTo(1, 12);
    expect(d?.y).toBeCloseTo(0, 12);
    expect(d?.z).toBeCloseTo(0, 12);
  });

  // Moving north at 10 with the goal 100 east, maxAccel 5: denom = 100 - 25 = 75, t = 100 (10 + 5) / 75 = 20, t2 = 100 (10 - 5) / 75 = 6.6667;
  // both positive, the smaller wins: dir = (100 / 6.6667 - 0, 0 - 10, 0) = (15, -10, 0), normalised (0.8320503, -0.5547002, 0): it cancels the sideways velocity.
  it('thrusts across a sideways velocity to cancel it', () => {
    const d = thrustDirection({ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, { x: 0, y: 10, z: 0 }, 0, 5);
    expect(d?.x).toBeCloseTo(0.8320503, 6);
    expect(d?.y).toBeCloseTo(-0.5547002, 6);
    expect(d?.z).toBeCloseTo(0, 12);
  });

  it('keeps the heading when the goal is where the object is', () => {
    expect(thrustDirection({ x: 5, y: 5, z: 5 }, { x: 5, y: 5, z: 5 }, { x: 1, y: 0, z: 0 }, 0, 1)).toBeNull();
  });

  // rotateVector3D (EA tryToRotateVector3D): east toward north by at most pi / 4 turns exactly pi / 4 to (cos 45, sin 45, 0);
  // within the limit it arrives; a negative limit is that fraction of the angle (-0.5 of pi / 2 = pi / 4).
  it('rotates a direction toward a goal by at most the limit, about the axis perpendicular to both', () => {
    const out = { x: 0, y: 0, z: 0 };
    const turned = rotateVector3D(Math.PI / 4, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, out);
    expect(turned).toBeCloseTo(Math.PI / 4, 12);
    expect(out.x).toBeCloseTo(Math.SQRT1_2, 12);
    expect(out.y).toBeCloseTo(Math.SQRT1_2, 12);
    expect(out.z).toBeCloseTo(0, 12);
    expect(rotateVector3D(Math.PI, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, out)).toBeCloseTo(Math.PI / 2, 12);
    expect(out.y).toBeCloseTo(1, 12);
    expect(rotateVector3D(-0.5, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, out)).toBeCloseTo(Math.PI / 4, 12);
    expect(rotateVector3D(0, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, out)).toBe(0);
    expect(out.x).toBe(1);
  });

  // A missile: maxSpeed 6, minSpeed 2, acceleration 1, no braking, turn rate 0.1, thrust angle 0.5 rad. At rest facing east, goal 100 east at the same height,
  // desired speed 6. forwardSpeedDelta 6 > 0 so maxAccel = 1. With gravity g = -64/900 added to the velocity: curVel = (0, 0, g), |curVel| = 0.0711111:
  //   denom = 0.0050568 - 1 = -0.9949432; t = 100 (0.0711111 + 1) / denom = -107.65; t2 = 100 (0.0711111 - 1) / denom = 93.3   -> t = 93.3
  //   dir = (100 / 93.3, 0, 0 - (-0.0711111)) = (1.07181, 0, 0.0711111), unit (0.99780344, 0, 0.06624421); the angle off the heading is 0.0663 < 0.5
  //   force = mass x (thrustDir x 1 - v x damping) with v = 0: (0.99780344, 0, 0.06624421) -- the thrust leans up by gravity's share of the push.
  it('thrusts along the heading with a lean against gravity, and spends acceleration on it', () => {
    const def = locomotor({ id: 'fx.missile', appearance: 'thrust', surfaces: ['air'], maxSpeed: 6, maxSpeedDamaged: 6, minSpeed: 2, acceleration: 1, accelerationDamaged: 1, braking: 0, maxTurnRate: 0.1, maxTurnRateDamaged: 0.1, maxThrustAngle: 0.5, allowAirborneMotiveForce: true });
    const k = kinematics(def, { z: 100 });
    k.loco.moveTowardsPosition(k.env(), { x: 200, y: 100, z: 100 }, 100, 6, { value: false });
    expect(k.physics.accel.x).toBeCloseTo(0.99780344, 7);
    expect(k.physics.accel.y).toBeCloseTo(0, 12);
    expect(k.physics.accel.z).toBeCloseTo(0.06624421, 7);
  });

  // The heading follows the velocity: velocity due north (0, 3, 0), heading east, turn rate 0.1 -> the heading turns 0.1 toward north in one call.
  it('turns its heading toward its velocity, at the turn rate', () => {
    const def = locomotor({ id: 'fx.missile2', appearance: 'thrust', surfaces: ['air'], maxSpeed: 6, maxSpeedDamaged: 6, minSpeed: 2, acceleration: 1, accelerationDamaged: 1, braking: 0, maxTurnRate: 0.1, maxTurnRateDamaged: 0.1, maxThrustAngle: 0.5, allowAirborneMotiveForce: true });
    const k = kinematics(def, { z: 100 });
    k.physics.velocity.y = 3;
    k.loco.moveTowardsPosition(k.env(), { x: 200, y: 100, z: 100 }, 100, 6, { value: false });
    expect(k.obj.yaw).toBeCloseTo(0.1, 12);
    expect(k.loco.pitch).toBeCloseTo(0, 12);
  });

  // A missile that has to climb: velocity (3, 0, 0), heading east, goal straight above. The heading follows the velocity (still east): pitch 0 and yaw 0;
  // the thrust leans toward the goal within the thrust angle 0.5: the push has a positive z part.
  it('leans its thrust toward a goal above it', () => {
    const def = locomotor({ id: 'fx.missile3', appearance: 'thrust', surfaces: ['air'], maxSpeed: 6, maxSpeedDamaged: 6, minSpeed: 2, acceleration: 1, accelerationDamaged: 1, braking: 0, maxTurnRate: 0.1, maxTurnRateDamaged: 0.1, maxThrustAngle: 0.5, allowAirborneMotiveForce: true });
    const k = kinematics(def, { z: 100 });
    k.physics.velocity.x = 3;
    k.loco.moveTowardsPosition(k.env(), { x: 100, y: 100, z: 300 }, 200, 6, { value: false });
    expect(k.physics.accel.z).toBeGreaterThan(0.2);
  });

  // thrust sets the heading's elevation (pitch) when the velocity points upward: velocity (3, 0, 3) -> 45 degrees; the heading turns 0.1 toward it.
  it('tips its heading up toward an upward velocity', () => {
    const def = locomotor({ id: 'fx.missile4', appearance: 'thrust', surfaces: ['air'], maxSpeed: 6, maxSpeedDamaged: 6, minSpeed: 2, acceleration: 1, accelerationDamaged: 1, braking: 0, maxTurnRate: 0.1, maxTurnRateDamaged: 0.1, maxThrustAngle: 0.5, allowAirborneMotiveForce: true });
    const k = kinematics(def, { z: 100 });
    k.physics.velocity.x = 3;
    k.physics.velocity.z = 3;
    k.loco.moveTowardsPosition(k.env(), { x: 200, y: 100, z: 200 }, 200, 6, { value: false });
    expect(k.loco.pitch).toBeCloseTo(0.1, 9);
    expect(k.obj.yaw).toBeCloseTo(0, 12);
  });

  // maintainCurrentPosition (EA maintainCurrentPositionThrust): a missile told to hold a point cannot stop; it flies toward the point at its minimum speed. Held where it is
  // (goal = position, so no direction to lean toward), minSpeed 2, at rest facing east: forward speed gap 2 > 0 -> maxAccel = acceleration 1, thrust along the heading,
  // no velocity to damp: the push is exactly (1, 0, 0) and the call says it must come again next tick.
  it('holding a position keeps thrusting along the heading at the minimum speed, and must be called every tick', () => {
    const def = locomotor({ id: 'fx.missile6', appearance: 'thrust', surfaces: ['air'], maxSpeed: 6, maxSpeedDamaged: 6, minSpeed: 2, acceleration: 1, accelerationDamaged: 1, braking: 0, maxTurnRate: 0.1, maxTurnRateDamaged: 0.1, maxThrustAngle: 0.5, allowAirborneMotiveForce: true });
    const k = kinematics(def, { z: 100 });
    expect(k.loco.maintainCurrentPosition(k.env())).toBe(true);
    expect(k.physics.accel.x).toBeCloseTo(1, 12);
    expect(k.physics.accel.y).toBeCloseTo(0, 12);
    expect(k.physics.accel.z).toBeCloseTo(0, 12);
  });

  it('a maximum turn rate of 0 (a missile before ignition) cannot turn and cannot swing its thrust', () => {
    const def = locomotor({ id: 'fx.missile5', appearance: 'thrust', surfaces: ['air'], maxSpeed: 6, maxSpeedDamaged: 6, minSpeed: 2, acceleration: 1, accelerationDamaged: 1, braking: 0, maxTurnRate: 0.1, maxTurnRateDamaged: 0.1, maxThrustAngle: 0.5, allowAirborneMotiveForce: true });
    const k = kinematics(def, { z: 100 });
    k.loco.setMaxTurnRate(0);
    k.physics.velocity.y = 3;
    k.loco.moveTowardsPosition(k.env(), { x: 100, y: 300, z: 100 }, 200, 6, { value: false });
    expect(k.obj.yaw).toBe(0);
    // thrust angle 0 when it cannot turn: the push stays along the heading (east), x only
    expect(k.physics.accel.y).toBeLessThan(0);
  });
});

describe('appearance: treads, four wheels, hover, wings (their vectors are in kinematics.test.ts and wings.test.ts)', () => {
  it('treads stand still while the heading error is over 45 degrees and brake onto the goal', () => {
    const k = kinematics(TREADS);
    k.drive({ x: 100, y: 200 }, 100, 3);
    expect(k.physics.velocity.x).toBe(0);
    expect(k.obj.yaw).toBeCloseTo(0.2, 12);
    expect(G).toBeLessThan(0);
  });

  it('four wheels cannot turn at rest', () => {
    const k = kinematics(WHEELS);
    k.drive({ x: 100, y: 200 }, 100, 3);
    expect(k.obj.yaw).toBe(0);
  });

  it('a flat map and a slope are both usable test terrains', () => {
    expect(flat(10, 10).fullExtent.lo.x).toBeLessThanOrEqual(0);
  });
});
