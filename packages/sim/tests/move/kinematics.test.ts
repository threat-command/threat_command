// Acceptance criterion 4 (WP-B): physics and locomotor kinematics. Derivations are in the comments (per-tick units;
// fixture treads: max speed 3, acceleration 0.5, braking 1.5, turn rate 0.2; gravity -64/900 per tick^2).

import { describe, expect, it } from 'vitest';
import { flat, heightField } from '../../src/map/synthetic';
import { convertLocomotor } from '../../src/move/locomotor';
import { HELI, TREADS, WHEELS, kinematics, locomotor } from '../fixtures/move';

const G = -64 / 900;

describe('physics', () => {
  // Free fall from 10 above the ground: velocity after k ticks is k*G, and position adds the new velocity each tick,
  // so z_k = 10 + G * k (k + 1) / 2. k = 1: 10 + G = 9.928889. k = 3: 10 + 6 G = 9.573333.
  // Landing needs G k (k+1)/2 <= -10, i.e. k (k+1) >= 281.25: k = 17 (k = 16 gives 0.3289 left). The ground then
  // holds it at 0 with no vertical velocity.
  it('falls under gravity and is stopped by the ground on tick 17', () => {
    const k = kinematics(TREADS, { z: 10 });
    const z: number[] = [];
    for (let i = 0; i < 20; i++) {
      k.world.step();
      z.push(k.obj.pos.z);
    }
    expect(z[0]).toBeCloseTo(10 + G, 12);
    expect(z[2]).toBeCloseTo(10 + 6 * G, 12);
    expect(z[15]).toBeCloseTo(10 + 136 * G, 10);
    expect(z[15]).toBeGreaterThan(0.3);
    expect(z[16]).toBe(0);
    expect(z[19]).toBe(0);
    expect(k.physics.velocity.z).toBe(0);
  });

  it('counts an object as airborne above 9 x |gravity| and as grounded below', () => {
    const k = kinematics(TREADS, { z: 10 });
    expect(k.physics.isAirborne()).toBe(true);
    expect(k.physics.airborneHeight).toBeCloseTo(0.64, 12);
    const low = kinematics(TREADS, { z: 0.6 });
    expect(low.physics.isAirborne()).toBe(false);
  });

  // No driving force, speed 3 east: forward friction 0.15 per tick bites at once. v_k = 3 * 0.85^k, and the object
  // moves v_k each tick: after 1 tick 2.55; after 2, 2.55 + 2.1675 = 4.7175; after 10, 17 (1 - 0.85^10) = 13.6532.
  it('slows under forward friction when nothing drives it', () => {
    const k = kinematics(TREADS);
    k.physics.velocity.x = 3;
    k.world.step();
    expect(k.obj.pos.x - 100).toBeCloseTo(2.55, 12);
    k.world.step();
    expect(k.obj.pos.x - 100).toBeCloseTo(4.7175, 12);
    for (let i = 0; i < 8; i++) k.world.step();
    expect(k.obj.pos.x - 100).toBeCloseTo(17 * (1 - 0.85 ** 10), 9);
  });

  // Lateral friction acts on the sideways part of the velocity even while driven: moving north with the nose east,
  // the sideways speed 2 loses 15% per tick.
  it('removes sideways velocity at 15% per tick', () => {
    const k = kinematics(TREADS);
    k.physics.velocity.y = 2;
    k.physics.applyMotiveForce({ x: 0, y: 0, z: 0 });
    k.world.step();
    expect(k.physics.velocity.y).toBeCloseTo(1.7, 12);
    k.physics.applyMotiveForce({ x: 0, y: 0, z: 0 });
    k.world.step();
    expect(k.physics.velocity.y).toBeCloseTo(1.445, 12);
  });

  it('keeps friction coefficients between 0.01 and 0.99 after adding the locomotor extra', () => {
    const k = kinematics(locomotor({ extra2DFriction: 5 }));
    k.loco.setPhysicsOptions(k.physics);
    k.physics.velocity.x = 1;
    k.world.step();
    expect(k.physics.velocity.x).toBeCloseTo(0.01, 12); // 0.99 friction removes 99%
  });

  it('measures forward speed component-wise: 0.707 of the true speed on a diagonal heading', () => {
    const k = kinematics(TREADS, { yaw: Math.PI / 4 });
    k.physics.velocity.x = Math.SQRT1_2 * 2;
    k.physics.velocity.y = Math.SQRT1_2 * 2;
    // true speed 2, measured 2 * sqrt(cos^4 + sin^4) = 2 * sqrt(0.5) = 1.4142
    expect(k.physics.forwardSpeed2D()).toBeCloseTo(Math.SQRT2, 9);
  });

  it('scrubs horizontal velocity down to a cap or to zero', () => {
    const k = kinematics(TREADS);
    k.physics.velocity.x = 3;
    k.physics.velocity.y = 4;
    k.physics.scrubVelocity2D(2.5);
    expect(Math.hypot(k.physics.velocity.x, k.physics.velocity.y)).toBeCloseTo(2.5, 12);
    k.physics.scrubVelocity2D(10);
    expect(Math.hypot(k.physics.velocity.x, k.physics.velocity.y)).toBeCloseTo(2.5, 12);
    k.physics.scrubVelocity2D(0);
    expect([k.physics.velocity.x, k.physics.velocity.y]).toEqual([0, 0]);
  });

  it('sleeps at rest on the ground and wakes when a force arrives', () => {
    const k = kinematics(TREADS);
    for (let i = 0; i < 3; i++) k.world.step();
    expect(k.obj.nextCallTick[0]).toBe(Number.POSITIVE_INFINITY);
    k.physics.applyForce({ x: 1, y: 0, z: 0 });
    expect(k.obj.nextCallTick[0]).toBeLessThanOrEqual(k.world.tick + 1);
  });
});

describe('treads', () => {
  // Heading east, goal far east, desired speed above the cap (clamped to 3). Each tick the locomotor applies
  // min(acceleration 0.5, needed) and the next physics step adds it: v_N = 0.5 N up to N = 6 (3.0), then 3.
  // Distance after N ticks: 0.25 N (N+1) for N <= 6 (N=4: 5; N=6: 10.5), then +3 per tick (N=8: 16.5).
  it('accelerates linearly to top speed and covers the hand-summed distance', () => {
    const k = kinematics(TREADS);
    const goal = { x: 5000, y: 100 };
    const pos: number[] = [];
    const vel: number[] = [];
    for (let i = 0; i < 8; i++) {
      k.drive(goal, 4900, 99);
      pos.push(k.obj.pos.x - 100);
      vel.push(k.physics.velocity.x);
    }
    expect(vel.map((v) => +v.toFixed(9))).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3, 3]);
    expect(pos[3]).toBeCloseTo(5, 9);
    expect(pos[5]).toBeCloseTo(10.5, 9);
    expect(pos[7]).toBeCloseTo(16.5, 9);
  });

  // Goal due north of a tank facing east: the heading error starts at pi/2, above pi/4, so the speed target is 0 and
  // the tank turns in place at 0.2 per tick. The error seen on call i is pi/2 - 0.2 (i-1); it first drops under
  // pi/4 = 0.785398 on call 5 (0.770796). Then the target is (1 - 0.770796/0.785398) * 3 = 0.055776, and the force is that.
  it('does not drive until the heading error is under 45 degrees (mutation 13)', () => {
    const k = kinematics(TREADS);
    const goal = { x: 100, y: 5000 };
    for (let i = 0; i < 4; i++) k.drive(goal, 4900, 99);
    expect(k.physics.velocity.x).toBe(0);
    expect(k.physics.velocity.y).toBe(0);
    expect(k.obj.yaw).toBeCloseTo(0.8, 9);
    k.drive(goal, 4900, 99);
    expect(Math.hypot(k.physics.velocity.x, k.physics.velocity.y)).toBeCloseTo((1 - (Math.PI / 2 - 0.8) / (Math.PI / 4)) * 3, 6);
  });

  // The remaining distance is 300: the tank must stop on the goal, not run past it. Ideal travel at 3 per tick is
  // 100 ticks; the ramp costs 2.5 ticks (7.5 units short of 18), so it cannot arrive before tick 102.
  it('brakes onto the goal without overshooting', () => {
    const k = kinematics(TREADS);
    const goal = { x: 400, y: 100 };
    let ticks = 0;
    let furthest = 0;
    while (ticks < 200) {
      const dist = Math.abs(goal.x - k.obj.pos.x);
      k.drive(goal, dist, 99);
      ticks++;
      furthest = Math.max(furthest, k.obj.pos.x);
      if (Math.abs(goal.x - k.obj.pos.x) < 1 && k.physics.velocityMagnitude() < 0.05) break;
    }
    expect(ticks).toBeGreaterThanOrEqual(102);
    expect(ticks).toBeLessThanOrEqual(125);
    expect(furthest).toBeLessThanOrEqual(400.001);
    expect(Math.abs(k.obj.pos.x - 400)).toBeLessThan(1);
  });

  it('uses the damaged speed from the really-damaged state on', () => {
    const slow = locomotor({ maxSpeedDamaged: 1 });
    const k = kinematics(slow);
    const env = { ...k.env(), damageState: 'reallyDamaged' as const };
    expect(k.loco.maxSpeed(env.damageState)).toBe(1);
    expect(k.loco.maxSpeed('damaged')).toBe(3);
    expect(k.loco.maxSpeed('pristine')).toBe(3);
  });
});

describe('wheels', () => {
  // A truck cannot turn standing still: the turn per tick is (speed / minTurnSpeed) * turn rate, so on call 1 (speed 0)
  // the heading does not change at all.
  it('cannot turn until it is moving', () => {
    const k = kinematics(WHEELS);
    k.drive({ x: 100, y: 5000 }, 4900, 99);
    expect(k.obj.yaw).toBe(0);
    for (let i = 0; i < 10; i++) k.drive({ x: 100, y: 5000 }, 4900, 99);
    expect(k.obj.yaw).toBeGreaterThan(0.3);
    expect(k.obj.yaw).toBeLessThanOrEqual(Math.PI / 2 + 0.05); // the goal bears slightly past north as the truck drifts east
  });

  // While the heading error is over 9 degrees the speed target is the minimum turn speed (1), whatever was ordered.
  it('holds to its minimum turn speed while the heading error is large', () => {
    const k = kinematics(WHEELS);
    let fastest = 0;
    for (let i = 0; i < 30 && Math.PI / 2 - k.obj.yaw > 0.5; i++) {
      k.drive({ x: 100, y: 5000 }, 4900, 99);
      fastest = Math.max(fastest, k.physics.forwardSpeed2D()); // what the locomotor steers on
    }
    expect(fastest).toBeLessThanOrEqual(1.05);
    expect(fastest).toBeGreaterThan(0.9);
  });
});

describe('legs', () => {
  // Infantry turn first: the speed target falls to 0 at 45 degrees of error, as for treads.
  it('stands still while turning more than 45 degrees', () => {
    const k = kinematics(locomotor({ appearance: 'twoLegs', maxSpeed: 1.5, maxSpeedDamaged: 1.5, braking: 0.5, acceleration: 0.25 }));
    for (let i = 0; i < 3; i++) k.drive({ x: 100, y: 5000 }, 4900, 99);
    expect(k.physics.velocityMagnitude()).toBe(0);
    expect(k.obj.yaw).toBeGreaterThan(0.5);
  });
});

describe('hover and surface-relative height (mutation 14)', () => {
  // First tick from rest at the surface: the desired climb acceleration is huge, so the lift is the engine limit 0.2.
  // Net acceleration 0.2 + G = 0.128889, so after one step vz = z = 0.128889.
  it('climbs with full lift at first', () => {
    const k = kinematics(HELI, { z: 0 });
    k.drive({ x: 100, y: 100 }, 0, 0);
    expect(k.physics.velocity.z).toBeCloseTo(0.2 + G, 12);
    expect(k.obj.pos.z).toBeCloseTo(0.2 + G, 12);
  });

  it('settles at the preferred height above flat ground', () => {
    const k = kinematics(HELI, { z: 0 });
    let max = 0;
    for (let i = 0; i < 400; i++) {
      k.drive({ x: 100, y: 100 }, 0, 0);
      max = Math.max(max, k.obj.pos.z);
    }
    expect(Math.abs(k.obj.pos.z - 100)).toBeLessThan(1.5);
    expect(max).toBeLessThan(110);
  });

  // Surface-relative height follows the terrain: 100 above ground that is 30 high is 130 above sea level.
  it('rides 100 above a slope, not 100 above sea level', () => {
    const slope = heightField(201, 201, (i) => 3 * i); // 3 per sample: 30 high at x = 100
    const k = kinematics(HELI, { z: 30, map: slope });
    for (let i = 0; i < 400; i++) k.drive({ x: 100, y: 100 }, 0, 0);
    const ground = k.terrain.heightAt(100, 100);
    expect(ground).toBeCloseTo(30, 9);
    expect(Math.abs(k.obj.pos.z - ground - 100)).toBeLessThan(2);
  });

  it('flies the same height over flat ground at another elevation', () => {
    const k = kinematics(HELI, { z: 0, map: flat(200, 200, 25) });
    for (let i = 0; i < 400; i++) k.drive({ x: 100, y: 100 }, 0, 0);
    expect(Math.abs(k.obj.pos.z - 125)).toBeLessThan(2);
  });
});

describe('ruleset conversion', () => {
  it('converts per-second values to per-tick units', () => {
    const d = convertLocomotor({ id: 'x', surfaces: ['ground', 'bogus'], speed: 60, acceleration: 600, braking: 900, turnRateDegPerSec: 180, appearance: 'treads', zAxis: 'noZMotiveForce', lift: 90 });
    expect(d.maxSpeed).toBe(2);
    expect(d.maxSpeedDamaged).toBe(2);
    expect(d.acceleration).toBeCloseTo(600 / 900, 12);
    expect(d.braking).toBe(1);
    expect(d.maxTurnRate).toBeCloseTo(Math.PI / 30, 12);
    expect(d.lift).toBeCloseTo(0.1, 12);
    expect(d.surfaces).toEqual(['ground']);
  });
});
