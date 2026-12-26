// Goal cells, position cells and destination adjustment (plan 7.5; EA `Pathfinder::updateGoal`, `updatePos`,
// `removeGoal`, `adjustDestination`, `checkForAdjust`, `snapClosestGoalPosition`, `adjustToPossibleDestination`,
// `tightenPath`, `checkPathCost`, `clientSafeQuickDoesPathExist`).
//
// Each moving ground unit marks the cells under it (position cells) and the cells at its destination (goal
// cells). A second unit asking for the same destination is shifted outward in an EA spiral to the nearest cell
// whose whole footprint is free of other units' goals; that is what spreads a group at its destination.

import type { Geometry } from '../contracts';
import { PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE } from '../contracts';
import type { SearchEnv, UnitInfo } from './astar';
import { checkDestination, costToGoal, iterateCellsAlongLine, validMovement } from './astar';
import type { PathGrid } from './grid';
import { CELL_SIZE, COST_DIAGONAL, COST_ORTHOGONAL } from './grid';
import { persistClasses } from '../persist/registry';

export interface Footprint {
  radius: number;
  center: boolean;
}

/** Bounding circle radius of a geometry: sqrt(major^2 + minor^2) for a box, the major radius otherwise. */
export function boundingCircleRadius(g: Geometry): number {
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

/**
 * Footprint of a mover in cells (EA `getRadiusAndCenter`): diameter in cells from the bounding circle, an odd
 * count is centred on a cell and an even one on a cell corner, at most radius 2. `diameterCells` replaces the
 * geometry-derived diameter (the request option).
 */
export function footprintOf(geometry: Geometry | null, diameterCells?: number): Footprint {
  if (geometry === null && diameterCells === undefined) return { radius: 0, center: true };
  let diameter = diameterCells !== undefined ? diameterCells * CELL_SIZE : 2 * boundingCircleRadius(geometry as Geometry);
  if (diameter > CELL_SIZE && diameter < 2 * CELL_SIZE) diameter = 2 * CELL_SIZE;
  let radius = Math.floor(diameter / CELL_SIZE + 0.3);
  let center = false;
  if (radius === 0) radius++;
  if ((radius & 1) === 1) center = true;
  radius = Math.trunc(radius / 2);
  if (radius > 2) {
    radius = 2;
    center = true;
  }
  return { radius, center };
}

/** Cell a world point falls in for a footprint: floor(x/10) when centred, else floor(0.5 + x/10). */
export function goalCellOf(grid: PathGrid, fp: Footprint, wx: number, wy: number): { cx: number; cy: number } {
  const ux = (wx - grid.originX) / CELL_SIZE;
  const uy = (wy - grid.originY) / CELL_SIZE;
  const cx = fp.center ? Math.floor(ux) : Math.floor(0.5 + ux);
  const cy = fp.center ? Math.floor(uy) : Math.floor(0.5 + uy);
  return { cx, cy };
}

function forFootprint(grid: PathGrid, layer: number, cx: number, cy: number, radius: number, center: boolean, fn: (cell: number) => void): void {
  const above = radius + (center ? 1 : 0);
  for (let i = cx - radius; i < cx + above; i++) {
    for (let j = cy - radius; j < cy + above; j++) {
      if (layer === 0) {
        if (grid.contains(i, j)) fn(grid.index(i, j));
      } else {
        const c = grid.cellOn(layer, i, j);
        if (c >= 0) fn(c);
      }
    }
  }
}

interface UnitSlot {
  goalCx: number;
  goalCy: number;
  goalLayer: number;
  curCx: number;
  curCy: number;
  curLayer: number;
  fp: Footprint;
}

/** Per-unit goal and position bookkeeping on the grid. */
export class UnitCells {
  private readonly grid: PathGrid;
  private readonly slots = new Map<number, UnitSlot>();

  constructor(grid: PathGrid) {
    this.grid = grid;
  }

  private slot(id: number, fp: Footprint): UnitSlot {
    let s = this.slots.get(id);
    if (s === undefined) {
      s = { goalCx: -1, goalCy: -1, goalLayer: 0, curCx: -1, curCy: -1, curLayer: 0, fp };
      this.slots.set(id, s);
    }
    s.fp = fp;
    return s;
  }

  /** Claims the footprint at a destination as `id`'s goal, releasing its previous goal (EA `updateGoal`). */
  claimGoal(id: number, fp: Footprint, wx: number, wy: number, layer = 0): { cx: number; cy: number } {
    const s = this.slot(id, fp);
    const { cx, cy } = goalCellOf(this.grid, fp, wx, wy);
    if (cx === s.goalCx && cy === s.goalCy && layer === s.goalLayer) return { cx, cy };
    this.releaseGoal(id);
    s.goalCx = cx;
    s.goalCy = cy;
    s.goalLayer = layer;
    forFootprint(this.grid, layer, cx, cy, fp.radius, fp.center, (c) => this.grid.setGoalUnit(c, id));
    return { cx, cy };
  }

  /** EA `removeGoal`: clears the cells of the old goal that still name this unit. */
  releaseGoal(id: number): void {
    const s = this.slots.get(id);
    if (s === undefined || s.goalCx < 0) return;
    const radius = s.fp.radius === 0 ? 1 : s.fp.radius;
    forFootprint(this.grid, s.goalLayer, s.goalCx, s.goalCy, radius, s.fp.center, (c) => {
      if (this.grid.goalUnit[c] === id) this.grid.setGoalUnit(c, 0);
    });
    s.goalCx = -1;
    s.goalCy = -1;
    s.goalLayer = 0;
  }

  hasGoal(id: number): boolean {
    const s = this.slots.get(id);
    return s !== undefined && s.goalCx >= 0;
  }

  goalCell(id: number): { cx: number; cy: number } | null {
    const s = this.slots.get(id);
    return s === undefined || s.goalCx < 0 ? null : { cx: s.goalCx, cy: s.goalCy };
  }

  /** The layer of the unit's claimed goal (0 when it has none). */
  goalLayer(id: number): number {
    return this.slots.get(id)?.goalLayer ?? 0;
  }

  /** Marks the footprint under the unit's current position (EA `updatePos`). */
  updatePos(id: number, fp: Footprint, wx: number, wy: number, layer = 0): void {
    const s = this.slot(id, fp);
    const { cx, cy } = goalCellOf(this.grid, fp, wx, wy);
    if (cx === s.curCx && cy === s.curCy && layer === s.curLayer) return;
    this.clearPos(s, id);
    s.curCx = cx;
    s.curCy = cy;
    s.curLayer = layer;
    forFootprint(this.grid, layer, cx, cy, fp.radius, fp.center, (c) => this.grid.setPosUnit(c, id));
  }

  private clearPos(s: UnitSlot, id: number): void {
    if (s.curCx < 0) return;
    forFootprint(this.grid, s.curLayer, s.curCx, s.curCy, s.fp.radius, s.fp.center, (c) => {
      if (this.grid.posUnit[c] === id) this.grid.setPosUnit(c, 0);
    });
    s.curCx = -1;
    s.curCy = -1;
    s.curLayer = 0;
  }

  removePos(id: number): void {
    const s = this.slots.get(id);
    if (s !== undefined) this.clearPos(s, id);
  }

  /** Frees both claims and forgets the unit (EA `removeUnitFromPathfindMap`). */
  forget(id: number): void {
    this.removePos(id);
    this.releaseGoal(id);
    this.slots.delete(id);
  }

  /** Ids with a slot, ascending (for the state hash). */
  ids(): number[] {
    return [...this.slots.keys()].sort((a, b) => a - b);
  }
}

// ---------------------------------------------------------------------------------------------------------
// Reachability and destination adjustment

/** EA `clientSafeQuickDoesPathExist`: destination terrain valid, not a cliff, and connected by zones. */
export function quickPathExists(env: SearchEnv, surfaces: number, fromCell: number, toCell: number, ignoreObstacle = 0): boolean {
  const g = env.grid;
  if (!validMovement(env, surfaces, toCell, ignoreObstacle)) return false;
  if (g.type[toCell] === PATH_CELL_CLIFF) return false;
  const terrain = g.type[fromCell] === PATH_CELL_OBSTACLE || g.type[toCell] === PATH_CELL_OBSTACLE;
  return env.zones.reachable(surfaces, fromCell, toCell, terrain);
}

export interface AdjustContext {
  env: SearchEnv;
  surfaces: number;
  self: UnitInfo;
  fp: Footprint;
  isHuman: boolean;
  /** World position of the unit (path existence is checked from here). */
  fromX: number;
  fromY: number;
  /** Milestone 3b: the layer the unit stands on and the layer of the destination (0 = ground). */
  fromLayer?: number;
  layer?: number;
  /**
   * 2050: how many cells the square spiral may visit when it looks for a free goal cell (default `MAX_CELLS_TO_TRY`, EA's 400), used only when the cell asked for is one the unit can
   * walk to (same zone, open): a goal that is taken by other units' claims gets a wide search, a goal that cannot be reached (behind a wall) keeps the short one.
   */
  cellsToTry?: number;
}

/** The cell at a world point on a layer; the ground cell when the layer has none there. */
function cellAtOn(g: PathGrid, layer: number, wx: number, wy: number): number {
  if (layer !== 0) {
    const c = g.cellOn(layer, Math.floor((wx - g.originX) / CELL_SIZE), Math.floor((wy - g.originY) / CELL_SIZE));
    if (c >= 0) return c;
  }
  return g.index(g.cellX(wx), g.cellY(wy));
}

const MAX_CELLS_TO_TRY = 400;

/** The spiral's limit for a request for cell (cx, cy): the context's wider one when the unit can walk to that cell, else undefined (the default 400). */
function cellsFor(ctx: AdjustContext, cx: number, cy: number): number | undefined {
  if (ctx.cellsToTry === undefined) return undefined;
  const g = ctx.env.grid;
  const layer = ctx.layer ?? 0;
  const goal = layer === 0 ? (g.contains(cx, cy) ? g.index(cx, cy) : -1) : g.cellOn(layer, cx, cy);
  if (goal < 0) return undefined;
  return quickPathExists(ctx.env, ctx.surfaces, cellAtOn(g, ctx.fromLayer ?? 0, ctx.fromX, ctx.fromY), goal) ? ctx.cellsToTry : undefined;
}

function cellAt(g: PathGrid, wx: number, wy: number): number {
  return g.index(g.cellX(wx), g.cellY(wy));
}

/** EA `checkForAdjust`: can `dest` move to cell (cx, cy)? On success writes the cell's world position into `out`. */
function checkForAdjust(ctx: AdjustContext, cx: number, cy: number, out: { x: number; y: number }, groupDest: { x: number; y: number } | null): boolean {
  const g = ctx.env.grid;
  const layer = ctx.layer ?? 0;
  const idx = layer === 0 ? (g.contains(cx, cy) ? g.index(cx, cy) : -1) : g.cellOn(layer, cx, cy);
  if (idx < 0) return false;
  if (g.type[idx] === PATH_CELL_CLIFF) return false;
  if (ctx.isHuman && !g.inLogical(cx, cy)) return false;
  if (!checkDestination(ctx.env, ctx.self, cx, cy, ctx.fp.radius, ctx.fp.center, 0, layer)) return false;
  const adjX = g.worldX(cx, ctx.fp.center);
  const adjY = g.worldY(cy, ctx.fp.center);
  const fromCell = cellAtOn(g, ctx.fromLayer ?? 0, ctx.fromX, ctx.fromY);
  const destCell = cellAtOn(g, layer, out.x, out.y);
  const adjCell = idx;
  const pathExists = quickPathExists(ctx.env, ctx.surfaces, fromCell, destCell);
  let adjustedExists = quickPathExists(ctx.env, ctx.surfaces, fromCell, adjCell);
  if (!pathExists && quickPathExists(ctx.env, ctx.surfaces, destCell, adjCell)) adjustedExists = true;
  if (!adjustedExists) return false;
  if (groupDest !== null && layer === 0) {
    const tightened = tightenPath(ctx, { x: adjX, y: adjY }, groupDest);
    const cost = pathCost(ctx.env, ctx.surfaces, cellAt(g, groupDest.x, groupDest.y), cellAt(g, tightened.x, tightened.y));
    const dx = Math.abs(Math.trunc(groupDest.x - tightened.x));
    const dy = Math.abs(Math.trunc(groupDest.y - tightened.y));
    if (1.4 * (dx + dy) < cost) return false;
    out.x = tightened.x;
    out.y = tightened.y;
    return true;
  }
  out.x = adjX;
  out.y = adjY;
  return true;
}

/** Walks the square spiral EA uses (right, up, left, down with growing legs); `visit` returns true to stop. */
function spiral(startX: number, startY: number, visit: (cx: number, cy: number) => boolean, cells = MAX_CELLS_TO_TRY): boolean {
  let i = startX;
  let j = startY;
  let limit = cells;
  let delta = 1;
  while (limit > 0) {
    for (let c = delta; c > 0; c--) { i++; limit--; if (visit(i, j)) return true; }
    for (let c = delta; c > 0; c--) { j++; limit--; if (visit(i, j)) return true; }
    delta++;
    for (let c = delta; c > 0; c--) { i--; limit--; if (visit(i, j)) return true; }
    for (let c = delta; c > 0; c--) { j--; limit--; if (visit(i, j)) return true; }
    delta++;
  }
  return false;
}

/**
 * EA `adjustDestination`: the nearest cell (square spiral from the requested one, at most 400 cells) that the
 * mover may claim and can reach. Writes the adjusted world position into `dest` and returns true, or returns
 * false and leaves `dest` alone. With `groupDest`, candidates are also tightened toward the group goal and
 * rejected when the route to them is much longer than the straight distance.
 */
export function adjustDestination(ctx: AdjustContext, dest: { x: number; y: number }, groupDest: { x: number; y: number } | null): boolean {
  const g = ctx.env.grid;
  const probe = { x: dest.x, y: dest.y };
  if (!ctx.fp.center) {
    probe.x += CELL_SIZE / 2;
    probe.y += CELL_SIZE / 2;
  }
  const cx0 = g.cellX(probe.x);
  const cy0 = g.cellY(probe.y);
  const result = { x: dest.x, y: dest.y };
  const tryCell = (cx: number, cy: number): boolean => checkForAdjust(ctx, cx, cy, result, groupDest);
  if (tryCell(cx0, cy0) || spiral(cx0, cy0, tryCell, cellsFor(ctx, cx0, cy0))) {
    dest.x = result.x;
    dest.y = result.y;
    return true;
  }
  if (groupDest !== null) return adjustDestination(ctx, dest, null);
  return false;
}

/** EA `snapClosestGoalPosition`: nudges a destination to a cell nobody else claimed, without pathing checks. */
export function snapClosestGoalPosition(ctx: AdjustContext, dest: { x: number; y: number }): void {
  const g = ctx.env.grid;
  const probe = { x: dest.x, y: dest.y };
  if (!ctx.fp.center) {
    probe.x += CELL_SIZE / 2;
    probe.y += CELL_SIZE / 2;
  }
  const cx = g.cellX(probe.x);
  const cy = g.cellY(probe.y);
  dest.x = g.worldX(cx, ctx.fp.center);
  dest.y = g.worldY(cy, ctx.fp.center);
  if (checkDestination(ctx.env, ctx.self, cx, cy, ctx.fp.radius, ctx.fp.center)) return;
  for (let i = cx - 1; i < cx + 2; i++) {
    for (let j = cy - 1; j < cy + 2; j++) {
      if (checkDestination(ctx.env, ctx.self, i, j, ctx.fp.radius, ctx.fp.center)) {
        dest.x = g.worldX(i, ctx.fp.center);
        dest.y = g.worldY(j, ctx.fp.center);
        return;
      }
    }
  }
  if (ctx.fp.radius === 0) {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = cx - 1; i < cx + 2; i++) {
        for (let j = cy - 1; j < cy + 2; j++) {
          if (!g.contains(i, j)) continue;
          const c = g.index(i, j);
          const free = pass === 0 ? g.goalUnit[c] === 0 || g.goalUnit[c] === ctx.self.id : g.flags(c) !== 3;
          if (free) {
            dest.x = g.worldX(i, ctx.fp.center);
            dest.y = g.worldY(j, ctx.fp.center);
            return;
          }
        }
      }
    }
  }
}

/**
 * EA `adjustToPossibleDestination`: the nearest cell by the same spiral that is in the mover's zone and free,
 * for a goal that cannot be reached (a destination inside rock or a building).
 */
export function adjustToPossibleDestination(ctx: AdjustContext, dest: { x: number; y: number }): boolean {
  const g = ctx.env.grid;
  const probe = { x: dest.x, y: dest.y };
  if (!ctx.fp.center) {
    probe.x += CELL_SIZE / 2;
    probe.y += CELL_SIZE / 2;
  }
  if (g.overflows(probe.x, probe.y)) return false;
  const cx0 = g.cellX(probe.x);
  const cy0 = g.cellY(probe.y);
  const fromCell = cellAt(g, ctx.fromX, ctx.fromY);
  const startInObstacle = g.type[fromCell] === PATH_CELL_OBSTACLE;
  const z1 = ctx.env.zones.effectiveZone(ctx.surfaces, fromCell, startInObstacle);
  const goalIdx = g.index(cx0, cy0);
  if (z1 === ctx.env.zones.effectiveZone(ctx.surfaces, goalIdx, startInObstacle) && checkDestination(ctx.env, ctx.self, cx0, cy0, ctx.fp.radius, ctx.fp.center)) return true;
  const found = spiral(cx0, cy0, (cx, cy) => {
    if (!g.contains(cx, cy)) return false;
    const idx = g.index(cx, cy);
    if (g.type[idx] === PATH_CELL_IMPASSABLE) return false;
    if (ctx.env.zones.effectiveZone(ctx.surfaces, idx, startInObstacle) !== z1) return false;
    if (!checkDestination(ctx.env, ctx.self, cx, cy, ctx.fp.radius, ctx.fp.center)) return false;
    dest.x = g.worldX(cx, ctx.fp.center);
    dest.y = g.worldY(cy, ctx.fp.center);
    return true;
  }, cellsFor(ctx, cx0, cy0));
  return found;
}

/**
 * EA `tightenPath`: walks the 4-connected line from `from` toward `to` and returns the last cell on it that is a
 * valid destination, so a spread-out destination moves as close to the group goal as possible.
 */
export function tightenPath(ctx: AdjustContext, from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number } {
  const g = ctx.env.grid;
  let best = { x: from.x, y: from.y };
  iterateCellsAlongLine(g, g.cellX(from.x), g.cellY(from.y), g.cellX(to.x), g.cellY(to.y), (prev, _cell, x, y) => {
    if (prev < 0) return 0;
    const probe = { x: from.x, y: from.y };
    if (checkForAdjust(ctx, x, y, probe, null)) best = probe;
    return 0;
  });
  return best;
}

// ---------------------------------------------------------------------------------------------------------
// Path cost (EA `checkPathCost`): a bounded A* that does relax costs, used to reject far-away adjusted goals.

const MAX_COST = 0x7fff0000;
const PATH_COST_CELL_LIMIT = 500;

/** Cost, in world-distance units, of the cheapest path between two cells; `MAX_COST` when none within the cell limit. */
export function pathCost(env: SearchEnv, surfaces: number, startCell: number, goalCell: number): number {
  const g = env.grid;
  const n = g.cols * g.rows;
  const cost = new Int32Array(n).fill(-1);
  const parent = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  // persist: transient - the open list of one local search
  const open: { cell: number; total: number; seq: number }[] = [];
  let seq = 0;
  const pushOpen = (cell: number, total: number): void => {
    open.push({ cell, total, seq: seq++ });
  };
  const popOpen = (): { cell: number; total: number } | null => {
    if (open.length === 0) return null;
    let bi = 0;
    for (let i = 1; i < open.length; i++) {
      const a = open[i] as { total: number; seq: number };
      const b = open[bi] as { total: number; seq: number };
      if (a.total < b.total || (a.total === b.total && a.seq < b.seq)) bi = i;
    }
    return open.splice(bi, 1)[0] as { cell: number; total: number };
  };
  if (!validMovement(env, surfaces, startCell, 0)) return MAX_COST;
  cost[startCell] = 0;
  pushOpen(startCell, costToGoal(g, startCell, goalCell));
  let count = 0;
  const DX = [1, 0, -1, 0, 1, -1, -1, 1];
  const DY = [0, 1, 0, -1, 1, 1, -1, -1];
  const ADJ = [0, 1, 2, 3, 0];
  for (;;) {
    const cur = popOpen();
    if (cur === null) return MAX_COST;
    if (cur.total > (cost[cur.cell] as number) + costToGoal(g, cur.cell, goalCell)) continue; // superseded entry
    closed[cur.cell] = 1;
    if (cur.cell === goalCell) return cost[cur.cell] as number;
    if (count > PATH_COST_CELL_LIMIT) continue;
    const px = g.cxOf(cur.cell);
    const py = g.cyOf(cur.cell);
    const ok = [false, false, false, false, false, false, false, false];
    for (let i = 0; i < 8; i++) {
      const nx = px + (DX[i] as number);
      const ny = py + (DY[i] as number);
      if (!g.contains(nx, ny)) continue;
      if (i >= 4 && !ok[ADJ[i - 4] as number] && !ok[ADJ[i - 3] as number]) continue;
      const nc = g.index(nx, ny);
      if (!validMovement(env, surfaces, nc, 0)) continue;
      ok[i] = true;
      count++;
      let c = (cost[cur.cell] as number) + (DX[i] === 0 || DY[i] === 0 ? COST_ORTHOGONAL : COST_DIAGONAL);
      if (g.pinched[nc] === 1) c += COST_DIAGONAL;
      const pp = parent[cur.cell] as number;
      if (pp >= 0) {
        const dirX = g.cxOf(pp) - px;
        const dirY = g.cyOf(pp) - py;
        const pdx = px - nx;
        const pdy = py - ny;
        if (dirX !== pdx || dirY !== pdy) {
          const dot = dirX * pdx + dirY * pdy;
          c += dot > 0 ? 4 : dot === 0 ? 8 : 16;
        }
      }
      if (cost[nc] !== -1 && (cost[nc] as number) <= c) continue;
      cost[nc] = c;
      parent[nc] = cur.cell;
      closed[nc] = 0;
      pushOpen(nc, c + costToGoal(g, nc, goalCell));
    }
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(UnitCells);
