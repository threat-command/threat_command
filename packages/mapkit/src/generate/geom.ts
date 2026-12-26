// Polyline helpers the lane graph, the river and the resources share (kept apart from lanes.ts so the river can use them without a cycle).

import type { PtV0 } from '@threat-command/packs';

const dist = (a: PtV0, b: PtV0): number => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Length of a polyline. */
export function lengthOf(pts: readonly PtV0[]): number {
  let l = 0;
  for (let i = 0; i + 1 < pts.length; i++) l += dist(pts[i] as PtV0, pts[i + 1] as PtV0);
  return l;
}

/** The point `d` along a polyline from its first point and the unit tangent there. */
export function along(poly: readonly PtV0[], d: number): { p: PtV0; t: PtV0 } {
  let left = d;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i] as PtV0;
    const b = poly[i + 1] as PtV0;
    const l = dist(a, b);
    if (left <= l || i + 2 === poly.length) {
      const f = l === 0 ? 0 : Math.min(1, Math.max(0, left / l));
      return { p: [lerp(a[0], b[0], f), lerp(a[1], b[1], f)], t: l === 0 ? [1, 0] : [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
    }
    left -= l;
  }
  return { p: poly[0] as PtV0, t: [1, 0] };
}

