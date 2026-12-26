// A path probe over a `MapSource`: the sim's own classification, zones and A* (the same classes `pathfinder` uses), without a world, for tools that must ask the
// pathfinder a question about a map (the map analyser and the map compiler's AI derivation, docs/plans/maps-2050.md 4.4 and 4.5). Nothing here re-implements a
// search: it builds a `PathGrid`, runs `classifyGrid`, `Zones` and `AStar` as `path/queue.ts` does for a move request of a ground vehicle, and reports what they say.
// Added for @threat-command/mapkit with no change to any existing behaviour.

import type { MapSource, Vec2 } from '../contracts';
import { createTerrain } from '../map/terrain';
import { AStar, NO_ATTACK, SEARCH_CELL_CAP } from './astar';
import type { SearchEnv } from './astar';
import { classifyGrid } from './classify';
import { footprintOf } from './goalCells';
import { CELL_SIZE, PATH_CELL_CLEAR, PathGrid, SURFACE_GROUND } from './grid';
import { PathLayers } from './layers';
import { Zones } from './zones';

export interface ProbeSearch {
  /** `found`: a path exists within the cap; `exhausted`: the search hit `SEARCH_CELL_CAP` cells; `failed`: no path. */
  status: 'found' | 'exhausted' | 'failed' | 'unreachable' | 'bad-endpoint';
  /** Cells the search touched (the budget the real pathfinder spends, cap `SEARCH_CELL_CAP`). */
  cellsTouched: number;
  /** Cell centres from start to goal, world units (empty unless found). */
  points: Vec2[];
  /** The route's cost in world units: the A* cost to the goal (10 per orthogonal step, 14 per diagonal). */
  length: number;
}

export interface PathProbe {
  readonly grid: PathGrid;
  readonly zones: Zones;
  readonly map: MapSource;
  /** The grid cell index of a world point. */
  cellOf(x: number, y: number): number;
  /** True when the cell at the world point is clear ground (not cliff, water or obstacle) and inside the grid. */
  isClear(x: number, y: number): boolean;
  /** World centre of a cell index. */
  centerOf(cell: number): Vec2;
  /** Zone test for a ground vehicle: could it in principle get from a to b. */
  reachable(a: Vec2, b: Vec2): boolean;
  /** The real A* (cap `SEARCH_CELL_CAP`) for a ground vehicle of footprint `diameterCells` (default 6, the game's `vehiclePathfindDiameter`). */
  search(a: Vec2, b: Vec2, diameterCells?: number): ProbeSearch;
}

export const SEARCH_CAP = SEARCH_CELL_CAP;

export function createPathProbe(map: MapSource): PathProbe {
  // persist: immutable - the map tools' probe: not part of a world
  const terrain = createTerrain(map);
  const grid = new PathGrid(map);
  classifyGrid(grid, map, terrain);
  // the map's bridges are layers of the grid, as the world's pathfinder adds them (a river a bridge crosses is not a wall to the zones and the search)
  const layers = new PathLayers(grid, (x, y) => terrain.heightAt(x, y));
  if (terrain.bridges !== undefined) for (const b of terrain.bridges.bridges) layers.add(b);
  const zones = new Zones(grid);
  zones.refreshIfDirty();
  const env: SearchEnv = { grid, zones, unit: () => undefined, relationship: () => 'enemies', groundHeight: (x, y) => terrain.heightAt(x, y) };
  // persist: immutable - the map tools' probe: not part of a world
  const searcher = new AStar(env);

  const cellOf = (x: number, y: number): number => grid.index(grid.cellX(x), grid.cellY(y));
  const inside = (x: number, y: number): boolean => grid.contains(grid.cellX(x), grid.cellY(y));
  const centerOf = (cell: number): Vec2 => ({ x: grid.worldX(grid.cxOf(cell), true), y: grid.worldY(grid.cyOf(cell), true) });

  return {
    grid, zones, map, cellOf, centerOf,
    isClear: (x, y) => inside(x, y) && grid.type[cellOf(x, y)] === PATH_CELL_CLEAR,
    reachable(a, b) {
      if (!inside(a.x, a.y) || !inside(b.x, b.y)) return false;
      return zones.reachable(SURFACE_GROUND, cellOf(a.x, a.y), cellOf(b.x, b.y));
    },
    search(a, b, diameterCells = 6) {
      if (!inside(a.x, a.y) || !inside(b.x, b.y)) return { status: 'bad-endpoint', cellsTouched: 0, points: [], length: 0 };
      const start = cellOf(a.x, a.y);
      const goal = cellOf(b.x, b.y);
      if (!zones.reachable(SURFACE_GROUND, start, goal)) return { status: 'unreachable', cellsTouched: 0, points: [], length: 0 };
      const fp = footprintOf(null, diameterCells);
      searcher.begin({
        surfaces: SURFACE_GROUND, start, goal, radius: fp.radius, center: fp.center, isHuman: true, self: null, attackDistance: NO_ATTACK,
        ignoreObstacle: 0, avoid: null, tunneling: false, accept: null, cellCap: SEARCH_CELL_CAP,
      });
      let status = searcher.run(SEARCH_CELL_CAP);
      while (status === 'running') status = searcher.run(SEARCH_CELL_CAP);
      const cellsTouched = searcher.cellsTouched;
      if (status !== 'found') return { status: status === 'exhausted' ? 'exhausted' : 'failed', cellsTouched, points: [], length: 0 };
      const chain = searcher.chain(searcher.endCell);
      const points: Vec2[] = chain.map((c) => ({ x: grid.worldX(grid.cxOf(c), fp.center), y: grid.worldY(grid.cyOf(c), fp.center) }));
      // the search's own cost (10 per orthogonal step, 14 per diagonal): the chain's cells skip along straight runs, so its polyline is not the route's length
      const length = searcher.costOf(searcher.endCell);
      return { status: 'found', cellsTouched, points, length };
    },
  };
}

export { CELL_SIZE as PROBE_CELL_SIZE };
