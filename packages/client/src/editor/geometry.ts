// Pure geometry for the editor's view (docs/plans/maps-2050.md MK-8): the brush decal outline, a polyline draped on the ground, and a triangulated polygon for water. No Babylon, so Node tests
// cover it. Points are world units [x, y].

export type P2 = readonly [number, number];

/** `n` points around a circle or a square of half side `r` (the decal outline; `n` is kept the same so a Babylon lines mesh can be updated in place). Closed: the last equals the first. */
export function ringPoints(shape: 'circle' | 'square', c: P2, r: number, n = 96): [number, number][] {
  const out: [number, number][] = [];
  if (shape === 'circle') {
    for (let k = 0; k < n; k++) {
      const a = (k * 2 * Math.PI) / n;
      out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
    }
  } else {
    const per = n / 4;
    for (let k = 0; k < n; k++) {
      const side = Math.floor(k / per);
      const t = (k % per) / per;
      const u = -r + 2 * r * t;
      if (side === 0) out.push([c[0] + u, c[1] - r]);
      else if (side === 1) out.push([c[0] + r, c[1] + u]);
      else if (side === 2) out.push([c[0] - u, c[1] + r]);
      else out.push([c[0] - r, c[1] - u]);
    }
  }
  out.push(out[0] as [number, number]);
  return out;
}

/** A polyline with extra points so that no segment is longer than `step`: draped on terrain it follows the ground between its corners. */
export function densify(pts: readonly P2[], step: number, closed = false): [number, number][] {
  const out: [number, number][] = [];
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i] as P2;
    const b = pts[(i + 1) % n] as P2;
    const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 0; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  if (n > 0) out.push(closed ? [(pts[0] as P2)[0], (pts[0] as P2)[1]] : [(pts[n - 1] as P2)[0], (pts[n - 1] as P2)[1]]);
  return out;
}

const area2 = (p: readonly P2[]): number => {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[i] as P2; const r = p[(i + 1) % p.length] as P2; a += q[0] * r[1] - r[0] * q[1]; }
  return a;
};

/** Ear-clipping triangulation of a simple polygon: indices into `poly`, three per triangle, counter-clockwise. Empty for fewer than 3 points or a polygon with no area. */
export function triangulate(poly: readonly P2[]): number[] {
  const n = poly.length;
  if (n < 3 || area2(poly) === 0) return [];
  const idx = poly.map((_, i) => i);
  if (area2(poly) < 0) idx.reverse();
  const cross = (a: P2, b: P2, c: P2): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p: P2, a: P2, b: P2, c: P2): boolean => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  const out: number[] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length] as number;
      const ib = idx[i] as number;
      const ic = idx[(i + 1) % idx.length] as number;
      const a = poly[ia] as P2;
      const b = poly[ib] as P2;
      const c = poly[ic] as P2;
      if (cross(a, b, c) <= 0) continue; // a reflex corner is not an ear
      if (idx.some((k) => k !== ia && k !== ib && k !== ic && inTri(poly[k] as P2, a, b, c))) continue;
      out.push(ia, ib, ic);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break; // a polygon that crosses itself: give up with what was clipped
  }
  if (idx.length === 3) out.push(idx[0] as number, idx[1] as number, idx[2] as number);
  return out;
}

/** Total area covered by a triangle list (for tests and for refusing degenerate fills). */
export function trianglesArea(poly: readonly P2[], tris: readonly number[]): number {
  let a = 0;
  for (let i = 0; i < tris.length; i += 3) {
    const p = poly[tris[i] as number] as P2;
    const q = poly[tris[i + 1] as number] as P2;
    const r = poly[tris[i + 2] as number] as P2;
    a += Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2;
  }
  return a;
}
