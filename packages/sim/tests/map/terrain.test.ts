// Terrain queries and the synthetic map builders (plan 8). Every expected number below is worked out by hand in
// the comment above it; none was read off a run.

import { describe, expect, it } from 'vitest';
import { flat, heightField } from '../../src/map/synthetic';
import { cliffWall, pool, ridge } from '../../src/map/synthetic';
import { createTerrain, isCliffCell } from '../../src/map/terrain';
import { mapProblems } from '../../src/map/mapSource';

// One cell with corner heights  p3=20 --- p2=0
//                                |        /|
//                               p0=0 --- p1=10     (p0 = sample (0,0), p1 = (1,0), p3 = (0,1), p2 = (1,1))
const CELL = heightField(2, 2, (i, j) => (i === 0 && j === 0 ? 0 : i === 1 && j === 0 ? 10 : i === 0 && j === 1 ? 20 : 0));

describe('terrain height: two triangles split along the (i, j) to (i+1, j+1) diagonal', () => {
  const t = createTerrain(CELL);

  it('is exact at the four corners', () => {
    expect(t.heightAt(0, 0)).toBe(0);
    expect(t.heightAt(10, 0)).toBe(10);
    expect(t.heightAt(0, 10)).toBe(20);
    expect(t.heightAt(10, 10)).toBe(0);
  });

  // Upper triangle (fy > fx): h = p3 + (1-fy)(p0-p3) + fx(p2-p3). At fx = .25, fy = .75: 20 + .25*(-20) + .25*(-20) = 10.
  it('interpolates the upper triangle from p3, p0, p2', () => {
    expect(t.heightAt(2.5, 7.5)).toBeCloseTo(10, 12);
  });

  // Lower triangle (fy <= fx): h = p1 + fy(p2-p1) + (1-fx)(p0-p1). At fx = .75, fy = .25: 10 + .25*(-10) + .25*(-10) = 5.
  it('interpolates the lower triangle from p1, p2, p0', () => {
    expect(t.heightAt(7.5, 2.5)).toBeCloseTo(5, 12);
  });

  // On the diagonal both formulas must agree: (p0 + p2)/2 = 0.
  it('agrees from both triangles on the diagonal', () => {
    expect(t.heightAt(5, 5)).toBeCloseTo(0, 12);
    expect(t.heightAt(3, 3)).toBeCloseTo(0, 12);
  });

  it('clamps queries outside the grid to the nearest edge cell', () => {
    expect(t.heightAt(-50, -50)).toBe(0);
    expect(t.heightAt(500, 0)).toBe(10);
    expect(t.heightAt(0, 500)).toBe(20);
  });
});

describe('terrain normals', () => {
  it('points straight up on flat ground', () => {
    const n = createTerrain(flat(4, 4, 7)).normalAt(15, 15);
    expect(n.x).toBeCloseTo(0, 12);
    expect(n.y).toBeCloseTo(0, 12);
    expect(n.z).toBeCloseTo(1, 12);
  });

  // h = x (10 per 10 units): gradient (1, 0), normal = (-1, 0, 1) / sqrt(2).
  it('tilts against the gradient on a slope', () => {
    const ramp = heightField(5, 5, (i) => 10 * i);
    const n = createTerrain(ramp).normalAt(22, 17);
    expect(n.x).toBeCloseTo(-Math.SQRT1_2, 12);
    expect(n.y).toBeCloseTo(0, 12);
    expect(n.z).toBeCloseTo(Math.SQRT1_2, 12);
  });
});

describe('water', () => {
  const lake = pool({ cells: [20, 20], base: 0, polygon: [[50, 50], [150, 50], [150, 150], [50, 150]], height: 5 });
  const t = createTerrain(lake);

  it('is under water inside the polygon when the ground is below the surface', () => {
    expect(t.isUnderWater(100, 100)).toBe(true);
    expect(t.waterHeightAt(100, 100)).toBe(5);
  });

  it('is dry outside the polygon', () => {
    expect(t.isUnderWater(10, 10)).toBe(false);
    expect(t.waterHeightAt(10, 10)).toBeNull();
    expect(t.isUnderWater(160, 100)).toBe(false);
  });

  it('is dry where the ground is above the surface', () => {
    const dry = pool({ cells: [20, 20], base: 10, polygon: [[50, 50], [150, 50], [150, 150], [50, 150]], height: 5 });
    expect(createTerrain(dry).isUnderWater(100, 100)).toBe(false);
  });
});

describe('cliff cells', () => {
  // Corner heights 0, 0, 0 and 9.8: max - min = 9.8 is not more than the 9.8 limit.
  it('derives a cliff only when the corner spread exceeds 9.8', () => {
    const spread = (d: number) => heightField(2, 2, (i, j) => (i === 1 && j === 1 ? d : 0));
    expect(isCliffCell(spread(9.8), 0, 0)).toBe(false);
    expect(isCliffCell(spread(9.81), 0, 0)).toBe(true);
  });

  it('lets a stored bit override the derived rule in both directions', () => {
    const steep = heightField(2, 2, (i) => 50 * i, { cliff: () => false });
    const level = heightField(2, 2, () => 0, { cliff: () => true });
    expect(isCliffCell(steep, 0, 0)).toBe(false);
    expect(isCliffCell(level, 0, 0)).toBe(true);
  });
});

describe('synthetic map builders', () => {
  it('heightField reads the function at every sample and sizes the grid from the samples', () => {
    const m = heightField(4, 3, (i, j) => 100 * j + i);
    expect(m.samples).toEqual({ x: 4, y: 3 });
    expect(m.fullExtent.hi).toEqual({ x: 30, y: 20 });
    expect([m.height(0, 0), m.height(3, 0), m.height(2, 2)]).toEqual([0, 3, 202]);
    expect(mapProblems(m)).toEqual([]);
  });

  it('adds a border: the full extent grows by the border, the playable extent stays', () => {
    const m = flatBordered();
    expect(m.extent).toEqual({ lo: { x: 0, y: 0 }, hi: { x: 40, y: 30 } });
    expect(m.fullExtent).toEqual({ lo: { x: -20, y: -20 }, hi: { x: 60, y: 50 } });
    expect(m.samples).toEqual({ x: 9, y: 8 });
    expect(mapProblems(m)).toEqual([]);
  });

  // Triangular profile, 100 wide: 120 on the centre line, 60 half-way out (25 units away), 0 at 50 units and beyond.
  it('ridge peaks on the centre line and falls to the base at half its width', () => {
    const m = ridge({ cells: [40, 20], base: 10, height: 120, width: 100, from: [0, 100], to: [400, 100] });
    expect(m.height(20, 10)).toBe(130);
    expect(m.height(20, 12)).toBeCloseTo(10 + 120 * (1 - 20 / 50), 9);
    expect(m.height(20, 15)).toBe(10);
    expect(m.height(20, 0)).toBe(10);
  });

  // Wall column at x = 200 (sample 20), gap y in [100, 160]: samples 10..16 stay on the plane, the rest are raised.
  it('cliffWall raises one sample column except inside the gap', () => {
    const m = cliffWall({ cells: [40, 30], height: 20, x: 200, gapFrom: 100, gapTo: 160 });
    expect(m.height(20, 9)).toBe(20);
    expect(m.height(20, 10)).toBe(0);
    expect(m.height(20, 16)).toBe(0);
    expect(m.height(20, 17)).toBe(20);
    expect(m.height(19, 5)).toBe(0);
    expect(m.height(21, 5)).toBe(0);
  });

  it('pool carries one water area with the given surface height', () => {
    const m = pool({ cells: [10, 10], base: 0, polygon: [[10, 10], [50, 10], [50, 50]], height: 3 });
    expect(m.water).toHaveLength(1);
    expect(m.water[0]?.height).toBe(3);
    expect(m.water[0]?.polygon).toEqual([{ x: 10, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 50 }]);
  });

  it('rejects empty or fractional sizes', () => {
    expect(() => heightField(1, 5, () => 0)).toThrow(/samples must be integers/);
    expect(() => ridge({ cells: [0, 5], base: 0, height: 1, width: 10, from: [0, 0], to: [1, 1] })).toThrow(/positive integer/);
  });
});

function flatBordered() {
  return heightField(5, 4, () => 0, { border: 2 });
}
