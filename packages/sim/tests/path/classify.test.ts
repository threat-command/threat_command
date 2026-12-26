// Acceptance criterion 1 (WP-B): classification vectors. Cliff by slope 9.8, stored bits override, water by
// corner, cliff growth, pinched ring. The expected pictures are drawn by hand from the rules in classify.ts's
// header; `.` clear, `,` clear and pinched, `#` cliff, `~` water, `X` obstacle (north at the top).

import { describe, expect, it } from 'vitest';
import { PATH_CELL_CLEAR, PATH_CELL_CLIFF, PATH_CELL_WATER } from '../../src';
import { cliffWall, flat, heightField, pool } from '../../src/map/synthetic';
import { createTerrain } from '../../src/map/terrain';
import { classifyCells, classifyGrid, footprintCells, insertObstacle, removeObstacle } from '../../src/path/classify';
import { debugGridOf, renderGrid } from '../../src/path/debug';
import { PathGrid } from '../../src/path/grid';
import { asciiCells } from '../fixtures/move';

function classify(rows: readonly string[]): string[] {
  const src = asciiCells(rows);
  const grid = new PathGrid(flat(src.cols, src.rows));
  classifyCells(grid, src);
  return renderGrid(debugGridOf(grid));
}

describe('classification vectors', () => {
  // One cliff cell at (4,4). Growth turns its 8 neighbours into cliffs (a 3 x 3 block); the ring then pinches the
  // clear cells touching that block (a 5 x 5 square minus the block).
  it('grows a single cliff cell into a 3x3 block wrapped by a pinched ring', () => {
    expect(classify([
      '.........',
      '.........',
      '.........',
      '.........',
      '....#....',
      '.........',
      '.........',
      '.........',
      '.........',
    ])).toEqual([
      '.........',
      '.........',
      '..,,,,,..',
      '..,###,..',
      '..,###,..',
      '..,###,..',
      '..,,,,,..',
      '.........',
      '.........',
    ]);
  });

  // The ring is exactly one cell: the columns and rows two steps from the block's edge stay plain clear.
  it('leaves cells beyond the ring unpinched', () => {
    expect(classify([
      '.......',
      '.......',
      '...#...',
      '.......',
      '.......',
    ])).toEqual([
      '.,,,,,.',
      '.,###,.',
      '.,###,.',
      '.,###,.',
      '.,,,,,.',
    ]);
  });

  // Water does not grow and does not pinch: only cliffs and impassable cells do.
  it('does not grow or pinch around water', () => {
    expect(classify(['.....', '..~..', '.....'])).toEqual(['.....', '..~..', '.....']);
  });

  // A cell that is both cliff and water is water (EA tests water last), so it grows nothing.
  it('classifies a cliff cell under water as water', () => {
    const both = {
      cols: 5,
      rows: 3,
      cliff: (cx: number, cy: number) => cx === 2 && cy === 1,
      water: (cx: number, cy: number) => cx === 2 && cy === 1,
    };
    const grid = new PathGrid(flat(5, 3));
    classifyCells(grid, both);
    expect(grid.type[grid.index(2, 1)]).toBe(PATH_CELL_WATER);
    expect(Array.from(grid.pinched).reduce((a, b) => a + b, 0)).toBe(0);
  });

  // Cliffs at (1,1) and (3,1): growth takes everything within one cell of either, columns 0 to 4; the ring then
  // pinches column 5 and nothing else.
  it('closes a one-cell gap between two cliffs', () => {
    expect(classify([
      '.......',
      '.#.#...',
      '.......',
    ])).toEqual([
      '#####,.',
      '#####,.',
      '#####,.',
    ]);
  });

  it('keeps obstacle cells as obstacles when the map is classified again', () => {
    const grid = new PathGrid(flat(6, 3));
    grid.type[grid.index(2, 1)] = 3;
    grid.obstacle[grid.index(2, 1)] = 9;
    classifyCells(grid, asciiCells(['......', '......', '......']));
    expect(grid.type[grid.index(2, 1)]).toBe(3);
    expect(grid.obstacle[grid.index(2, 1)]).toBe(9);
  });
});

describe('classification from a map', () => {
  // Cliff wall at sample column 20 with a 6-cell gap (rows 10..15). Cells touching a raised sample derive as cliffs
  // (columns 19 and 20, every row except 10..15); growth then takes rows 10 and 15 of those columns; the ring pinches
  // rows 11 and 14 and the cells beside them, leaving rows 12 and 13 unpinched through the wall.
  const map = cliffWall({ cells: [40, 30], height: 20, x: 200, gapFrom: 100, gapTo: 160 });
  const grid = new PathGrid(map);
  classifyGrid(grid, map, createTerrain(map));
  const at = (cx: number, cy: number): string => {
    const i = grid.index(cx, cy);
    return grid.type[i] === PATH_CELL_CLIFF ? '#' : grid.type[i] === PATH_CELL_CLEAR ? (grid.pinched[i] === 1 ? ',' : '.') : '?';
  };

  it('shapes the gap as two plain rows between pinched rows between cliffs', () => {
    expect([9, 10, 11, 12, 13, 14, 15, 16].map((cy) => at(19, cy)).join('')).toBe('##,..,##');
  });

  it('has exactly two unpinched clear rows at the wall', () => {
    const plain = Array.from({ length: 30 }, (_, cy) => at(20, cy)).filter((c) => c === '.').length;
    expect(plain).toBe(2);
  });

  it('leaves open ground far from the wall plain', () => {
    expect(at(5, 5)).toBe('.');
    expect(at(35, 25)).toBe('.');
  });

  // Stored cliff bits win over the slope rule.
  it('uses a stored bit even on flat ground', () => {
    const m = heightField(6, 4, () => 0, { cliff: (i, j) => i === 2 && j === 1 });
    const g = new PathGrid(m);
    classifyGrid(g, m, createTerrain(m));
    expect(g.type[g.index(2, 1)]).toBe(PATH_CELL_CLIFF);
    expect(g.type[g.index(1, 1)]).toBe(PATH_CELL_CLIFF); // grown
  });

  // Water by corner: any of the four corners under the water polygon makes the cell water.
  it('marks a cell water when any one corner is under water', () => {
    // The lake covers x, y in [45, 100]. Cell (4,4) spans [40, 50): only its top-right corner (50,50) is inside.
    const m = pool({ cells: [20, 20], base: 0, polygon: [[45, 45], [100, 45], [100, 100], [45, 100]], height: 5 });
    const g = new PathGrid(m);
    classifyGrid(g, m, createTerrain(m));
    expect(g.type[g.index(4, 4)]).toBe(PATH_CELL_WATER);
    expect(g.type[g.index(3, 3)]).toBe(PATH_CELL_CLEAR);
    expect(g.type[g.index(7, 7)]).toBe(PATH_CELL_WATER);
  });
});

describe('object footprints', () => {
  // A 40 x 20 box (half-sizes 20, 10) at (100, 100), unrotated, sampled every 5 units from its top-left corner
  // (80, 110): x steps 80..115 -> cells 8..11, y steps 110, 105, 100, 95 (4 of them: ceil(20/5)) -> cells floor((y+0.5)/10).
  it('rasterises a box into the cells its 5-unit samples fall in', () => {
    const grid = new PathGrid(flat(30, 20));
    const cells = footprintCells(grid, { shape: 'box', majorRadius: 20, minorRadius: 10, height: 10 }, { x: 100, y: 100, z: 0 }, 0);
    const xy = cells.map((c) => [grid.cxOf(c), grid.cyOf(c)]);
    expect(new Set(xy.map(([x]) => x))).toEqual(new Set([8, 9, 10, 11]));
    expect(new Set(xy.map(([, y]) => y))).toEqual(new Set([9, 10, 11]));
  });

  // A building and its point mirror about a cell-aligned centre (here the corner at world (150, 100)) cover mirrored cell sets when `symmetric` is on;
  // EA's raster (off) shifts every footprint half a unit toward +x/+y, so the mirror lands one cell off.
  it('covers mirrored cells for a point-mirrored box when symmetric, and keeps EA\'s raster when off', () => {
    const grid = new PathGrid(flat(40, 30));
    const box = { shape: 'box' as const, majorRadius: 20, minorRadius: 10, height: 10 };
    const cx0 = (150 - grid.originX) / 10;
    const cy0 = (100 - grid.originY) / 10;
    const mirrored = (symmetric: boolean, x: number, y: number, yaw: number): { a: string[]; b: string[] } => {
      const a = footprintCells(grid, box, { x, y, z: 0 }, yaw, symmetric).map((c) => [grid.cxOf(c), grid.cyOf(c)]);
      const b = footprintCells(grid, box, { x: 300 - x, y: 200 - y, z: 0 }, yaw + Math.PI, symmetric).map((c) => `${grid.cxOf(c)},${grid.cyOf(c)}`);
      return { a: a.map(([x2, y2]) => `${2 * cx0 - 1 - (x2 as number)},${2 * cy0 - 1 - (y2 as number)}`).sort(), b: b.sort() };
    };
    for (const [x, y, yaw] of [[100, 70, 0], [120, 130, 0], [80, 140, 0.5], [190, 60, 1.2]] as const) {
      const on = mirrored(true, x, y, yaw);
      expect(on.a.length).toBeGreaterThan(0);
      expect(on.b).toEqual(on.a);
    }
    const off = mirrored(false, 100, 70, 0);
    expect(off.b).not.toEqual(off.a);
  });

  it('with symmetric on, an unrotated 40 x 20 box at (100, 100) covers exactly cells 8..11 x 9..10', () => {
    const grid = new PathGrid(flat(30, 20));
    const cells = footprintCells(grid, { shape: 'box', majorRadius: 20, minorRadius: 10, height: 10 }, { x: 100, y: 100, z: 0 }, 0, true);
    expect(cells.map((c) => `${grid.cxOf(c)},${grid.cyOf(c)}`).sort()).toEqual(['10,10', '10,9', '11,10', '11,9', '8,10', '8,9', '9,10', '9,9'].sort());
  });

  it('marks obstacle cells with the owner id and frees them again', () => {
    const grid = new PathGrid(flat(30, 20));
    const cells = footprintCells(grid, { shape: 'box', majorRadius: 20, minorRadius: 10, height: 10 }, { x: 100, y: 100, z: 0 }, 0);
    insertObstacle(grid, 5, cells);
    for (const c of cells) {
      expect(grid.type[c]).toBe(3);
      expect(grid.obstacle[c]).toBe(5);
    }
    removeObstacle(grid, 5, cells);
    for (const c of cells) {
      expect(grid.type[c]).toBe(PATH_CELL_CLEAR);
      expect(grid.obstacle[c]).toBe(0);
    }
  });

  it('pinches the clear cells beside an obstacle edge', () => {
    const grid = new PathGrid(flat(30, 20));
    const cells = footprintCells(grid, { shape: 'box', majorRadius: 20, minorRadius: 10, height: 10 }, { x: 100, y: 100, z: 0 }, 0);
    insertObstacle(grid, 5, cells);
    expect(grid.pinched[grid.index(7, 10)]).toBe(1); // west of the box
    expect(grid.pinched[grid.index(3, 3)]).toBe(0); // far away
  });
});
