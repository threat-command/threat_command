// Client-only debris (WP-B): the launch of CreateDebris and the integration of PhysicsBehavior::update, on a seeded generator.
import { describe, expect, it } from 'vitest';
import type { FxDebrisNuggetV0 } from '@threat-command/packs';
import { STOCK_GRAVITY_PER_TICK, debrisAlpha, debrisOver, makeDebris, randomForce, seededRandom, stepDebris } from '../../src/render/debris';

const nugget = (o: Partial<FxDebrisNuggetV0> = {}): FxDebrisNuggetV0 => ({
  models: ['models/chunk.glb'], count: 3, mass: 2, disposition: ['sendItFlying'], dispositionIntensity: 1, offset: [0, 0, 0],
  minForceMagnitude: 0, maxForceMagnitude: 0, minForcePitch: 0, maxForcePitch: 0, spinRate: -1, yawRate: -1, rollRate: -1, pitchRate: -1,
  minLifetime: 60, maxLifetime: 90, fadeIn: false, fadeOut: true, fadeTicks: 10, bounciness: 0, friction: 0,
  particleSystem: null, finalFx: null, bounceSound: null, shadow: null, ...o,
});

describe('debris launch', () => {
  it('is repeatable: the same seed and tick give the same pieces, another tick other ones', () => {
    const a = makeDebris(nugget(), { x: 10, y: 20, z: 5 }, 42, 100);
    const b = makeDebris(nugget(), { x: 10, y: 20, z: 5 }, 42, 100);
    const c = makeDebris(nugget(), { x: 10, y: 20, z: 5 }, 42, 101);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(a).toHaveLength(3);
  });

  it('SEND_IT_FLYING: the force is up to 4 x intensity sideways and a third to all of 3 x intensity up, divided by the mass', () => {
    for (const p of makeDebris(nugget({ count: 50 }), { x: 0, y: 0, z: 0 }, 7, 1)) {
      expect(Math.abs(p.vx)).toBeLessThanOrEqual(4 / 2 + 1e-9);
      expect(Math.abs(p.vy)).toBeLessThanOrEqual(4 / 2 + 1e-9);
      expect(p.vz).toBeGreaterThanOrEqual((3 * 0.33) / 2 - 1e-9);
      expect(p.vz).toBeLessThanOrEqual(3 / 2 + 1e-9);
      expect(p.lifeTicks).toBeGreaterThanOrEqual(60);
      expect(p.lifeTicks).toBeLessThanOrEqual(90);
      expect(p.resting).toBe(false);
    }
  });

  it('SEND_IT_UP throws harder upward; ON_GROUND_ALIGNED just lies on the ground at a random heading', () => {
    for (const p of makeDebris(nugget({ disposition: ['sendItUp'], count: 30, mass: 1 }), { x: 0, y: 0, z: 0 }, 3, 1)) {
      expect(p.vz).toBeGreaterThanOrEqual(3 - 1e-9);
      expect(p.vz).toBeLessThanOrEqual(4 + 1e-9);
    }
    const g = makeDebris(nugget({ disposition: ['onGroundAligned'], count: 1 }), { x: 3, y: 4, z: 50 }, 3, 1, () => 8)[0]!;
    expect(g.z).toBe(8);
    expect(g.resting).toBe(true);
    expect([g.vx, g.vy, g.vz]).toEqual([0, 0, 0]);
  });

  it('calcRandomForce: angle around z, pitch above the horizon, magnitude in range (all minimum: pitch 30 degrees, magnitude 6)', () => {
    const f = randomForce(() => 0, 6, 9, Math.PI / 6, Math.PI / 3);
    expect(f[0]).toBeCloseTo(6 * Math.cos(Math.PI / 6), 12);
    expect(f[1]).toBeCloseTo(0, 12);
    expect(f[2]).toBeCloseTo(3, 12);
  });

  it('the offset moves the start; no models or no count make nothing', () => {
    expect(makeDebris(nugget({ offset: [1, 2, 3] }), { x: 10, y: 10, z: 10 }, 1, 1, () => 0)[0]!.x).toBe(11);
    expect(makeDebris(nugget({ models: [] }), { x: 0, y: 0, z: 0 }, 1, 1)).toEqual([]);
    expect(makeDebris(nugget({ count: 0 }), { x: 0, y: 0, z: 0 }, 1, 1)).toEqual([]);
  });

  it('the seeded generator is a pure function of the seed', () => {
    const a = seededRandom(5);
    const b = seededRandom(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(seededRandom(6)()).not.toBe(seededRandom(5)());
  });
});

describe('debris physics', () => {
  const piece = (o = {}) => makeDebris(nugget({ count: 1 }), { x: 0, y: 0, z: 10 }, 1, 0).map((p) => ({ ...p, vx: 0, vy: 0, vz: 0, yawRate: 0, pitchRate: 0, rollRate: 0, ...o }))[0]!;

  it('gravity pulls it down by -64/900 a tick squared, and it moves by its velocity', () => {
    const p = piece({ vx: 1 });
    stepDebris(p, 0);
    expect(p.vz).toBeCloseTo(STOCK_GRAVITY_PER_TICK, 12);
    expect(p.z).toBeCloseTo(10 + STOCK_GRAVITY_PER_TICK, 12);
    expect(p.x).toBe(1);
  });

  it('it lands on the ground, bounces back up with half the fall speed, and comes to rest', () => {
    const p = piece({ z: 0.5, vz: -2, vx: 1 });
    stepDebris(p, 0);
    // fell through the ground: clamped to it, then thrown back up with stiffness 0.5 of the fall speed
    expect(p.z).toBe(0);
    expect(p.bounces).toBe(1);
    expect(p.vz).toBeCloseTo((2 - STOCK_GRAVITY_PER_TICK * 0 + Math.abs(STOCK_GRAVITY_PER_TICK)) * 0.5, 2);
    let n = 0;
    while (!p.resting && n++ < 5000) stepDebris(p, 0);
    expect(p.resting).toBe(true);
    expect(p.z).toBe(0);
  });

  it('fades out over its last fadeTicks and is gone at the end of its life', () => {
    const p = piece({ bornTick: 100, lifeTicks: 60 });
    expect(debrisAlpha(p, 100)).toBe(1); // fade in off
    expect(debrisAlpha(p, 140)).toBe(1); // 20 ticks left, fade 10
    expect(debrisAlpha(p, 155)).toBeCloseTo(0.5, 12);
    expect(debrisAlpha(p, 160)).toBe(0);
    expect(debrisOver(p, 159)).toBe(false);
    expect(debrisOver(p, 160)).toBe(true);
    const q = piece({ bornTick: 0, lifeTicks: 100, fadeIn: true, fadeOut: false });
    expect(debrisAlpha(q, 5)).toBeCloseTo(0.5, 12);
  });
});
