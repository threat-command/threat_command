import { describe, expect, it, vi } from 'vitest';
import type { PtV0 } from '@threat-command/packs';
import { routeOutside } from '../../src/analyze/objectives';
import type { RouteGrid } from '../../src/analyze/objectives';
import { memoizedCannonRingCheck } from '../../src/generate/cannonRoutes';

function gridOf(cols: number, rows: number, clear: RouteGrid['clear'] = () => true): RouteGrid {
  return { cols, rows, clear, centre: (c) => [c % cols, Math.floor(c / cols)], colOf: Math.floor, rowOf: Math.floor };
}

function oracle(grid: RouteGrid, starts: readonly number[], positions: readonly PtV0[], reach: number): boolean {
  const blockers = positions.map((pos) => ({ pos, reach }));
  return starts.every((from, i) => routeOutside(grid, from, starts[(i + 1) % starts.length]!, blockers));
}

describe('the generator’s cannon-free ring', () => {
  it('rejects a split ring and remembers the failure across reordered cannon positions', () => {
    const grid = gridOf(7, 5);
    const starts = [0, 28, 34, 6];
    const north: PtV0 = [3, 4];
    const south: PtV0 = [3, 0];
    const centre = vi.fn(grid.centre);
    const check = memoizedCannonRingCheck({ ...grid, centre }, starts, 2);
    // Either disc alone leaves a detour. Together they form a wall; the first pair still connects.
    expect(routeOutside(grid, 0, 28, [{ pos: north, reach: 2 }, { pos: south, reach: 2 }])).toBe(true);
    expect(oracle(grid, starts, [north, south], 2)).toBe(false);
    expect(check([north, south])).toBe(false);
    expect(centre).toHaveBeenCalled();
    centre.mockClear();
    expect(check([south, north])).toBe(false);
    expect(centre).not.toHaveBeenCalled();
    expect(oracle(grid, starts, [north], 2)).toBe(true);
    expect(check([north])).toBe(true);
    expect(check([north, south])).toBe(false);
  });

  it.each([
    { name: 'a diagonal corner', starts: [0, 5], detour: [1] },
    { name: 'a row edge', starts: [3, 4], detour: [0, 1, 2] },
  ])('rejects a shortcut across $name but accepts an orthogonal detour', ({ starts, detour }) => {
    const isolated = gridOf(4, 2, (c) => starts.includes(c));
    const connected = gridOf(4, 2, (c) => isolated.clear(c) || detour.includes(c));
    expect(oracle(isolated, starts, [], 0)).toBe(false);
    expect(memoizedCannonRingCheck(isolated, starts, 0)([])).toBe(false);
    expect(oracle(connected, starts, [], 0)).toBe(true);
    expect(memoizedCannonRingCheck(connected, starts, 0)([])).toBe(true);
  });

  it('rejects a start in cannon reach after the terrain snap, without snapping again', () => {
    const grid = gridOf(4, 3, (c) => c !== 5);
    const starts = [5, 11];
    const check = memoizedCannonRingCheck(grid, starts, 0);
    const snapped: PtV0[] = [[0, 0]]; // Cell 5 snaps to the first clear cell in its ring: cell 0.
    expect(oracle(grid, starts, snapped, 0)).toBe(false);
    expect(check(snapped)).toBe(false);
    expect(oracle(grid, starts, [], 0)).toBe(true);
    expect(check([])).toBe(true);
  });
});
