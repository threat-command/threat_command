// Distance fields over the sim's own classified grid (docs/plans/maps-2050.md 4.5: "distances for the metrics come from a Dijkstra distance field over the same classified grid,
// with the same 10/14 costs"). The classification is the pathfinder's (`createPathProbe(...).grid`); the search the metrics rely on for a verdict is still the sim's real A* (index.ts).

import { PATH_CELL_CLEAR } from '@threat-command/sim';
import type { PathProbe } from '@threat-command/sim';

/** A binary min-heap of (cost, cell) pairs in typed arrays. */
export class Heap {
  private cost: Float64Array;
  private cell: Int32Array;
  size = 0;
  constructor(cap: number) { this.cost = new Float64Array(cap); this.cell = new Int32Array(cap); }
  push(c: number, v: number): void {
    if (this.size === this.cost.length) { const nc = new Float64Array(this.size * 2); nc.set(this.cost); this.cost = nc; const nv = new Int32Array(this.size * 2); nv.set(this.cell); this.cell = nv; }
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((this.cost[p] as number) <= c) break;
      this.cost[i] = this.cost[p] as number;
      this.cell[i] = this.cell[p] as number;
      i = p;
    }
    this.cost[i] = c;
    this.cell[i] = v;
  }
  popCost = 0;
  pop(): number {
    const topCell = this.cell[0] as number;
    this.popCost = this.cost[0] as number;
    const c = this.cost[--this.size] as number;
    const v = this.cell[this.size] as number;
    let i = 0;
    for (;;) {
      let l = 2 * i + 1;
      if (l >= this.size) break;
      if (l + 1 < this.size && (this.cost[l + 1] as number) < (this.cost[l] as number)) l++;
      if ((this.cost[l] as number) >= c) break;
      this.cost[i] = this.cost[l] as number;
      this.cell[i] = this.cell[l] as number;
      i = l;
    }
    this.cost[i] = c;
    this.cell[i] = v;
    return topCell;
  }
}

export const INF = 1e9;

/** Ground cells under a bridge deck, per probe: the metrics (distances, corridor widths) walk over a deck as if it were ground. The pathing verdicts (`reachable`, `search`) are the sim's own, with the real bridge layer. */
const decks = new WeakMap<PathProbe, Uint8Array>();

/** Marks the ground cells under each bridge's walkable deck (the rectangle between its ends, less 4 units of rail on each side). */
export function markDecks(probe: PathProbe, bridges: readonly { from: { x: number; y: number }; to: { x: number; y: number }; scale: number; minY: number; maxY: number }[]): void {
  const g = probe.grid;
  const mark = new Uint8Array(g.groundCount);
  for (const b of bridges) {
    const dx = b.to.x - b.from.x;
    const dy = b.to.y - b.from.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len === 0) continue;
    const ux = dx / len;
    const uy = dy / len;
    const half = ((b.maxY - b.minY) * b.scale) / 2 - 4;
    for (let a = 0; a <= len; a += 4) for (let w = -half; w <= half; w += 4) {
      const c = probe.cellOf(b.from.x + ux * a - uy * w, b.from.y + uy * a + ux * w);
      if (c >= 0 && c < g.groundCount) mark[c] = 1;
    }
  }
  decks.set(probe, mark);
}

/** Whether a ground cell lies under a bridge deck (its walkable part). */
export function underDeck(probe: PathProbe, cell: number): boolean {
  return decks.get(probe)?.[cell] === 1;
}

/** Whether a ground cell can be walked (clear and inside the playable extent, or under a bridge deck). */
export function walkable(probe: PathProbe, cell: number): boolean {
  const g = probe.grid;
  if (!g.inLogical(g.cxOf(cell), g.cyOf(cell))) return false;
  return g.type[cell] === PATH_CELL_CLEAR || decks.get(probe)?.[cell] === 1;
}

/** The 16 steps of the distance field: the 8 of the pathfinder and the 8 knight moves, with Euclidean lengths. The result is within 2.8% of Euclid in every direction. */
export const FIELD_STEPS: readonly (readonly [number, number, number])[] = [
  [1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14.142135623730951], [-1, 1, 14.142135623730951], [1, -1, 14.142135623730951], [-1, -1, 14.142135623730951],
  [2, 1, 22.360679774997898], [2, -1, 22.360679774997898], [-2, 1, 22.360679774997898], [-2, -1, 22.360679774997898],
  [1, 2, 22.360679774997898], [-1, 2, 22.360679774997898], [1, -2, 22.360679774997898], [-1, -2, 22.360679774997898],
];

/**
 * The 16-step field over any grid: path length from `source` to every cell `clear` says a unit may stand in, `INF` where unreachable. The caller supplies the same ground the
 * pathfinder sees (the analyser's probe, the generator's own walkable grid); the costs are the metric's world units. An optional caller-owned array of `cols * rows` cells records
 * predecessors on strict improvements only; the source and unreachable cells have no predecessor (-1).
 */
export function distanceFieldCells(cols: number, rows: number, clear: (cell: number) => boolean, source: number, predecessor?: Int32Array): Float64Array {
  const n = cols * rows;
  const dist = new Float64Array(n).fill(INF);
  predecessor?.fill(-1);
  const ok = new Uint8Array(n);
  for (let c = 0; c < n; c++) ok[c] = clear(c) ? 1 : 0;
  if (source < 0 || source >= n || ok[source] === 0) return dist;
  const heap = new Heap(4096);
  dist[source] = 0;
  heap.push(0, source);
  const walk = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < cols && y < rows && ok[y * cols + x] === 1;
  while (heap.size > 0) {
    const c = heap.pop();
    const d = heap.popCost;
    if (d > (dist[c] as number)) continue;
    const x = c % cols;
    const y = (c - x) / cols;
    for (const [dx, dy, w] of FIELD_STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!walk(nx, ny)) continue;
      // the cells the step passes beside must be clear too (no corner cutting)
      if (dx !== 0 && dy !== 0 && Math.abs(dx) === Math.abs(dy)) { if (!walk(x + dx, y) || !walk(x, y + dy)) continue; }
      else if (Math.abs(dx) === 2) { if (!walk(x + dx / 2, y) || !walk(x + dx / 2, y + dy)) continue; }
      else if (Math.abs(dy) === 2) { if (!walk(x, y + dy / 2) || !walk(x + dx, y + dy / 2)) continue; }
      const nc = ny * cols + nx;
      const nd = d + w;
      if (nd < (dist[nc] as number)) {
        dist[nc] = nd;
        if (predecessor !== undefined) predecessor[nc] = c;
        heap.push(nd, nc);
      }
    }
  }
  return dist;
}

/**
 * Path length from `source` (a cell) to every ground cell over clear ground, `INF` where unreachable. The pathfinder's A* costs 10 per orthogonal and 14 per diagonal step, which
 * lengthens a path in a direction 22 degrees off the axes by 8%; a metric with that bias would call a rotated map unfair against itself (docs/components/map-analyser.md, "Distances").
 * So the field takes the knight moves too, with their Euclidean lengths, and no step may cut a corner (every cell the step passes beside is clear). `block` marks extra walls.
 */
export function distanceField(probe: PathProbe, source: number, block?: Uint8Array): Float64Array {
  const g = probe.grid;
  return distanceFieldCells(g.cols, g.rows, (c) => walkable(probe, c) && (block === undefined || block[c] === 0), source);
}

/**
 * Clearance: for every walkable ground cell the distance in cells to the nearest cell that is not walkable (a two-pass 3-4 chamfer transform, integer arithmetic then one division).
 * A corridor `W` cells wide has clearance `(W + 1) / 2` on its middle line, so its width in cells is `2 * clearance - 1`.
 */
export function clearance(probe: PathProbe): Float64Array {
  const g = probe.grid;
  const cols = g.cols;
  const rows = g.rows;
  const n = g.groundCount;
  const d = new Int32Array(n);
  const BIG = 1 << 28;
  for (let c = 0; c < n; c++) d[c] = walkable(probe, c) ? BIG : 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const c = y * cols + x;
      if (d[c] === 0) continue;
      let v = d[c] as number;
      // outside the grid counts as a wall
      v = Math.min(v, x === 0 ? 3 : (d[c - 1] as number) + 3, y === 0 ? 3 : (d[c - cols] as number) + 3);
      if (x > 0 && y > 0) v = Math.min(v, (d[c - cols - 1] as number) + 4);
      else v = Math.min(v, 4);
      if (x < cols - 1 && y > 0) v = Math.min(v, (d[c - cols + 1] as number) + 4);
      d[c] = v;
    }
  }
  for (let y = rows - 1; y >= 0; y--) {
    for (let x = cols - 1; x >= 0; x--) {
      const c = y * cols + x;
      if (d[c] === 0) continue;
      let v = d[c] as number;
      v = Math.min(v, x === cols - 1 ? 3 : (d[c + 1] as number) + 3, y === rows - 1 ? 3 : (d[c + cols] as number) + 3);
      if (x < cols - 1 && y < rows - 1) v = Math.min(v, (d[c + cols + 1] as number) + 4);
      else v = Math.min(v, 4);
      if (x > 0 && y < rows - 1) v = Math.min(v, (d[c + cols - 1] as number) + 4);
      d[c] = v;
    }
  }
  const out = new Float64Array(n);
  for (let c = 0; c < n; c++) out[c] = (d[c] as number) / 3;
  return out;
}

/**
 * The bridge whose deck (the rectangle between its ends, a little beyond) holds the point, or -1. A bridge flagged `overpass` has walkable ground under it, so a point on clear
 * ground there is not on the deck. The flag is the only thing that makes an overpass: the bridge's name does not.
 */
export function deckIndexAt(
  bridges: readonly { from: { x: number; y: number }; to: { x: number; y: number }; scale: number; minY: number; maxY: number; overpass?: boolean }[],
  p: { x: number; y: number },
  isClear: (p: { x: number; y: number }) => boolean,
): number {
  for (let k = 0; k < bridges.length; k++) {
    const br = bridges[k] as (typeof bridges)[number];
    const dx = br.to.x - br.from.x;
    const dy = br.to.y - br.from.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len === 0) continue;
    const along = ((p.x - br.from.x) * dx + (p.y - br.from.y) * dy) / len;
    const across = (-(p.x - br.from.x) * dy + (p.y - br.from.y) * dx) / len;
    if (along >= -6 && along <= len + 6 && Math.abs(across) <= ((br.maxY - br.minY) * br.scale) / 2 + 4 && !(br.overpass === true && isClear(p))) return k;
  }
  return -1;
}
