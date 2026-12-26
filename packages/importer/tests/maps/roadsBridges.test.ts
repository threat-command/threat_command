// Roads and bridges in the map conversion (Milestone 3b): Roads.ini parsing with its Default blocks, and the pairing of flagged map points into road segments and bridges the way
// `W3DRoadBuffer::addMapObjects` and `W3DBridgeBuffer::loadBridges` do it. Hand-built input only.

import { parseIni } from '@threat-command/formats';
import type { CsfTable } from '@threat-command/formats';
import { validateMap } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { convertRawMap } from '../../src/maps/convertRaw';
import type { RawMapContext } from '../../src/maps/convertRaw';
import { parseRoadDocs } from '../../src/maps/roads';
import { parseTerrainDocs } from '../../src/maps/terrainTypes';
import { parseMapIni } from '../../src/maps/water';
import { mapObject, rawMap } from './rawFixture';

const FLAG_ROAD1 = 0x2;
const FLAG_ROAD2 = 0x4;
const FLAG_BRIDGE1 = 0x10;
const FLAG_BRIDGE2 = 0x20;
const FLAG_ANGLED = 0x8;
const FLAG_JOIN = 0x80;
const FLAG_TIGHT = 0x40;

const terrainDefs = parseTerrainDocs([parseIni('Terrain GrassA\n Texture = grassa.tga\n Class = GRASS\nEnd\nTerrain RockA\n Texture = rocka.tga\n Class = ROCK\nEnd\n', 't.ini')]).defs;
const text: CsfTable = { language: 0, size: 0, get: () => undefined };

const ctx = (): RawMapContext => ({
  folder: 'Sample Map',
  text,
  terrainDefs,
  objects: { canonical: () => null, kindOf: () => [] },
  roads: {
    road: (name) => (name === 'TwoLane' ? 'zh.TwoLane' : null),
    bridge: (name) => (name === 'ArchBridge' ? 'zh.ArchBridge' : null),
  },
  factions: new Map(),
  waterDefaults: { minOpacity: 1, transparentDepth: 3, standingColor: [1, 1, 1], standingTexture: 'textures/twwater01.png', additive: false, radarColor: [0, 0, 1] },
  mapIni: parseMapIni(undefined),
  waterTexture: () => null,
  macroTexture: 'textures/tsnoiseurb.png',
});

function convert(objects: ReturnType<typeof mapObject>[]) {
  const raw = rawMap();
  raw.objects = objects;
  return convertRawMap(raw, ctx());
}

describe('Roads.ini', () => {
  const docs = [parseIni(`Road DefaultRoad\n  RoadWidth = 30.0\n  RoadWidthInTexture = 0.5\nEnd\nRoad TwoLane\n  Texture = TRTwoLane.tga\n  RoadWidthInTexture = 0.75\nEnd\nRoad Wide\n  Texture = TRWide.tga\n  RoadWidth = 60\nEnd\nBridge DefaultBridge\n  BridgeScale = 1.0\n  ScaffoldObjectName = Scaffold\nEnd\nBridge ArchBridge\n  BridgeScale = 1.5\n  BridgeModelName = CBArch\n  BridgeModelNameBroken = CBArch_R\n  TowerObjectNameFromLeft = TowerA\n  TowerObjectNameToRight = TowerB\nEnd\n`, 'Roads.ini')];
  const defs = parseRoadDocs(docs);

  it('a road takes its width and width-in-texture from the DefaultRoad block unless it says otherwise', () => {
    const two = defs.roads.find((r) => r.name === 'TwoLane');
    expect(two).toMatchObject({ texture: 'TRTwoLane.tga', width: 30, widthInTexture: 0.75 });
    const wide = defs.roads.find((r) => r.name === 'Wide');
    expect(wide).toMatchObject({ width: 60, widthInTexture: 0.5 });
  });

  it('a bridge takes the scale and scaffold of DefaultBridge, its own models, and its four towers in left/right order', () => {
    const arch = defs.bridges.find((b) => b.name === 'ArchBridge');
    expect(arch).toMatchObject({ scale: 1.5, model: 'CBArch', modelBroken: 'CBArch_R', scaffold: 'Scaffold' });
    expect(arch?.tower?.[0]).toBe('TowerA');
    expect(arch?.tower?.[3]).toBe('TowerB');
    expect(arch?.tower?.[1]).toBeUndefined();
  });
});

describe('road and bridge points', () => {
  it('pairs a first road point with the very next second point; the flags of the points become the segment', () => {
    const out = convert([
      mapObject('TwoLane', 10, 20, { flags: FLAG_ROAD1 | FLAG_ANGLED | FLAG_TIGHT }),
      mapObject('TwoLane', 110, 20, { flags: FLAG_ROAD2 | FLAG_JOIN }),
    ]);
    expect(out.map.roads).toEqual([{ type: 'zh.TwoLane', from: [10, 20], to: [110, 20], angled: [true, false], join: [false, true], tight: true }]);
    expect(out.map.deferred.roads).toBe(0);
    expect(validateMap(out.map).ok).toBe(true);
  });

  it('ignores a first point whose next object is not a second point and a lone second point, counting them', () => {
    const out = convert([
      mapObject('TwoLane', 10, 20, { flags: FLAG_ROAD1 }),
      mapObject('TwoLane', 50, 50, { flags: 0 }),
      mapObject('TwoLane', 90, 90, { flags: FLAG_ROAD2 }),
    ]);
    expect(out.map.roads).toEqual([]);
    expect(out.map.deferred.roads).toBe(2); // the lone first point and the lone second point, each counted once
  });

  it('nudges a zero-length segment by a quarter unit, as EA does', () => {
    const out = convert([
      mapObject('TwoLane', 30, 30, { flags: FLAG_ROAD1 }),
      mapObject('TwoLane', 30, 30, { flags: FLAG_ROAD2 }),
    ]);
    expect(out.map.roads[0]?.to).toEqual([30.25, 30]);
  });

  it('pairs bridge points with their name, health and template; an unpaired first point is ignored with a warning', () => {
    const out = convert([
      mapObject('ArchBridge', 100, 100, { flags: FLAG_BRIDGE1, dict: [['objectName', { type: 'ascii', value: 'Big One' }], ['objectInitialHealth', { type: 'int', value: 60 }]] }),
      mapObject('ArchBridge', 220, 100, { flags: FLAG_BRIDGE2 }),
      mapObject('ArchBridge', 400, 400, { flags: FLAG_BRIDGE1 }),
      mapObject('TwoLane', 1, 1, { flags: 0 }),
    ]);
    expect(out.map.bridges).toEqual([{ template: 'zh.ArchBridge', from: [100, 100], to: [220, 100], name: 'Big One', health: 60 }]);
    expect(out.diagnostics.some((d) => d.code === 'bridge-point-unpaired')).toBe(true);
    expect(out.map.deferred.bridges).toBe(1); // the unpaired point
  });

  it('a bridge or road name Roads.ini does not know is counted as unresolved, not drawn', () => {
    const out = convert([
      mapObject('NoSuchBridge', 100, 100, { flags: FLAG_BRIDGE1 }),
      mapObject('NoSuchBridge', 220, 100, { flags: FLAG_BRIDGE2 }),
    ]);
    expect(out.map.bridges).toEqual([]);
    expect(out.map.deferred.unresolved).toEqual([{ name: 'NoSuchBridge', count: 2 }]);
  });
});
