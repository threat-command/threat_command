// Synthetic map builders for tests and scenarios (plan 8). `flat` came with the phase 0 kernel; the rest is
// WP-B. Every builder returns a plain `MapSource`; `fromSimMap.ts` builds the same maps from `gen.sim-map/0` JSON.
//
// Conventions: cell counts are pathfinding cells (10 world units); the height-sample grid is one larger in each
// axis; sample (i, j) sits at fullExtent.lo + 10 (i, j). With `border` > 0 the full extent is `border` cells
// larger than the playable extent on every side (the playable extent always starts at world (0, 0)).

import type { MapArea, MapBridge, MapBridgeTemplate, MapPlacement, MapSource, MapWaypoint, Vec2, WaterArea } from '../contracts';

export interface MapExtras {
  id?: string;
  placements?: readonly MapPlacement[];
  waypoints?: readonly MapWaypoint[];
  /** Polygon triggers (Milestone 6). */
  areas?: readonly MapArea[];
  water?: readonly WaterArea[];
  /** Stored cliff bits; return null to derive from corner heights. Default: derive. */
  cliff?: (i: number, j: number) => boolean | null;
  /** Border cells on every side (pathfinding extent beyond the playable extent). Default 0. */
  border?: number;
  /** Milestone 3b: bridges between two points and the tower and scaffold objects of a bridge template. */
  bridges?: readonly MapBridge[];
  bridgeTemplates?: Readonly<Record<string, MapBridgeTemplate>>;
}

export interface FlatOptions {
  id?: string;
  placements?: readonly MapPlacement[];
  waypoints?: readonly MapWaypoint[];
  areas?: readonly MapArea[];
}

function positiveInt(name: string, v: number): void {
  if (!Number.isInteger(v) || v < 1) throw new Error(`${name} must be a positive integer, got ${v}`);
}

/**
 * Core builder: a map from a height function over the *playable* cell grid. `cellsX` x `cellsY` playable cells;
 * `height(i, j)` is asked for samples in [-border, cells + border] and is clamped to the grid by the caller.
 */
export function buildMap(cellsX: number, cellsY: number, height: (i: number, j: number) => number, extras: MapExtras = {}): MapSource {
  positiveInt('cellsX', cellsX);
  positiveInt('cellsY', cellsY);
  const border = extras.border ?? 0;
  if (!Number.isInteger(border) || border < 0) throw new Error(`border must be a non-negative integer, got ${border}`);
  const sx = cellsX + 1 + 2 * border;
  const sy = cellsY + 1 + 2 * border;
  // persist: immutable - map data
  const heights = new Float64Array(sx * sy);
  for (let j = 0; j < sy; j++) {
    for (let i = 0; i < sx; i++) {
      // sample (i, j) of the stored grid is playable sample (i - border, j - border), clamped to the playable grid.
      const pi = Math.min(Math.max(i - border, 0), cellsX);
      const pj = Math.min(Math.max(j - border, 0), cellsY);
      heights[j * sx + i] = height(pi, pj);
    }
  }
  const lo = { x: -10 * border, y: -10 * border };
  const hi = { x: 10 * (cellsX + border), y: 10 * (cellsY + border) };
  const cliffFn = extras.cliff;
  return {
    id: extras.id ?? `synthetic.${cellsX}x${cellsY}`,
    cellSize: 10,
    samples: { x: sx, y: sy },
    extent: { lo: { x: 0, y: 0 }, hi: { x: 10 * cellsX, y: 10 * cellsY } },
    fullExtent: { lo, hi },
    height: (i, j) => {
      const ci = Math.min(Math.max(i, 0), sx - 1);
      const cj = Math.min(Math.max(j, 0), sy - 1);
      return heights[cj * sx + ci] as number;
    },
    cliff: (i, j) => (cliffFn === undefined ? null : cliffFn(i - border, j - border)),
    water: extras.water ?? [],
    placements: extras.placements ?? [],
    waypoints: extras.waypoints ?? [],
    areas: extras.areas ?? [],
    ...(extras.bridges === undefined ? {} : { bridges: extras.bridges }),
    ...(extras.bridgeTemplates === undefined ? {} : { bridgeTemplates: extras.bridgeTemplates }),
  };
}

/**
 * A flat plane of `cellsX` x `cellsY` pathfinding cells (10 world units each) at height `z`.
 * The height-sample grid is one larger in each axis; the playable extent is [0, 10 * cells]; no border.
 * Stored cliff bits are all false (as in phase 0), so a flat map never derives a cliff.
 */
export function flat(cellsX: number, cellsY: number, z = 0, opts: FlatOptions = {}): MapSource {
  if (!Number.isInteger(cellsX) || !Number.isInteger(cellsY) || cellsX < 1 || cellsY < 1) {
    throw new Error(`flat: cells must be positive integers, got ${cellsX} x ${cellsY}`);
  }
  const hi = { x: cellsX * 10, y: cellsY * 10 };
  const water: readonly WaterArea[] = [];
  return {
    id: opts.id ?? `synthetic.flat.${cellsX}x${cellsY}`,
    cellSize: 10,
    samples: { x: cellsX + 1, y: cellsY + 1 },
    extent: { lo: { x: 0, y: 0 }, hi },
    fullExtent: { lo: { x: 0, y: 0 }, hi },
    height: () => z,
    cliff: () => false,
    water,
    placements: opts.placements ?? [],
    waypoints: opts.waypoints ?? [],
    areas: opts.areas ?? [],
  };
}

/** A map from a height function over the sample grid (`samplesX` x `samplesY` samples, so one fewer cell each way). */
export function heightField(samplesX: number, samplesY: number, fn: (i: number, j: number) => number, extras: MapExtras = {}): MapSource {
  if (!Number.isInteger(samplesX) || !Number.isInteger(samplesY) || samplesX < 2 || samplesY < 2) {
    throw new Error(`heightField: samples must be integers >= 2, got ${samplesX} x ${samplesY}`);
  }
  return buildMap(samplesX - 1, samplesY - 1, fn, extras);
}

export interface RidgeOptions extends MapExtras {
  cells: readonly [number, number];
  base: number;
  height: number;
  /** Full base width of the ridge in world units; the profile is triangular (peak on the centre line). */
  width: number;
  from: readonly [number, number];
  to: readonly [number, number];
}

/** Distance from point p to segment a-b. */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
}

/** A plane at `base` with a straight ridge of `height` (triangular profile, `width` wide) from `from` to `to`. */
export function ridge(o: RidgeOptions): MapSource {
  const half = o.width / 2;
  return buildMap(o.cells[0], o.cells[1], (i, j) => {
    const d = distToSegment(10 * i, 10 * j, o.from[0], o.from[1], o.to[0], o.to[1]);
    const k = half <= 0 ? 0 : 1 - d / half;
    return o.base + (k > 0 ? o.height * k : 0);
  }, { id: o.id ?? `synthetic.ridge.${o.cells[0]}x${o.cells[1]}`, ...extrasOf(o) });
}

export interface CliffWallOptions extends MapExtras {
  cells: readonly [number, number];
  /** Wall height above the plane (> 9.8 makes the cells beside it cliffs). */
  height: number;
  /** World x of the wall's sample column (rounded to the nearest sample column). */
  x: number;
  /** The gap spans world y in [gapFrom, gapTo]; no wall sample is raised inside it. */
  gapFrom: number;
  gapTo: number;
}

/**
 * A north-south cliff wall: the sample column nearest `x` is raised by `height` except where its world y lies in
 * [gapFrom, gapTo]. The cells touching raised samples derive as cliffs, so a gap of n * 10 units leaves n
 * unclassified cells between the cliff cells (before the cliff ring grows).
 */
export function cliffWall(o: CliffWallOptions): MapSource {
  const column = Math.round(o.x / 10);
  return buildMap(o.cells[0], o.cells[1], (i, j) => {
    if (i !== column) return 0;
    const y = 10 * j;
    return y >= o.gapFrom && y <= o.gapTo ? 0 : o.height;
  }, { id: o.id ?? `synthetic.cliffWall.${o.cells[0]}x${o.cells[1]}`, ...extrasOf(o) });
}

export interface PoolOptions extends MapExtras {
  cells: readonly [number, number];
  base: number;
  polygon: readonly (readonly [number, number])[];
  /** Water surface height; ground below it inside the polygon is under water. */
  height: number;
}

/** A plane at `base` with one water area (polygon in world units) whose surface is at `height`. */
export function pool(o: PoolOptions): MapSource {
  const polygon: Vec2[] = o.polygon.map(([x, y]) => ({ x, y }));
  return buildMap(o.cells[0], o.cells[1], () => o.base, {
    id: o.id ?? `synthetic.pool.${o.cells[0]}x${o.cells[1]}`,
    ...extrasOf(o),
    water: [{ polygon, height: o.height }, ...(o.water ?? [])],
  });
}

function extrasOf(o: MapExtras): MapExtras {
  const out: MapExtras = {};
  if (o.placements !== undefined) out.placements = o.placements;
  if (o.waypoints !== undefined) out.waypoints = o.waypoints;
  if (o.water !== undefined) out.water = o.water;
  if (o.cliff !== undefined) out.cliff = o.cliff;
  if (o.border !== undefined) out.border = o.border;
  if (o.bridges !== undefined) out.bridges = o.bridges;
  if (o.bridgeTemplates !== undefined) out.bridgeTemplates = o.bridgeTemplates;
  return out;
}
