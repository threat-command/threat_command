import { decodePng, parseIni } from '@threat-command/formats';
import type { CsfTable } from '@threat-command/formats';
import { decodeCell, validateMap, validateMapLook } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { convertRawMap, mapIdOf, slugOf } from '../../src/maps/convertRaw';
import type { RawMapContext } from '../../src/maps/convertRaw';
import { parseTerrainDocs } from '../../src/maps/terrainTypes';
import { parseMapIni } from '../../src/maps/water';
import { H, W, blendDesc, mapObject, polygon, posTile, rawMap, waypoint } from './rawFixture';

const terrainDefs = parseTerrainDocs([parseIni('Terrain GrassA\n Texture = grassa.tga\n Class = GRASS\nEnd\nTerrain RockA\n Texture = rocka.tga\n Class = ROCK\nEnd\n', 't.ini')]).defs;
const text: CsfTable = { language: 0, size: 1, get: (k) => (k.toLowerCase() === 'map:sample' ? 'Sample Map' : undefined) };
const known = new Map([['treedogwood3', 'TreeDogwood3'], ['americacommandcenter', 'AmericaCommandCenter']]);

const ctx = (over: Partial<RawMapContext> = {}): RawMapContext => ({
  folder: 'Sample Map',
  text,
  terrainDefs,
  objects: { canonical: (n) => known.get(n.toLowerCase()) ?? null, kindOf: (c) => (c === 'AmericaCommandCenter' ? ['STRUCTURE'] : ['SHRUBBERY']) },
  factions: new Map([['factionamerica', { id: 'zh.FactionAmerica', preferredColor: '#0000ff' }], ['factionchina', { id: 'zh.FactionChina', preferredColor: '#ff8800' }]]),
  waterDefaults: { minOpacity: 1, transparentDepth: 3, standingColor: [1, 1, 1], standingTexture: 'textures/twwater01.png', additive: false, radarColor: [0, 0, 1] },
  mapIni: parseMapIni(undefined),
  waterTexture: (n) => `textures/${n.toLowerCase().replace(/\.tga$/, '')}.png`,
  macroTexture: 'textures/tsnoiseurb.png',
  ...over,
});

const read = (files: Map<string, Uint8Array>, path: string): Uint8Array => {
  const f = files.get(path);
  if (!f) throw new Error(`no file ${path}; have ${[...files.keys()].join(', ')}`);
  return f;
};
const json = (files: Map<string, Uint8Array>, path: string): any => JSON.parse(new TextDecoder().decode(read(files, path)));

describe('ids', () => {
  it('slug and id come from the folder', () => {
    expect(slugOf('Tournament Desert')).toBe('tournament-desert');
    expect(mapIdOf('Tournament Desert')).toBe('zh.tournament-desert');
    expect(slugOf('_Art Review: New  Units!')).toBe('_art-review-new-units');
  });
});

describe('convertRawMap', () => {
  const raw = rawMap({ heights: (x, y) => y * 10 + x });
  raw.objects = [
    mapObject('TreeDogwood3', 12.5, 20, { angle: 1.5, z: 2, flags: 1, dict: [['originalOwner', { type: 'ascii', value: 'teamPlayer_2' }], ['objectInitialHealth', { type: 'int', value: 50 }], ['objectName', { type: 'ascii', value: 'Boss' }], ['objectWeather', { type: 'int', value: 2 }], ['objectTime', { type: 'int', value: 1 }], ['uniqueID', { type: 'ascii', value: 'Tree 7' }], ['aaa', { type: 'real', value: Math.fround(0.1) }]] }),
    mapObject('AmericaCommandCenter', 100, 200),
    mapObject('NoSuchThing', 1, 1),
    mapObject('NoSuchThing', 2, 2),
    mapObject('Road', 3, 3, { flags: 0x2 }),
    mapObject('Road', 4, 4, { flags: 0x4 }),
    mapObject('Bridge', 5, 5, { flags: 0x10 }),
    mapObject('Scorch', 6, 6),
    mapObject('*Lights/Light', 7, 7, { dict: [['lightHeightAboveTerrain', { type: 'real', value: 5 }]] }),
    waypoint(1, 'Player_1_Start', 10, 20),
    waypoint(2, 'Player_2_Start', 30, 40),
    waypoint(3, 'Mid', 50, 60),
  ];
  raw.waypointLinks = [[1, 3], [3, 2], [3, 99]];
  raw.polygons = [polygon('Lake', false, 86), polygon('Creek', true, 4, 1)];
  const out = convertRawMap(raw, ctx({ mapIni: parseMapIni(parseIni('WaterTransparency\n TransparentWaterMinOpacity = 0.6\n TransparentWaterDepth = 8.0\nEnd\n', 'map.ini')) }));

  it('writes the five files under zh-maps/maps/<slug>/ and validates the documents', () => {
    expect([...out.files.keys()].sort()).toEqual(['zh-maps/maps/sample-map/cells.png', 'zh-maps/maps/sample-map/cliffs.png', 'zh-maps/maps/sample-map/height.png', 'zh-maps/maps/sample-map/look.json', 'zh-maps/maps/sample-map/map.json']);
    expect(validateMap(json(out.files, 'zh-maps/maps/sample-map/map.json'))).toMatchObject({ ok: true });
    expect(validateMapLook(json(out.files, 'zh-maps/maps/sample-map/look.json'))).toMatchObject({ ok: true });
    expect(out.map.heights).toBe('maps/sample-map/height.png');
    expect(out.map.cliffs).toBe('maps/sample-map/cliffs.png');
    expect(out.look.cells).toBe('maps/sample-map/cells.png');
  });

  it('map.json: grid, label, players, teams, start positions, waypoints and links', () => {
    expect(out.map).toMatchObject({
      id: 'zh.sample-map', label: 'Sample Map', weather: 'normal',
      grid: { samplesX: W, samplesY: H, cellSize: 10, heightStep: 0.625, border: 1 }, boundaries: [[3, 4]],
      players: [{ name: '', faction: null, human: false, color: null }, { name: 'Player_1', faction: 'zh.FactionAmerica', human: true, color: '#ff0000' }, { name: 'Player_2', faction: 'zh.FactionChina', human: false, color: null }],
      teams: [{ name: 'teamPlayer_1', player: 1 }, { name: 'teamPlayer_2', player: 2 }],
      startPositions: [[10, 20, 0], [30, 40, 0]],
      unmapped: [{ key: 'compression', value: 'refpack' }],
    });
    expect(out.map.waypoints).toEqual([
      { id: 1, name: 'Player_1_Start', position: [10, 20, 0], labels: [], biDirectional: false, links: [3] },
      { id: 2, name: 'Player_2_Start', position: [30, 40, 0], labels: [], biDirectional: false, links: [] },
      { id: 3, name: 'Mid', position: [50, 60, 0], labels: [], biDirectional: false, links: [2] },
    ]);
    expect(out.diagnostics.filter((d) => d.code === 'waypoint-link-unknown')).toHaveLength(1);
  });

  it('map.json: objects keep order, take team and native fields, and leave the rest verbatim and sorted', () => {
    expect(out.map.objects).toHaveLength(2);
    expect(out.map.objects[0]).toEqual({
      object: 'zh.TreeDogwood3', position: [12.5, 20, 2], angle: 1.5, team: 1, name: 'Boss', health: 50, snowModels: true, nightModels: false, mirror: true, // objectWeather 2 forces snow on, objectTime 1 forces night off
      unmapped: [{ key: 'aaa', value: 0.1 }, { key: 'uniqueID', value: 'Tree 7' }],
    });
    expect(out.map.objects[1]).toMatchObject({ object: 'zh.AmericaCommandCenter', team: 0, name: null, health: null, mirror: false, snowModels: null, nightModels: null });
    expect(out.objectIds).toEqual(['zh.AmericaCommandCenter', 'zh.TreeDogwood3']);
  });

  it('map.json: roads, bridges, scorches, lights and unresolved names are counted, not placed', () => {
    expect(out.map.deferred).toEqual({ roads: 2, bridges: 1, scorches: 1, lights: 1, unresolved: [{ name: 'NoSuchThing', count: 2 }], scriptsBytes: 77 });
  });

  it('map.json: standing water and rivers are told apart; the height is point 0 z', () => {
    expect(out.map.waterAreas.map((w) => [w.name, w.kind, w.height, w.riverStart])).toEqual([['Lake', 'standing', 86, null], ['Creek', 'river', 4, 1]]);
    expect(out.map.waterAreas[0]!.points).toEqual([[0, 0, 86], [10, 0, 86], [10, 10, 86], [0, 10, 86]]);
  });

  it('water height is point 0 z even when the polygon points differ (TerrainLogic::getWaterHeight)', () => {
    const r = rawMap();
    r.polygons = [{ ...polygon('Uneven', false, 0), points: [[0, 0, 40], [10, 0, 55], [10, 10, 70], [0, 10, 25]] }];
    expect(convertRawMap(r, ctx()).map.waterAreas[0]!.height).toBe(40);
  });

  it('look.json: texture slots, lighting, time of day, shadow colour, water override, player colours', () => {
    expect(out.look.textures).toEqual([{ type: 'zh.GrassA', tilesAcross: 2 }, { type: 'zh.RockA', tilesAcross: 1 }]);
    expect(out.look.timeOfDay).toBe('morning');
    expect(out.look.shadowColor).toBe('#80404040');
    expect(out.look.water).toEqual({ minOpacity: 0.6, transparentDepth: 8, color: null, texture: null, additive: null });
    expect(out.look.playerColors).toEqual(['#ffffff', '#ff0000', '#ff8800']);
    expect(out.look.lighting.night.terrain[1]).toEqual({ ambient: [0.5, 0.2, 0.3], diffuse: [0.5, 0.25, 0.125], direction: [-0.5, 0.25, -1] });
    expect(out.look.lighting.morning.objects).toHaveLength(3);
    expect(out.look.macroTexture).toBe('textures/tsnoiseurb.png');
  });

  it('height.png holds the raw heights with rows north to south', async () => {
    const png = await decodePng(read(out.files, 'zh-maps/maps/sample-map/height.png'));
    expect([png.width, png.height, png.channels, png.bitDepth]).toEqual([W, H, 1, 8]);
    const row = (r: number): number[] => [...(png.data as Uint8Array).subarray(r * W, (r + 1) * W)];
    expect(row(0)).toEqual([50, 51, 52, 53, 54, 55]);   // grid row 5, the northernmost
    expect(row(H - 1)).toEqual([0, 1, 2, 3, 4, 5]);     // grid row 0
  });

  it('cells.png is 16-bit RGBA, one pixel per cell, and decodes back to the cell codec values', async () => {
    const png = await decodePng(read(out.files, 'zh-maps/maps/sample-map/cells.png'));
    expect([png.width, png.height, png.channels, png.bitDepth]).toEqual([W - 1, H - 1, 4, 16]);
    const d = png.data as Uint16Array;
    expect(decodeCell(d[0]!, d[1]!, d[2]!, d[3]!)).toEqual({ base: 0, geomFlip: false, blend: null, extra: null, cliff: 0 });
  });

  it('cliffs.png marks cliff bits at the right grid position, north-first', async () => {
    const r = rawMap({ width: 10, height: 4 });
    r.blendTiles.cliffState[1 * 2 + 1] = 1 << 1; // (x=9, y=1)
    r.blendTiles.cliffState[3 * 2 + 0] = 1;      // (x=0, y=3)
    const c = convertRawMap(r, ctx());
    const png = await decodePng(read(c.files, 'zh-maps/maps/sample-map/cliffs.png'));
    expect([png.width, png.height, png.channels, png.bitDepth]).toEqual([10, 4, 1, 8]);
    const hits: string[] = [];
    (png.data as Uint8Array).forEach((v, i) => { if (v === 255) hits.push(`${i % 10},${Math.floor(i / 10)}`); });
    expect(hits).toEqual(['0,0', '9,2']);  // png row = (height-1) - y
    expect(c.stats.cliffCells).toBe(2);
  });

  it('is deterministic: two conversions give the same bytes', () => {
    const again = convertRawMap(raw, ctx({ mapIni: parseMapIni(parseIni('WaterTransparency\n TransparentWaterMinOpacity = 0.6\n TransparentWaterDepth = 8.0\nEnd\n', 'map.ini')) }));
    expect([...again.files.keys()]).toEqual([...out.files.keys()]);
    for (const [k, v] of out.files) expect(again.files.get(k)).toEqual(v);
  });

  it('floats are written as the shortest float32 decimals', () => {
    const r = rawMap();
    r.objects = [mapObject('TreeDogwood3', Math.fround(0.1), Math.fround(86), { angle: Math.fround(0.3) })];
    const text2 = new TextDecoder().decode(read(convertRawMap(r, ctx()).files, 'zh-maps/maps/sample-map/map.json'));
    expect(JSON.parse(text2).objects[0].position).toEqual([0.1, 86, 0]);
    expect(text2).toMatch(/^\s+0\.1,$/m);
    expect(text2).toMatch(/"angle": 0\.3,/);
    expect(text2).not.toContain('0.10000000149');
  });

  it('a map whose texture class has no definition keeps its slot and warns', () => {
    const c = convertRawMap(rawMap(), ctx({ terrainDefs: terrainDefs.filter((d) => d.name !== 'RockA') }));
    expect(c.look.textures[1]).toEqual({ type: 'zh.RockA', tilesAcross: 1 });
    expect(c.usedTerrain.map((d) => d.name)).toEqual(['GrassA']);
  });
});
