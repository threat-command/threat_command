// Placement: ground height as EA's getHeightMapHeight reads it, and the instance matrix. Expected values are worked by hand
// from BaseHeightMap.cpp 899-942 (see comments); none is computed with the function under test.
import { describe, expect, it } from 'vitest';
import {
  flatGrid, groundHeight, heightGridFromImage, normalizeAngle, placementBuffer, placementMatrix, type HeightGrid,
} from '../src/map/placement';

/** 8 x 8 samples, border 2, all zero except `spike` (sample coordinates i, j) raised to 16 steps (= 10 world units). */
function spikeGrid(i: number, j: number, steps = 16): HeightGrid {
  const g = flatGrid(8, 8, 2, 0);
  g.heights[j * 8 + i] = steps;
  return g;
}

/** Row-vector transform, as Babylon does: v . M with v = (x, y, z, 1). */
function apply(m: Float32Array, v: [number, number, number]): number[] {
  return [0, 1, 2].map((col) => v[0] * (m[col] as number) + v[1] * (m[4 + col] as number) + v[2] * (m[8 + col] as number) + (m[12 + col] as number));
}

describe('groundHeight (BaseHeightMap::getHeightMapHeight)', () => {
  // The cell with corner 0 at sample (3, 3) spans world x 10..20, y 10..20 (x = (i - border) * 10).
  it('lower triangle: a spike on corner 0 gives the full height at the corner and half at the centre', () => {
    const g = spikeGrid(3, 3);
    expect(groundHeight(g, 10, 10)).toBeCloseTo(10, 6);     // fx = fy = 0: lower triangle, p1 + 0 + 1 * (p0 - p1) = 16 steps * 0.625
    expect(groundHeight(g, 15, 15)).toBeCloseTo(5, 6);      // fx = fy = .5 is the lower triangle (fy > fx is false): 0 + 0 + .5 * 16 = 8 steps
    expect(groundHeight(g, 17.5, 12.5)).toBeCloseTo(2.5, 6); // fx .75, fy .25: (1 - .75) * 16 = 4 steps
  });

  it('upper triangle: fy > fx', () => {
    const g = spikeGrid(3, 3);
    expect(groundHeight(g, 12.5, 17.5)).toBeCloseTo(2.5, 6); // fx .25, fy .75: p3 + (1 - .75) * (p0 - p3) = 0 + .25 * 16 = 4 steps
    const g3 = spikeGrid(3, 4);                              // spike on corner 3
    expect(groundHeight(g3, 12.5, 17.5)).toBeCloseTo(5, 6);  // 16 + .25 * (0 - 16) + .25 * (0 - 16) = 8 steps
  });

  it('splits every cell on the 0-2 diagonal: a spike on corner 1 leaves the diagonal at zero', () => {
    const g = spikeGrid(4, 3);                               // corner 1 of the cell at (3, 3)
    expect(groundHeight(g, 15, 15)).toBeCloseTo(0, 6);       // lower triangle: 16 + .5 * (0 - 16) + .5 * (0 - 16) = 0; a 1-3 split would give 5
    expect(groundHeight(g, 20, 10)).toBeCloseTo(10, 6);      // x 20 is sample column 4: fx = 0 of the next cell, the spike itself
  });

  it('near and beyond the grid edge it takes the nearest vertex height unblended', () => {
    const g = flatGrid(8, 8, 2, 0);
    g.heights[5 * 8 + 0] = 40;                               // sample (0, 5)
    expect(groundHeight(g, -20, 30)).toBeCloseTo(25, 6);     // ix = 0 < 1: clip height 40 * 0.625
    expect(groundHeight(g, -95, 30)).toBeCloseTo(25, 6);     // clamped to column 0
    g.heights[2 * 8 + 6] = 8;                                // sample (6, 2): ix = 6 > samplesX - 3 = 5
    expect(groundHeight(g, 40, 0)).toBeCloseTo(5, 6);
  });

  it('a slope is exact: heights rising 2 steps per sample in x give 1.25 world units per 10', () => {
    const g = flatGrid(8, 8, 2, 0);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) g.heights[j * 8 + i] = i * 2;
    expect(groundHeight(g, 12, 25)).toBeCloseTo((3 + 0.2) * 2 * 0.625, 5);
  });

  it('heightGridFromImage reverses height.png (north first) into south-first rows', () => {
    const g = heightGridFromImage(3, 2, 0, new Uint8Array([1, 2, 3, 4, 5, 6]));
    expect([...g.heights]).toEqual([4, 5, 6, 1, 2, 3]);
    expect(() => heightGridFromImage(3, 2, 0, new Uint8Array(5))).toThrow('smaller');
  });
});

describe('placementMatrix', () => {
  it('angle pi/2 maps +x to +y, and position = x, y, z + ground', () => {
    const m = placementMatrix(10, 20, 3, Math.PI / 2, 4);
    const p = apply(m, [1, 0, 0]);
    expect(p[0]).toBeCloseTo(10, 5);
    expect(p[1]).toBeCloseTo(21, 5);
    expect(p[2]).toBeCloseTo(7, 5);
    const q = apply(m, [0, 1, 0]);                           // +y maps to -x
    expect(q[0]).toBeCloseTo(9, 5);
    expect(q[1]).toBeCloseTo(20, 5);
  });

  it('adds the ground height to the z offset and leaves z axis scale at 1', () => {
    const m = placementMatrix(0, 0, 2.5, 0, 6.25);
    expect(apply(m, [0, 0, 0])).toEqual([0, 0, 8.75]);
    expect(apply(m, [0, 0, 1])).toEqual([0, 0, 9.75]);
  });

  it('angles outside [-pi, pi] are normalised like EA', () => {
    expect(normalizeAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(normalizeAngle(-3 * Math.PI)).toBeCloseTo(-Math.PI, 12);
    expect(normalizeAngle(0.5)).toBe(0.5);
    const p = apply(placementMatrix(0, 0, 0, 2 * Math.PI + Math.PI / 2, 0), [1, 0, 0]);
    expect(p[0]).toBeCloseTo(0, 5);
    expect(p[1]).toBeCloseTo(1, 5);
  });

  it('placementBuffer samples the ground per placement', () => {
    const g = spikeGrid(3, 3);                               // 10 high at world (10, 10), 5 at (15, 15)
    const buf = placementBuffer(g, [{ position: [10, 10, 1], angle: 0 }, { position: [15, 15, 0], angle: Math.PI / 2 }]);
    expect(buf).toHaveLength(32);
    expect(buf[14]).toBeCloseTo(11, 5);                      // z = 1 + 10
    expect(buf[16 + 14]).toBeCloseTo(5, 5);
    expect(buf[16 + 1]).toBeCloseTo(1, 5);                   // sin(pi/2) in the second matrix
  });
});
