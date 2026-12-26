import { describe, expect, it } from 'vitest';
import { createPathProbe } from '@threat-command/sim';
import type { MapSource } from '@threat-command/sim';
import type { PtV0 } from '@threat-command/packs';
import { OBJECTIVE_COVERAGE_BANDS, measureObjectives, measureRoadCoverage, measureRouteCoverage, objectiveKeyRoutes, objectivesLines } from '../src';
import { INF, distanceField, distanceFieldCells, markDecks } from '../src/analyze/fields';

const extent = [400, 300] as const;
const lo = { x: 0, y: 0 };
const hi = { x: extent[0], y: extent[1] };
const flat: MapSource = {
  id: 'test.key-routes', cellSize: 10, samples: { x: 41, y: 31 }, extent: { lo, hi }, fullExtent: { lo, hi },
  height: () => 20, cliff: () => false, water: [], placements: [], waypoints: [],
};

describe('shortest objective routes', () => {
  it('uses the playable-centre ring with stable angular ties and canonical one-based pair directions', () => {
    const starts = [[220, 150], [210, 220], [320, 190], [310, 150]];
    const routes = objectiveKeyRoutes(createPathProbe(flat), starts, extent);
    expect(routes.map(({ from, to }) => [from, to])).toEqual([[1, 4], [3, 4], [2, 3], [1, 2]]);
    expect(routes[0]?.points?.[0]).toEqual([225, 155]);
    expect(routes[0]?.points?.at(-1)).toEqual([315, 155]);
  });

  it('reports the 2p pair once, relocates a narrow endpoint, and keeps the full-res knight step', () => {
    expect(objectiveKeyRoutes(createPathProbe(flat), [[5, 5], [45, 35]], extent)).toEqual([
      { from: 1, to: 2, points: [[25, 25], [45, 35]] },
    ]);
  });

  it('rejects a narrow opening in the ordinary distance field but crosses the marked deck', () => {
    const bridge = { template: 'test.bridge', from: { x: 145, y: 205 }, to: { x: 245, y: 205 }, scale: 1, minY: -35, maxY: 35 };
    const probe = createPathProbe({ ...flat, cliff: (x, y) => x === 19 && (y < 13 || y > 17), bridges: [bridge] });
    const starts: PtV0[] = [[105, 205], [305, 205]];
    expect(distanceField(probe, probe.cellOf(105, 205))[probe.cellOf(305, 205)]).toBeLessThan(INF);
    expect(objectiveKeyRoutes(probe, starts, extent)).toEqual([{ from: 1, to: 2, points: null }]);
    markDecks(probe, [bridge]);
    expect(objectiveKeyRoutes(probe, starts, extent)).toEqual([
      { from: 1, to: 2, points: Array.from({ length: 21 }, (_, i) => [105 + 10 * i, 205]) },
    ]);
  });

  it('records strict-relax predecessors without changing distances or cutting corners', () => {
    const clear = (cell: number) => cell !== 5;
    const predecessor = new Int32Array(12);
    const field = distanceFieldCells(4, 3, clear, 4, predecessor);
    expect(field).toEqual(distanceFieldCells(4, 3, clear, 4));
    expect(predecessor[4]).toBe(-1);
    expect(predecessor[5]).toBe(-1);
    expect(field[1]).toBe(20); // diagonal across blocked cell 5 is not allowed
    expect(predecessor[1]).toBe(0);
    expect(field[6]).toBe(40); // no knight move may jump past blocked cell 5
  });
});

describe('route coverage geometry and text', () => {
  const band = OBJECTIVE_COVERAGE_BANDS;
  const measure = (points: PtV0[] | null, pos: PtV0, role: keyof typeof band) => measureRouteCoverage({ from: 1, to: 2, points }, pos, band[role]);

  it('clips crossing segments even when both vertices are outside, and subtracts the cannon blind spot', () => {
    expect(measure([[-600, 0], [600, 0]], [0, 0], 'droneTower')).toEqual({ from: 1, to: 2, coverage: 360, distance: 0 });
    expect(measure([[-600, 0], [600, 0]], [0, 0], 'cannon')).toEqual({ from: 1, to: 2, coverage: 720, distance: 0 });
    expect(measure([[60, 0], [200, 0]], [0, 0], 'cannon')).toEqual({ from: 1, to: 2, coverage: 80, distance: 60 });
    expect(measure([[-600, 180], [600, 180]], [0, 0], 'droneTower')).toEqual({ from: 1, to: 2, coverage: 0, distance: 180 });
  });

  it('adds disjoint stretches and finds the nearest point inside a diagonal segment', () => {
    const turning = measure([[-200, 0], [200, 0], [200, 100], [-200, 100]], [0, 0], 'droneTower');
    expect(turning.coverage).toBeCloseTo(659.3325909419);
    const diagonal = measure([[-100, -100], [100, 100]], [0, 100], 'droneTower');
    expect(diagonal.coverage).toBeCloseTo(236.2401316911);
    expect(diagonal.distance).toBeCloseTo(70.7106781187);
  });

  it('distinguishes a miss or a one-point route from a disconnection in the CLI output', () => {
    expect(measure([[500, 0], [600, 0]], [0, 0], 'cannon')).toEqual({ from: 1, to: 2, coverage: 0, distance: 500 });
    expect(measure([[30, 40]], [0, 0], 'cannon')).toEqual({ from: 1, to: 2, coverage: 0, distance: 50 });
    const disconnected = measure(null, [0, 0], 'cannon');
    expect(disconnected).toEqual({ from: 1, to: 2, coverage: null, distance: null });
    const sec = measureObjectives([{ role: 'cannon', pos: [0, 0] }], [[5, 5], [45, 35]], 0, extent)!;
    sec.instances[0]!.routeCoverage = [disconnected, { ...disconnected, to: 3, coverage: 0, distance: 500 }];
    expect(objectivesLines(sec).slice(-2)).toEqual([
      '    cannon (0, 0) route 1-2: disconnected', '    cannon (0, 0) route 1-3: 0.0 covered, 500.0 from route',
    ]);
  });
});

describe('drawn road in a firing zone', () => {
  const road = (from: [number, number], to: [number, number]) => ({ from, to });
  it('sums the length of each drawn segment inside the tower disc and the cannon ring, and counts a crossing road twice', () => {
    // a tower 60 off a straight road: the chord of its 180 disc is 2 * sqrt(180^2 - 60^2) = 339.4
    expect(measureRoadCoverage([road([-400, 60], [400, 60])], [0, 0], OBJECTIVE_COVERAGE_BANDS.droneTower)).toBeCloseTo(339.4113, 3);
    // the same road cut into two segments, and a second road across it: 339.4 + 360 (a diameter) through the centre
    expect(measureRoadCoverage([road([-400, 60], [0, 60]), road([0, 60], [400, 60]), road([0, -300], [0, 300])], [0, 0], OBJECTIVE_COVERAGE_BANDS.droneTower)).toBeCloseTo(339.4113 + 360, 3);
    // the cannon ring (120 to 480): a road along its diameter loses the 240 of the hole
    expect(measureRoadCoverage([road([-700, 0], [700, 0])], [0, 0], OBJECTIVE_COVERAGE_BANDS.cannon)).toBeCloseTo(2 * (480 - 120), 6);
    // a road that misses, and none
    expect(measureRoadCoverage([road([-400, 200], [400, 200])], [0, 0], OBJECTIVE_COVERAGE_BANDS.droneTower)).toBe(0);
    expect(measureRoadCoverage([], [0, 0], OBJECTIVE_COVERAGE_BANDS.cannon)).toBe(0);
  });

  it('is printed beside the route coverage in the CLI output', () => {
    const sec = measureObjectives([{ role: 'droneTower', pos: [0, 0] }], [[5, 5], [45, 35]], 0, extent)!;
    sec.instances[0]!.roadCoverage = 339.41;
    expect(objectivesLines(sec).at(-1)).toBe('    drone (0, 0) drawn road in its zone: 339.4');
  });
});
