// Vectors of the superweapons, each row read off the EA code by hand (docs/components/superweapons.md).
//
// The Particle Cannon's 40 pulses (ParticleUplinkCannonUpdate.cpp:645-692): the beam is born at B = order + 75, dies at B + 360 (300 firing + 60 narrowing); pulse k (k = 0..39) goes
// off at B + trunc(k x 360 / 40) = B + 9 k. The damage radius at a pulse is 26 x 3.4 = 88.4 times the beam's width scalar: (t - B) / 60 while it widens (t = 9 k), 1 up to 300 after birth,
// then 1 - (t - B - 300) / 60. Every pulse is trunc(300 / 30) x 400 / 40 = 100.
import { beforeAll, describe, expect, it } from 'vitest';
import { blastDamage, particleUplinkOf } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';

const WIDTH = 26 * 3.4;
// EA computes the pulse frame in float32 from the ABSOLUTE birth frame: trunc(birth + fround(k / 40) x 360). The sum rounds to the float grid of its magnitude (7,375 -> steps of 2^-10), so a
// product just under an integer can land on it or stay under: 9 k except at k = 7, 14, 23, 28 (one tick early) and 13, 21, 26 (on time where the plain double product is early)
const BIRTH = 7300 + 75;
const pulseAt = (k: number): number => Math.trunc(Math.fround(BIRTH + Math.fround(Math.fround(k / 40) * 360))) - 7300;
const scalar = (t: number): number => (t <= 300 ? Math.min(1, t / 60) : Math.max(0, 1 - (t - 300) / 60));

describe('the 40 pulses of the Particle Cannon', () => {
  const seen: { tick: number; radius: number }[] = [];
  beforeAll(() => {
    const w = m6bAWorld();
    const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
    w.step(7300 - w.world.tick - 1);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [tower.id], power: 'fxa.PowerBeam', pos: { x: 1000, y: 1000 } });
    w.step(1);
    const handle = particleUplinkOf(tower)!;
    let n = 0;
    for (let i = 0; i < 520; i++) {
      w.step(1);
      if (handle.pulses() !== n) {
        n = handle.pulses();
        seen.push({ tick: w.world.tick - 7300, radius: handle.damageRadius() });
      }
    }
  });

  it('there are exactly 40', () => {
    expect(seen).toHaveLength(40);
  });
  it.each(Array.from({ length: 40 }, (_, k) => k))('pulse %i goes off at birth + trunc(k x 360 / 40) with the radius of its width', (k) => {
    expect(seen[k]!.tick).toBe(pulseAt(k));
    expect(seen[k]!.radius).toBeCloseTo(WIDTH * scalar(pulseAt(k) - 75), 9);
  });
});

describe('blastDamage rows (inner 60, outer 210, 3500 down to 300)', () => {
  // the percent is 1 - (d - 60) / (210 - 60 + 0.01) = 1 - (d - 60) / 150.01; the amount 3500 x percent, never under 300
  it.each([
    [0, 3500],
    [30, 3500],
    [60, 3500],
    [61, 3500 * (1 - 1 / 150.01)],
    [90, 3500 * (1 - 30 / 150.01)],
    [120, 3500 * (1 - 60 / 150.01)],
    [135, 3500 * (1 - 75 / 150.01)],
    [180, 3500 * (1 - 120 / 150.01)],
    [200, 3500 * (1 - 140 / 150.01)],
    [209.99, 3500 * (1 - 149.99 / 150.01)],
    [210, 300], // 3500 x 0.00007 = 0.2 -> floored at the minimum
    [250, 300],
  ] as const)('at %f: %f', (d, expected) => {
    const v = blastDamage({ innerRadius: 60, outerRadius: 210, maxDamage: 3500, minDamage: 300 }, d);
    expect(v).toBeCloseTo(Math.max(expected, 300), 6);
  });
});
