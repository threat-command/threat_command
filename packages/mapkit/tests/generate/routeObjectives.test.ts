import { describe, expect, it } from 'vitest';
import type { MapReportV0 } from '@threat-command/packs';
import { CANNON_FLOOR, TOWER_FLOOR, uncoveredRoutes } from '../../src/generate/routeObjectives';

type Section = NonNullable<MapReportV0['objectives']>;
const inst = (role: Section['instances'][number]['role'], routeCoverage: { from: number; to: number; coverage: number | null }[]): Section['instances'][number] =>
  ({ role, pos: [0, 0], routeCoverage: routeCoverage.map((r) => ({ ...r, distance: 10 })) });
const section = (instances: Section['instances']): MapReportV0['objectives'] => ({ instances } as MapReportV0['objectives']);

describe('uncoveredRoutes', () => {
  it('a route passes with a tower at its floor or a cannon at its floor, and nothing under them', () => {
    const s = section([
      inst('droneTower', [{ from: 1, to: 2, coverage: TOWER_FLOOR }, { from: 2, to: 3, coverage: TOWER_FLOOR - 1 }, { from: 1, to: 3, coverage: 0 }]),
      inst('cannon', [{ from: 1, to: 2, coverage: 0 }, { from: 2, to: 3, coverage: CANNON_FLOOR }, { from: 1, to: 3, coverage: CANNON_FLOOR - 1 }]),
    ]);
    expect([TOWER_FLOOR, CANNON_FLOOR]).toEqual([200, 450]);
    expect(uncoveredRoutes(s)).toEqual(['1-3']);
  });
  it('a cannon under its floor does not pass, and other roles and unrouted pairs are ignored', () => {
    const s = section([
      inst('droneTower', [{ from: 1, to: 2, coverage: 300 }, { from: 2, to: 3, coverage: null }]),
      inst('factory', [{ from: 3, to: 4, coverage: 9999 }]),
    ]);
    expect(uncoveredRoutes(s)).toEqual([]);
    expect(uncoveredRoutes(section([inst('cannon', [{ from: 1, to: 2, coverage: 449 }])]))).toEqual(['1-2']);
  });
  it('a map with no objectives section or no armed structures has no uncovered route to report', () => {
    expect(uncoveredRoutes(undefined)).toEqual([]);
    expect(uncoveredRoutes(section([]))).toEqual([]);
  });
});
