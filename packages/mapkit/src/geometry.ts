// Small planar geometry the map tools share (no dependencies).
import type { Vec2 } from '@threat-command/sim';

/** Even-odd point in polygon; the polygon is closed implicitly. Points are [x, y] pairs or {x, y}. */
export function pointInPolygon(p: Vec2, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i] as readonly [number, number];
    const [xj, yj] = poly[j] as readonly [number, number];
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The margin the generator adds to the AI plan's build-list radius for a base pad, and the analyser measures routes from the edge of (world units). */
export const PAD_MARGIN = 60;
