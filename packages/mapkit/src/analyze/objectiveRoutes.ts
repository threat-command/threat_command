import type { MapReportRouteCoverageV0, MapReportV0, PtV0 } from '@threat-command/packs';
import type { PathProbe } from '@threat-command/sim';
import { INF, clearance, distanceFieldCells } from './fields';
import { ROUTE_MIN_CLEARANCE, locateRouteCell } from './objectives';
import type { RouteGrid } from './objectives';
import { keyRoutePairs } from './routes';

/** Centre-to-route bands in world units, not the sim's gap between object footprints. */
export const OBJECTIVE_COVERAGE_BANDS = {
  droneTower: { inner: 0, outer: 180 },
  cannon: { inner: 120, outer: 480 },
} as const;

export interface ObjectiveKeyRoute {
  /** One-based start indices, always in ascending order. */
  from: number;
  to: number;
  /** World cell centres from `from` to `to`, or null if the clearance-filtered grid disconnects the pair. */
  points: PtV0[] | null;
}

/** The analyser's ring, walked on the full-resolution field. The caller marks bridge decks on the probe before measuring clearance. */
export function objectiveKeyRoutes(
  probe: PathProbe, starts: readonly (readonly number[])[], extent: readonly [number, number], field = clearance(probe),
): ObjectiveKeyRoute[] {
  const { cols, rows } = probe.grid;
  return keyRoutesOnGrid({ cols, rows, clear: (c) => field[c]! >= ROUTE_MIN_CLEARANCE, centre: (c) => {
    const { x, y } = probe.centerOf(c);
    return [x, y];
  } }, starts.map((s) => probe.cellOf(s[0]!, s[1]!)), keyRoutePairs(starts, extent));
}

/** Walk the same distance metric on the analyser's probe or the generator's pre-resource grid. */
export function keyRoutesOnGrid(grid: Pick<RouteGrid, 'cols' | 'rows' | 'clear' | 'centre'>, startCells: readonly number[], pairs: readonly [number, number][]): ObjectiveKeyRoute[] {
  const { cols, rows } = grid;
  const cells = startCells.map((c) => locateRouteCell(grid, c));
  const routes: ObjectiveKeyRoute[] = [];
  const bySource = new Map<number, ObjectiveKeyRoute[]>();
  for (const [i, j] of pairs) {
    const pair: ObjectiveKeyRoute = { from: i + 1, to: j + 1, points: null };
    routes.push(pair);
    const source = cells[pair.from - 1]!;
    if (source < 0 || cells[pair.to - 1]! < 0) continue;
    const sameSource = bySource.get(source);
    if (sameSource === undefined) bySource.set(source, [pair]);
    else sameSource.push(pair);
  }

  const predecessor = new Int32Array(cols * rows);
  for (const [source, pairs] of bySource) {
    const distances = distanceFieldCells(cols, rows, grid.clear, source, predecessor);
    for (const pair of pairs) {
      const target = cells[pair.to - 1]!;
      if (distances[target]! >= INF) continue;
      const points: PtV0[] = [];
      for (let c = target; c >= 0; c = predecessor[c]!) {
        points.push(grid.centre(c));
      }
      pair.points = points.reverse();
    }
  }
  return routes;
}

/** Length of a segment (0..length) inside a disc whose centre projects to `along` on its line. */
function discLength(length: number, along: number, across2: number, radius: number): number {
  const half2 = radius * radius - across2;
  if (half2 <= 0) return 0;
  const half = Math.sqrt(half2);
  return Math.max(0, Math.min(length, along + half) - Math.max(0, along - half));
}

/** The length of the drawn roads (the compiled map's `roads`, one segment each) inside a firing zone: the outer disc minus the inner one about `pos`. Overlapping roads each count. */
export function measureRoadCoverage(
  roads: readonly { from: readonly number[]; to: readonly number[] }[], pos: Readonly<PtV0>, { inner, outer }: { inner: number; outer: number },
): number {
  let coverage = 0;
  for (const road of roads) {
    const dx = road.to[0]! - road.from[0]!;
    const dy = road.to[1]! - road.from[1]!;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length === 0) continue;
    const x = pos[0] - road.from[0]!;
    const y = pos[1] - road.from[1]!;
    const along = (x * dx + y * dy) / length;
    const across = (x * dy - y * dx) / length;
    coverage += discLength(length, along, across * across, outer) - discLength(length, along, across * across, inner);
  }
  return coverage;
}

/** Clip the route polyline against the outer disc minus the inner one, and find the minimum centre-to-segment distance. */
export function measureRouteCoverage(
  route: ObjectiveKeyRoute, pos: Readonly<PtV0>, { inner, outer }: { inner: number; outer: number },
): MapReportRouteCoverageV0 {
  const { from, to, points } = route;
  const first = points?.[0];
  if (points === null || first === undefined) return { from, to, coverage: null, distance: null };
  let coverage = 0;
  const fx = pos[0] - first[0];
  const fy = pos[1] - first[1];
  let distance = Math.sqrt(fx * fx + fy * fy);
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length === 0) continue;
    const x = pos[0] - ax;
    const y = pos[1] - ay;
    const along = (x * dx + y * dy) / length;
    const across = (x * dy - y * dx) / length;
    const across2 = across * across;
    const offEnd = along - Math.max(0, Math.min(length, along));
    distance = Math.min(distance, Math.sqrt(across2 + offEnd * offEnd));
    coverage += discLength(length, along, across2, outer) - discLength(length, along, across2, inner);
  }
  return { from, to, coverage, distance };
}

/** A route passes with a Drone Tower holding this much of it inside its circle (the fallback floor of generator 1.10.0's armed-site planner), or a cannon holding `CANNON_FLOOR` inside its ring. */
export const TOWER_FLOOR = 200;
export const CANNON_FLOOR = 450;

/**
 * The route-objective check of solar.io's ask (2026-12-14: "the drone tower and cannon need to be right on key paths to be effective"), the generated-map twin of the core maps' test: the
 * neighbouring pairs (`"1-2"`, ascending) whose route no armed structure covers. Pairs the analyser could not route are not counted (the analyser errors on those itself). A pure function
 * of the analyser's `objectives` section, shared by the fuzz gate, the generator's retry ranking and the analyser's `objective-route-uncovered` warning.
 */
export function uncoveredRoutes(objectives: MapReportV0['objectives']): string[] {
  const armed = (objectives?.instances ?? []).filter((i) => i.role === 'cannon' || i.role === 'droneTower');
  const pairs = new Map<string, boolean>();
  for (const inst of armed) {
    const floor = inst.role === 'cannon' ? CANNON_FLOOR : TOWER_FLOOR;
    for (const r of inst.routeCoverage ?? []) {
      if (r.coverage === null) continue;
      const key = `${r.from}-${r.to}`;
      pairs.set(key, (pairs.get(key) ?? false) || r.coverage >= floor);
    }
  }
  return [...pairs].filter(([, covered]) => !covered).map(([k]) => k);
}
