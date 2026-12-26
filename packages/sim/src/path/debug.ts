// Pathfinding debug channel (plan 5.9): the grid as one byte per cell, and a text rendering for tests and logs.

import type { DebugGrid } from '../contracts';
import { PATH_CELL_BRIDGE_IMPASSABLE, PATH_CELL_CLEAR, PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE, PATH_CELL_PINCHED, PATH_CELL_RUBBLE, PATH_CELL_TYPE_MASK, PATH_CELL_WATER } from '../contracts';
import type { PathGrid } from './grid';
import { CELL_SIZE } from './grid';

export function debugGridOf(grid: PathGrid): DebugGrid {
  return { cols: grid.cols, rows: grid.rows, cellSize: CELL_SIZE, origin: { x: grid.originX, y: grid.originY }, cells: grid.bytes() };
}

/**
 * ASCII picture of a debug grid, north (largest y) at the top:
 * `.` clear, `,` clear and pinched, `#` cliff, `~` water, `X` obstacle, `I` impassable.
 */
export function renderGrid(d: DebugGrid): string[] {
  const lines: string[] = [];
  for (let cy = d.rows - 1; cy >= 0; cy--) {
    let line = '';
    for (let cx = 0; cx < d.cols; cx++) {
      const b = d.cells[cy * d.cols + cx] as number;
      const t = b & PATH_CELL_TYPE_MASK;
      const pinched = (b & PATH_CELL_PINCHED) !== 0;
      line += t === PATH_CELL_CLEAR ? (pinched ? ',' : '.') : t === PATH_CELL_CLIFF ? '#' : t === PATH_CELL_WATER ? '~' : t === PATH_CELL_OBSTACLE ? 'X' : t === PATH_CELL_IMPASSABLE ? 'I' : t === PATH_CELL_RUBBLE ? 'r' : t === PATH_CELL_BRIDGE_IMPASSABLE ? 'b' : '?';
    }
    lines.push(line);
  }
  return lines;
}
