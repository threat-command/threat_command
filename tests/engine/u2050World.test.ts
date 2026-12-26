// The 2050 temperate world pack (MK-5, `content/packs/u2050-world`): CC0 terrain tiles and road atlases from ambientCG, built by `tools/world/build-world.ts`. Checked here: the types the biome
// names all exist with tiles that decode (no checker slot), the road atlases draw (an opaque strip where the engine's straight strip samples, clear outside it), every texture's source and licence
// is recorded with the page it was confirmed on, and the pack stays a reasonable size.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodePng } from '@threat-command/formats';
import type { RoadTypesV0, TerrainTypesV0 } from '@threat-command/packs';
import { validateRoadTypes, validateTerrainTypes } from '@threat-command/packs';
import { loadBiome } from '../../packages/mapkit/cli/fixtureHost';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PACK = join(ROOT, 'content/packs/u2050-world');
const read = (p: string): Buffer => readFileSync(join(PACK, p));
const json = <T>(p: string): T => JSON.parse(read(p).toString('utf8')) as T;

const types = json<TerrainTypesV0>('terrain/types.json');
const roads = json<RoadTypesV0>('roads.json');
interface Sources { licence: { id: string; url: string }; assets: { asset: string; page: string; archive: string; archiveSha256: string; licence: string; usedFor: string[] }[] }
const sources = json<Sources>('licenses.json');

describe('terrain tiles', () => {
  it('lists 20 types, valid, each a 512 px RGB tile of the pack', async () => {
    expect(validateTerrainTypes(types).ok).toBe(true);
    expect(types.types).toHaveLength(20);
    for (const n of ['Cobble', 'CobbleOld', 'Paving', 'Path', 'DesertSand', 'DesertRock', 'Snow', 'Ice']) expect(types.types.map((t) => t.id), n).toContain(`u2050.terrain.${n}`);
    expect(types.types.every((t) => t.id.startsWith('u2050.terrain.'))).toBe(true);
    for (const t of types.types) {
      expect(t.texture, t.id).not.toBeNull();
      const img = await decodePng(new Uint8Array(read(t.texture as string)));
      expect([img.width, img.height, img.channels, img.bitDepth], t.id).toEqual([512, 512, 3, 8]);
    }
  });

  it('the two farm-field types exist, have rows along x that read as stripes, and tile whole rows', async () => {
    const ids = types.types.map((t) => t.id);
    expect(ids).toContain('u2050.terrain.CropRows');
    expect(ids).toContain('u2050.terrain.Stubble');
    for (const id of ['u2050.terrain.CropRows', 'u2050.terrain.Stubble']) {
      const t = types.types.find((x) => x.id === id) as { texture: string; tilesAcross: number };
      expect(t.tilesAcross, id).toBe(8);
      const img = await decodePng(new Uint8Array(read(t.texture)));
      const d = img.data as Uint8Array;
      const lumAt = (x: number, y: number): number => 0.3 * (d[(y * 512 + x) * 3] as number) + 0.59 * (d[(y * 512 + x) * 3 + 1] as number) + 0.11 * (d[(y * 512 + x) * 3 + 2] as number);
      // mean brightness per texture row: rows along x means it swings between ridge and furrow every 64 texels and barely moves along a row
      const rowMean = (y: number): number => { let s = 0; for (let x = 0; x < 512; x++) s += lumAt(x, y); return s / 512; };
      const colMean = (x: number): number => { let s = 0; for (let y = 0; y < 512; y++) s += lumAt(x, y); return s / 512; };
      const ys = Array.from({ length: 512 }, (_, y) => rowMean(y));
      const xs = Array.from({ length: 512 }, (_, x) => colMean(x));
      const span = (a: number[]): number => Math.max(...a) - Math.min(...a);
      expect(span(ys), `${id} stripes across rows`).toBeGreaterThan(25);
      expect(span(xs), `${id} flat along a row`).toBeLessThan(span(ys) / 3);
      // the pattern repeats every 64 texels: the mean brightness 64 rows on is the same row of the next furrow to within the per-row variation
      let off = 0;
      for (let y = 0; y < 448; y++) off += Math.abs((ys[y] as number) - (ys[y + 64] as number));
      expect(off / 448, `${id} period`).toBeLessThan(span(ys) / 3);
    }
  });

  it('a tile repeats without a seam: its first and last rows are as alike as neighbouring rows', async () => {
    for (const t of types.types) {
      const img = await decodePng(new Uint8Array(read(t.texture as string)));
      const d = img.data as Uint8Array;
      const rowDiff = (a: number, b: number): number => { let s = 0; for (let x = 0; x < 512 * 3; x++) s += Math.abs((d[a * 512 * 3 + x] as number) - (d[b * 512 * 3 + x] as number)); return s / (512 * 3); };
      const colDiff = (a: number, b: number): number => { let s = 0; for (let y = 0; y < 512; y++) for (let c = 0; c < 3; c++) s += Math.abs((d[(y * 512 + a) * 3 + c] as number) - (d[(y * 512 + b) * 3 + c] as number)); return s / 512; };
      const mid = (rowDiff(255, 256) + rowDiff(100, 101) + rowDiff(400, 401)) / 3;
      const midC = (colDiff(255, 256) + colDiff(100, 101) + colDiff(400, 401)) / 3;
      expect(rowDiff(511, 0), `${t.id} rows`).toBeLessThan(mid * 3 + 6);
      expect(colDiff(511, 0), `${t.id} columns`).toBeLessThan(midC * 3 + 6);
    }
  });

  it('the biome\'s every type, and the maps generated with it, find their tile in the pack', async () => {
    const biome = loadBiome('u2050.temperate');
    const named = [...biome.ground, biome.worn, biome.rock, ...(biome.shore === undefined ? [] : [biome.shore])].map((t) => t.type);
    expect(named).toHaveLength(6);
    const have = new Set(types.types.map((t) => t.id));
    for (const n of named) expect(have.has(n), n).toBe(true);
    expect(roads.roads.some((r) => r.id === biome.road)).toBe(true);
  });
});

describe('road atlases', () => {
  it('lists two valid road types, each with a 512 px RGBA atlas', async () => {
    expect(validateRoadTypes(roads).ok).toBe(true);
    expect(roads.roads.map((r) => r.id)).toEqual(['u2050.road.Asphalt', 'u2050.road.Gravel']);
    for (const r of roads.roads) {
      const img = await decodePng(new Uint8Array(read(r.texture as string)));
      expect([img.width, img.height, img.channels], r.id).toEqual([512, 512, 4]);
    }
  });

  it('the straight strip is drawn where the engine samples it: opaque on the centre row 85, clear beyond the 128 px band', async () => {
    for (const r of roads.roads) {
      const img = await decodePng(new Uint8Array(read(r.texture as string)));
      const a = (x: number, y: number): number => (img.data as Uint8Array)[(y * 512 + x) * 4 + 3] as number;
      let centre = 0; let outside = 0;
      for (let x = 0; x < 512; x += 8) { centre += a(x, 85) >= 250 ? 1 : 0; outside += a(x, 200) + a(x, 5) > 0 ? 1 : 0; }
      expect(centre, `${r.id} centre row`).toBe(64);
      expect(outside, `${r.id} outside the band`).toBe(0);
      // it tiles along the road: the atlas wraps in u
      for (let y = 40; y < 130; y += 10) expect(Math.abs(a(0, y) - a(511, y)), `${r.id} row ${y}`).toBeLessThan(40);
    }
  });
});

describe('sources and licences', () => {
  it('records every ambientCG asset with its page, its pinned archive and CC0', () => {
    expect(sources.licence).toMatchObject({ id: 'CC0-1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' });
    expect(sources.assets.length).toBe(20);
    for (const a of sources.assets) {
      expect(a.page, a.asset).toBe(`https://ambientcg.com/view?id=${a.asset}`);
      expect(a.archive, a.asset).toBe(`https://ambientcg.com/get?file=${a.asset}_1K-PNG.zip`);
      expect(a.archiveSha256, a.asset).toMatch(/^[0-9a-f]{64}$/);
      expect(a.licence, a.asset).toBe('CC0-1.0');
      expect(a.usedFor.length, a.asset).toBeGreaterThan(0);
    }
    // every type and road of the pack is accounted to an asset
    const used = sources.assets.flatMap((a) => a.usedFor).join('\n');
    for (const t of types.types) expect(used, t.id).toContain(t.id);
    for (const r of roads.roads) expect(used, r.id).toContain(r.id);
  });

  // docs/licensing.md is not in the public export (its public replacement is ASSETS.md, release-prep R5): the check then reports as skipped, not as passed.
  it.skipIf(!existsSync(join(ROOT, 'docs/licensing.md')))('the pack\'s licences and the repo\'s sources record are the same file, and docs/licensing.md names every asset and its page', () => {
    expect(readFileSync(join(ROOT, 'content/world/u2050/sources.json'), 'utf8')).toBe(read('licenses.json').toString('utf8'));
    const doc = readFileSync(join(ROOT, 'docs/licensing.md'), 'utf8');
    for (const a of sources.assets) { expect(doc, a.asset).toContain(a.asset); expect(doc, `${a.asset} page`).toContain(a.page); }
    expect(doc).toContain('CC0');
  });

  it('the pinned hashes of the build tool are the recorded ones', () => {
    const tool = readFileSync(join(ROOT, 'tools/world/build-world.ts'), 'utf8');
    for (const a of sources.assets) expect(tool, a.asset).toContain(`{ acg: '${a.asset}', sha256: '${a.archiveSha256}' }`);
  });
});

describe('size', () => {
  it('stays under 12 MiB of files (20 tiles and 2 atlases of CC0 sources halved to 512 px)', () => {
    let total = 0;
    for (const t of types.types) total += statSync(join(PACK, t.texture as string)).size;
    for (const r of roads.roads) total += statSync(join(PACK, r.texture as string)).size;
    expect(total).toBeGreaterThan(1_000_000);
    expect(total).toBeLessThan(12 * 1024 * 1024);
    expect(existsSync(join(PACK, 'pack.json'))).toBe(true);
  });
});
