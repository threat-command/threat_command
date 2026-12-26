// Generator 1.6.0: the oriented footprint of a settlement building (docs/plans/maps-2050.md 4.11). The 1.5.0 buildings were circles (a clearance radius per class: 30 for a house, 42 for the
// larger class), which no lot between two streets could hold for a shop. A building here is the box the ruleset gives it: half extents `depth` (along the heading, which is the direction its
// front faces) by `frontage` (across it), from `tools/content/props.json` (`majorRadius`, `minorRadius`; a test keeps this table equal to the file). The clearances against roads, other
// buildings and the ground are measured from that box. Plane geometry only: IEEE basic arithmetic and `sqrt`; the one angle-to-axes conversion uses `dmath`, so every engine agrees.

import { dmath } from '@threat-command/sim';
import { nearOnSegment } from './netgeom';
import type { Pt } from './netgeom';

/** The palette classes of the settlement buildings, one template each (docs/plans/maps-2050.md 4.11). A version before 1.6.0 neither places them nor lets a generic placement scatter them. */
export const SETTLE_CLASSES = ['town-house', 'ranch', 'suburb-house', 'row-shop', 'farmhouse', 'barn'] as const;

export interface Footprint { /** Half extent along the heading (the facade faces along it). */ depth: number; /** Half extent across it. */ frontage: number }

/** The settlement buildings of the 2050 set (map-props-art.md 4.1). A template not listed here is a circle of its palette class's radius. */
export const FOOTPRINTS: Readonly<Record<string, Footprint>> = {
  'u2050.prop.TownHouse': { depth: 20, frontage: 16 },
  'u2050.prop.SuburbRanch': { depth: 17, frontage: 29 },
  'u2050.prop.SuburbHouse': { depth: 16, frontage: 24 },
  'u2050.prop.RowShop': { depth: 19, frontage: 30 },
  'u2050.prop.Farmhouse': { depth: 20, frontage: 22 },
  'u2050.prop.Barn': { depth: 26, frontage: 20 },
};

/** Radius of the circle round a footprint, rounded up: the palette class's `radius` (spacing and the coarse ground rules use it). */
export const circumRadius = (fp: Footprint): number => Math.ceil(Math.sqrt(fp.depth * fp.depth + fp.frontage * fp.frontage));

/** A footprint on the map: centre, the unit vector `u` along the heading (the facade side), half extents along `u` and along `w = (-uy, ux)`. */
export interface Box { x: number; y: number; ux: number; uy: number; hd: number; hf: number }

export function boxOf(x: number, y: number, heading: number, fp: Footprint): Box {
  return { x, y, ux: dmath.cos(heading), uy: dmath.sin(heading), hd: fp.depth, hf: fp.frontage };
}

/** The point `d` in front of the box centre (along the heading) and `s` to the side. */
export const boxPoint = (b: Box, d: number, s: number): Pt => [b.x + b.ux * d - b.uy * s, b.y + b.uy * d + b.ux * s];

export function boxCorners(b: Box): [Pt, Pt, Pt, Pt] {
  return [boxPoint(b, b.hd, b.hf), boxPoint(b, b.hd, -b.hf), boxPoint(b, -b.hd, -b.hf), boxPoint(b, -b.hd, b.hf)];
}

const toLocal = (b: Box, p: readonly number[]): Pt => {
  const dx = (p[0] as number) - b.x;
  const dy = (p[1] as number) - b.y;
  return [dx * b.ux + dy * b.uy, -dx * b.uy + dy * b.ux];
};

/** Distance from a point to the box (0 inside). */
export function pointBoxDist(b: Box, px: number, py: number): number {
  const l = toLocal(b, [px, py]);
  const ex = Math.max(Math.abs(l[0]) - b.hd, 0);
  const ey = Math.max(Math.abs(l[1]) - b.hf, 0);
  return Math.sqrt(ex * ex + ey * ey);
}

/** Distance from a segment to the box (0 when they touch or cross). */
export function segBoxDist(b: Box, a: Pt, c: Pt): number {
  const p = toLocal(b, a);
  const q = toLocal(b, c);
  // Liang-Barsky: does any part of the segment lie inside the box?
  let t0 = 0;
  let t1 = 1;
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const clip = (pk: number, qk: number): boolean => {
    if (pk === 0) return qk >= 0;
    const r = qk / pk;
    if (pk < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  if (clip(-dx, p[0] + b.hd) && clip(dx, b.hd - p[0]) && clip(-dy, p[1] + b.hf) && clip(dy, b.hf - p[1])) return 0;
  let best = Math.min(pointBoxDist(b, a[0], a[1]), pointBoxDist(b, c[0], c[1]));
  for (const cx of [-b.hd, b.hd]) for (const cy of [-b.hf, b.hf]) {
    const n = nearOnSegment([cx, cy], p, q);
    if (n.d < best) best = n.d;
  }
  return best;
}

/** Distance between two boxes (0 when they overlap or touch). */
export function boxBoxDist(a: Box, b: Box): number {
  // separating axis on the four axes: a gap of zero or more on one of them means they do not overlap
  const axes: Pt[] = [[a.ux, a.uy], [-a.uy, a.ux], [b.ux, b.uy], [-b.uy, b.ux]];
  let apart = false;
  for (const ax of axes) {
    const ra = a.hd * Math.abs(a.ux * ax[0] + a.uy * ax[1]) + a.hf * Math.abs(-a.uy * ax[0] + a.ux * ax[1]);
    const rb = b.hd * Math.abs(b.ux * ax[0] + b.uy * ax[1]) + b.hf * Math.abs(-b.uy * ax[0] + b.ux * ax[1]);
    if (Math.abs((b.x - a.x) * ax[0] + (b.y - a.y) * ax[1]) - ra - rb > 0) { apart = true; break; }
  }
  if (!apart) return 0;
  // apart: the nearest points are a corner of one and the other box
  let best = Infinity;
  for (const p of boxCorners(a)) best = Math.min(best, pointBoxDist(b, p[0], p[1]));
  for (const p of boxCorners(b)) best = Math.min(best, pointBoxDist(a, p[0], p[1]));
  return best;
}

/** The axis-aligned bounds of a box, grown by `m`. */
export function boxBounds(b: Box, m = 0): { x0: number; y0: number; x1: number; y1: number } {
  const ex = Math.abs(b.ux) * b.hd + Math.abs(b.uy) * b.hf + m;
  const ey = Math.abs(b.uy) * b.hd + Math.abs(b.ux) * b.hf + m;
  return { x0: b.x - ex, y0: b.y - ey, x1: b.x + ex, y1: b.y + ey };
}
