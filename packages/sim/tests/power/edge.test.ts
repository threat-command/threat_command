// The map-edge queries a power uses to place an aircraft (EA TerrainLogic::findClosestEdgePoint, findFarthestEdgePoint; TerrainLogic.cpp:2060-2134). The fixture map is 200 x 200 cells of
// 10: the extent is (0, 0) to (2,000, 2,000). Every row is read off the EA code by hand: the closest edge is the smallest of |y - lo.y| (top), |x - hi.x| (right), |y - hi.y| (bottom),
// |x - lo.x| (left), the FIRST of them on a tie; the farthest point takes hi.x when x < width / 2 (strictly: 1,000 itself goes to lo.x) and hi.y when y < height / 2.
import { describe, expect, it } from 'vitest';
import { findClosestEdgePoint, findFarthestEdgePoint } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';

const w = m6bAWorld();

describe('the fixture map', () => {
  it('is 2,000 across from the origin', () => {
    expect(w.world.map.extent.lo).toEqual({ x: 0, y: 0 });
    expect(w.world.map.extent.hi).toEqual({ x: 2000, y: 2000 });
  });
});

describe('findClosestEdgePoint', () => {
  it.each([
    [1000, 1000, 1000, 0, 'the four distances tie at 1,000: the first (top) wins'],
    [100, 1000, 0, 1000, 'left is closest (100)'],
    [1900, 1000, 2000, 1000, 'right is closest (100)'],
    [1000, 1950, 1000, 2000, 'bottom is closest (50)'],
    [1000, 50, 1000, 0, 'top is closest (50)'],
    [300, 200, 300, 0, 'top (200) beats left (300)'],
    [200, 300, 0, 300, 'left (200) beats top (300)'],
    [1500, 1800, 1500, 2000, 'bottom (200) beats right (500)'],
    [1800, 1500, 2000, 1500, 'right (200) beats bottom (500)'],
    [10, 10, 10, 0, 'top and left tie at 10: the first (top)'],
    [1990, 10, 1990, 0, 'top (10) and right (10) tie: the first (top)'],
    [1990, 1990, 2000, 1990, 'right (10) and bottom (10) tie: right comes before bottom'],
    [10, 1990, 10, 2000, 'bottom (10) and left (10) tie: bottom comes before left'],
  ] as const)('(%i, %i) -> (%i, %i): %s', (x, y, ex, ey, why) => {
    void why;
    const p = findClosestEdgePoint(w.world, { x, y });
    expect(p.x).toBe(ex);
    expect(p.y).toBe(ey);
    expect(p.z).toBe(0); // flat ground
  });
});

describe('findFarthestEdgePoint', () => {
  it.each([
    [500, 500, 2000, 2000],
    [1500, 500, 0, 2000],
    [500, 1500, 2000, 0],
    [1500, 1500, 0, 0],
    [1000, 1000, 0, 0], // x < 1,000 is false at 1,000 exactly: lo.x and lo.y
    [999.5, 1000, 2000, 0],
    [1000, 999.5, 0, 2000],
    [0, 0, 2000, 2000],
    [2000, 2000, 0, 0],
  ] as const)('(%f, %f) -> (%i, %i)', (x, y, ex, ey) => {
    const p = findFarthestEdgePoint(w.world, { x, y });
    expect(p.x).toBe(ex);
    expect(p.y).toBe(ey);
  });
});
