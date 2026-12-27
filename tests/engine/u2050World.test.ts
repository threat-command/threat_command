// The 2050 temperate world pack (MK-5, `content/packs/u2050-world`): CC0 terrain tiles and road atlases from ambientCG, built by `tools/world/build-world.ts`. Checked here: the types the biome
// names all exist with tiles that decode (no checker slot), the road atlases draw (an opaque strip where the engine's straight strip samples, and junction and curve pieces that join it without holes or spurs), every texture's source and licence
// is recorded with the page it was confirmed on, and the pack stays a reasonable size.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodePng } from '@threat-command/formats';
import type { RoadTypesV0, TerrainTypesV0 } from '@threat-command/packs';
import { validateRoadTypes, validateTerrainTypes } from '@threat-command/packs';
import { layoutRoads } from '../../packages/client/src/map/roadJunctions';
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
      for (let x = 0; x < 512; x += 8) { centre += a(x, 85) >= 250 ? 1 : 0; outside += a(x, 160) + a(x, 5) > 0 ? 1 : 0; }
      expect(centre, `${r.id} centre row`).toBe(64);
      expect(outside, `${r.id} outside the band`).toBe(0);
      // it tiles along the road: the atlas wraps in u
      for (let y = 40; y < 130; y += 10) expect(Math.abs(a(0, y) - a(511, y)), `${r.id} row ${y}`).toBeLessThan(40);
    }
  });
});

// Every junction piece of the atlas, drawn through the engine's own geometry: the road must be solid along the way it goes and absent beside it (no arrowhead, hole or spur at a joint).
describe('road joints drawn with the atlases', () => {
  type P = [number, number];
  const at = (deg: number, r = 300): P => [500 + r * Math.cos((deg * Math.PI) / 180), 500 + r * Math.sin((deg * Math.PI) / 180)];
  const O: P = [500, 500];
  const seg = (type: string, from: P, to: P, tight: boolean) => ({ type, from, to, angled: [false, false] as [boolean, boolean], join: [false, false] as [boolean, boolean], tight });
  const toSegment = (p: P, a: P, b: P): number => {
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)));
    return Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1]));
  };
  /** The centre line of a bend of `turn` degrees from a road arriving northward, rounded with `radius`. */
  const bend = (turn: number, radius: number): P[] => {
    const cut = radius * Math.tan((turn * Math.PI) / 360);
    const arc = Array.from({ length: 41 }, (_, i): P => { const t = (turn * Math.PI * i) / (180 * 40); return [500 - radius + radius * Math.cos(t), 500 - cut + radius * Math.sin(t)]; });
    return [at(270), ...arc, at(90 + turn)];
  };
  const line = (pts: P[]): [P, P][] => pts.slice(1).map((b, i) => [pts[i] as P, b]);

  for (const road of ['u2050.road.Asphalt', 'u2050.road.Gravel']) {
    const width = roads.roads.find((r) => r.id === road)!.width;
    const arms = (kind: string, degrees: number[]) => ({ name: kind, kind, roads: degrees.map((d) => seg(road, O, at(d), false)), path: degrees.map((d): [P, P] => [O, at(d)]) });
    const bends = [[60, false], [90, false], [60, true], [90, true]].map(([turn, tight]) => ({
      name: `${tight ? 'tight ' : ''}bend of ${String(turn)} degrees`, kind: 'curve',
      roads: [seg(road, at(270), O, tight as boolean), seg(road, O, at(90 + (turn as number)), tight as boolean)],
      path: line(bend(turn as number, width * (tight ? 0.5 : 1.5))),
    }));
    const cases = [...bends, arms('tee', [0, 90, 270]), arms('fourWay', [0, 90, 180, 270]), arms('y', [90, 225, 315]), arms('h', [90, 270, 315]), arms('hFlip', [90, 270, 45])];
    it.each(cases)(`${road}: $name`, async ({ kind, roads: segments, path }) => {
      const tex = (await decodePng(new Uint8Array(read(roads.roads.find((r) => r.id === road)!.texture as string)))).data as Uint8Array;
      const layout = layoutRoads(segments, roads);
      expect(Object.entries(layout.counts).filter(([k, n]) => n > 0 && k !== 'straight').map(([k]) => k), 'the piece under test').toEqual([kind]);
      const alpha = (x: number, y: number): number => {
        let best = 0;
        for (const p of layout.pieces) for (let t = 0; t < p.indices.length; t += 3) {
          const [i, j, k] = [p.indices[t]!, p.indices[t + 1]!, p.indices[t + 2]!];
          const P3 = p.positions;
          const d = (P3[j * 3 + 1]! - P3[k * 3 + 1]!) * (P3[i * 3]! - P3[k * 3]!) + (P3[k * 3]! - P3[j * 3]!) * (P3[i * 3 + 1]! - P3[k * 3 + 1]!);
          const a = ((P3[j * 3 + 1]! - P3[k * 3 + 1]!) * (x - P3[k * 3]!) + (P3[k * 3]! - P3[j * 3]!) * (y - P3[k * 3 + 1]!)) / d;
          const b = ((P3[k * 3 + 1]! - P3[i * 3 + 1]!) * (x - P3[k * 3]!) + (P3[i * 3]! - P3[k * 3]!) * (y - P3[k * 3 + 1]!)) / d;
          const c = 1 - a - b;
          if (!(a >= -1e-6 && b >= -1e-6 && c >= -1e-6)) continue;
          const u = a * p.uvs[i * 2]! + b * p.uvs[j * 2]! + c * p.uvs[k * 2]!;
          const v = a * p.uvs[i * 2 + 1]! + b * p.uvs[j * 2 + 1]! + c * p.uvs[k * 2 + 1]!;
          const tx = ((Math.floor(u * 512) % 512) + 512) % 512;
          best = Math.max(best, tex[(Math.min(511, Math.max(0, Math.floor(v * 512))) * 512 + tx) * 4 + 3]!);
        }
        return best;
      };
      const holes: string[] = [];
      const spurs: string[] = [];
      // gravel's edge is feathered wide, so its solid core is narrower
      const core = road.endsWith('Gravel') ? 0.2 : 0.38;
      for (let y = 430; y <= 570; y += 2) for (let x = 430; x <= 570; x += 2) {
        const d = Math.min(...path.map(([a, b]) => toSegment([x + 0.3, y + 0.3], a, b)));
        if (d < width * core && alpha(x + 0.3, y + 0.3) < 200) holes.push(`${x},${y}`);
        if (d > width * 0.68 && alpha(x + 0.3, y + 0.3) > 60) spurs.push(`${x},${y}`);
      }
      expect(holes.slice(0, 8), `holes in the road (${holes.length})`).toEqual([]);
      expect(spurs.slice(0, 8), `road where there is none (${spurs.length})`).toEqual([]);
    });
  }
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
