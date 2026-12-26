// Acceptance criterion 3 (WP-B): smoothing vectors. L-shaped and diagonal corridors reduce to the expected anchors.
// Nodes are cell centres (cell (cx, cy) has its centre at (10 cx + 5, 10 cy + 5)); obstacles are `X`.

import { describe, expect, it } from 'vitest';
import { iterateCellsAlongLine } from '../../src/path/astar';
import { optimizePath } from '../../src/path/optimize';
import { GamePath } from '../../src/path/path';
import type { PathGrid } from '../../src/path/grid';
import { asciiGrid } from '../fixtures/move';

function pathOf(cells: readonly [number, number][], canOptimize: (i: number) => boolean = () => true): GamePath {
  const p = new GamePath();
  cells.forEach(([cx, cy], i) => p.append(10 * cx + 5, 10 * cy + 5, 0, canOptimize(i)));
  return p;
}

/** Corner-cutting test over the obstacle cells of an ASCII grid: every cell of the 4-connected line must be clear. */
function lineClear(grid: PathGrid) {
  return (ax: number, ay: number, bx: number, by: number): boolean =>
    iterateCellsAlongLine(grid, grid.cellX(ax), grid.cellY(ay), grid.cellX(bx), grid.cellY(by), (_f, to) => (grid.type[to] === 0 ? 0 : 1)) === 0;
}

function smooth(grid: PathGrid, cells: readonly [number, number][], canOptimize?: (i: number) => boolean): [number, number][] {
  const p = pathOf(cells, canOptimize);
  optimizePath(p, { passable: lineClear(grid), freeCliff: () => false });
  return p.optimizedIndices().map((i) => cells[i] as [number, number]);
}

describe('smoothing', () => {
  // L: east along row 0, then north along column 3, around a block of obstacles. No straight line from the start
  // reaches a cell of the vertical leg (each crosses the block), but the end of the horizontal leg sees the end of
  // the vertical one, so the anchors are the two ends and the corner.
  it('reduces an L-shaped corridor to its two ends and its corner', () => {
    const g = asciiGrid(['XXX.', 'XXX.', 'XXX.', '....']);
    const raw: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3]];
    expect(smooth(g, raw)).toEqual([[0, 0], [3, 0], [3, 3]]);
  });

  it('reduces a straight run to its two ends', () => {
    const g = asciiGrid(['....']);
    expect(smooth(g, [[0, 0], [1, 0], [2, 0], [3, 0]])).toEqual([[0, 0], [3, 0]]);
  });

  // Diagonal corridor whose 4-connected line cells (0,1), (1,2), (2,3) are obstacles: the line test refuses every
  // segment, but a run of exact diagonal steps is accepted without it (EA's "mightBePassable").
  it('accepts an exact diagonal run although the 4-connected line is blocked', () => {
    const g = asciiGrid(['..X.', '.X..', 'X...', '....']);
    expect(smooth(g, [[0, 0], [1, 1], [2, 2], [3, 3]])).toEqual([[0, 0], [3, 3]]);
  });

  // A single diagonal step is always accepted (|dx| = |dy| = 10), however blocked the line is.
  it('accepts a lone diagonal step across a blocked corner', () => {
    const g = asciiGrid(['.X', 'X.']);
    expect(smooth(g, [[0, 0], [1, 1]])).toEqual([[0, 0], [1, 1]]);
  });

  // A one-cell staircase corridor (right, up, right, up, ...) . From (0,0) every longer segment crosses a wall and the
  // straight-run rule fails (the steps alternate), but a single diagonal step is always accepted, so the staircase
  // collapses to the diagonal cells: (0,0) -> (1,1) -> (2,2) -> (3,3), skipping the corner cells.
  it('collapses a staircase corridor to single diagonal steps', () => {
    const g = asciiGrid(['XXX.', 'XX..', 'X..X', '..XX']);
    const raw: [number, number][] = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2], [3, 3]];
    expect(smooth(g, raw)).toEqual([[0, 0], [1, 1], [2, 2], [3, 3]]);
  });

  // The search stops a smoothing run at the first node that may not be optimised (a cliff boundary).
  it('does not smooth across a node that may not be optimised', () => {
    const g = asciiGrid(['.....']);
    const out = smooth(g, [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], (i) => i !== 2);
    expect(out).toEqual([[0, 0], [2, 0], [4, 0]]);
  });

  it('links the chain with the direction and length of each smoothed segment', () => {
    const g = asciiGrid(['....']);
    const p = pathOf([[0, 0], [1, 0], [2, 0], [3, 0]]);
    optimizePath(p, { passable: lineClear(g), freeCliff: () => false });
    expect(p.optDirX[0]).toBe(1);
    expect(p.optDirY[0]).toBe(0);
    expect(p.optDist[0]).toBe(30);
    expect(p.nextOpt[0]).toBe(3);
    expect(p.nextOpt[3]).toBe(-1);
  });
});
