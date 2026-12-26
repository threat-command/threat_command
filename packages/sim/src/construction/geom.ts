// 2D footprint overlap tests for placement and position finding (EA `PartitionManager::geomCollidesWithGeom`, 2D).
// Geometries are circles (sphere and cylinder, radius = major radius) or rotated rectangles (box: major radius along the
// object's x axis, minor along y, yaw counter-clockwise). Heights are ignored: every caller here asks about ground footprints.
// Pure functions over numbers; trig comes from the deterministic `dmath` through `move/trig`.

import type { Geometry } from '../contracts';
import { cos, sin } from '../move/trig';

/** EA `GeometryInfo::expandFootprint`: both radii grow by `amount`. */
export function expandFootprint(g: Geometry, amount: number): Geometry {
  return { shape: g.shape, majorRadius: g.majorRadius + amount, minorRadius: g.minorRadius + amount, height: g.height };
}

/** Local-frame coordinates of the point (px, py) relative to a box at (cx, cy) with the given yaw. */
function toLocal(cx: number, cy: number, yaw: number, px: number, py: number): { x: number; y: number } {
  const c = cos(yaw);
  const s = sin(yaw);
  const dx = px - cx;
  const dy = py - cy;
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

function circleCircle(ax: number, ay: number, ar: number, bx: number, by: number, br: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const r = ar + br;
  return dx * dx + dy * dy < r * r;
}

function circleBox(cx: number, cy: number, r: number, bx: number, by: number, bg: Geometry, yaw: number): boolean {
  const l = toLocal(bx, by, yaw, cx, cy);
  const qx = Math.max(-bg.majorRadius, Math.min(bg.majorRadius, l.x));
  const qy = Math.max(-bg.minorRadius, Math.min(bg.minorRadius, l.y));
  const dx = l.x - qx;
  const dy = l.y - qy;
  return dx * dx + dy * dy < r * r;
}

/** Separating-axis test of two rotated rectangles: the four edge normals. */
function boxBox(ax: number, ay: number, ag: Geometry, ayaw: number, bx: number, by: number, bg: Geometry, byaw: number): boolean {
  const axes: [number, number][] = [
    [cos(ayaw), sin(ayaw)], [-sin(ayaw), cos(ayaw)],
    [cos(byaw), sin(byaw)], [-sin(byaw), cos(byaw)],
  ];
  const dx = bx - ax;
  const dy = by - ay;
  const radius = (g: Geometry, yaw: number, nx: number, ny: number): number => {
    const c = cos(yaw);
    const s = sin(yaw);
    return g.majorRadius * Math.abs(nx * c + ny * s) + g.minorRadius * Math.abs(-nx * s + ny * c);
  };
  for (const [nx, ny] of axes) {
    const dist = Math.abs(dx * nx + dy * ny);
    if (dist >= radius(ag, ayaw, nx, ny) + radius(bg, byaw, nx, ny)) return false;
  }
  return true;
}

/** True when the 2D footprints overlap (touching does not count). */
export function geomCollides(ax: number, ay: number, ag: Geometry, ayaw: number, bx: number, by: number, bg: Geometry, byaw: number): boolean {
  const aBox = ag.shape === 'box';
  const bBox = bg.shape === 'box';
  if (!aBox && !bBox) return circleCircle(ax, ay, ag.majorRadius, bx, by, bg.majorRadius);
  if (aBox && bBox) return boxBox(ax, ay, ag, ayaw, bx, by, bg, byaw);
  if (aBox) return circleBox(bx, by, bg.majorRadius, ax, ay, ag, ayaw);
  return circleBox(ax, ay, ag.majorRadius, bx, by, bg, byaw);
}
