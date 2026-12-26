// A* over the pathfinding grid (plan 7.3; EA `Pathfinder::internalFindPath`, `examineNeighboringCells`,
// `examineCellsCallback`, `PathfindCell::costSoFar`, `costToGoal`, `putOnSortedOpenList`).
//
// Behaviour kept from EA, including its oddities (each is covered by a vector in tests/path):
//  - costs: orthogonal step 10, diagonal 14; turn penalty 4 / 8 / 16 for 45 / 90 / 135 degrees; a pinched cell
//    costs +14 (in costSoFar) and +10 more (in the neighbour scan); a non-pinched cliff cell +98 when the height
//    step is under 10; a stationary ally in the footprint +42; an obstacle cell +1000.
//  - heuristic: 10 * max(dx, dy) + (10 * min(dx, dy)) / 2 with integer division.
//  - the open list pops the lowest total cost; equal totals pop in insertion order (FIFO).
//  - a neighbour already on the open or closed list is skipped outright (cells are labelled once, never
//    relaxed; EA's later "better cost" branch is unreachable).
//  - a diagonal neighbour is only examined if one of its two adjacent orthogonal neighbours was examined and
//    valid in this same expansion (an orthogonal skipped because it was already listed does not count).
//  - before the neighbour scan, the straight 4-connected line from the expanded cell to the goal is opened at
//    5 per cell until the first blocked, pinched, cliff or unit-held cell (EA `examineCellsCallback`).
//  - the hierarchical zone pre-pass (+1000 for cells outside the zone corridor) is not ported (decision D14).

import type { Relationship } from '../contracts';
import { PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE } from '../contracts';
import type { PathGrid } from './grid';
import { CELL_SIZE, COST_DIAGONAL, COST_ORTHOGONAL, UNITS_GOAL, UNITS_GOAL_OTHER_MOVING, UNITS_NONE, UNITS_PRESENT_FIXED, UNITS_PRESENT_MOVING, cellSurfaces } from './grid';
import type { Zones } from './zones';
import { persistClasses, persistTransient } from '../persist/registry';

export const NO_ATTACK = 0;
/** Cell budget one search may touch before it gives up (EA's pool of 30,000 cell infos). */
export const SEARCH_CELL_CAP = 30000;
/** Attack searches stop expanding after this many cells (EA `ATTACK_CELL_LIMIT`). */
export const ATTACK_CELL_LIMIT = 2500;

export interface UnitInfo {
  id: number;
  owner: number;
  infantry: boolean;
  vehicle: boolean;
  hasAi: boolean;
  // Milestone 6 (WP-C): the crush data `canCrushOrSquish` reads. Absent = 0 / false (hand-built units in tests).
  crusherLevel?: number;
  crushableLevel?: number;
  /** The object has a `squish` module (EA `SquishCollide`). */
  squishable?: boolean;
  /** 2050 Final Notice: the object walks through units (it neither blocks nor is blocked by one). Absent / false everywhere else. */
  passThrough?: boolean;
}

/** EA `Object::canCrushOrSquish(other, TEST_CRUSH_OR_SQUISH)` for an enemy standing still: a crusher drives through what it can squish or out-level. */
export function canCrushOrSquish(self: UnitInfo, other: UnitInfo): boolean {
  const level = self.crusherLevel ?? 0;
  if (level <= 0) return false;
  return other.squishable === true || level > (other.crushableLevel ?? 0);
}

export interface SearchEnv {
  grid: PathGrid;
  zones: Zones;
  unit(id: number): UnitInfo | undefined;
  relationship(a: number, b: number): Relationship;
  /** Ground height at a world point (the cliff-cost rule compares two cell heights). */
  groundHeight(x: number, y: number): number;
  /** Whether an attack search may finish at `cell` (path/queue.ts); required for a search with `accept`. */
  accepts?(attack: AttackAccept, cell: number): boolean;
}

/**
 * What an attack search finishes on (EA `AIStateMachine` attack pathing): the first popped cell, other than the start, within `range` of the target with room for the mover, at
 * least half a cell from where the mover stands. Data, so a search in progress is part of a checkpoint (save/load stage 2); `SearchEnv.accepts` decides.
 */
export interface AttackAccept { start: number; targetX: number; targetY: number; range: number; mover: number; radius: number; center: boolean; self: UnitInfo }

export interface SearchParams {
  /** Surface mask of the locomotor set. */
  surfaces: number;
  start: number;
  goal: number;
  /** Footprint of the mover (EA `getRadiusAndCenter`). */
  radius: number;
  center: boolean;
  /** Humans may not leave the logical (playable) extent. */
  isHuman: boolean;
  self: UnitInfo | null;
  /** `NO_ATTACK` (0) for a move search; otherwise the weapon range plus 3 cells, used by the heuristic. */
  attackDistance: number;
  /** Obstacle id the mover may enter (EA `m_ignoreObstacleID`). */
  ignoreObstacle: number;
  /** Cells that cost 1000 extra (a detour around whatever blocked the unit). */
  avoid: ReadonlySet<number> | null;
  /** Start inside an obstacle: invalid cells are allowed (at a price) until a valid, non-pinched cell is reached. */
  tunneling: boolean;
  /** Attack searches finish at the first popped cell `SearchEnv.accepts` accepts instead of at `goal`. */
  accept: AttackAccept | null;
  cellCap: number;
}

export type SearchStatus = 'running' | 'found' | 'failed' | 'exhausted';

const DX = [1, 0, -1, 0, 1, -1, -1, 1];
const DY = [0, 1, 0, -1, 1, 1, -1, -1];
const ADJACENT = [0, 1, 2, 3, 0];
const FIRST_DIAGONAL = 4;

export interface MoveCheck {
  ok: boolean;
  allyFixedCount: number;
  allyMoving: boolean;
  allyGoal: boolean;
  enemyFixed: boolean;
}

/** Whether a mover with `surfaces` may enter the cell (EA `validMovementPosition`). */
export function validMovement(env: SearchEnv, surfaces: number, cell: number, ignoreObstacle: number): boolean {
  const g = env.grid;
  if (ignoreObstacle !== 0 && g.type[cell] === PATH_CELL_OBSTACLE && g.obstacle[cell] === ignoreObstacle) return true;
  return (cellSurfaces(g.type[cell] as number) & surfaces) !== 0;
}

/** Result bits of `scanMovement`. */
export const MV_OK = 1;
export const MV_ALLY_MOVING = 2;
export const MV_ALLY_GOAL = 4;
export const MV_ENEMY_FIXED = 8;
export const MV_ALLY_FIXED = 16;

/** The `allyFixedCount` of the last `scanMovement` that ran to the end (the count behind `MV_ALLY_FIXED`). */
// persist: transient - scratch of one movement scan
let scannedAllyFixed = 0;
/** At most five distinct fixed allies are remembered per scan (EA keeps a five-slot list). */
// persist: transient - scratch of one movement scan
const scanAllies = new Int32Array(5);

/**
 * EA `checkForMovement` without an allocation: what the unit footprint around (cx, cy) bumps into, as `MV_*` bits. A scan that fails
 * (outside the grid, or a fixed ally with no AI in the way) returns `0` plus whatever `MV_ALLY_MOVING` / `MV_ALLY_GOAL` it had seen,
 * without `MV_OK`, exactly as the object form did.
 */
export function scanMovement(env: SearchEnv, self: UnitInfo | null, cx: number, cy: number, radius: number, center: boolean, considerTransient = false, ignoreUnit = 0, layer = 0): number {
  scannedAllyFixed = 0;
  if (self === null) return MV_OK;
  const g = env.grid;
  const above = radius + (center ? 1 : 0);
  let bits = MV_OK;
  let seen = 0;
  for (let i = cx - radius; i < cx + above; i++) {
    for (let j = cy - radius; j < cy + above; j++) {
      // EA `checkForMovement` reads `getCell(info.layer, i, j)`; no cell (off the grid, off a bridge's window, an impassable bridge piece) fails the scan
      const c = layer === 0 ? (g.contains(i, j) ? g.index(i, j) : -1) : g.cellOn(layer, i, j);
      if (c < 0) return bits & ~MV_OK;
      const flags = g.flags(c);
      const posUnit = g.posUnit[c] as number;
      if (flags === UNITS_GOAL || flags === UNITS_GOAL_OTHER_MOVING) bits |= MV_ALLY_GOAL;
      if (flags === UNITS_NONE) continue;
      if (posUnit === self.id) continue;
      if (posUnit === ignoreUnit) continue;
      let check = false;
      let unit: UnitInfo | undefined;
      if (flags === UNITS_PRESENT_MOVING || flags === UNITS_GOAL_OTHER_MOVING) {
        unit = env.unit(posUnit);
        if (unit !== undefined && env.relationship(self.owner, unit.owner) === 'allies') bits |= MV_ALLY_MOVING;
        if (considerTransient) check = true;
      }
      if (flags === UNITS_PRESENT_FIXED) {
        check = true;
        unit = env.unit(posUnit);
      }
      if (check && unit !== undefined) {
        if (self.infantry && unit.infantry) continue; // infantry run through infantry
        if (self.passThrough === true || unit.passThrough === true) continue; // 2050 Final Notice: a noticed object and the units around it do not meet
        if (env.relationship(self.owner, unit.owner) === 'allies') {
          if (!unit.hasAi) return bits & ~MV_OK;
          let known = false;
          for (let k = 0; k < seen; k++) if (scanAllies[k] === unit.id) known = true;
          if (!known) {
            scannedAllyFixed++;
            bits |= MV_ALLY_FIXED;
            if (seen < 5) scanAllies[seen++] = unit.id;
          }
        } else if (!canCrushOrSquish(self, unit)) {
          bits |= MV_ENEMY_FIXED; // an enemy the mover cannot crush blocks it
        }
      }
    }
  }
  return bits;
}

/** EA `checkForMovement`: what the unit footprint around (cx, cy) bumps into. */
export function checkForMovement(env: SearchEnv, self: UnitInfo | null, cx: number, cy: number, radius: number, center: boolean, considerTransient = false, ignoreUnit = 0, layer = 0): MoveCheck {
  const bits = scanMovement(env, self, cx, cy, radius, center, considerTransient, ignoreUnit, layer);
  return {
    ok: (bits & MV_OK) !== 0,
    allyFixedCount: scannedAllyFixed,
    allyMoving: (bits & MV_ALLY_MOVING) !== 0,
    allyGoal: (bits & MV_ALLY_GOAL) !== 0,
    enemyFixed: (bits & MV_ENEMY_FIXED) !== 0,
  };
}

/** EA `checkDestination`: may `self` claim the footprint around (cx, cy) as its destination? */
export function checkDestination(env: SearchEnv, self: UnitInfo | null, cx: number, cy: number, radius: number, center: boolean, ignoreUnit = 0, layer = 0): boolean {
  const g = env.grid;
  const above = radius + (center ? 1 : 0);
  const objId = self === null ? 0 : self.id;
  for (let i = cx - radius; i < cx + above; i++) {
    for (let j = cy - radius; j < cy + above; j++) {
      const c = layer === 0 ? (g.contains(i, j) ? g.index(i, j) : -1) : g.cellOn(layer, i, j);
      if (c < 0) return false;
      const t = g.type[c] as number;
      if (t === PATH_CELL_OBSTACLE) {
        if (ignoreUnit !== 0 && g.obstacle[c] === ignoreUnit) continue;
        return false;
      }
      if (t === PATH_CELL_IMPASSABLE) return false;
      const flags = g.flags(c);
      if (flags === UNITS_NONE) continue;
      const goalUnit = g.goalUnit[c] as number;
      if (goalUnit === objId) continue;
      if (ignoreUnit === goalUnit) continue;
      if (goalUnit !== 0) {
        if (self === null) return false;
        const unit = env.unit(goalUnit);
        if (unit !== undefined) {
          if (env.relationship(self.owner, unit.owner) === 'allies') return false;
          if (flags === UNITS_PRESENT_FIXED && !canCrushOrSquish(self, unit)) return false; // a crusher may end up on an enemy it can crush
        }
      }
    }
  }
  return true;
}

/** EA `PathfindCell::costToGoal`. */
export function costToGoal(grid: PathGrid, from: number, goal: number): number {
  let dx = grid.cxOf(from) - grid.cxOf(goal);
  let dy = grid.cyOf(from) - grid.cyOf(goal);
  if (dx < 0) dx = -dx;
  if (dy < 0) dy = -dy;
  return dx > dy ? COST_ORTHOGONAL * dx + Math.trunc((COST_ORTHOGONAL * dy) / 2) : COST_ORTHOGONAL * dy + Math.trunc((COST_ORTHOGONAL * dx) / 2);
}

/**
 * Bresenham walk over grid cells from (sx, sy) to (ex, ey) as EA `iterateCellsAlongLine`: every step changes one
 * axis (the line is 4-connected). `visit(from, to, x, y)` is called for each cell with the previous cell
 * (-1 for the first); a non-zero return stops the walk and is returned. Leaving the grid returns 0.
 */
export function iterateCellsAlongLine(grid: PathGrid, sx: number, sy: number, ex: number, ey: number, visit: (from: number, to: number, x: number, y: number) => number, layer = 0): number {
  const deltaX = Math.abs(ex - sx);
  const deltaY = Math.abs(ey - sy);
  let x = sx;
  let y = sy;
  let xinc1 = ex >= sx ? 1 : -1;
  let xinc2 = xinc1;
  let yinc1 = ey >= sy ? 1 : -1;
  let yinc2 = yinc1;
  let den: number;
  let num: number;
  let numadd: number;
  let numpixels: number;
  if (deltaX >= deltaY) {
    xinc1 = 0;
    yinc2 = 0;
    den = deltaX;
    num = Math.trunc(deltaX / 2);
    numadd = deltaY;
    numpixels = deltaX;
  } else {
    xinc2 = 0;
    yinc1 = 0;
    den = deltaY;
    num = Math.trunc(deltaY / 2);
    numadd = deltaX;
    numpixels = deltaY;
  }
  let from = -1;
  for (let pixel = 0; pixel <= numpixels; pixel++) {
    let to = layer === 0 ? (grid.contains(x, y) ? grid.index(x, y) : -1) : grid.cellOn(layer, x, y);
    if (to < 0) return 0;
    let ret = visit(from, to, x, y);
    if (ret !== 0) return ret;
    num += numadd;
    if (num >= den) {
      num -= den;
      x += xinc1;
      y += yinc1;
      from = to;
      to = layer === 0 ? (grid.contains(x, y) ? grid.index(x, y) : -1) : grid.cellOn(layer, x, y);
      if (to < 0) return 0;
      ret = visit(from, to, x, y);
      if (ret !== 0) return ret;
    }
    x += xinc2;
    y += yinc2;
    from = to;
  }
  return 0;
}

const ST_NONE = 0;
const ST_OPEN = 1;
const ST_CLOSED = 2;

/** One search at a time; scratch arrays are reused through a generation stamp. */
export class AStar {
  private readonly env: SearchEnv;
  private stamp: Uint32Array;
  private state: Uint8Array;
  private parent: Int32Array;
  private cost: Int32Array;
  private total: Int32Array;
  private seqOf: Uint32Array;
  private allyBlocked: Uint8Array;
  private gen = 0;
  /**
   * The cells the current search touched (each once, in touch order). `begin()` zeroes the per-cell arrays at these cells before it starts the next search, so between
   * searches the arrays are nonzero only where the current search wrote: a checkpoint holds just the live cells, not every cell any earlier search left behind.
   */
  private touchedCells = new Int32Array(256);
  private touchedLen = 0;
  /**
   * What `scanMovement` said about a cell during the current `run` slice. The unit grid cannot change while a slice runs (nothing in a search moves a
   * unit), the footprint, the mover and its owner are fixed for the whole search, so a cell scanned once in a slice has the same answer every
   * later time. The straight-line walk from every expanded cell to the goal scans mostly the same cells again and again; this makes it one scan each.
   * Keyed by a slice counter, never carried from one tick to the next (units move between ticks).
   */
  private scanStamp: Uint32Array;
  private scanBits: Uint8Array;
  private slice = 0;
  /** `lineBlockedAt` per cell, valid for the slice it was stamped in. */
  private lineStamp: Uint32Array;
  private lineBlocked: Uint8Array;

  // open list: binary heap on (total, seq); stale entries are skipped when popped
  private hCell = new Int32Array(1024);
  private hTotal = new Int32Array(1024);
  private hSeq = new Uint32Array(1024);
  private hSize = 0;
  private seq = 0;

  private p: SearchParams | null = null;
  private startX = 0;
  private startY = 0;
  private tunneling = false;
  private touchedCount = 0;
  private closedCount = 0;
  private best = -1;
  private bestH = Infinity;
  private foundCell = -1;
  private statusValue: SearchStatus = 'failed';

  constructor(env: SearchEnv) {
    this.env = env;
    const n = env.grid.total;
    this.stamp = new Uint32Array(n);
    this.state = new Uint8Array(n);
    this.parent = new Int32Array(n);
    this.cost = new Int32Array(n);
    this.total = new Int32Array(n);
    this.seqOf = new Uint32Array(n);
    this.allyBlocked = new Uint8Array(n);
    this.scanStamp = new Uint32Array(n);
    this.scanBits = new Uint8Array(n);
    this.lineStamp = new Uint32Array(n);
    this.lineBlocked = new Uint8Array(n);
  }

  get status(): SearchStatus {
    return this.statusValue;
  }

  /** Cells that have been put on a list so far (the unit of the per-tick budget). */
  get cellsTouched(): number {
    return this.touchedCount;
  }

  get cellsClosed(): number {
    return this.closedCount;
  }

  /** The cell the finished search ended at: the goal, an accepted cell, or the best cell of an exhausted search. */
  get endCell(): number {
    return this.statusValue === 'found' ? this.foundCell : this.best;
  }

  /** Whether this search flagged the cell as held by a stationary ally. */
  cellBlocked(cell: number): boolean {
    return this.stamp[cell] === this.gen && this.allyBlocked[cell] === 1;
  }

  /** Whether any cell on the chain from `cell` back to the start was flagged as held by a stationary ally. */
  pathBlockedByAlly(cell: number): boolean {
    for (let c = cell; c >= 0; c = this.parent[c] as number) {
      if (this.allyBlocked[c] === 1) return true;
    }
    return false;
  }

  /** A bridge layer added cells to the grid: the scratch arrays grow to match (stamps of the old cells stay valid). */
  private ensureCapacity(): void {
    const n = this.env.grid.total;
    if (this.stamp.length >= n) return;
    this.resetScanCaches(n);
    const grow = <T extends Uint8Array | Uint32Array | Int32Array>(a: T): T => {
      const out = new (a.constructor as new (len: number) => T)(n);
      out.set(a);
      return out;
    };
    this.stamp = grow(this.stamp);
    this.state = grow(this.state);
    this.parent = grow(this.parent);
    this.cost = grow(this.cost);
    this.total = grow(this.total);
    this.seqOf = grow(this.seqOf);
    this.allyBlocked = grow(this.allyBlocked);
  }

  /**
   * The per-slice scan caches are dead between ticks (keyed by the slice counter, never carried over), so a checkpoint leaves them out (`persistTransient` below) and a load
   * calls this to empty them. They are sized from the saved `stamp`, which a bridge layer may have grown past the grid the load rebuilt.
   */
  resetScanCaches(n: number = this.stamp.length): void {
    this.scanStamp = new Uint32Array(n);
    this.scanBits = new Uint8Array(n);
    this.lineStamp = new Uint32Array(n);
    this.lineBlocked = new Uint8Array(n);
  }

  begin(params: SearchParams): void {
    this.ensureCapacity();
    this.p = params;
    this.clearTouched();
    this.gen++;
    if (this.gen === 0xffffffff) {
      this.stamp.fill(0);
      this.gen = 1;
    }
    this.hSize = 0;
    this.seq = 0;
    this.touchedCount = 0;
    this.closedCount = 0;
    this.best = -1;
    this.bestH = Infinity;
    this.foundCell = -1;
    this.tunneling = params.tunneling;
    const g = this.env.grid;
    this.startX = g.cxOf(params.start);
    this.startY = g.cyOf(params.start);
    const s = params.start;
    this.touch(s);
    this.parent[s] = -1;
    this.cost[s] = 0;
    this.total[s] = params.attackDistance === NO_ATTACK && params.goal >= 0 ? costToGoal(g, s, params.goal) : 0;
    this.push(s);
    this.statusValue = 'running';
  }

  /** Zeroes every per-cell array at the cells the previous search touched. */
  private clearTouched(): void {
    const cells = this.touchedCells;
    for (let i = 0; i < this.touchedLen; i++) {
      const c = cells[i] as number;
      this.stamp[c] = 0;
      this.state[c] = 0;
      this.parent[c] = 0;
      this.cost[c] = 0;
      this.total[c] = 0;
      this.seqOf[c] = 0;
      this.allyBlocked[c] = 0;
      cells[i] = 0;
    }
    this.touchedLen = 0;
  }

  private touch(c: number): void {
    if (this.stamp[c] !== this.gen) {
      if (this.touchedLen === this.touchedCells.length) {
        const bigger = new Int32Array(this.touchedLen * 2);
        bigger.set(this.touchedCells);
        this.touchedCells = bigger;
      }
      this.touchedCells[this.touchedLen++] = c;
    }
    this.stamp[c] = this.gen;
    this.state[c] = ST_NONE;
    this.allyBlocked[c] = 0;
    this.touchedCount++;
  }

  private listed(c: number): boolean {
    return this.stamp[c] === this.gen && this.state[c] !== ST_NONE;
  }

  private less(i: number, j: number): boolean {
    const ti = this.hTotal[i] as number;
    const tj = this.hTotal[j] as number;
    if (ti !== tj) return ti < tj;
    return (this.hSeq[i] as number) < (this.hSeq[j] as number);
  }

  private swap(i: number, j: number): void {
    const c = this.hCell[i] as number;
    const t = this.hTotal[i] as number;
    const q = this.hSeq[i] as number;
    this.hCell[i] = this.hCell[j] as number;
    this.hTotal[i] = this.hTotal[j] as number;
    this.hSeq[i] = this.hSeq[j] as number;
    this.hCell[j] = c;
    this.hTotal[j] = t;
    this.hSeq[j] = q;
  }

  private push(c: number): void {
    if (this.hSize === this.hCell.length) {
      const n = this.hSize * 2;
      const hc = new Int32Array(n); hc.set(this.hCell); this.hCell = hc;
      const ht = new Int32Array(n); ht.set(this.hTotal); this.hTotal = ht;
      const hs = new Uint32Array(n); hs.set(this.hSeq); this.hSeq = hs;
    }
    const s = ++this.seq;
    this.seqOf[c] = s;
    this.state[c] = ST_OPEN;
    let i = this.hSize++;
    this.hCell[i] = c;
    this.hTotal[i] = this.total[c] as number;
    this.hSeq[i] = s;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!this.less(i, up)) break;
      this.swap(i, up);
      i = up;
    }
  }

  private pop(): number {
    while (this.hSize > 0) {
      const c = this.hCell[0] as number;
      const s = this.hSeq[0] as number;
      this.hSize--;
      if (this.hSize > 0) {
        this.hCell[0] = this.hCell[this.hSize] as number;
        this.hTotal[0] = this.hTotal[this.hSize] as number;
        this.hSeq[0] = this.hSeq[this.hSize] as number;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < this.hSize && this.less(l, m)) m = l;
          if (r < this.hSize && this.less(r, m)) m = r;
          if (m === i) break;
          this.swap(i, m);
          i = m;
        }
      }
      if (this.stamp[c] === this.gen && this.state[c] === ST_OPEN && this.seqOf[c] === s) return c;
    }
    return -1;
  }

  /**
   * Expands cells until the search finishes or `budget` more cells have been touched. Returns the status:
   * `running` means the budget ran out and `run` can be called again (next tick) to continue.
   */
  run(budget: number): SearchStatus {
    const p = this.p;
    if (p === null || this.statusValue !== 'running') return this.statusValue;
    const g = this.env.grid;
    this.slice++;
    if (this.slice === 0xffffffff) {
      this.scanStamp.fill(0);
      this.lineStamp.fill(0);
      this.slice = 1;
    }
    const startTouched = this.touchedCount;
    const limit = p.accept !== null ? ATTACK_CELL_LIMIT : p.cellCap;
    for (;;) {
      const cell = this.pop();
      if (cell < 0) {
        this.statusValue = p.accept === null && this.best >= 0 && this.touchedCount >= p.cellCap ? 'exhausted' : 'failed';
        return this.statusValue;
      }
      if (p.accept !== null ? (this.env.accepts as NonNullable<SearchEnv['accepts']>)(p.accept, cell) : cell === p.goal) {
        this.foundCell = cell;
        this.state[cell] = ST_CLOSED;
        this.statusValue = 'found';
        return 'found';
      }
      this.state[cell] = ST_CLOSED;
      this.closedCount++;
      if (g.connect[cell] !== -1) this.changeLayers(cell);
      if (p.accept === null) {
        const h = costToGoal(g, cell, p.goal);
        if (h < this.bestH) {
          this.bestH = h;
          this.best = cell;
        }
      }
      // Past the cap EA stops expanding but keeps popping what is already open.
      if (this.touchedCount < limit) this.examine(cell, p);
      if (this.touchedCount - startTouched >= budget && this.hSize > 0) return 'running';
    }
  }

  /**
   * EA `Pathfinder::checkChangeLayers`: a bridge end and the ground cell beside it are the same place on two layers; the other one joins the open list at the
   * same cost and total as this one, with this cell as its parent.
   */
  private changeLayers(parent: number): void {
    const n = this.env.grid.connect[parent] as number;
    if (this.listed(n)) return;
    this.touch(n);
    this.parent[n] = parent;
    this.cost[n] = this.cost[parent] as number;
    this.total[n] = this.total[parent] as number;
    this.push(n);
  }

  /** Walks the parent chain from `cell` back to the start; returns cell indices start first. */
  chain(cell: number): number[] {
    const out: number[] = [];
    for (let c = cell; c >= 0; c = this.parent[c] as number) {
      out.push(c);
      if (this.parent[c] === -1) break;
    }
    return out.reverse();
  }

  costOf(cell: number): number {
    return this.cost[cell] as number;
  }

  totalOf(cell: number): number {
    return this.total[cell] as number;
  }

  parentOf(cell: number): number {
    return this.parent[cell] as number;
  }

  /** EA `PathfindCell::costSoFar`. */
  private costSoFar(cell: number, parent: number): number {
    const g = this.env.grid;
    const cx = g.cxOf(cell);
    const cy = g.cyOf(cell);
    const px = g.cxOf(parent);
    const py = g.cyOf(parent);
    const prevDirX = px - cx;
    const prevDirY = py - cy;
    let cost = (this.cost[parent] as number) + (prevDirX === 0 || prevDirY === 0 ? COST_ORTHOGONAL : COST_DIAGONAL);
    if (g.pinched[cell] === 1) cost += COST_DIAGONAL;
    let turns = 0;
    const prev = this.parent[parent] as number;
    if (prev >= 0) {
      const dirX = g.cxOf(prev) - px;
      const dirY = g.cyOf(prev) - py;
      if (dirX !== prevDirX || dirY !== prevDirY) {
        const dot = dirX * prevDirX + dirY * prevDirY;
        turns = dot > 0 ? 4 : dot === 0 ? 8 : 16;
      }
    }
    return cost + turns;
  }

  private examine(parent: number, p: SearchParams): void {
    const env = this.env;
    const g = env.grid;
    const px = g.cxOf(parent);
    const py = g.cyOf(parent);

    if (p.attackDistance === NO_ATTACK && !this.tunneling && p.goal >= 0) this.openStraightLine(parent, p);

    const flags = [false, false, false, false, false, false, false, false];
    const layer = g.layerOf[parent] as number;
    for (let i = 0; i < 8; i++) {
      flags[i] = false;
      const nx = px + (DX[i] as number);
      const ny = py + (DY[i] as number);
      // EA `getCell(parentCell->getLayer(), x, y)`: a cell on a bridge layer looks at that layer's cells only
      const n = layer === 0 ? (g.contains(nx, ny) ? g.index(nx, ny) : -1) : g.cellOn(layer, nx, ny);
      if (n < 0) continue;
      if (p.isHuman && !g.inLogical(nx, ny)) continue;
      if (this.listed(n)) continue;
      if (i >= FIRST_DIAGONAL) {
        if (!flags[ADJACENT[i - 4] as number] && !flags[ADJACENT[i - 3] as number]) continue;
      }
      let movementValid = true;
      if (!validMovement(env, p.surfaces, n, p.ignoreObstacle)) {
        movementValid = false;
        if (!this.tunneling) continue;
      }
      flags[i] = true;
      const mv = this.movementAt(p, nx, ny, layer);
      if ((mv & MV_OK) === 0 || (mv & MV_ENEMY_FIXED) !== 0) {
        if (!this.tunneling) continue;
        movementValid = false;
      }
      if (movementValid && g.pinched[n] !== 1) this.tunneling = false;
      this.touch(n);
      let newCost = this.costSoFar(n, parent);
      const dxs = Math.abs(nx - this.startX);
      const dys = Math.abs(ny - this.startY);
      if ((mv & MV_ALLY_MOVING) !== 0 && dxs < 10 && dys < 10) newCost += 3 * COST_DIAGONAL;
      if (g.type[n] === PATH_CELL_CLIFF && g.pinched[n] !== 1) {
        const fromZ = env.groundHeight(g.originX + px * CELL_SIZE, g.originY + py * CELL_SIZE);
        const toZ = env.groundHeight(g.originX + nx * CELL_SIZE, g.originY + ny * CELL_SIZE);
        if (Math.abs(fromZ - toZ) < CELL_SIZE) newCost += 7 * COST_DIAGONAL;
      } else if (g.pinched[n] === 1) {
        newCost += COST_ORTHOGONAL;
      }
      this.allyBlocked[n] = 0;
      if ((mv & MV_ALLY_FIXED) !== 0) {
        this.allyBlocked[n] = 1;
        newCost += 3 * COST_DIAGONAL;
      }
      let remaining = 0;
      if (p.goal >= 0) {
        if (p.attackDistance === NO_ATTACK) {
          remaining = costToGoal(g, n, p.goal);
        } else {
          const gx = nx - g.cxOf(p.goal);
          const gy = ny - g.cyOf(p.goal);
          remaining = Math.trunc(COST_ORTHOGONAL * Math.sqrt(gx * gx + gy * gy));
          remaining -= Math.trunc(p.attackDistance / 2);
          if (remaining < 0) remaining = 0;
          if ((mv & MV_ALLY_GOAL) !== 0) newCost += p.self !== null && p.self.vehicle ? 3 * COST_ORTHOGONAL : COST_ORTHOGONAL;
        }
      }
      if (g.type[n] === PATH_CELL_OBSTACLE) newCost += 100 * COST_ORTHOGONAL;
      if (p.avoid !== null && p.avoid.has(n)) newCost += 100 * COST_ORTHOGONAL;
      if (this.tunneling && !validMovement(env, p.surfaces, n, p.ignoreObstacle)) newCost += 10 * COST_ORTHOGONAL;
      this.cost[n] = newCost;
      this.parent[n] = parent;
      if (this.tunneling) remaining = 0;
      this.total[n] = newCost + remaining;
      this.push(n);
    }
  }

  /** `scanMovement` for the search's footprint at (x, y), once per cell per slice (see `scanStamp`). The caller reads `MV_*` bits; `allyFixedCount > 0` is `MV_ALLY_FIXED`. */
  private movementAt(p: SearchParams, x: number, y: number, layer: number): number {
    const g = this.env.grid;
    const c = layer === 0 ? (g.contains(x, y) ? g.index(x, y) : -1) : g.cellOn(layer, x, y);
    if (c < 0) return scanMovement(this.env, p.self, x, y, p.radius, p.center, false, 0, layer);
    if (this.scanStamp[c] === this.slice) return this.scanBits[c] as number;
    const bits = scanMovement(this.env, p.self, x, y, p.radius, p.center, false, 0, layer);
    this.scanStamp[c] = this.slice;
    this.scanBits[c] = bits;
    return bits;
  }

  /**
   * Whether the straight-line walk must stop at `to` whatever the costs are: unreachable for the mover, pinched, outside the human limits, held by an
   * enemy or a stationary ally, or a cliff. None of it depends on the cell the walk came from or on any cost, so it is worked out once per cell per slice.
   */
  private lineBlockedAt(p: SearchParams, to: number, x: number, y: number): boolean {
    if (this.lineStamp[to] === this.slice) return this.lineBlocked[to] === 1;
    const env = this.env;
    const g = env.grid;
    let blocked = false;
    if (!validMovement(env, p.surfaces, to, p.ignoreObstacle)) blocked = true;
    else if (g.pinched[to] === 1) blocked = true;
    else if (p.isHuman && !g.inLogical(x, y)) blocked = true;
    else {
      const mv = this.movementAt(p, x, y, this.env.grid.layerOf[to] as number);
      if ((mv & MV_OK) === 0 || (mv & MV_ENEMY_FIXED) !== 0) blocked = true;
      else if (g.type[to] === PATH_CELL_CLIFF) blocked = true;
      else if ((mv & MV_ALLY_FIXED) !== 0) blocked = true;
    }
    this.lineStamp[to] = this.slice;
    this.lineBlocked[to] = blocked ? 1 : 0;
    return blocked;
  }

  /** One cell of the straight-line walk (EA `examineCellsCallback`); `true` stops the walk. `from` is the cell before it on the line. */
  private lineCell(p: SearchParams, from: number, to: number, x: number, y: number, gx: number, gy: number): boolean {
    if (this.lineBlockedAt(p, to, x, y)) return true;
    const onList = this.stamp[to] === this.gen && this.state[to] !== ST_NONE;
    const newCost = (this.cost[from] as number) + Math.trunc(0.5 * COST_ORTHOGONAL);
    if (onList) {
      if ((this.cost[to] as number) <= newCost) return false;
    } else {
      this.touch(to);
    }
    let dx = x - gx;
    let dy = y - gy;
    if (dx < 0) dx = -dx;
    if (dy < 0) dy = -dy;
    const remaining = dx > dy ? COST_ORTHOGONAL * dx + Math.trunc((COST_ORTHOGONAL * dy) / 2) : COST_ORTHOGONAL * dy + Math.trunc((COST_ORTHOGONAL * dx) / 2);
    this.allyBlocked[to] = 0;
    this.cost[to] = newCost;
    this.parent[to] = from;
    this.total[to] = newCost + remaining;
    // a cell that was closed (or open) is re-queued with its improved cost
    this.state[to] = ST_NONE;
    this.push(to);
    return false;
  }

  /**
   * EA `examineCellsCallback` run along the 4-connected line from `parent` to the goal: the walk of `iterateCellsAlongLine`, inlined so a cell costs
   * a method call and not a closure call (the walk runs about fifty cells for every cell a search expands).
   */
  private openStraightLine(parent: number, p: SearchParams): void {
    const g = this.env.grid;
    const sx = g.cxOf(parent);
    const sy = g.cyOf(parent);
    const ex = g.cxOf(p.goal);
    const ey = g.cyOf(p.goal);
    const layer = g.layerOf[parent] as number;
    if (this.tunneling) return; // the first cell after the parent would stop the walk
    const deltaX = Math.abs(ex - sx);
    const deltaY = Math.abs(ey - sy);
    let x = sx;
    let y = sy;
    let xinc1 = ex >= sx ? 1 : -1;
    let xinc2 = xinc1;
    let yinc1 = ey >= sy ? 1 : -1;
    let yinc2 = yinc1;
    let den: number;
    let num: number;
    let numadd: number;
    let numpixels: number;
    if (deltaX >= deltaY) {
      xinc1 = 0;
      yinc2 = 0;
      den = deltaX;
      num = Math.trunc(deltaX / 2);
      numadd = deltaY;
      numpixels = deltaX;
    } else {
      xinc2 = 0;
      yinc1 = 0;
      den = deltaY;
      num = Math.trunc(deltaY / 2);
      numadd = deltaX;
      numpixels = deltaY;
    }
    let from = -1;
    for (let pixel = 0; pixel <= numpixels; pixel++) {
      let to = layer === 0 ? (g.contains(x, y) ? g.index(x, y) : -1) : g.cellOn(layer, x, y);
      if (to < 0) return;
      if (from >= 0 && this.lineCell(p, from, to, x, y, ex, ey)) return;
      num += numadd;
      if (num >= den) {
        num -= den;
        x += xinc1;
        y += yinc1;
        from = to;
        to = layer === 0 ? (g.contains(x, y) ? g.index(x, y) : -1) : g.cellOn(layer, x, y);
        if (to < 0) return;
        if (this.lineCell(p, from, to, x, y, ex, ey)) return;
      }
      x += xinc2;
      y += yinc2;
      from = to;
    }
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(AStar);
persistTransient(AStar, ['scanStamp', 'scanBits', 'lineStamp', 'lineBlocked'], (a) => a.resetScanCaches());
