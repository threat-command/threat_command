// The pathfinding grid (plan 7.1; EA `PathfindCell`, `Pathfinder::m_map`).
//
// One cell per 10 x 10 world units over the map's full extent, packed into typed arrays. Cell (cx, cy) spans
// world [originX + 10 cx, originX + 10 (cx + 1)) x [originY + 10 cy, ...). Index = cy * cols + cx.
//
// Cell state, as in EA:
//  - `type`:     PATH_CELL_CLEAR / WATER / CLIFF / OBSTACLE / IMPASSABLE (contracts.ts)
//  - `pinched`:  a clear cell next to a cliff ring or obstacle (costs more, smoothing refuses to cut through it)
//  - `obstacle`: id of the object whose footprint made the cell an obstacle (0 = none)
//  - `goalUnit`: id of the unit that claimed the cell as its destination (0 = none)
//  - `posUnit`:  id of the unit standing in the cell (0 = none)
// The "flags" EA keeps per cell (NO_UNITS, UNIT_GOAL, UNIT_PRESENT_MOVING, UNIT_PRESENT_FIXED, UNIT_GOAL_OTHER_MOVING)
// are a function of goalUnit and posUnit and are derived on demand.

import type { MapSource, Surface } from '../contracts';
import { PATH_CELL_BRIDGE_IMPASSABLE, PATH_CELL_CLEAR, PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE, PATH_CELL_RUBBLE, PATH_CELL_WATER } from '../contracts';
import { mapCells } from '../map/mapSource';
import { persistClasses } from '../persist/registry';

export const CELL_SIZE = 10;
export const COST_ORTHOGONAL = 10;
export const COST_DIAGONAL = 14;

// Locomotor surface masks.
export const SURFACE_GROUND = 1;
export const SURFACE_WATER = 2;
export const SURFACE_CLIFF = 4;
export const SURFACE_AIR = 8;
export const SURFACE_RUBBLE = 16;

export function surfaceMask(surfaces: readonly Surface[]): number {
  let m = 0;
  for (const s of surfaces) {
    if (s === 'ground') m |= SURFACE_GROUND;
    else if (s === 'water') m |= SURFACE_WATER;
    else if (s === 'cliff') m |= SURFACE_CLIFF;
    else if (s === 'rubble') m |= SURFACE_RUBBLE;
    else m |= SURFACE_AIR;
  }
  return m;
}

/** Surfaces that may enter a cell of the given type (EA `validLocomotorSurfacesForCellType`). */
export function cellSurfaces(type: number): number {
  switch (type) {
    case PATH_CELL_CLEAR: return SURFACE_GROUND | SURFACE_AIR;
    case PATH_CELL_WATER: return SURFACE_WATER | SURFACE_AIR;
    case PATH_CELL_CLIFF: return SURFACE_CLIFF | SURFACE_AIR;
    case PATH_CELL_RUBBLE: return SURFACE_RUBBLE | SURFACE_AIR;
    default: return SURFACE_AIR; // obstacle, impassable, a bridge piece off the deck
  }
}

/** Unit occupancy of a cell (EA `PathfindCell::CellFlags`). */
export const UNITS_NONE = 0;
export const UNITS_GOAL = 1;
export const UNITS_PRESENT_MOVING = 2;
export const UNITS_PRESENT_FIXED = 3;
export const UNITS_GOAL_OTHER_MOVING = 5;

/**
 * A bridge layer's window on the grid (EA `PathfindLayer`): the rectangle of cells around the bridge, whose cells are stored after the ground cells and the
 * ground ones' indices. `base` is the index of its first cell; the cell at absolute (cx, cy) is `base + (cy - y0) * w + (cx - x0)`.
 */
export interface GridLayer {
  readonly layer: number;
  readonly base: number;
  readonly x0: number;
  readonly y0: number;
  readonly w: number;
  readonly h: number;
}

export class PathGrid {
  readonly cols: number;
  readonly rows: number;
  readonly originX: number;
  readonly originY: number;
  /** Cell range of the playable (logical) extent, inclusive; humans may not path outside it. */
  readonly logicalLoX: number;
  readonly logicalLoY: number;
  readonly logicalHiX: number;
  readonly logicalHiY: number;
  /** Ground cells, `cols * rows`; cell indices from here on are bridge layer cells (Milestone 3b). */
  readonly groundCount: number;
  /** The arrays hold the ground cells first, then every layer's cells; they are replaced when a layer is added, so do not keep them across one. */
  type: Uint8Array;
  pinched: Uint8Array;
  obstacle: Int32Array;
  goalUnit: Int32Array;
  posUnit: Int32Array;
  /** Layer of each cell (0 = ground). */
  layerOf: Uint8Array;
  /** The cell on the other layer a unit steps to from this one (a bridge end <-> the ground beside it), or -1. */
  connect: Int32Array;
  /** Absolute cell coordinates of the layer cells (index - groundCount). */
  private lcx: Int32Array = new Int32Array(0);
  private lcy: Int32Array = new Int32Array(0);
  readonly layers: GridLayer[] = [];
  /** Total cells, ground and layers. */
  total: number;
  /** Cells added to a corner node's coordinate: EA's 0.05 nudge toward +x/+y; 0 under `gameData.symmetricFootprints` so mirrored routes match. */
  cornerShift = 0.05;

  constructor(map: MapSource) {
    const { cols, rows } = mapCells(map);
    this.cols = cols;
    this.rows = rows;
    this.originX = map.fullExtent.lo.x;
    this.originY = map.fullExtent.lo.y;
    const n = cols * rows;
    this.groundCount = n;
    this.total = n;
    this.type = new Uint8Array(n);
    this.pinched = new Uint8Array(n);
    this.obstacle = new Int32Array(n);
    this.goalUnit = new Int32Array(n);
    this.posUnit = new Int32Array(n);
    this.layerOf = new Uint8Array(n);
    this.connect = new Int32Array(n).fill(-1);
    this.logicalLoX = Math.floor((map.extent.lo.x - this.originX) / CELL_SIZE);
    this.logicalLoY = Math.floor((map.extent.lo.y - this.originY) / CELL_SIZE);
    this.logicalHiX = Math.floor((map.extent.hi.x - this.originX) / CELL_SIZE) - 1;
    this.logicalHiY = Math.floor((map.extent.hi.y - this.originY) / CELL_SIZE) - 1;
  }

  index(cx: number, cy: number): number {
    return cy * this.cols + cx;
  }

  contains(cx: number, cy: number): boolean {
    return cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows;
  }

  cxOf(index: number): number {
    return index < this.groundCount ? index % this.cols : (this.lcx[index - this.groundCount] as number);
  }

  cyOf(index: number): number {
    return index < this.groundCount ? Math.floor(index / this.cols) : (this.lcy[index - this.groundCount] as number);
  }

  /**
   * Adds a bridge layer's cells (all impassable until `PathLayers` classifies them) and returns its window. Cells outside the grid are cut off, as EA clamps
   * the layer to the map extent.
   */
  addLayer(layer: number, x0: number, y0: number, x1: number, y1: number): GridLayer | null {
    const lx0 = Math.max(x0, 0);
    const ly0 = Math.max(y0, 0);
    const lx1 = Math.min(x1, this.cols);
    const ly1 = Math.min(y1, this.rows);
    if (lx1 <= lx0 || ly1 <= ly0) return null;
    const w = lx1 - lx0;
    const h = ly1 - ly0;
    const base = this.total;
    const total = base + w * h;
    const grow = <T extends Uint8Array | Int32Array>(a: T, fill: number): T => {
      const out = new (a.constructor as new (n: number) => T)(total);
      out.set(a);
      if (fill !== 0) (out as Int32Array).fill(fill, a.length);
      return out;
    };
    this.type = grow(this.type, PATH_CELL_IMPASSABLE);
    this.pinched = grow(this.pinched, 0);
    this.obstacle = grow(this.obstacle, 0);
    this.goalUnit = grow(this.goalUnit, 0);
    this.posUnit = grow(this.posUnit, 0);
    this.layerOf = grow(this.layerOf, layer);
    this.connect = grow(this.connect, -1);
    const lcx = new Int32Array(total - this.groundCount);
    const lcy = new Int32Array(total - this.groundCount);
    lcx.set(this.lcx);
    lcy.set(this.lcy);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = base - this.groundCount + j * w + i;
        lcx[k] = lx0 + i;
        lcy[k] = ly0 + j;
      }
    }
    this.lcx = lcx;
    this.lcy = lcy;
    this.total = total;
    const win: GridLayer = { layer, base, x0: lx0, y0: ly0, w, h };
    this.layers.push(win);
    return win;
  }

  /** The window of a layer, or undefined for the ground. */
  layerWindow(layer: number): GridLayer | undefined {
    for (const l of this.layers) if (l.layer === layer) return l;
    return undefined;
  }

  /**
   * EA `Pathfinder::getCell(layer, x, y)`: the cell at (cx, cy) as seen from a layer: the layer's own cell where it has one, else the GROUND cell (a layer
   * cell that is impassable is ignored, as is everything off the layer's window), and -1 only off the grid. This is what lets a unit on a bridge step off its
   * end onto the ground beside it.
   */
  cellOn(layer: number, cx: number, cy: number): number {
    if (layer !== 0) {
      const w = this.layerWindow(layer);
      if (w !== undefined) {
        const x = cx - w.x0;
        const y = cy - w.y0;
        if (x >= 0 && y >= 0 && x < w.w && y < w.h) {
          const idx = w.base + y * w.w + x;
          if (this.type[idx] !== PATH_CELL_IMPASSABLE) return idx;
        }
      }
    }
    return cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows ? cy * this.cols + cx : -1;
  }

  /** Cell column of a world x, floored and clamped into the grid (EA `worldToCell`). */
  cellX(x: number): number {
    const c = Math.floor((x - this.originX) / CELL_SIZE);
    return c < 0 ? 0 : c >= this.cols ? this.cols - 1 : c;
  }

  cellY(y: number): number {
    const c = Math.floor((y - this.originY) / CELL_SIZE);
    return c < 0 ? 0 : c >= this.rows ? this.rows - 1 : c;
  }

  /** True when the world point lies outside the grid (EA `worldToCell` overflow). */
  overflows(x: number, y: number): boolean {
    const cx = Math.floor((x - this.originX) / CELL_SIZE);
    const cy = Math.floor((y - this.originY) / CELL_SIZE);
    return cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows;
  }

  /** World x of a cell: its centre when `center`, else near its low corner (EA `adjustCoordToCell`: + `cornerShift` cells). */
  worldX(cx: number, center: boolean): number {
    return this.originX + (cx + (center ? 0.5 : this.cornerShift)) * CELL_SIZE;
  }

  worldY(cy: number, center: boolean): number {
    return this.originY + (cy + (center ? 0.5 : this.cornerShift)) * CELL_SIZE;
  }

  /** True when the cell is inside the playable extent. */
  inLogical(cx: number, cy: number): boolean {
    return cx >= this.logicalLoX && cy >= this.logicalLoY && cx <= this.logicalHiX && cy <= this.logicalHiY;
  }

  /** Occupancy flags derived from the goal and position claims (EA `PathfindCell::getFlags`). */
  flags(index: number): number {
    const g = this.goalUnit[index] as number;
    const p = this.posUnit[index] as number;
    if (g === 0 && p === 0) return UNITS_NONE;
    if (g === 0) return UNITS_PRESENT_MOVING;
    if (p === 0) return UNITS_GOAL;
    return g === p ? UNITS_PRESENT_FIXED : UNITS_GOAL_OTHER_MOVING;
  }

  setGoalUnit(index: number, id: number): void {
    this.goalUnit[index] = id;
  }

  /** EA `setPosUnit`: a cell whose goal unit already stands in it cannot be taken by another unit. */
  setPosUnit(index: number, id: number): void {
    if (id !== 0) {
      const g = this.goalUnit[index] as number;
      if (g !== 0 && g === (this.posUnit[index] as number)) return;
    }
    this.posUnit[index] = id;
  }

  /** The cell types as a debug byte per cell: low 3 bits type, bit 3 pinched. */
  bytes(): Uint8Array {
    const out = new Uint8Array(this.groundCount);
    for (let i = 0; i < out.length; i++) out[i] = (this.type[i] as number) | ((this.pinched[i] as number) << 3);
    return out;
  }
}

export { PATH_CELL_BRIDGE_IMPASSABLE, PATH_CELL_CLEAR, PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE, PATH_CELL_RUBBLE, PATH_CELL_WATER };

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(PathGrid);
