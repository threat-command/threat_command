// symmetricFootprints (2050): corner path nodes carry no 0.05-cell shift toward +x/+y, and AI area radii use (hiY - loY) / 2 so mirrored areas match.
import { describe, expect, it } from 'vitest';
import { polygonCenter } from '../../src/aiplayer/world';
import { flat } from '../../src/map/synthetic';
import { PathGrid } from '../../src/path/grid';
import { createPathfinder } from '../../src/path/queue';

describe('corner node shift', () => {
  it('a default grid keeps EA\'s 0.05-cell nudge for corner nodes and none for centres', () => {
    const grid = new PathGrid(flat(10, 10));
    expect(grid.worldX(3, false) - grid.originX).toBeCloseTo(30.5, 9);
    expect(grid.worldY(3, false) - grid.originY).toBeCloseTo(30.5, 9);
    expect(grid.worldX(3, true) - grid.originX).toBeCloseTo(35, 9);
  });

  it('a pathfinder built with symmetricFootprints puts corner nodes exactly on the cell corner; off keeps 0.05', () => {
    const on = createPathfinder({ map: flat(10, 10), symmetricFootprints: true }).grid;
    expect(on.worldX(3, false) - on.originX).toBe(30);
    expect(on.worldY(3, false) - on.originY).toBe(30);
    expect(on.worldX(3, true) - on.originX).toBe(35);
    const off = createPathfinder({ map: flat(10, 10) }).grid;
    expect(off.worldX(3, false) - off.originX).toBeCloseTo(30.5, 9);
  });
});

describe('polygonCenter radius', () => {
  const square = (y0: number): { x: number; y: number }[] => [{ x: 100, y: y0 }, { x: 300, y: y0 }, { x: 300, y: y0 + 200 }, { x: 100, y: y0 + 200 }];
  it('keeps EA\'s summed half height by default (grows with y)', () => {
    expect(polygonCenter(square(1000)).radius).toBeCloseTo(Math.hypot(100, 1100), 9);
  });
  it('symmetric uses the difference, so equal-sized areas have equal radii wherever they sit', () => {
    expect(polygonCenter(square(1000), true).radius).toBeCloseTo(Math.hypot(100, 100), 9);
    expect(polygonCenter(square(50), true).radius).toBeCloseTo(polygonCenter(square(1000), true).radius, 9);
    expect(polygonCenter(square(1000), true).center).toEqual({ x: 200, y: 1100 });
  });
});
