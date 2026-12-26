import { decodePng } from '@threat-command/formats';
import { validateImportReport, validateMap, validateMapIndex, validateMapLook, validatePackManifest, validateTerrainTypes, validateWaterSettings } from '@threat-command/packs';
import type { ImportReportV0, MapIndexV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import type { GameData } from '../../src/contracts';
import { convertMap } from '../../src/maps/convertMap';
import { listMaps } from '../../src/maps/listMaps';
import { treeHashOf } from '../../src/node/fsPackWriter';
import { importPacks } from '../../src/pipeline/importPacks';
import { MemoryPackWriter } from '../../src/pipeline/packWriter';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { memoryDirectory } from '../helpers/memoryDirectory';
import { mapsInstallTree } from '../maps/mapsInstall';

const dec = new TextDecoder();

async function open(): Promise<GameData> {
  const zh = memoryDirectory(mapsInstallTree(), 'Zero Hour');
  return openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
}

async function run(scope: 'official' | 'all'): Promise<{ files: Map<string, Uint8Array>; report: ImportReportV0; data: GameData; parseFailures: number }> {
  const data = await open();
  const writer = new MemoryPackWriter();
  const r = await importPacks(data, { writer, profile: 'stock', maps: { scope } });
  return { files: writer.files, report: r.report, data, parseFailures: r.maps!.parseFailures };
}
const json = (files: Map<string, Uint8Array>, path: string): any => JSON.parse(dec.decode(files.get(path)));

describe('importPacks with the maps phase (synthetic install)', () => {
  it('two runs give the same tree hash', async () => {
    const a = await run('official');
    const b = await run('official');
    expect(a.files.size).toBeGreaterThan(18);
    expect(treeHashOf(a.files)).toBe(treeHashOf(b.files));
    expect([...a.files.keys()].sort()).toEqual([...b.files.keys()].sort());
  });

  it('writes the maps pack, the terrain and water files, and every map document validates', async () => {
    const { files, parseFailures } = await run('official');
    expect(parseFailures).toBe(0);
    const mapPaths = [...files.keys()].filter((p) => p.startsWith('zh-maps/') || p.startsWith('zh-skin/terrain/') || p === 'zh-skin/water.json').sort();
    expect(mapPaths).toEqual([
      'zh-maps/maps.json',
      'zh-maps/maps/alpha-plain/cells.png',
      'zh-maps/maps/alpha-plain/cliffs.png',
      'zh-maps/maps/alpha-plain/height.png',
      'zh-maps/maps/alpha-plain/look.json',
      'zh-maps/maps/alpha-plain/map.json',
      'zh-maps/pack.json',
      'zh-maps/roads.json',
      'zh-skin/terrain/grassa.png',
      'zh-skin/terrain/rocka.png',
      'zh-skin/terrain/types.json',
      'zh-skin/water.json',
    ]);
    expect(validatePackManifest(json(files, 'zh-maps/pack.json'))).toMatchObject({ ok: true });
    expect(json(files, 'zh-maps/pack.json')).toMatchObject({ kind: 'maps', dependencies: [{ id: 'zh-rules' }, { id: 'zh-skin' }] });
    const index = json(files, 'zh-maps/maps.json') as MapIndexV0;
    expect(validateMapIndex(index)).toMatchObject({ ok: true });
    expect(index.maps).toEqual([{ id: 'zh.alpha-plain', label: null, path: 'maps/alpha-plain/map.json', official: true, skirmish: true, players: 2, size: [30, 40] }]);
    expect(validateMap(json(files, 'zh-maps/maps/alpha-plain/map.json'))).toMatchObject({ ok: true });
    expect(validateMapLook(json(files, 'zh-maps/maps/alpha-plain/look.json'))).toMatchObject({ ok: true });
    expect(validateTerrainTypes(json(files, 'zh-skin/terrain/types.json'))).toMatchObject({ ok: true });
    expect(validateWaterSettings(json(files, 'zh-skin/water.json'))).toMatchObject({ ok: true });
  });

  it('terrain types overlay repeated blocks, take tilesAcross from the TGA width and point at the converted PNG', async () => {
    const { files } = await run('official');
    const types = json(files, 'zh-skin/terrain/types.json').types as { id: string; texture: string; tilesAcross: number; restrictConstruction: boolean; className: string }[];
    expect(types.map((t) => t.id)).toEqual(['zh.DefaultTerrain', 'zh.GrassA', 'zh.RockA']);
    expect(types[1]).toMatchObject({ texture: 'terrain/grassa.png', tilesAcross: 2, restrictConstruction: true, className: 'grass' });
    expect(types[2]).toMatchObject({ tilesAcross: 1 });
    const png = await decodePng(files.get('zh-skin/terrain/grassa.png')!);
    expect([png.width, png.height, png.channels]).toEqual([128, 128, 3]);
  });

  it('the water and macro textures go through the texture path; the map.ini override shows in look.json', async () => {
    const { files } = await run('official');
    expect(files.has('zh-skin/textures/twwater01.png')).toBe(true);
    expect(files.has('zh-skin/textures/tsnoiseurb.png')).toBe(true);
    expect(json(files, 'zh-skin/water.json').transparency.standingTexture).toBe('textures/twwater01.png');
    expect(json(files, 'zh-maps/maps/alpha-plain/look.json').water).toEqual({ minOpacity: 0.6, transparentDepth: 8, color: null, texture: null, additive: null });
  });

  it('map.json carries the placed objects by ruleset id and the start positions', async () => {
    const { files } = await run('official');
    const m = json(files, 'zh-maps/maps/alpha-plain/map.json');
    expect(m.objects.map((o: any) => o.object)).toEqual(['zh.UvTank', 'zh.UvJeep']);
    expect(m.startPositions).toEqual([[10, 10, 0], [20, 10, 0]]);
    expect(m.waterAreas).toHaveLength(1);
    expect(m.deferred.scriptsBytes).toBe(12);
  });

  it('--maps all adds the single-player map to the index', async () => {
    const { files } = await run('all');
    const index = json(files, 'zh-maps/maps.json') as MapIndexV0;
    expect(index.maps.map((m) => [m.id, m.skirmish, m.players])).toEqual([['zh.alpha-plain', true, 2], ['zh.beta-solo', false, 1], ['zh.gamma-gap', false, 1]]);
  });

  it('the report counts maps and lists them as files; it validates', async () => {
    const { report } = await run('official');
    expect(validateImportReport(report)).toMatchObject({ ok: true });
    expect(report.totals).toMatchObject({ maps: 1, mapsParseFailed: 0, terrainTypes: 3, mapObjects: 2, mapWaterAreas: 1 });
    expect(report.files.find((f) => f.path === 'maps/alpha plain/alpha plain.map')).toMatchObject({ kind: 'other', status: 'partial' });
    expect(report.files.find((f) => f.path === 'maps/alpha plain/alpha plain.map')?.diagnostics.map((d) => d.code)).toContain('unknown-faction');
  });

  it('the single-map path (the viewer worker) gives the same bytes as the batch for the map and its terrain', async () => {
    const batch = await run('official');
    const one = await convertMap(batch.data, 'zh.alpha-plain', {});
    for (const [path, bytes] of one.files) {
      expect(batch.files.get(path), path).toBeDefined();
      expect(batch.files.get(path), path).toEqual(bytes);
    }
    expect(one.objectIds).toEqual(['zh.UvJeep', 'zh.UvTank']);
    expect([...one.files.keys()]).toContain('zh-maps/maps/alpha-plain/map.json');
  });

  it('convertMap leaves out the paths the caller already has', async () => {
    const data = await open();
    const skip = new Set(['zh-skin/terrain/types.json', 'zh-skin/water.json', 'zh-skin/terrain/grassa.png']);
    const c = await convertMap(data, 'zh.alpha-plain', { skip });
    for (const p of skip) expect(c.files.has(p)).toBe(false);
    expect(c.files.has('zh-skin/terrain/rocka.png')).toBe(true);
  });

  it('an unknown id is an error', async () => {
    await expect(convertMap(await open(), 'zh.nope')).rejects.toThrow('no map with id zh.nope');
  });
});

describe('listMaps on the synthetic install', () => {
  it('lists skirmish maps by default, all maps on request, sorted by id, with their player counts', async () => {
    const data = await open();
    const def = await listMaps(data.vfs, null);
    expect(def.maps.map((m) => m.id)).toEqual(['zh.alpha-plain']);
    expect(def.maps[0]).toMatchObject({ vfsPath: 'maps/alpha plain/alpha plain.map', official: true, skirmish: true, players: 2, size: [30, 40] });
    const all = await listMaps(data.vfs, null, { scope: 'all' });
    expect(all.maps.map((m) => [m.id, m.skirmish, m.players])).toEqual([['zh.alpha-plain', true, 2], ['zh.beta-solo', false, 1], ['zh.gamma-gap', false, 1]]);
  });
});
