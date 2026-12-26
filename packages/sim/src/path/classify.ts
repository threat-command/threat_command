// Cell classification (plan 7.1; EA `Pathfinder::classifyMap`, `classifyMapCell`, `internal_classifyObjectFootprint`).
//
// 1. Each cell is clear, a cliff (stored bit, else the 9.8 slope rule) or water (any of its four corners under
//    water; water wins over cliff). Cells that already hold an obstacle stay obstacles.
// 2. Cliff growth: every clear cell touching (8-neighbourhood) a cliff or impassable cell becomes a cliff but
//    keeps the `pinched` mark it was given on the way.
// 3. Pinched ring: every clear cell still touching a cliff or impassable cell is marked pinched.
// Obstacles come from object footprints afterwards (`classifyFootprint`), with EA's local pinch repair.

import type { Geometry, MapSource, Terrain, Vec3 } from '../contracts';
import { PATH_CELL_CLEAR, PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE, PATH_CELL_WATER } from '../contracts';
import { isCliffCell } from '../map/terrain';
import { cos, sin } from '../move/trig';
import type { PathGrid } from './grid';
import { CELL_SIZE } from './grid';

export interface CellPredicates {
  /** Cliff state of the cell (cx, cy) before any ring is grown. */
  cliff(cx: number, cy: number): boolean;
  /** Whether any corner of the cell is under water. */
  water(cx: number, cy: number): boolean;
}

/** Classifies every cell from the two predicates. Obstacle cells are left as they are. */
export function classifyCells(grid: PathGrid, preds: CellPredicates): void {
  const { cols, rows } = grid;
  const type = grid.type;
  const pinched = grid.pinched;
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const i = grid.index(cx, cy);
      pinched[i] = 0;
      if (type[i] === PATH_CELL_OBSTACLE) continue;
      let t: number = PATH_CELL_CLEAR;
      if (preds.cliff(cx, cy)) t = PATH_CELL_CLIFF;
      if (preds.water(cx, cy)) t = PATH_CELL_WATER;
      type[i] = t;
    }
  }

  const blocksTerrain = (t: number): boolean => t === PATH_CELL_CLIFF || t === PATH_CELL_IMPASSABLE;

  // Growth: mark clear neighbours of cliff cells pinched, then turn them into cliffs.
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      if (!blocksTerrain(type[grid.index(cx, cy)] as number)) continue;
      for (let ny = cy - 1; ny <= cy + 1; ny++) {
        if (ny < 0 || ny >= rows) continue;
        for (let nx = cx - 1; nx <= cx + 1; nx++) {
          if (nx < 0 || nx >= cols) continue;
          const j = grid.index(nx, ny);
          if (type[j] === PATH_CELL_CLEAR) pinched[j] = 1;
        }
      }
    }
  }
  for (let i = 0; i < grid.groundCount; i++) {
    if (pinched[i] === 1 && type[i] === PATH_CELL_CLEAR) type[i] = PATH_CELL_CLIFF;
  }

  // Pinched ring around the (grown) cliffs.
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      if (!blocksTerrain(type[grid.index(cx, cy)] as number)) continue;
      for (let ny = cy - 1; ny <= cy + 1; ny++) {
        if (ny < 0 || ny >= rows) continue;
        for (let nx = cx - 1; nx <= cx + 1; nx++) {
          if (nx < 0 || nx >= cols) continue;
          const j = grid.index(nx, ny);
          if (type[j] === PATH_CELL_CLEAR) pinched[j] = 1;
        }
      }
    }
  }
}

/** Classifies the grid from a map: stored or derived cliff bits and corner water tests. */
export function classifyGrid(grid: PathGrid, map: MapSource, terrain: Terrain): void {
  classifyCells(grid, {
    cliff: (cx, cy) => isCliffCell(map, cx, cy),
    water: (cx, cy) => {
      const x0 = grid.originX + cx * CELL_SIZE;
      const y0 = grid.originY + cy * CELL_SIZE;
      return terrain.isUnderWater(x0, y0) || terrain.isUnderWater(x0, y0 + CELL_SIZE) || terrain.isUnderWater(x0 + CELL_SIZE, y0 + CELL_SIZE) || terrain.isUnderWater(x0 + CELL_SIZE, y0);
    },
  });
}

// ---------------------------------------------------------------------------------------------------------
// Object footprints

/** Cells (indices) covered by an object's footprint, as EA rasterises it (box: 5-unit steps; sphere/cylinder: disc). */
export function footprintCells(grid: PathGrid, geometry: Geometry, pos: Vec3, yaw: number, symmetric = false): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (cx: number, cy: number): void => {
    if (!grid.contains(cx, cy)) return;
    const i = grid.index(cx, cy);
    if (seen.has(i)) return;
    seen.add(i);
    out.push(i);
  };
  const px = pos.x - grid.originX;
  const py = pos.y - grid.originY;
  if (geometry.shape === 'box') {
    const c = cos(yaw);
    const s = sin(yaw);
    const step = CELL_SIZE * 0.5;
    const ydx = s * step;
    const ydy = -c * step;
    const xdx = c * step;
    const xdy = s * step;
    const nx = Math.ceil((2 * geometry.majorRadius) / step);
    const ny = Math.ceil((2 * geometry.minorRadius) / step);
    // symmetric: the samples sit at the middle of each step (so the walk is centred on the box) and are binned without EA's +0.5, so a point mirror of the box bins to the mirrored cells
    const lead = symmetric ? step * 0.5 : 0;
    let tlx = px - geometry.majorRadius * c - geometry.minorRadius * s + lead * (c + s);
    let tly = py + geometry.minorRadius * c - geometry.majorRadius * s + lead * (s - c);
    const bias = symmetric ? 0 : 0.5;
    for (let iy = 0; iy < ny; iy++, tlx += ydx, tly += ydy) {
      let x = tlx;
      let y = tly;
      for (let ix = 0; ix < nx; ix++, x += xdx, y += xdy) {
        add(Math.floor((x + bias) / CELL_SIZE), Math.floor((y + bias) / CELL_SIZE));
      }
    }
  } else {
    const radius = geometry.majorRadius;
    const left = Math.floor(0.5 + (px - radius) / CELL_SIZE) - 1;
    const top = Math.floor(0.5 + (py - radius) / CELL_SIZE) - 1;
    const size = radius / CELL_SIZE + 0.4;
    const r2 = size * size;
    const right = left + 2 * size + 2;
    const bottom = top + 2 * size + 2;
    const mx = px / CELL_SIZE;
    const my = py / CELL_SIZE;
    for (let j = top; j < bottom; j++) {
      for (let i = left; i < right; i++) {
        const dx = i + 0.5 - mx;
        const dy = j + 0.5 - my;
        if (dx * dx + dy * dy <= r2) add(i, j);
      }
    }
  }
  return out;
}

/**
 * Cells (indices) a fence covers (EA `Pathfinder::classifyFence`, AIPathfind.cpp:4007): a strip `width` long and 2 units thick that starts
 * `xOffset` behind the object's position along its heading, walked in 5-unit steps.
 */
export function fenceCells(grid: PathGrid, pos: Vec3, yaw: number, width: number, xOffset: number): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const halfX = width / 2;
  const halfY = CELL_SIZE / 10;
  const c = cos(yaw);
  const s = sin(yaw);
  const step = CELL_SIZE * 0.5;
  const ydx = s * step;
  const ydy = -c * step;
  const xdx = c * step;
  const xdy = s * step;
  const nx = Math.ceil((2 * halfX) / step);
  const ny = Math.ceil((2 * halfY) / step);
  let tlx = pos.x - grid.originX - xOffset * c - halfY * s;
  let tly = pos.y - grid.originY + halfY * c - xOffset * s;
  for (let iy = 0; iy < ny; iy++, tlx += ydx, tly += ydy) {
    let x = tlx;
    let y = tly;
    for (let ix = 0; ix < nx; ix++, x += xdx, y += xdy) {
      const cx = Math.floor((x + 0.5) / CELL_SIZE);
      const cy = Math.floor((y + 0.5) / CELL_SIZE);
      if (!grid.contains(cx, cy)) continue;
      const i = grid.index(cx, cy);
      if (seen.has(i)) continue;
      seen.add(i);
      out.push(i);
    }
  }
  return out;
}

/** Marks the footprint as obstacle cells owned by `id`. Only clear and impassable cells accept an obstacle. */
export function insertObstacle(grid: PathGrid, id: number, cells: readonly number[]): void {
  for (const i of cells) {
    const t = grid.type[i] as number;
    if (t !== PATH_CELL_CLEAR && t !== PATH_CELL_IMPASSABLE) continue;
    grid.type[i] = PATH_CELL_OBSTACLE;
    grid.obstacle[i] = id;
  }
  repairAround(grid, cells, true);
}

/** Clears the obstacle cells owned by `id`; impassable repair cells around them are cleared too. */
export function removeObstacle(grid: PathGrid, id: number, cells: readonly number[]): void {
  for (const i of cells) {
    if (grid.obstacle[i] !== id) continue;
    grid.type[i] = PATH_CELL_CLEAR;
    grid.obstacle[i] = 0;
  }
  repairAround(grid, cells, false);
}

/**
 * EA's local repair around a changed footprint (bounds grown by 2 cells): pinched flags are recomputed from
 * the open neighbours, cells with fewer than 2 orthogonal or 4 total clear neighbours become impassable, then
 * clear cells beside an obstacle are pinched.
 */
function repairAround(grid: PathGrid, cells: readonly number[], insert: boolean): void {
  if (cells.length === 0) return;
  let loX = Infinity;
  let loY = Infinity;
  let hiX = -Infinity;
  let hiY = -Infinity;
  for (const i of cells) {
    const cx = grid.cxOf(i);
    const cy = grid.cyOf(i);
    if (cx < loX) loX = cx;
    if (cy < loY) loY = cy;
    if (cx > hiX) hiX = cx;
    if (cy > hiY) hiY = cy;
  }
  loX = Math.max(loX - 2, 0);
  loY = Math.max(loY - 2, 0);
  hiX = Math.min(hiX + 2, grid.cols - 1);
  hiY = Math.min(hiY + 2, grid.rows - 1);
  const type = grid.type;
  if (!insert) {
    for (let cy = loY; cy <= hiY; cy++) for (let cx = loX; cx <= hiX; cx++) {
      const i = grid.index(cx, cy);
      if (type[i] === PATH_CELL_IMPASSABLE) type[i] = PATH_CELL_CLEAR;
    }
  }
  for (let cy = loY; cy <= hiY; cy++) {
    for (let cx = loX; cx <= hiX; cx++) {
      const i = grid.index(cx, cy);
      grid.pinched[i] = 0;
      if (type[i] !== PATH_CELL_CLEAR) continue;
      let total = 0;
      let orthogonal = 0;
      for (let ny = cy - 1; ny <= cy + 1; ny++) {
        if (ny < 0 || ny >= grid.rows) continue;
        for (let nx = cx - 1; nx <= cx + 1; nx++) {
          if (nx < 0 || nx >= grid.cols) continue;
          if (nx === cx && ny === cy) continue;
          if (type[grid.index(nx, ny)] === PATH_CELL_CLEAR) {
            total++;
            if (nx === cx || ny === cy) orthogonal++;
          }
        }
      }
      if (orthogonal < 2 || total < 4) grid.pinched[i] = 1;
    }
  }
  for (let cy = loY; cy <= hiY; cy++) {
    for (let cx = loX; cx <= hiX; cx++) {
      const i = grid.index(cx, cy);
      if (grid.pinched[i] === 1 && type[i] === PATH_CELL_CLEAR) {
        type[i] = PATH_CELL_IMPASSABLE;
        grid.pinched[i] = 0;
      }
    }
  }
  for (let cy = loY; cy <= hiY; cy++) {
    for (let cx = loX; cx <= hiX; cx++) {
      const i = grid.index(cx, cy);
      if (type[i] !== PATH_CELL_CLEAR) continue;
      let adjacent = false;
      if (cx > 0 && type[grid.index(cx - 1, cy)] === PATH_CELL_OBSTACLE) adjacent = true;
      if (cx < grid.cols - 1 && type[grid.index(cx + 1, cy)] === PATH_CELL_OBSTACLE) adjacent = true;
      if (cy > 0 && type[grid.index(cx, cy - 1)] === PATH_CELL_OBSTACLE) adjacent = true;
      if (cy < grid.rows - 1 && type[grid.index(cx, cy + 1)] === PATH_CELL_OBSTACLE) adjacent = true;
      if (adjacent) grid.pinched[i] = 1;
    }
  }
}
