// Real-data tests for the map import (Milestone 3 plan section 8.2, WP-B). Local only. Reads solar.io's Zero Hour install READ
// ONLY; converted output is checked and discarded, never written into the repo.
//
//   GEN_ZH_DATA=... GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/maps.real.test.ts
import { decodePng, decodeIniText, parseIni, parseRawMap } from '@threat-command/formats';
import type { RawMap } from '@threat-command/formats';
import { decodeCell } from '@threat-command/packs';
import type { MapLookV0 } from '@threat-command/packs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GameData } from '../../src/contracts';
import type { ConvertedMap } from '../../src/maps/contracts';
import { convertMap } from '../../src/maps/convertMap';
import { loadMapShared } from '../../src/maps/convertMap';
import type { MapShared } from '../../src/maps/convertMap';
import { mapIdOf } from '../../src/maps/convertRaw';
import { listMaps, mapFiles } from '../../src/maps/listMaps';
import { fsDirectory, treeHashOf, zlibDeflate } from '../../src/node';
import { importMaps } from '../../src/pipeline/importMaps';
import { MemoryPackWriter } from '../../src/pipeline/packWriter';
import { ConversionSession } from '../../src/pipeline/session';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { oracleOfMap } from './oracle/blendOracle';
import { ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

let data: GameData;
// every fsDirectory root this file opens; closing a root closes its archive handles (GC-closing them fails the run)
const roots: { close(): Promise<void> }[] = [];
let session: ConversionSession;
let shared: MapShared;
const converted = new Map<string, ConvertedMap>();
const raws = new Map<string, RawMap>();
let officialIds: string[] = [];
let allListed: { id: string; vfsPath: string; skirmish: boolean; players: number; label: string | null }[] = [];

const dec = new TextDecoder();
const jsonOf = <T>(c: ConvertedMap, name: string): T => JSON.parse(dec.decode(c.files.get(`zh-maps/maps/${c.id.slice(3)}/${name}`)!)) as T;

describeReal('map import on the stock install', () => {
  afterAll(async () => {
    await Promise.all(roots.splice(0).map((r) => r.close()));
  });

  beforeAll(async () => {
    const zh = fsDirectory(ZH!);
    roots.push(zh);
    data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    session = new ConversionSession(data, { deflate: zlibDeflate, retainBytes: false });
    shared = await loadMapShared(data.vfs, data.language);
    const text = (await session.catalog()).text;
    const all = await listMaps(data.vfs, text, { scope: 'all' });
    expect(all.diagnostics).toEqual([]);
    allListed = all.maps;
    officialIds = all.maps.filter((m) => m.skirmish).map((m) => m.id);
    const written = new Set<string>();
    for (const m of all.maps) {
      const c = await convertMap(data, m.id, { session, deflate: zlibDeflate, skip: written });
      for (const k of c.files.keys()) written.add(k);
      converted.set(m.id, c);
      raws.set(m.id, await parseRawMap(await data.vfs.read(m.vfsPath)));
    }
  }, 300_000);

  it('all 150 maps parse and convert; compression is 145 RefPack, 4 none, 1 zlib; every parsed chunk is consumed', () => {
    expect(allListed).toHaveLength(150);
    expect(converted.size).toBe(150);
    const counts = { refpack: 0, none: 0, zlib: 0 };
    for (const raw of raws.values()) counts[raw.compression]++;
    expect(counts).toEqual({ refpack: 145, none: 4, zlib: 1 });
  });

  it('the 64 skirmish maps contain every isOfficial + isMultiplayer entry of mapcache.ini (61; three newer maps have no entry)', async () => {
    // MapsZH.big's cache shadows the base game's; read both
    const zhRoot = fsDirectory(ZH!);
    roots.push(zhRoot);
    const baseOnly = await openGameData(zhRoot, await findBaseDirectory(zhRoot), { profile: 'stock', explicitArchives: ['base:maps.big'] });
    const docs = [parseIni(decodeIniText(await data.vfs.read('maps/mapcache.ini')), 'mapcache.ini'), parseIni(decodeIniText(await baseOnly.vfs.read('maps/mapcache.ini')), 'base mapcache.ini')];
    const fromCache = docs.flatMap((d) => d.blocks)
      .filter((b) => b.type.toLowerCase() === 'mapcache')
      .filter((b) => {
        const f = (k: string): string | undefined => b.entries.find((e) => e.kind === 'field' && e.key.toLowerCase() === k.toLowerCase())?.values?.[0];
        return f('isOfficial')?.toLowerCase() === 'yes' && f('isMultiplayer')?.toLowerCase() === 'yes';
      })
      .map((b) => {
        const path = (b.args[0] as string).replace(/_([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
        return mapIdOf(path.split('\\')[1]!);
      });
    const unique = [...new Set(fromCache)].sort();
    // MapCache.ini is stale for three maps the ZH patch added: they are skirmish maps by EA's rule (consecutive Player_N_Start,
    // N >= 2) but have no cache entry at all, so the cache cannot be the whole truth. Everything it does list must be listed.
    expect(unique).toHaveLength(61);
    expect(unique.filter((x) => !officialIds.includes(x))).toEqual([]);
    expect(officialIds.filter((x) => !unique.includes(x))).toEqual(['zh.cairo-commandos', 'zh.iron-dragon', 'zh.victory-valley']);
    expect(officialIds).toHaveLength(64);
  });

  it('spot values: Tournament Desert, Island and Lake', () => {
    const desert = converted.get('zh.tournament-desert')!;
    expect(desert.map).toMatchObject({ label: 'Tournament Desert', grid: { samplesX: 270, samplesY: 340, border: 35 }, boundaries: [[204, 270]], weather: 'normal' });
    expect(desert.map.startPositions).toHaveLength(2);
    expect(desert.map.waterAreas.map((w) => [w.kind, w.height])).toEqual([['standing', 86], ['standing', 86]]);
    expect(desert.look.timeOfDay).toBe('morning');
    const island = converted.get('zh.tournament-island')!;
    expect(island.map.waterAreas.map((w) => [w.kind, w.height])).toEqual([['standing', 4]]);
    expect(island.map.deferred.bridges).toBe(6);
    const lake = converted.get('zh.tournament-lake')!;
    expect(lake.map.waterAreas.map((w) => [w.kind, w.height])).toEqual([['standing', 137]]);
    expect(lake.look.water).toMatchObject({ minOpacity: 0.6, transparentDepth: 8 });
    expect(lake.map.deferred).toMatchObject({ roads: 0, bridges: 0 });
  });

  it('water: 48 skirmish maps have standing water, 13 have rivers', () => {
    const maps = officialIds.map((id) => converted.get(id)!.map);
    expect(maps.filter((m) => m.waterAreas.some((w) => w.kind === 'standing'))).toHaveLength(48);
    expect(maps.filter((m) => m.waterAreas.some((w) => w.kind === 'river'))).toHaveLength(13);
    // and it agrees with the reader, polygon by polygon
    for (const id of officialIds) {
      const raw = raws.get(id)!;
      const want = raw.polygons.filter((p) => p.isWater).map((p) => (p.isRiver ? 'river' : 'standing'));
      expect(converted.get(id)!.map.waterAreas.map((w) => w.kind), id).toEqual(want);
    }
  });

  it('height.png equals the raw height bytes, north first, for all 64 maps', async () => {
    for (const id of officialIds) {
      const raw = raws.get(id)!;
      const { width: w, height: h, data: heights } = raw.heightMap;
      const png = await decodePng(converted.get(id)!.files.get(`zh-maps/maps/${id.slice(3)}/height.png`)!);
      expect([png.width, png.height, png.channels, png.bitDepth], id).toEqual([w, h, 1, 8]);
      const px = png.data as Uint8Array;
      for (let y = 0; y < h; y++) {
        const row = px.subarray((h - 1 - y) * w, (h - y) * w);
        expect(row.every((v, x) => v === heights[y * w + x]), `${id} grid row ${y}`).toBe(true);
      }
    }
  }, 120_000);

  it('terrain: no non-positional cells and no class diagnostics except the undefined classes of Armored Fury', () => {
    for (const id of officialIds) {
      const diags = converted.get(id)!.diagnostics.filter((d) => ['non-positional-cell', 'non-positional-cell-total', 'tile-without-class', 'edge-class-blend', 'bad-blend-index', 'empty-blend', 'undefined-terrain-class'].includes(d.code));
      if (id === 'zh.armored-fury') expect(diags.map((d) => d.code)).toEqual(['undefined-terrain-class']);
      else expect(diags, id).toEqual([]);
    }
  });

  it('terrain types: 247 distinct stock names; the undefined classes of the 64 maps are those of Armored Fury; no used class lacks a texture', async () => {
    const types = shared.terrain.file.types;
    console.log('terrain types:', types.length, 'with texture:', types.filter((t) => t.texture !== null).length);
    expect(types.filter((t) => t.id !== 'zh.DefaultTerrain')).toHaveLength(247);
    const ids = new Set(types.map((t) => t.id.toLowerCase()));
    const undefinedBy = new Map<string, string[]>();
    for (const id of officialIds) {
      for (const t of converted.get(id)!.look.textures) {
        const def = types.find((x) => x.id.toLowerCase() === t.type.toLowerCase());
        if (!ids.has(t.type.toLowerCase())) undefinedBy.set(id, [...(undefinedBy.get(id) ?? []), t.type]);
        else expect(def!.texture, `${id} ${t.type}`).not.toBeNull();
      }
    }
    expect([...undefinedBy]).toEqual([['zh.armored-fury', ['zh.RocksType5b', 'zh.CliffLargeType5']]]);
  });

  it('the independent oracle agrees with cells.png on every cell of the 64 maps', async () => {
    let cellsChecked = 0;
    let withBlend = 0;
    let withExtra = 0;
    for (const id of officialIds) {
      const m = allListed.find((x) => x.id === id)!;
      const oracle = await oracleOfMap(await data.vfs.read(m.vfsPath));
      const look = jsonOf<MapLookV0>(converted.get(id)!, 'look.json');
      const known = new Set(shared.terrain.file.types.map((t) => t.id.toLowerCase()));
      const undef = new Set(oracle.classNames.filter((n) => !known.has(`zh.${n}`.toLowerCase())));
      void look;
      const slot = (s: number): number => (s === 255 ? 255 : undef.has(oracle.classNames[s]!) ? 255 : s);
      expect(oracle.nonPositional, id).toBe(0);
      const png = await decodePng(converted.get(id)!.files.get(`zh-maps/maps/${id.slice(3)}/cells.png`)!);
      const cw = oracle.samplesX - 1;
      const ch = oracle.samplesY - 1;
      expect([png.width, png.height, png.channels, png.bitDepth], id).toEqual([cw, ch, 4, 16]);
      const px = png.data as Uint16Array;
      let bad = 0;
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const o = ((ch - 1 - y) * cw + x) * 4;
          const got = decodeCell(px[o]!, px[o + 1]!, px[o + 2]!, px[o + 3]!);
          const want = oracle.cells[y * cw + x]!;
          const wl = want.blend ? { ...want.blend, slot: slot(want.blend.slot) } : null;
          const we = want.extra ? { ...want.extra, slot: slot(want.extra.slot) } : null;
          if (got.base !== slot(want.base) || JSON.stringify(got.blend) !== JSON.stringify(wl) || JSON.stringify(got.extra) !== JSON.stringify(we)) {
            if (bad++ < 3) console.error(id, x, y, got, want);
          }
          if (want.blend) withBlend++;
          if (want.extra) withExtra++;
          cellsChecked++;
        }
      }
      expect(bad, `${id} cells that differ from the oracle`).toBe(0);
    }
    expect(cellsChecked).toBe(12_963_231);
    expect(withBlend).toBe(1_654_617);
    expect(withExtra).toBe(25_366);
  }, 300_000);

  it('Tournament Lake has 120 cliff-mapped cells; the 9 maps with cliffs have 25,764 between them', () => {
    const lake = raws.get('zh.tournament-lake')!;
    expect(lake.blendTiles.cliffInfoNdx.filter((v, _i, _a) => v > 0 && v < lake.blendTiles.cliffInfo.length)).toHaveLength(120);
    expect(jsonOf<MapLookV0>(converted.get('zh.tournament-lake')!, 'look.json').cliffUvs.length).toBeGreaterThan(0);
    let total = 0;
    let maps = 0;
    for (const id of officialIds) {
      const bt = raws.get(id)!.blendTiles;
      const w = raws.get(id)!.heightMap.width;
      // EA resets indexes outside the table to 0; only real cells (not the last grid row and column) count
      const n = bt.cliffInfoNdx.filter((v, i) => v > 0 && v < bt.cliffInfo.length && i % w < w - 1 && Math.floor(i / w) < raws.get(id)!.heightMap.height - 1).length;
      total += n;
      if (n > 0) maps++;
    }
    expect([total, maps]).toEqual([25_764, 9]);
  });

  it('cliffs.png: the cliff count of every map equals its raw bit count (recomputed from heights below version 7)', async () => {
    let totalCliffs = 0;
    const versions = new Map<number, number>();
    for (const [id, c] of converted) {
      const raw = raws.get(id)!;
      const { width: w, height: h } = raw.heightMap;
      const png = await decodePng(c.files.get(`zh-maps/maps/${id.slice(3)}/cliffs.png`)!);
      expect([png.width, png.height, png.channels, png.bitDepth], id).toEqual([w, h, 1, 8]);
      const px = png.data as Uint8Array;
      let imageCount = 0;
      px.forEach((v) => { if (v === 255) imageCount++; else if (v !== 0) throw new Error(`${id}: cliffs.png holds ${v}`); });
      const v = raw.blendTiles.version;
      versions.set(v, (versions.get(v) ?? 0) + 1);

      let want = 0;
      const bits = raw.blendTiles.cliffState;
      const stride = (w + 7) >> 3;
      if (v >= 7) {
        // stored bits, counted from the file by the oracle's own reader (v7 files have the short-row quirk)
        const oracle = await oracleOfMap(await data.vfs.read(allListed.find((m) => m.id === id)!.vfsPath));
        const rowBytes = v === 7 ? (w + 1) >> 3 : stride;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const byte = x >> 3;
          if (byte < rowBytes && (oracle.cliffBits![y * rowBytes + byte]! & (1 << (x & 7))) !== 0) want++;
        }
      } else {
        // derived: EA's slope rule on the heights, written out here
        const hs = raw.heightMap.data;
        for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
          const q = [hs[y * w + x]!, hs[y * w + x + 1]!, hs[(y + 1) * w + x]!, hs[(y + 1) * w + x + 1]!];
          if ((Math.max(...q) - Math.min(...q)) * 0.625 > Math.fround(9.8)) want++;
        }
      }
      expect(imageCount, `${id} (BlendTileData v${v})`).toBe(want);
      void bits;
      totalCliffs += imageCount;
    }
    expect(totalCliffs).toBeGreaterThan(0);
    console.log('BlendTileData versions across the 150 maps:', Object.fromEntries(versions));
  }, 300_000);

  it('the maps phase is deterministic: two runs give one tree hash, and a worker-style single conversion matches (JSON bytes, PNG pixels)', async () => {
    const run = async (): Promise<MemoryPackWriter> => {
      const writer = new MemoryPackWriter();
      const r = await importMaps(data, new ConversionSession(data, { deflate: zlibDeflate, retainBytes: false }), { scope: 'official', writer, deflate: zlibDeflate, alreadyWritten: new Set() });
      expect(r.parseFailures).toBe(0);
      return writer;
    };
    const a = await run();
    const b = await run();
    expect(treeHashOf(a.files)).toBe(treeHashOf(b.files));
    const index = JSON.parse(dec.decode(a.files.get('zh-maps/maps.json')!)) as { maps: { id: string; label: string | null }[] };
    expect(index.maps).toHaveLength(64);
    expect(index.maps.find((m) => m.id === 'zh.tournament-desert')?.label).toBe('Tournament Desert');
    expect(index.maps.every((m) => m.label !== null)).toBe(true);

    // The viewer worker converts without zlib (stored deflate): same JSON bytes, same pixels.
    const worker = await convertMap(data, 'zh.tournament-desert', { session: new ConversionSession(data, { retainBytes: false }) });
    for (const [path, bytes] of worker.files) {
      const cli = a.files.get(path);
      expect(cli, path).toBeDefined();
      if (path.endsWith('.json')) expect(bytes, path).toEqual(cli);
      else if (path.endsWith('.png')) {
        const p1 = await decodePng(bytes);
        const p2 = await decodePng(cli!);
        expect([p1.width, p1.height, p1.channels, p1.bitDepth], path).toEqual([p2.width, p2.height, p2.channels, p2.bitDepth]);
        expect(Buffer.from(p1.data.buffer, p1.data.byteOffset, p1.data.byteLength).equals(Buffer.from(p2.data.buffer, p2.data.byteOffset, p2.data.byteLength)), path).toBe(true);
      }
    }
  }, 300_000);

  it('the 150-map import has no parse failures and no schema-invalid file (convertMap validates map.json and look.json)', () => {
    for (const c of converted.values()) {
      expect(c.map.id).toBe(c.id);
      expect(c.look.cells).toBe(`maps/${c.id.slice(3)}/cells.png`);
    }
    expect(mapFiles(data.vfs)).toHaveLength(150);
  });
});
