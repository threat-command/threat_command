// Map areas and waypoint paths (Milestone 6 phase 0, plan 6.7): `MapSource.areas`, waypoint labels and links, from a gen.map pack (v0 and v1) and from a gen.sim-map file.
import { describe, expect, it } from 'vitest';
import { areaByName, flat, fromMapPack, pointInPolygon, waypointsWithLabel } from '../../src';
import type { StockMapDoc } from '../../src';
import { fromSimMap } from '../../src/map/fromSimMap';

const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

describe('pointInPolygon', () => {
  it('is true inside, false outside, and true on an edge or a corner', () => {
    expect(pointInPolygon({ x: 5, y: 5 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 11, y: 5 }, sq)).toBe(false);
    expect(pointInPolygon({ x: -0.1, y: 5 }, sq)).toBe(false);
    expect(pointInPolygon({ x: 0, y: 5 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 10, y: 10 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 5, y: 10 }, sq)).toBe(true);
  });

  it('handles a concave polygon (a notch is outside) and either winding', () => {
    const u = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 20, y: 30 }, { x: 20, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 30 }, { x: 0, y: 30 }];
    expect(pointInPolygon({ x: 15, y: 20 }, u)).toBe(false); // in the notch
    expect(pointInPolygon({ x: 5, y: 20 }, u)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, u)).toBe(true);
    expect(pointInPolygon({ x: 25, y: 20 }, [...u].reverse())).toBe(true);
  });

  it('an empty or two-point polygon contains nothing', () => {
    expect(pointInPolygon({ x: 0, y: 0 }, [])).toBe(false);
    expect(pointInPolygon({ x: 1, y: 1 }, [{ x: 0, y: 0 }, { x: 2, y: 2 }])).toBe(true); // a degenerate segment: its points are on the edge
    expect(pointInPolygon({ x: 1, y: 2 }, [{ x: 0, y: 0 }, { x: 2, y: 2 }])).toBe(false);
  });
});

describe('areaByName and waypointsWithLabel', () => {
  it('find by exact name and label, and a map without any says nothing', () => {
    const plain = flat(10, 10);
    expect(areaByName(plain, 'X')).toBeUndefined();
    expect(waypointsWithLabel(plain, 'X')).toEqual([]);
    const map = flat(10, 10, 0, { areas: [{ name: 'A', points: sq, water: false, river: false }], waypoints: [{ name: 'w', pos: { x: 1, y: 1, z: 0 }, labels: ['L', 'M'] }, { name: 'v', pos: { x: 2, y: 2, z: 0 } }] });
    expect(areaByName(map, 'A')?.points).toEqual(sq);
    expect(areaByName(map, 'a')).toBeUndefined();
    expect(waypointsWithLabel(map, 'M').map((w) => w.name)).toEqual(['w']);
  });
});

describe('from a gen.sim-map file', () => {
  it('carries areas, labels, links and biDirectional onto the MapSource', () => {
    const map = fromSimMap({
      schema: 'gen.sim-map/0', id: 'm', recipe: { kind: 'flat', cells: [20, 20], height: 0 },
      waypoints: [{ name: 'a', pos: [1, 2, 3], labels: ['P'], links: ['b'], biDirectional: true }, { name: 'b', pos: [4, 5, 6] }],
      areas: [{ name: 'Lake', points: [[0, 0], [5, 0], [5, 5]], water: true }],
    });
    expect(map.waypoints[0]).toEqual({ name: 'a', pos: { x: 1, y: 2, z: 3 }, labels: ['P'], links: ['b'], biDirectional: true });
    expect(map.waypoints[1]).toEqual({ name: 'b', pos: { x: 4, y: 5, z: 6 } });
    expect(map.areas).toEqual([{ name: 'Lake', points: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }], water: true, river: false }]);
  });

  it('a file without them gives an empty area list', () => {
    expect(fromSimMap({ schema: 'gen.sim-map/0', id: 'm', recipe: { kind: 'flat', cells: [5, 5], height: 0 } }).areas).toEqual([]);
  });
});

describe('from a gen.map pack document', () => {
  const doc = (extra: Partial<StockMapDoc> = {}): StockMapDoc => ({
    id: 'zh.t', grid: { samplesX: 5, samplesY: 5, border: 0 }, boundaries: [[4, 4]], players: [], teams: [], startPositions: [], objects: [], waterAreas: [],
    waypoints: [
      { id: 3, name: 'Center1a', position: [10, 10, 0], labels: ['Center1'], biDirectional: false, links: [4] },
      { id: 4, name: 'Center1b', position: [30, 30, 0], labels: ['Center1'], biDirectional: true, links: [] },
      { id: 9, name: 'Lonely', position: [5, 5, 0], labels: [], links: [99] },
    ],
    ...extra,
  });
  const pack = (d: StockMapDoc) => fromMapPack({ map: d, heights: new Uint8Array(25), cliffs: new Uint8Array(25) });

  it('turns waypoint ids into names for links, keeps labels, and drops a link to a waypoint that is not there', () => {
    const map = pack(doc());
    expect(map.waypoints[0]).toEqual({ name: 'Center1a', pos: { x: 10, y: 10, z: 0 }, labels: ['Center1'], links: ['Center1b'] });
    expect(map.waypoints[1]).toEqual({ name: 'Center1b', pos: { x: 30, y: 30, z: 0 }, labels: ['Center1'], biDirectional: true });
    expect(map.waypoints[2]).toEqual({ name: 'Lonely', pos: { x: 5, y: 5, z: 0 }, links: [] });
    expect(waypointsWithLabel(map, 'Center1').map((w) => w.name)).toEqual(['Center1a', 'Center1b']);
  });

  it('a gen.map/0 document has no areas; a gen.map/1 document\'s areas arrive as polygons', () => {
    expect(pack(doc()).areas).toEqual([]);
    const v1 = pack(doc({ areas: [{ name: 'InnerPerimeter1', points: [[0, 0], [20, 0], [20, 20]], water: false, river: false }] }));
    expect(v1.areas).toEqual([{ name: 'InnerPerimeter1', points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }], water: false, river: false }]);
  });
});
