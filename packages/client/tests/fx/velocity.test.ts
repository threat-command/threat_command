// The emission velocity types and volumes (ParticleSys.cpp:1395-1672). A range `[v, v]` draws exactly `v`, so the vectors below are the formulas of EA with no randomness left in them.
import { describe, expect, it } from 'vitest';
import { emitPosition } from '../../src/fx/emission';
import { createFxRng } from '../../src/fx/rng';
import { emitVelocity } from '../../src/fx/velocity';

const rng = createFxRng(7);
const v = (n: number): [number, number] => [n, n];
const near = (a: readonly number[], b: readonly number[]): void => { expect(a.length).toBe(b.length); a.forEach((x, i) => expect(x).toBeCloseTo(b[i] as number, 9)); };

describe('emitVelocity', () => {
  it('ORTHO is the three speeds as they are', () => {
    near(emitVelocity({ kind: 'ortho', x: v(1), y: v(-2), z: v(3) }, { kind: 'point' }, [9, 9, 9], rng), [1, -2, 3]);
  });

  it('OUTWARD from a sphere runs along the position from the centre at the speed (not the ORTHO formula: A-4)', () => {
    // position (3, 0, 4) is 5 from the centre: the unit vector is (0.6, 0, 0.8); at speed 10 that is (6, 0, 8)
    near(emitVelocity({ kind: 'outward', speed: v(10), otherSpeed: v(99) }, { kind: 'sphere', radius: 5 }, [3, 0, 4], rng), [6, 0, 8]);
  });

  it('OUTWARD from a cylinder runs along the disk part of the position, with the other speed along the axis', () => {
    // position (3, 4, 5): the disk part (3, 4) has length 5, so (0.6, 0.8); speed 10 and other speed 2 give (6, 8, 2)
    near(emitVelocity({ kind: 'outward', speed: v(10), otherSpeed: v(2) }, { kind: 'cylinder', radius: 5, length: 10 }, [3, 4, 5], rng), [6, 8, 2]);
  });

  it('OUTWARD from a line runs across it: speed along the horizontal normal, the other speed along the up normal', () => {
    // the line runs along +X: up x along = (0, 0, 1) x (1, 0, 0) = (0, 1, 0) is the horizontal normal; along x perp = (1,0,0) x (0,1,0) = (0, 0, 1) is the up normal
    near(emitVelocity({ kind: 'outward', speed: v(4), otherSpeed: v(7) }, { kind: 'line', start: [0, 0, 0], end: [10, 0, 0] }, [5, 0, 0], rng), [0, 4, 7]);
  });

  it('CYLINDRICAL has a radial speed at a random angle and a normal speed along Z', () => {
    const out = emitVelocity({ kind: 'cylindrical', radial: v(3), normal: v(-1) }, { kind: 'point' }, [0, 0, 0], createFxRng(1));
    expect(Math.hypot(out[0], out[1])).toBeCloseTo(3, 9);
    expect(out[2]).toBeCloseTo(-1, 9);
  });

  it('SPHERICAL has the speed in a random direction and HEMISPHERICAL never points down', () => {
    const r = createFxRng(11);
    for (let i = 0; i < 200; i++) {
      const s = emitVelocity({ kind: 'spherical', speed: v(5) }, { kind: 'point' }, [0, 0, 0], r);
      expect(Math.hypot(s[0], s[1], s[2])).toBeCloseTo(5, 9);
      const h = emitVelocity({ kind: 'hemispherical', speed: v(5) }, { kind: 'point' }, [0, 0, 0], r);
      expect(Math.hypot(h[0], h[1], h[2])).toBeCloseTo(5, 9);
      expect(h[2]).toBeGreaterThanOrEqual(0);
    }
  });

  it('NONE is at rest', () => {
    expect(emitVelocity({ kind: 'none' }, { kind: 'point' }, [1, 1, 1], rng)).toEqual([0, 0, 0]);
  });
});

describe('emitPosition', () => {
  it('a point is the origin', () => {
    expect(emitPosition({ kind: 'point' }, false, rng)).toEqual([0, 0, 0]);
  });
  it('a sphere lies inside its radius, a hollow one on it', () => {
    const r = createFxRng(3);
    for (let i = 0; i < 100; i++) {
      expect(Math.hypot(...emitPosition({ kind: 'sphere', radius: 8 }, false, r))).toBeLessThanOrEqual(8 + 1e-9);
      expect(Math.hypot(...emitPosition({ kind: 'sphere', radius: 8 }, true, r))).toBeCloseTo(8, 9);
    }
  });
  it('a cylinder is a disk of the radius and a height of the length about the centre; hollow puts it on the rim', () => {
    const r = createFxRng(5);
    for (let i = 0; i < 100; i++) {
      const p = emitPosition({ kind: 'cylinder', radius: 6, length: 4 }, false, r);
      expect(Math.hypot(p[0], p[1])).toBeLessThanOrEqual(6 + 1e-9);
      expect(Math.abs(p[2])).toBeLessThanOrEqual(2 + 1e-9);
      expect(Math.hypot(...emitPosition({ kind: 'cylinder', radius: 6, length: 0 }, true, r))).toBeCloseTo(6, 9);
    }
  });
  it('a box lies inside its half sizes and a line on the segment', () => {
    const r = createFxRng(9);
    for (let i = 0; i < 100; i++) {
      const b = emitPosition({ kind: 'box', halfSize: [1, 2, 3] }, false, r);
      expect(Math.abs(b[0])).toBeLessThanOrEqual(1); expect(Math.abs(b[1])).toBeLessThanOrEqual(2); expect(Math.abs(b[2])).toBeLessThanOrEqual(3);
      const l = emitPosition({ kind: 'line', start: [0, 0, 0], end: [10, 20, 30] }, false, r);
      expect(l[1] / l[0]).toBeCloseTo(2, 6); expect(l[2] / l[0]).toBeCloseTo(3, 6);
    }
  });
});
