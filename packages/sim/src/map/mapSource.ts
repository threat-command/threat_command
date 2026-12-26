// `MapSource` helpers (plan section 8). The interface itself lives in contracts.ts.
//
// Sample-grid convention (documented in docs/components/map-source.md): sample (i, j) sits at world
// (fullExtent.lo.x + 10 i, fullExtent.lo.y + 10 j). A pathfinding cell (cx, cy) spans samples (cx, cy) to
// (cx + 1, cy + 1); its stored cliff bit is `cliff(cx, cy)`. The sample grid is therefore one larger than the
// cell grid in each axis.

import type { MapSource, Vec2 } from '../contracts';

export type { MapSource, WaterArea, MapPlacement, MapWaypoint, Terrain } from '../contracts';

/** World units between height samples and the size of a pathfinding cell. */
export const MAP_CELL = 10;

/** Pathfinding cells in each axis (the sample grid minus one). */
export function mapCells(map: MapSource): { cols: number; rows: number } {
  return { cols: map.samples.x - 1, rows: map.samples.y - 1 };
}

/** World position of height sample (i, j). */
export function sampleWorld(map: MapSource, i: number, j: number): Vec2 {
  return { x: map.fullExtent.lo.x + MAP_CELL * i, y: map.fullExtent.lo.y + MAP_CELL * j };
}

/**
 * Checks the invariants the terrain and pathfinder rely on. Returns the list of problems (empty when valid):
 * a sample grid of at least 2 x 2, a full extent that is the sample grid, and a playable extent inside it.
 */
export function mapProblems(map: MapSource): string[] {
  const out: string[] = [];
  const { x: sx, y: sy } = map.samples;
  if (!Number.isInteger(sx) || !Number.isInteger(sy) || sx < 2 || sy < 2) out.push(`samples must be integers >= 2, got ${sx} x ${sy}`);
  const { lo, hi } = map.fullExtent;
  if (hi.x - lo.x !== MAP_CELL * (sx - 1) || hi.y - lo.y !== MAP_CELL * (sy - 1)) out.push('fullExtent must span exactly (samples - 1) * 10 units');
  const e = map.extent;
  if (e.lo.x < lo.x || e.lo.y < lo.y || e.hi.x > hi.x || e.hi.y > hi.y) out.push('extent must lie inside fullExtent');
  if (e.lo.x >= e.hi.x || e.lo.y >= e.hi.y) out.push('extent must be non-empty');
  return out;
}

/** Throws when the map breaks the invariants above. */
export function assertMap(map: MapSource): void {
  const problems = mapProblems(map);
  if (problems.length > 0) throw new Error(`invalid MapSource "${map.id}": ${problems.join('; ')}`);
}

/** Named waypoint, or undefined. */
export function waypoint(map: MapSource, name: string): MapSource['waypoints'][number] | undefined {
  return map.waypoints.find((w) => w.name === name);
}

export type { Vec2 };
