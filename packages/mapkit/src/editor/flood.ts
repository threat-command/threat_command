// Water by flood fill (docs/plans/maps-2050.md 5.2: "flood fill from a point at a height"): the ground below a level that is connected to a point, traced as a polygon.
// The region is a set of samples (each a 10 x 10 square about its sample point); its outer edge is walked square by square, collinear runs are dropped, and the rest is
// simplified. The polygon must be simple (the source validator refuses one that crosses itself); a pinched outline is reported rather than written.

import { HEIGHT_UNIT } from '../source/folder';
import type { MapSrcFolder } from '../source/folder';
import { CELL } from './brush';
import { clamp, polygonSelfIntersects, round3, simplify } from './geom';
import { EditError } from './types';
import type { Pt } from './types';

function area2(loop: readonly [number, number][]): number {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i] as [number, number];
    const q = loop[(i + 1) % loop.length] as [number, number];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a;
}

/** The outline, in world units, of the ground below `height` that is connected to `at` over the playable samples. */
export function floodOutline(f: MapSrcFolder, at: Pt, height: number, op = 'water.flood'): Pt[] {
  const g = f.doc.grid;
  const b = g.border;
  const lastI = g.samplesX - 1 - b;
  const lastJ = g.samplesY - 1 - b;
  const level = height / HEIGHT_UNIT;
  const i0 = Math.round(at[0] / CELL + b);
  const j0 = Math.round(at[1] / CELL + b);
  const playable = (i: number, j: number): boolean => i >= b && j >= b && i <= lastI && j <= lastJ;
  if (!playable(i0, j0)) throw new EditError(op, `(${at[0]}, ${at[1]}) is outside the playable area`);
  const low = (i: number, j: number): boolean => playable(i, j) && (f.height[j * g.samplesX + i] as number) < level;
  if (!low(i0, j0)) throw new EditError(op, `the ground at (${at[0]}, ${at[1]}) is not below ${height}: nothing to flood`);

  const inRegion = new Uint8Array(g.samplesX * g.samplesY);
  const stack = [j0 * g.samplesX + i0];
  inRegion[stack[0] as number] = 1;
  while (stack.length > 0) {
    const k = stack.pop() as number;
    const i = k % g.samplesX;
    const j = (k - i) / g.samplesX;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const ii = i + di;
      const jj = j + dj;
      if (!low(ii, jj) || inRegion[jj * g.samplesX + ii] === 1) continue;
      inRegion[jj * g.samplesX + ii] = 1;
      stack.push(jj * g.samplesX + ii);
    }
  }
  const has = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < g.samplesX && j < g.samplesY && inRegion[j * g.samplesX + i] === 1;

  // directed edges with the region on the left, by start vertex
  type V = [number, number];
  const out = new Map<number, V[]>();
  const key = (v: V): number => v[1] * (g.samplesX + 2) + v[0];
  const add = (a: V, c: V): void => { const k = key(a); const l = out.get(k); if (l === undefined) out.set(k, [c]); else l.push(c); };
  for (let j = 0; j < g.samplesY; j++) for (let i = 0; i < g.samplesX; i++) {
    if (!has(i, j)) continue;
    if (!has(i, j - 1)) add([i, j], [i + 1, j]);
    if (!has(i + 1, j)) add([i + 1, j], [i + 1, j + 1]);
    if (!has(i, j + 1)) add([i + 1, j + 1], [i, j + 1]);
    if (!has(i - 1, j)) add([i, j + 1], [i, j]);
  }
  const loops: V[][] = [];
  for (const [startKey, targets] of out) {
    while (targets.length > 0) {
      const sx = startKey % (g.samplesX + 2);
      const sy = (startKey - sx) / (g.samplesX + 2);
      const loop: V[] = [[sx, sy]];
      let cur: V = [sx, sy];
      let next = targets.pop() as V;
      for (let guard = 0; guard < 4 * g.samplesX * g.samplesY; guard++) {
        const prev: V = cur;
        cur = next;
        if (cur[0] === sx && cur[1] === sy) break;
        loop.push(cur);
        const opts = out.get(key(cur)) ?? [];
        if (opts.length === 0) throw new EditError(op, 'internal: the outline of the flooded area is open');
        // at a pinch two edges leave the vertex: take the leftmost turn, which keeps each loop simple
        const hx = cur[0] - prev[0];
        const hy = cur[1] - prev[1];
        let pick = 0;
        if (opts.length > 1) {
          let bestTurn = -Infinity;
          opts.forEach((o, n) => {
            const turn = hx * (o[1] - cur[1]) - hy * (o[0] - cur[0]); // > 0 left
            if (turn > bestTurn) { bestTurn = turn; pick = n; }
          });
        }
        next = opts.splice(pick, 1)[0] as V;
      }
      loops.push(loop);
    }
  }
  // the outer loop turns counter-clockwise (positive area); holes are ignored
  let best: V[] | null = null;
  let bestArea = 0;
  for (const l of loops) { const a = area2(l); if (a > bestArea) { bestArea = a; best = l; } }
  if (best === null) throw new EditError(op, 'the flooded area has no outline');

  const W = (g.samplesX - 1 - 2 * b) * CELL;
  const Hh = (g.samplesY - 1 - 2 * b) * CELL;
  const world = (v: V): Pt => [round3(clamp((v[0] - b) * CELL - CELL / 2, 0, W)), round3(clamp((v[1] - b) * CELL - CELL / 2, 0, Hh))];
  // drop collinear points and repeats
  const dedupe = (pts: Pt[]): Pt[] => {
    const r: Pt[] = [];
    for (const p of pts) { const l = r[r.length - 1]; if (l === undefined || l[0] !== p[0] || l[1] !== p[1]) r.push(p); }
    if (r.length > 1 && (r[0] as Pt)[0] === (r[r.length - 1] as Pt)[0] && (r[0] as Pt)[1] === (r[r.length - 1] as Pt)[1]) r.pop();
    return r;
  };
  const dropCollinear = (pts: Pt[]): Pt[] => pts.filter((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length] as Pt;
    const c = pts[(i + 1) % pts.length] as Pt;
    return (p[0] - a[0]) * (c[1] - p[1]) - (p[1] - a[1]) * (c[0] - p[0]) !== 0;
  });
  const raw = dropCollinear(dedupe(best.map(world)));
  for (const tol of [5, 0]) {
    let poly = raw;
    if (tol > 0) {
      const s = simplify([...raw, raw[0] as Pt], tol);
      s.pop();
      poly = s;
    }
    if (poly.length >= 3 && !polygonSelfIntersects(poly)) return poly;
  }
  throw new EditError(op, 'the outline of the flooded area touches itself: try a slightly different level');
}
