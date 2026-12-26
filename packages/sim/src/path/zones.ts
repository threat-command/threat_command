// Connectivity zones (plan 7.2; EA `PathfindZoneManager::calculateZones`, `ZoneBlock::getEffectiveZone`).
//
// A base zone is a 4-connected region of cells of one type (obstacle cells form their own zones). Locomotors
// that can cross several surfaces see neighbouring base zones as one class: ground+cliff merges clear and cliff
// zones, ground+water merges clear and water zones, and the "terrain" view (used when a unit starts in or heads
// into a building) merges obstacle zones into the clear ones. Ground+water+cliff, and air, are one class
// everywhere. `reachable` is then a comparison of two class ids.
//
// EA splits the map into 10 x 10 blocks only to make recomputation cheap; one pass over the grid is the same
// partition, so the blocks are not ported. Zones are recomputed lazily when an obstacle changes.
//
// A bridge layer (Milestone 3b) is ONE zone of its own (EA `PathfindLayer::m_zone`: every cell of the layer shares it); where a ground cell steps onto the
// layer (a clear ground cell with a connection) the two zones are one, for every class of locomotor. A closed layer (rubble) has no connections, so it joins
// nothing.

import { PATH_CELL_CLEAR, PATH_CELL_CLIFF, PATH_CELL_OBSTACLE, PATH_CELL_RUBBLE, PATH_CELL_WATER } from '../contracts';
import type { PathGrid } from './grid';
import { SURFACE_AIR, SURFACE_CLIFF, SURFACE_GROUND, SURFACE_RUBBLE, SURFACE_WATER } from './grid';
import { persistClasses, persistTransient } from '../persist/registry';

const MERGE_CLIFF = 1;
const MERGE_WATER = 2;
const MERGE_OBSTACLE = 4;
const MERGE_RUBBLE = 8;

export class Zones {
  private readonly grid: PathGrid;
  private base: Int32Array;
  private count = 0;
  private classes = new Map<number, Int32Array>();
  private dirtyFlag = true;

  constructor(grid: PathGrid) {
    this.grid = grid;
    this.base = new Int32Array(grid.total);
  }

  markDirty(): void {
    this.dirtyFlag = true;
    this.classes.clear();
  }

  /** Save/load stage 2: a load empties the class cache (it is rebuilt on the next query). */
  resetClasses(): void {
    this.classes = new Map();
  }

  get dirty(): boolean {
    return this.dirtyFlag;
  }

  /** Number of base zones (after the last recompute). */
  get baseZoneCount(): number {
    this.ensure();
    return this.count;
  }

  /** Base zone of a cell (1-based; 0 never occurs after a recompute). */
  zoneOf(cellIndex: number): number {
    this.ensure();
    return this.base[cellIndex] as number;
  }

  /** Recomputes the zones if the grid changed since the last computation. */
  refreshIfDirty(): void {
    this.ensure();
  }

  private ensure(): void {
    if (!this.dirtyFlag) return;
    this.recompute();
  }

  /** Flood fills 4-connected same-type cells in raster order; zone ids are 1, 2, ... in order of first cell. */
  recompute(): void {
    const g = this.grid;
    if (this.base.length !== g.total) this.base = new Int32Array(g.total);
    const base = this.base;
    base.fill(0);
    let next = 1;
    const stack: number[] = [];
    for (let start = 0; start < g.groundCount; start++) {
      if (base[start] !== 0) continue;
      const t = g.type[start] as number;
      base[start] = next;
      stack.push(start);
      while (stack.length > 0) {
        const c = stack.pop() as number;
        const cx = c % g.cols;
        const cy = (c - cx) / g.cols;
        if (cx > 0) { const n = c - 1; if (base[n] === 0 && g.type[n] === t) { base[n] = next; stack.push(n); } }
        if (cx < g.cols - 1) { const n = c + 1; if (base[n] === 0 && g.type[n] === t) { base[n] = next; stack.push(n); } }
        if (cy > 0) { const n = c - g.cols; if (base[n] === 0 && g.type[n] === t) { base[n] = next; stack.push(n); } }
        if (cy < g.rows - 1) { const n = c + g.cols; if (base[n] === 0 && g.type[n] === t) { base[n] = next; stack.push(n); } }
      }
      next++;
    }
    // one zone per bridge layer
    for (const w of g.layers) {
      for (let k = 0; k < w.w * w.h; k++) base[w.base + k] = next;
      next++;
    }
    this.count = next - 1;
    this.dirtyFlag = false;
    this.classes.clear();
  }

  /** Class map for a merge-rule key: class[zone] = smallest zone id of its merged group. */
  private classMap(key: number): Int32Array {
    this.ensure();
    let map = this.classes.get(key);
    if (map !== undefined) return map;
    // persist: transient - union-find scratch of one class computation
    const parent = new Int32Array(this.count + 1);
    for (let i = 0; i <= this.count; i++) parent[i] = i;
    const find = (a: number): number => {
      let r = a;
      while (parent[r] !== r) r = parent[r] as number;
      let c = a;
      while (parent[c] !== r) { const nx = parent[c] as number; parent[c] = r; c = nx; }
      return r;
    };
    const union = (a: number, b: number): void => {
      const ra = find(a);
      const rb = find(b);
      if (ra === rb) return;
      if (ra < rb) parent[rb] = ra; else parent[ra] = rb;
    };
    const g = this.grid;
    const merges = (ta: number, tb: number): boolean => {
      if (ta === tb) return false;
      if ((key & MERGE_OBSTACLE) !== 0) {
        const a = ta === PATH_CELL_OBSTACLE ? PATH_CELL_CLEAR : ta;
        const b = tb === PATH_CELL_OBSTACLE ? PATH_CELL_CLEAR : tb;
        if (a === b) return true;
      }
      if ((key & MERGE_CLIFF) !== 0 && ((ta === PATH_CELL_CLEAR && tb === PATH_CELL_CLIFF) || (ta === PATH_CELL_CLIFF && tb === PATH_CELL_CLEAR))) return true;
      if ((key & MERGE_WATER) !== 0 && ((ta === PATH_CELL_CLEAR && tb === PATH_CELL_WATER) || (ta === PATH_CELL_WATER && tb === PATH_CELL_CLEAR))) return true;
      if ((key & MERGE_RUBBLE) !== 0 && ((ta === PATH_CELL_CLEAR && tb === PATH_CELL_RUBBLE) || (ta === PATH_CELL_RUBBLE && tb === PATH_CELL_CLEAR))) return true;
      return false;
    };
    for (let c = 0; c < g.groundCount; c++) {
      const cx = c % g.cols;
      const t = g.type[c] as number;
      const z = this.base[c] as number;
      if (cx < g.cols - 1) {
        const n = c + 1;
        const zn = this.base[n] as number;
        if (zn !== z && merges(t, g.type[n] as number)) union(z, zn);
      }
      if (c + g.cols < g.groundCount) {
        const n = c + g.cols;
        const zn = this.base[n] as number;
        if (zn !== z && merges(t, g.type[n] as number)) union(z, zn);
      }
      // a clear ground cell that steps onto a bridge layer: ground and layer are one zone
      const link = g.connect[c] as number;
      if (link !== -1 && t === PATH_CELL_CLEAR) union(z, this.base[link] as number);
    }
    map = new Int32Array(this.count + 1);
    for (let i = 0; i <= this.count; i++) map[i] = find(i);
    this.classes.set(key, map);
    return map;
  }

  /**
   * The class a cell belongs to for a locomotor with the given surfaces. `terrain` ignores buildings (a unit
   * starting in a building, or heading into one, compares terrain classes). Air is class 1 everywhere, as is a
   * locomotor that crosses ground, water and cliffs.
   */
  effectiveZone(surfaces: number, cellIndex: number, terrain = false): number {
    if ((surfaces & SURFACE_AIR) !== 0) return 1;
    const gwc = SURFACE_GROUND | SURFACE_WATER | SURFACE_CLIFF;
    if ((surfaces & gwc) === gwc) return 1;
    let key = terrain ? MERGE_OBSTACLE : 0;
    if ((surfaces & SURFACE_GROUND) !== 0 && (surfaces & SURFACE_CLIFF) !== 0) key |= MERGE_CLIFF;
    if ((surfaces & SURFACE_GROUND) !== 0 && (surfaces & SURFACE_WATER) !== 0) key |= MERGE_WATER;
    // EA `ZoneBlock::getEffectiveZone` tries ground+cliff, then ground+water, then ground+rubble, and uses only the first that applies
    // (a locomotor set with ground, cliff and rubble, Burton's, keeps rubble apart from clear ground).
    else if ((surfaces & SURFACE_GROUND) !== 0 && (surfaces & SURFACE_RUBBLE) !== 0 && (key & MERGE_CLIFF) === 0) key |= MERGE_RUBBLE;
    return (this.classMap(key)[this.base[cellIndex] as number] as number);
  }

  /** O(1) after the lazy recompute: whether a locomotor with `surfaces` can in principle get from cell a to cell b. */
  reachable(surfaces: number, a: number, b: number, terrain = false): boolean {
    this.ensure();
    return this.effectiveZone(surfaces, a, terrain) === this.effectiveZone(surfaces, b, terrain);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Zones);
// the class tables are a cache of `base` (emptied whenever the grid changes): not saved, and emptied on a load
persistTransient(Zones, ['classes'], (z) => z.resetClasses());
