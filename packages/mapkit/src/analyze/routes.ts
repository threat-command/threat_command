// Routes and chokepoints (docs/plans/maps-2050.md 4.5 "Routes and chokepoints"): how many corridor-disjoint routes join two neighbouring bases, and how narrow each is at its
// narrowest. The map is coarsened to 4 x 4 cell blocks (40 world units) that are passable where a corridor at least 4 cells wide fits; routes are found one at a time by
// shortest path, and every route CLAIMS the blocks within two blocks of it (outside the two base pads), so the next one has to be a different corridor. (The plan names a max-flow
// on the coarse grid; a max-flow with unit node capacities counts the parallel lanes of ONE wide corridor as separate routes, which is exactly what "corridor-disjoint" excludes.)
// The widths come from the pathfinder's own classification through the clearance transform (fields.ts).

import { dmath } from '@threat-command/sim';
import type { PathProbe, Vec2 } from '@threat-command/sim';
import { Heap } from './fields';

export const BLOCK = 4;
/** A corridor at least this many cells wide is a usable route (the least width the plan allows a lane). */
export const MIN_ROUTE_WIDTH_CELLS = 4;
export const MAX_ROUTES = 4;

/** Starts in angular order about the playable centre, with authored start index breaking ties. */
export function startRing(starts: readonly (readonly number[])[], extent: readonly [number, number]): number[] {
  const angles = starts.map((p) => {
    const a = dmath.atan2(p[1]! - extent[1] / 2, p[0]! - extent[0] / 2);
    return a < 0 ? a + dmath.TWO_PI : a;
  });
  return starts.map((_, i) => i).sort((a, b) => angles[a]! - angles[b]! || a - b);
}

/** The analyser's neighbour ring, as zero-based pairs in ring order. */
export function keyRoutePairs(starts: readonly (readonly number[])[], extent: readonly [number, number]): [number, number][] {
  const ring = startRing(starts, extent);
  if (ring.length < 2) return [];
  return ring.slice(0, ring.length === 2 ? 1 : ring.length).map((i, k) => {
    const j = ring[(k + 1) % ring.length]!;
    return [Math.min(i, j), Math.max(i, j)];
  });
}

export interface RouteInfo { length: number; narrowest: number; /** World centre of the block where the route is narrowest. */ at: Vec2 }

/** Width in cells of a corridor whose middle has this clearance. */
export const widthOfClearance = (c: number): number => Math.max(0, 2 * c - 1);

export function findRoutes(probe: PathProbe, clear: Float64Array, a: Vec2, b: Vec2, padRadius: number): RouteInfo[] {
  const g = probe.grid;
  const cols = g.cols;
  const rows = g.rows;
  const bx = Math.ceil(cols / BLOCK);
  const by = Math.ceil(rows / BLOCK);
  const best = new Float64Array(bx * by);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = clear[y * cols + x] as number;
    const k = Math.floor(y / BLOCK) * bx + Math.floor(x / BLOCK);
    if (v > (best[k] as number)) best[k] = v;
  }
  const minClear = (MIN_ROUTE_WIDTH_CELLS + 1) / 2;
  const centre = (k: number): Vec2 => {
    const i = k % bx;
    const j = (k - i) / bx;
    return { x: g.worldX((i + 0.5) * BLOCK - 0.5, true), y: g.worldY((j + 0.5) * BLOCK - 0.5, true) };
  };
  const dist = (p: Vec2, q: Vec2): number => Math.sqrt((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y));
  const inPad = new Uint8Array(bx * by);
  const centres: Vec2[] = [];
  for (let k = 0; k < bx * by; k++) {
    const c = centre(k);
    centres.push(c);
    if (dist(c, a) < padRadius + 20 || dist(c, b) < padRadius + 20) inPad[k] = 1;
  }
  const open = new Uint8Array(bx * by);
  for (let k = 0; k < bx * by; k++) open[k] = (best[k] as number) >= minClear || inPad[k] === 1 ? 1 : 0;

  const routes: RouteInfo[] = [];
  const claimed = new Uint8Array(bx * by);
  const srcBlocks: number[] = [];
  const dstSet = new Set<number>();
  for (let k = 0; k < bx * by; k++) if (inPad[k] === 1) (dist(centres[k] as Vec2, a) < padRadius + 20 ? srcBlocks.push(k) : dstSet.add(k));
  for (let r = 0; r < MAX_ROUTES; r++) {
    // Dijkstra over blocks (small: at most 120 x 120)
    const d = new Float64Array(bx * by).fill(Infinity);
    const from = new Int32Array(bx * by).fill(-1);
    const done = new Uint8Array(bx * by);
    for (const s of srcBlocks) if (open[s] === 1) d[s] = 0;
    let found = -1;
    const heap = new Heap(1024);
    for (const s of srcBlocks) if (open[s] === 1) heap.push(0, s);
    while (heap.size > 0) {
      const u = heap.pop();
      const ud = heap.popCost;
      if (done[u] === 1) continue;
      done[u] = 1;
      if (dstSet.has(u)) { found = u; break; }
      const ux = u % bx;
      const uy = (u - ux) / bx;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = ux + dx;
        const ny = uy + dy;
        if (nx < 0 || ny < 0 || nx >= bx || ny >= by) continue;
        const v = ny * bx + nx;
        if (open[v] === 0 || claimed[v] === 1 || done[v] === 1) continue;
        const nd = ud + (dx !== 0 && dy !== 0 ? 57 : 40);
        if (nd < (d[v] as number)) { d[v] = nd; from[v] = u; heap.push(nd, v); }
      }
    }
    if (found < 0) break;
    const path: number[] = [];
    for (let k = found; k >= 0; k = from[k] as number) path.push(k);
    let narrowest = Infinity;
    let where = path[0] as number;
    // the shortest path cuts corners, so the width at a block is the widest clearance among the blocks beside it (the corridor's own middle line)
    const around = (k: number): number => {
      const kx = k % bx;
      const ky = (k - kx) / bx;
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = kx + dx;
        const ny = ky + dy;
        if (nx >= 0 && ny >= 0 && nx < bx && ny < by) m = Math.max(m, best[ny * bx + nx] as number);
      }
      return m;
    };
    for (const k of path) if (inPad[k] === 0 && around(k) < narrowest) { narrowest = around(k); where = k; }
    routes.push({ length: d[found] as number, narrowest: narrowest === Infinity ? 99 : widthOfClearance(narrowest), at: centres[where] as Vec2 });
    for (const k of path) {
      const kx = k % bx;
      const ky = (k - kx) / bx;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = kx + dx;
        const ny = ky + dy;
        if (nx >= 0 && ny >= 0 && nx < bx && ny < by && inPad[ny * bx + nx] === 0) claimed[ny * bx + nx] = 1;
      }
    }
  }
  return routes;
}
