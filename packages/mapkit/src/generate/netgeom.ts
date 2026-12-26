// Plane geometry for the 1.5.0 road network (docs/plans/maps-2050.md 4.10): polylines, nearest points, simplification, segment crossings and a spatial hash of segments. Only IEEE basic
// arithmetic, `sqrt`, `floor`, `round`, `min`, `max` and `abs` (no trigonometry, `hypot` or `pow`), so every engine gives the same roads.

import type { PtV0 } from '@threat-command/packs';

export type Pt = PtV0;

export const dist = (a: readonly number[], b: readonly number[]): number => {
  const dx = (a[0] as number) - (b[0] as number);
  const dy = (a[1] as number) - (b[1] as number);
  return Math.sqrt(dx * dx + dy * dy);
};

export const lengthOfLine = (pts: readonly Pt[]): number => {
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) s += dist(pts[i] as Pt, pts[i + 1] as Pt);
  return s;
};

export interface Near { d: number; /** Index of the segment (its start vertex). */ i: number; /** Parameter along that segment, 0..1. */ t: number; q: Pt }

/** The nearest point of the segment a-b to p: distance, parameter and point. */
export function nearOnSegment(p: readonly number[], a: Pt, b: Pt): { d: number; t: number; q: Pt } {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  let t = l2 === 0 ? 0 : (((p[0] as number) - a[0]) * vx + ((p[1] as number) - a[1]) * vy) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const q: Pt = [a[0] + vx * t, a[1] + vy * t];
  return { d: dist(p, q), t, q };
}

export function nearOnLine(p: readonly number[], pts: readonly Pt[]): Near {
  let best: Near = { d: Infinity, i: 0, t: 0, q: pts[0] as Pt };
  for (let i = 0; i + 1 < pts.length; i++) {
    const n = nearOnSegment(p, pts[i] as Pt, pts[i + 1] as Pt);
    if (n.d < best.d) best = { d: n.d, i, t: n.t, q: n.q };
  }
  return best;
}

/** Douglas-Peucker simplification keeping the end points; `keep(i)` forces a vertex to stay. */
export function simplify(pts: readonly Pt[], tol: number, keep?: (i: number) => boolean): Pt[] {
  if (pts.length <= 2) return pts.map((p) => [p[0], p[1]] as Pt);
  const mark = new Uint8Array(pts.length);
  mark[0] = 1;
  mark[pts.length - 1] = 1;
  if (keep !== undefined) for (let i = 0; i < pts.length; i++) if (keep(i)) mark[i] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [lo, hi] = stack.pop() as [number, number];
    let worst = -1;
    let wd = tol;
    // a forced vertex inside the span splits it first
    for (let i = lo + 1; i < hi; i++) if (mark[i] === 1) { worst = i; wd = Infinity; break; }
    if (worst < 0) {
      for (let i = lo + 1; i < hi; i++) {
        const d = nearOnSegment(pts[i] as Pt, pts[lo] as Pt, pts[hi] as Pt).d;
        if (d > wd) { wd = d; worst = i; }
      }
    }
    if (worst < 0) continue;
    mark[worst] = 1;
    stack.push([lo, worst], [worst, hi]);
  }
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) if (mark[i] === 1) out.push([pts[i]![0], pts[i]![1]]);
  return out;
}

/** The polyline with points no more than `step` apart (corners kept; new points collinear with their segment). */
export function resample(pts: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [[pts[0]![0], pts[0]![1]]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as Pt;
    const b = pts[i + 1] as Pt;
    const n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/** The point at distance d along the polyline and the unit tangent there. */
export function pointAt(pts: readonly Pt[], d: number): { p: Pt; t: Pt } {
  let left = d;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as Pt;
    const b = pts[i + 1] as Pt;
    const l = dist(a, b);
    if (left <= l || i + 2 === pts.length) {
      const f = l === 0 ? 0 : left / l;
      return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], t: l === 0 ? [1, 0] : [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
    }
    left -= l;
  }
  return { p: pts[0] as Pt, t: [1, 0] };
}

/**
 * Where the open segments a-b and c-d cross in their interiors: the parameter along a-b (and along c-d), or null. A touch within `eps` units of an end (a T, a shared end) is not a crossing.
 */
export function crossAt(a: Pt, b: Pt, c: Pt, d: Pt, eps = 1.5): { t: number; s: number } | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (den === 0) return null;
  const qx = c[0] - a[0];
  const qy = c[1] - a[1];
  const t = (qx * sy - qy * sx) / den;
  const s = (qx * ry - qy * rx) / den;
  const lr = Math.sqrt(rx * rx + ry * ry);
  const ls = Math.sqrt(sx * sx + sy * sy);
  if (t * lr <= eps || (1 - t) * lr <= eps || s * ls <= eps || (1 - s) * ls <= eps) return null;
  if (t < 0 || t > 1 || s < 0 || s > 1) return null;
  return { t, s };
}

export interface IndexedSeg { a: Pt; b: Pt; /** The line the segment belongs to. */ line: number; /** Its index within that line. */ idx: number }

/** A hash grid of segments: "is anything within d of p", "the nearest segment", "what crosses this segment". */
export class SegIndex {
  private readonly cells = new Map<number, IndexedSeg[]>();
  readonly all: IndexedSeg[] = [];
  constructor(private readonly cell = 120) {}
  private key(ix: number, iy: number): number { return (ix + 4096) * 8192 + (iy + 4096); }
  addLine(pts: readonly Pt[], line: number): void {
    for (let i = 0; i + 1 < pts.length; i++) this.addSeg(pts[i] as Pt, pts[i + 1] as Pt, line, i);
  }
  addSeg(a: Pt, b: Pt, line: number, idx: number): void {
    const s: IndexedSeg = { a, b, line, idx };
    this.all.push(s);
    const x0 = Math.floor(Math.min(a[0], b[0]) / this.cell);
    const x1 = Math.floor(Math.max(a[0], b[0]) / this.cell);
    const y0 = Math.floor(Math.min(a[1], b[1]) / this.cell);
    const y1 = Math.floor(Math.max(a[1], b[1]) / this.cell);
    for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) {
      const k = this.key(ix, iy);
      const l = this.cells.get(k);
      if (l === undefined) this.cells.set(k, [s]); else l.push(s);
    }
  }
  /** Segments whose cells touch the box. */
  private near(x0: number, y0: number, x1: number, y1: number): Set<IndexedSeg> {
    const out = new Set<IndexedSeg>();
    for (let ix = Math.floor(x0 / this.cell); ix <= Math.floor(x1 / this.cell); ix++) {
      for (let iy = Math.floor(y0 / this.cell); iy <= Math.floor(y1 / this.cell); iy++) {
        const l = this.cells.get(this.key(ix, iy));
        if (l !== undefined) for (const s of l) out.add(s);
      }
    }
    return out;
  }
  /** Segments whose cells touch the box (a superset of those that touch it: callers measure). */
  segmentsNear(x0: number, y0: number, x1: number, y1: number): IndexedSeg[] { return [...this.near(x0, y0, x1, y1)]; }
  /** The nearest segment within `within` of p (or null), with the nearest point. */
  nearest(p: readonly number[], within: number, skipLine = -1): { seg: IndexedSeg; d: number; t: number; q: Pt } | null {
    let best: { seg: IndexedSeg; d: number; t: number; q: Pt } | null = null;
    for (const s of this.near((p[0] as number) - within, (p[1] as number) - within, (p[0] as number) + within, (p[1] as number) + within)) {
      if (s.line === skipLine) continue;
      const n = nearOnSegment(p, s.a, s.b);
      if (n.d <= within && (best === null || n.d < best.d)) best = { seg: s, d: n.d, t: n.t, q: n.q };
    }
    return best;
  }
  /** Distance from p to the nearest segment, or `cap` when none is nearer. */
  distance(p: readonly number[], cap: number): number {
    const n = this.nearest(p, cap);
    return n === null ? cap : n.d;
  }
  /** Segments that properly cross a-b (not a touch at an end). */
  crossing(a: Pt, b: Pt, skipLine = -1, eps = 1.5): IndexedSeg[] {
    const out: IndexedSeg[] = [];
    for (const s of this.near(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]))) {
      if (s.line === skipLine) continue;
      if (crossAt(a, b, s.a, s.b, eps) !== null) out.push(s);
    }
    return out;
  }
}

/** A unit vector turned by the angle whose half-angle tangent is `q` (a rational rotation: exact, no trigonometry). */
export function rotateByHalfTan(v: Pt, q: number): Pt {
  const d = 1 + q * q;
  const c = (1 - q * q) / d;
  const s = (2 * q) / d;
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
}

export const unit = (v: readonly number[]): Pt => {
  const l = Math.sqrt((v[0] as number) * (v[0] as number) + (v[1] as number) * (v[1] as number)) || 1;
  return [(v[0] as number) / l, (v[1] as number) / l];
};

export const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Splits a polyline at every proper crossing of the segments in `index` (not at a touch): each part ends on the road it met, and the next begins there. */
export function splitAtCrossings(pts: readonly Pt[], index: SegIndex, skipLine = -1): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [[pts[0]![0], pts[0]![1]]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as Pt;
    const b = pts[i + 1] as Pt;
    const ts: number[] = [];
    for (const h of index.crossing(a, b, skipLine)) { const c = crossAt(a, b, h.a, h.b); if (c !== null) ts.push(c.t); }
    ts.sort((p, q) => p - q);
    let last = -1;
    for (const t of ts) {
      if (t - last < 1e-6) continue;
      last = t;
      const x: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      cur.push(x);
      out.push(cur);
      cur = [[x[0], x[1]]];
    }
    cur.push([b[0], b[1]]);
  }
  out.push(cur);
  return out.filter((c) => c.length >= 2 && lengthOfLine(c) > 1);
}
