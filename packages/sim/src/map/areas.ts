// Map areas and waypoint paths (Milestone 6 plan 6.7, 7.1; gen.map/1 `areas`, waypoint labels and links). Pure helpers over `MapSource`, shared by the AI
// (perimeters, approach paths, guard and attack areas), the vision rules and the client. Owner: orchestrator (phase 0); WP-A adds path walking in its own files.

import type { MapArea, MapSource, MapWaypoint, Vec2 } from '../contracts';

/** The polygon trigger with this exact name, or undefined. */
export function areaByName(map: MapSource, name: string): MapArea | undefined {
  return map.areas?.find((a) => a.name === name);
}

/** True when `p` is inside the closed polygon (even-odd rule; a point on an edge counts as inside). Plain arithmetic: deterministic everywhere. */
export function pointInPolygon(p: Vec2, polygon: readonly Vec2[]): boolean {
  const n = polygon.length;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = polygon[i] as Vec2;
    const b = polygon[j] as Vec2;
    // on the edge: collinear and within the segment's box
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross === 0 && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)) return true;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The waypoints that carry `label` (`Center1`, `Flank2`, ...), in file order. */
export function waypointsWithLabel(map: MapSource, label: string): MapWaypoint[] {
  return map.waypoints.filter((w) => w.labels?.includes(label) === true);
}
