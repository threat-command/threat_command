// A flat band along a polyline (docs/plans/maps-2050.md MK-9, the editor's markers): the brush decal, rings, paths and outlines are drawn as bands of a chosen width laid on the
// ground, because a WebGL lines mesh is one pixel wide at any zoom and any screen, which is unreadable at 2560 x 1440. Pure geometry, so Node tests cover it.

export type P3 = readonly [number, number, number];

/**
 * Two rails `width` apart around a polyline, in the ground plane (x, y; z is kept per point). Corners are mitred (capped at twice the half width), so a ring keeps its width
 * all the way round. `closed` joins the last point to the first; a ring whose last point repeats its first is treated as closed either way.
 * Returns the vertex positions (left rail then right rail per point, 3 numbers each) and the triangle indices.
 */
export function stripGeometry(input: readonly P3[], width: number, closed = false): { positions: number[]; indices: number[] } {
  let pts = input;
  const n0 = pts.length;
  const first = pts[0];
  const last = pts[n0 - 1];
  const repeats = n0 > 2 && first !== undefined && last !== undefined && first[0] === last[0] && first[1] === last[1];
  if (repeats) pts = pts.slice(0, -1);
  const ring = closed || repeats;
  const n = pts.length;
  if (n < 2) return { positions: [], indices: [] };
  const half = width / 2;
  const at = (i: number): P3 => pts[(i + n) % n] as P3;
  const segNormal = (a: P3, b: P3): [number, number] => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };
  const positions: number[] = [];
  const count = ring ? n + 1 : n;
  for (let k = 0; k < count; k++) {
    const i = k % n;
    const p = at(i);
    const hasPrev = ring || i > 0;
    const hasNext = ring || i < n - 1;
    const nPrev = hasPrev ? segNormal(at(i - 1), p) : null;
    const nNext = hasNext ? segNormal(p, at(i + 1)) : null;
    let mx: number;
    let my: number;
    let scale = 1;
    if (nPrev !== null && nNext !== null) {
      mx = nPrev[0] + nNext[0];
      my = nPrev[1] + nNext[1];
      const l = Math.hypot(mx, my);
      if (l < 1e-9) { mx = nNext[0]; my = nNext[1]; } else {
        mx /= l; my /= l;
        scale = 1 / Math.max(0.5, mx * nNext[0] + my * nNext[1]);
      }
    } else {
      const m = (nPrev ?? nNext) as [number, number];
      mx = m[0]; my = m[1];
    }
    const o = half * scale;
    positions.push(p[0] + mx * o, p[1] + my * o, p[2], p[0] - mx * o, p[1] - my * o, p[2]);
  }
  const indices: number[] = [];
  for (let k = 0; k + 1 < count; k++) {
    const a = 2 * k;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  return { positions, indices };
}

/** The four corners of a band from `a` to `b` of `width` (a ramp's footprint), as a closed outline. */
export function bandOutline(a: readonly [number, number], b: readonly [number, number], width: number): [number, number][] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  const nx = (-dy / l) * (width / 2);
  const ny = (dx / l) * (width / 2);
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny], [a[0] + nx, a[1] + ny]];
}
