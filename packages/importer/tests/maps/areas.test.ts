// Polygon triggers into gen.map/1 `areas` (Milestone 6 plan 7.3 item 5): the perimeters, the combat zone and the water areas, first name wins,
// degenerate polygons dropped and counted. Synthetic polygons built here (no map file).
import { parseIni } from '@threat-command/formats';
import type { RawPolygon } from '@threat-command/formats';
import { validateMap } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { convertAreas } from '../../src/maps/areas';
import { convertRawMap } from '../../src/maps/convertRaw';
import type { RawMapContext } from '../../src/maps/convertRaw';
import { parseMapIni } from '../../src/maps/water';
import { parseTerrainDocs } from '../../src/maps/terrainTypes';
import { polygon, rawMap } from './rawFixture';

const square = (name: string, x: number, y: number, over: Partial<RawPolygon> = {}): RawPolygon => ({
  name, layerName: '', id: 1, isWater: false, isRiver: false, riverStart: 0,
  points: [[x, y, 0], [x + 100, y, 0], [x + 100, y + 100, 0], [x, y + 100, 0]], ...over,
});

describe('convertAreas', () => {
  it('keeps the perimeters, the combat zone and water areas in file order, with x and y only, and marks water and rivers', () => {
    const { areas, dropped } = convertAreas({
      polygons: [
        square('InnerPerimeter1', 0, 0),
        square('OuterPerimeter1', -50, -50),
        square('CombatZone', 300, 300),
        square('Lake', 500, 0, { isWater: true }),
        square('Creek', 700, 0, { isWater: true, isRiver: true, riverStart: 1 }),
      ],
    });
    expect(areas.map((a) => [a.name, a.water, a.river])).toEqual([
      ['InnerPerimeter1', false, false], ['OuterPerimeter1', false, false], ['CombatZone', false, false], ['Lake', true, false], ['Creek', true, true],
    ]);
    expect(areas[0]!.points).toEqual([[0, 0], [100, 0], [100, 100], [0, 100]]);
    expect(areas[1]!.points[0]).toEqual([-50, -50]);
    expect(dropped).toEqual({ unnamed: 0, duplicate: 0, fewPoints: 0 });
  });

  it('a repeated name keeps the first polygon (a script finds the first), reports it, and counts the drop', () => {
    const out = convertAreas({ polygons: [square('CombatZone', 0, 0), square('CombatZone', 900, 900)] });
    expect(out.areas).toHaveLength(1);
    expect(out.areas[0]!.points[0]).toEqual([0, 0]);
    expect(out.dropped.duplicate).toBe(1);
    expect(out.diagnostics.map((d) => d.code)).toEqual(['area-duplicate']);
  });

  it('an unnamed polygon and a line of two points are not areas', () => {
    const out = convertAreas({ polygons: [square('', 0, 0), square('Line', 0, 0, { points: [[0, 0, 0], [5, 5, 0]] }), square('Ok', 0, 0)] });
    expect(out.areas.map((a) => a.name)).toEqual(['Ok']);
    expect(out.dropped).toEqual({ unnamed: 1, duplicate: 0, fewPoints: 1 });
  });

  it('a river flag on a polygon that is not water is not carried (the validator: a river is a water area)', () => {
    const out = convertAreas({ polygons: [square('Odd', 0, 0, { isRiver: true })] });
    expect(out.areas[0]).toMatchObject({ water: false, river: false });
  });
});

describe('convertRawMap writes gen.map/2 (gen.map/1 plus the civilian player)', () => {
  const terrainDefs = parseTerrainDocs([parseIni('Terrain GrassA\n Texture = grassa.tga\n Class = GRASS\nEnd\n', 't.ini')]).defs;
  const ctx: RawMapContext = {
    folder: 'Sample Map', text: null, terrainDefs,
    objects: { canonical: () => null, kindOf: () => [] },
    factions: new Map(),
    waterDefaults: { minOpacity: 1, transparentDepth: 3, standingColor: [1, 1, 1], standingTexture: null, additive: false, radarColor: [0, 0, 1] },
    mapIni: parseMapIni(undefined),
    waterTexture: () => null,
    macroTexture: 'textures/x.png',
  };

  it('the document is schema gen.map/3, carries the areas, validates, and a water polygon is both a waterArea and an area', () => {
    const raw = rawMap();
    raw.polygons = [polygon('Lake', false, 86), square('InnerPerimeter1', 0, 0)];
    const out = convertRawMap(raw, ctx);
    expect(out.map.schema).toBe('gen.map/3');
    expect(out.map.civilianPlayer).toBeNull(); // no player of this map has a civilian faction
    expect(out.map.areas.map((a) => [a.name, a.water])).toEqual([['Lake', true], ['InnerPerimeter1', false]]);
    expect(out.map.waterAreas.map((w) => w.name)).toEqual(['Lake']);
    expect(out.stats.areas).toBe(2);
    expect(validateMap(out.map)).toMatchObject({ ok: true });
  });
});
