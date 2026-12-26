import { describe, expect, it } from 'vitest';
import { PATH_CELL_BRIDGE_IMPASSABLE, PATH_CELL_CLEAR, PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE, PATH_CELL_PINCHED, PATH_CELL_WATER } from '@threat-command/sim';
import { RANGE_CIRCLE_LIFT, RANGE_CIRCLE_SEGMENTS, cellColor, rangeCirclePoints } from '../src/debug/overlays';

describe('pathfinding grid legend', () => {
  it('clear is transparent; every blocking type has its own opaque-ish colour; pinched is a flag on a clear cell', () => {
    expect(cellColor(PATH_CELL_CLEAR)[3]).toBe(0);
    const colours = [PATH_CELL_WATER, PATH_CELL_CLIFF, PATH_CELL_OBSTACLE, PATH_CELL_IMPASSABLE].map((c) => cellColor(c).join(','));
    expect(new Set(colours).size).toBe(4);
    for (const c of [PATH_CELL_WATER, PATH_CELL_CLIFF, PATH_CELL_OBSTACLE, PATH_CELL_IMPASSABLE]) expect(cellColor(c)[3]).toBeGreaterThan(100);
    expect(cellColor(PATH_CELL_PINCHED)[3]).toBeGreaterThan(0);
    expect(cellColor(PATH_CELL_CLIFF | PATH_CELL_PINCHED)).toEqual(cellColor(PATH_CELL_CLIFF));
  });

  it('the side cells of a bridge deck have a colour of their own (Milestone 3b)', () => {
    const bridge = cellColor(PATH_CELL_BRIDGE_IMPASSABLE);
    expect(bridge[3]).toBeGreaterThan(100);
    for (const c of [PATH_CELL_WATER, PATH_CELL_CLIFF, PATH_CELL_OBSTACLE, PATH_CELL_IMPASSABLE]) expect(cellColor(c).join(',')).not.toBe(bridge.join(','));
  });
});

describe('weapon range circles (2050 audit #17: drawn at height 1.5 under ground at about 76)', () => {
  // the map's heightAt takes SIM coordinates; a scene point (x, up, z) is the sim point (x, -z)
  const ground = (x: number, y: number): number => 76 + 0.1 * x + 0.05 * y;

  it('lies above the terrain at every point: the ground height under the point plus the lift', () => {
    const pts = rangeCirclePoints(500, -300, 80, ground);
    expect(pts.length).toBe(RANGE_CIRCLE_SEGMENTS + 1);
    for (const p of pts) expect(p.y).toBeCloseTo(ground(p.x, -p.z) + RANGE_CIRCLE_LIFT, 6);
    expect(Math.min(...pts.map((p) => p.y))).toBeGreaterThan(76);
  });

  it('follows a slope instead of lying flat: the uphill side is higher than the downhill side', () => {
    const pts = rangeCirclePoints(0, 0, 100, ground);
    const east = pts[0] as (typeof pts)[number];
    const west = pts[RANGE_CIRCLE_SEGMENTS / 2] as (typeof pts)[number];
    expect(east.x).toBeCloseTo(100, 6);
    expect(west.x).toBeCloseTo(-100, 6);
    expect(east.y - west.y).toBeCloseTo(0.1 * 200, 6);
  });

  it('is a closed circle of the given radius around the unit', () => {
    const pts = rangeCirclePoints(10, 20, 60, () => 0);
    for (const p of pts) expect(Math.hypot(p.x - 10, p.z - 20)).toBeCloseTo(60, 6);
    expect(pts[0]?.x).toBeCloseTo(pts[RANGE_CIRCLE_SEGMENTS]?.x as number, 6);
  });
});
