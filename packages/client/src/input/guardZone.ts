// The Guard Area drag (the 2050 game): press on the ground for the centre, drag out the radius, release to give the order. Pure: the app feeds it ground points and screen distance.
import type { OrderAction } from './orders';

/** A drag shorter than this many screen pixels is a plain click: normal Guard at the press point. */
export const ZONE_MIN_DRAG_PX = 8;
/** Smallest and largest circle the drag may give, world units (a cell is 10): small enough for a doorway, large enough for a plateau, not the whole map. */
export const ZONE_MIN_RADIUS = 20;
export const ZONE_MAX_RADIUS = 300;

export interface Pt { x: number; y: number }

/**
 * What a released drag orders. `center` and `release` are ground points, `dragPx` the pointer's travel on screen. A drag under `ZONE_MIN_DRAG_PX` (or one with no ground under
 * the release) is the press point guarded as a point, EA's own Guard click; otherwise the circle from the press to the release, its radius kept within the allowed bounds.
 */
export function zoneOrder(center: Pt, release: Pt | null, dragPx: number): OrderAction {
  if (release === null || dragPx < ZONE_MIN_DRAG_PX) return { kind: 'guard', at: { x: center.x, y: center.y }, mode: 'normal' };
  return { kind: 'guardZone', at: { x: center.x, y: center.y }, radius: zoneRadius(center, release) };
}

export function zoneRadius(center: Pt, release: Pt): number {
  const r = Math.hypot(release.x - center.x, release.y - center.y);
  return Math.min(ZONE_MAX_RADIUS, Math.max(ZONE_MIN_RADIUS, r));
}

/** The circle as `n` ground points, for the outline the app projects to the screen. */
export function ringPoints(center: Pt, radius: number, n = 48): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push({ x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius });
  }
  return out;
}

/** Circles closer than this share of their radius, centre to centre, are one outline; so are only radii within this share of each other. */
const ZONE_MERGE = 0.5;

/**
 * The circles a selection is guarding, for the outlines the app draws while those units are selected. Circles that nearly coincide are drawn once (a squad told to guard one spot holds a circle
 * per unit, a few steps apart, and eighteen of them hid the fight): at the middle of their centres, with the widest of their radii. Circles well apart stay apart.
 */
export function zonesOf(inspect: readonly { zone?: { x: number; y: number; radius: number } }[]): { x: number; y: number; radius: number }[] {
  const groups: { first: { x: number; y: number; radius: number }; x: number; y: number; radius: number; n: number }[] = [];
  for (const { zone: z } of inspect) {
    if (z === undefined) continue;
    const g = groups.find(({ first: f }) => Math.hypot(z.x - f.x, z.y - f.y) <= ZONE_MERGE * Math.max(z.radius, f.radius) && Math.min(z.radius, f.radius) >= ZONE_MERGE * Math.max(z.radius, f.radius));
    if (g === undefined) groups.push({ first: z, x: z.x, y: z.y, radius: z.radius, n: 1 });
    else { g.x += z.x; g.y += z.y; g.n++; g.radius = Math.max(g.radius, z.radius); }
  }
  return groups.map((g) => ({ x: g.x / g.n, y: g.y / g.n, radius: g.radius }));
}

/**
 * The circles a plain click would guard while Guard Area waits (or a press has not yet become a drag): one per distinct point-guard radius among the selected units
 * (`guardRadius`, what the sim's guard state scans), centred on the ground point.
 */
export function pointGuardCircles(center: Pt, inspect: readonly { guardRadius?: number }[]): { x: number; y: number; radius: number }[] {
  const radii = new Set<number>();
  for (const i of inspect) if (i.guardRadius !== undefined && i.guardRadius > 0) radii.add(Math.round(i.guardRadius));
  return [...radii].sort((a, b) => b - a).map((radius) => ({ x: center.x, y: center.y, radius }));
}
