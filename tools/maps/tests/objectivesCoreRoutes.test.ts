import { describe, expect, it } from 'vitest';
import { checkCoreMap, readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Host } from '../../../packages/mapkit/cli/u2050Host';
import { cannonReaches, freeGroundRoute, neighbourPairs, OBJECTIVE_RULES, objectiveKeyRoutes, routeClearance } from '../../../packages/mapkit/src';
import { markDecks, walkable } from '../../../packages/mapkit/src/analyze/fields';
import { createPathProbe, fromMapPack, PATH_CELL_OBSTACLE, PATH_CELL_TYPE_MASK, spawnMapObjects } from '../../../packages/sim/src';
import { dist, type Pt } from '../hero/kit';

const DEFAULT_FLOORS = { cannon: 600, droneTower: 300 } as const;
// Drawn road (the map's `roads`, what a player sees) inside each structure's firing zone, world units (solar.io, 2026-12-14: "we want it to attack people who go by"). Measured with the cannon at its
// 120-480 ring: the least on any map is Coldwater's 521, then Ironvale's 650 and Hollow Pines' 734; the towers' least are Hollow Pines' 326, Coldwater's 329 and Brightmesa's 336.
const DEFAULT_ROAD_FLOORS = { cannon: 600, droneTower: 300 } as const;
const ROAD_FLOORS: Partial<Record<string, Partial<typeof DEFAULT_ROAD_FLOORS>>> = {
  coldwater: { cannon: 500 }, // The cannons keep their bays 348 from the road so the shore route keeps its full width (see `coldwater` below); the road still passes through their ring, and solar.io checked it in play.
};
// These shore/causeway sites must keep their existing roads and the full five-cell corridor. A tower 110 off the straight route covers 284.956 units.
const SHORE_TOWER_MINIMUM = 280;
const CORE = {
  ashgrove: { ...DEFAULT_FLOORS, width: 5 }, // The shifted underpass decks let both armed roles meet the standard floors.
  brightmesa: { ...DEFAULT_FLOORS, droneTower: SHORE_TOWER_MINIMUM, width: 5 },
  'calder-ford': { ...DEFAULT_FLOORS, width: 17 / 3 },
  coldwater: { ...DEFAULT_FLOORS, cannon: 525, width: 5 }, // A wider footprint at the in-range shore site narrows the route; keep the existing full width.
  'hollow-pines': { ...DEFAULT_FLOORS, width: 5 },
  hollowmere: { ...DEFAULT_FLOORS, droneTower: SHORE_TOWER_MINIMUM, width: 5 },
  ironvale: { ...DEFAULT_FLOORS, width: 17 / 3 },
  marrowdyke: { ...DEFAULT_FLOORS, droneTower: SHORE_TOWER_MINIMUM, width: 5 },
  redcut: { ...DEFAULT_FLOORS, width: 5 },
  saltreach: { ...DEFAULT_FLOORS, width: 5 },
} as const;
const index = readCoreIndex();
const palette = loadPalette('u2050');

describe.each(Object.keys(CORE) as (keyof typeof CORE)[])('%s armed objectives on key routes', (slug) => {
  const run = checkCoreMap(slug, index.maps[slug]);

  it('meets its per-structure coverage floors and keeps pad, dock and objective spacing', async () => {
    const { compiled, report } = await run;
    const o = report.objectives!;
    const starts = compiled.map.startPositions;
    const docks = compiled.map.objects.filter((p) => p.object === palette.supply.main);
    const armed = o.instances.filter((p) => p.role === 'cannon' || p.role === 'droneTower');
    expect(armed.length).toBe(starts.length === 6 ? 6 : 4);
    expect(docks.length).toBeGreaterThan(0);
    for (const p of armed) {
      const role = p.role as keyof typeof DEFAULT_FLOORS;
      const label = `${role} at ${p.pos}`;
      const routes = p.routeCoverage ?? [];
      expect(routes.length, label).toBe(starts.length === 2 ? 1 : starts.length);
      expect(routes.every((r) => r.coverage !== null && r.distance !== null), label).toBe(true);
      expect(Math.max(...routes.map((r) => r.coverage!)), label).toBeGreaterThanOrEqual(CORE[slug][role]);
      expect(p.roadCoverage, `${label}: drawn road in its zone`).toBeGreaterThanOrEqual(ROAD_FLOORS[slug]?.[role] ?? DEFAULT_ROAD_FLOORS[role]);
      expect(o.padGap[role], label).toBeGreaterThanOrEqual(role === 'cannon' ? OBJECTIVE_RULES.cannonReach : OBJECTIVE_RULES.padMargin);
      expect(Math.min(...docks.map((d) => dist(p.pos, [d.position[0], d.position[1]]))), label).toBeGreaterThanOrEqual(OBJECTIVE_RULES.supplyGap);
      expect(Math.min(...o.instances.filter((q) => q !== p).map((q) => dist(p.pos, q.pos))), label).toBeGreaterThanOrEqual(OBJECTIVE_RULES.apart);
    }
  });

  it('keeps the key routes wide with all live footprints and keeps the recorded cannon-free detours', async () => {
    const { compiled, report } = await run;
    const source = fromMapPack(compiled.mapInput());
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const world = u2050Host().world(source);
    spawnMapObjects(world, source);
    const grid = world.services.pathfinder.debugGrid();
    expect([grid.cols, grid.rows]).toEqual([probe.grid.cols, probe.grid.rows]);
    const field = routeClearance(grid.cols, grid.rows, (c) => walkable(probe, c) && (grid.cells[c]! & PATH_CELL_TYPE_MASK) !== PATH_CELL_OBSTACLE);
    const starts = compiled.map.startPositions as Pt[];
    const boundary = compiled.map.boundaries[0]!;
    const routes = objectiveKeyRoutes(probe, starts, [boundary[0] * 10, boundary[1] * 10]);
    expect(routes.length).toBe(starts.length === 2 ? 1 : starts.length);
    for (const r of routes) {
      expect(r.points?.length ?? 0).toBeGreaterThan(1);
      const width = Math.min(...r.points!.map(([x, y]) => 2 * field[probe.cellOf(x, y)]! - 1));
      expect(width + 1e-9, `start ${r.from} to ${r.to}`).toBeGreaterThanOrEqual(CORE[slug].width);
    }
    const reaches = cannonReaches(report.objectives!, palette.objectiveRules);
    const forced = neighbourPairs(starts).filter(([i, j]) => !freeGroundRoute(probe, starts[i]!, starts[j]!, reaches, field));
    expect(forced).toEqual([]);
  });
});

it('leaves First Light without armed objectives', async () => {
  const { compiled } = await checkCoreMap('s1-first-light', index.maps['s1-first-light']);
  expect(compiled.map.objects.filter((o) => o.object === palette.objectives!.cannon || o.object === palette.objectives!.droneTower)).toEqual([]);
});
