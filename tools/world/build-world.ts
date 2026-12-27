// Builds the 2050 temperate world pack (`content/packs/u2050-world`, docs/plans/maps-2050.md MK-5): terrain tiles and two road atlases from CC0 ambientCG textures.
//   npx tsx tools/world/build-world.ts            fetch (cached in .scratch/world-cache), check each archive's SHA-256, write the pack
//   npx tsx tools/world/build-world.ts --pin      print the SHA-256 of every archive instead of checking it (use after changing `SOURCES`)
// Each source is a pinned ambientCG `1K-PNG` zip. Only its `_Color.png` is used: halved to 512 px by a 2x2 box filter (which keeps a tileable texture tileable) and written as an
// RGB PNG. The licence of every asset is CC0 1.0 (the asset page says so; `content/world/u2050/sources.json` records each page's URL, and the pack's `licenses.json` repeats it).
// Road atlases follow EA's road layout (`packages/client/src/map/roadJunctions.ts`): the straight strip is the band centred on row 85 of 512, 128 px tall; the junction pieces sit at
// their own offsets. Ours are drawn here from a road surface texture with feathered edges.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { decodePng, encodePngRaw } from '@threat-command/formats';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = join(ROOT, 'content/packs/u2050-world');
const CACHE = join(ROOT, '.scratch/world-cache');
const SIZE = 512;
const deflate = (b: Uint8Array): Uint8Array => new Uint8Array(deflateSync(b, { level: 9 }));

interface Source { acg: string; sha256: string }
interface Tile { key: string; id: string; className: string; acg: string; use: string; field?: 'crops' | 'stubble' }
interface RoadSrc { key: string; id: string; acg: string; width: number; feather: number; tint: [number, number, number]; use: string }

/** The archives, by ambientCG asset id. */
const SOURCES: Source[] = [
  { acg: 'Grass001', sha256: '43e6807e6fab786978a967a74b0a3abae9b43fadcce0f269e2e8045c758d5a3e' }, { acg: 'Grass004', sha256: '9bdb8a28536f437e910824096dd8a3d8276d5186a27ad067dea4e2e762a6981b' }, { acg: 'Grass007', sha256: '6e0b6b3c2ca2bb75e0f540909085285899ff17b03d33c679fb25c4aa18b50c69' }, { acg: 'Ground037', sha256: 'cbd75f0660870b3299a68c4fe7fd54efb3951cf992d4295961209619eb284c47' }, { acg: 'Ground067', sha256: '78b7b361362814a9b8ea980f573a1d49da99afa706e2afc10feb4e19ba6b6b3b' },
  { acg: 'Ground025', sha256: '5bd90b0ed3a538e4198409b3e4197ccca7a5b1dbc17e05e06c273b08d75333ba' }, { acg: 'Ground080', sha256: '960651379d2d0e4eabbaa4fabd6be000b77213fc206e91bcacd1ac023b16528d' }, { acg: 'Gravel023', sha256: 'b56be8f110a7eca33bc6e3eca4ad476edb8c8cb9fba538ba1b0e93782c2c9540' }, { acg: 'Rock030', sha256: 'd3e0dc55fc46b093631f4d0009c934003c601e69df9aa4ba41a43db3807056ee' }, { acg: 'Rock047', sha256: 'fe804219f750f6eb2b56eea7d17c5c44488441ab48620bcaa65e2af9f18510b1' },
  { acg: 'Gravel040', sha256: '741067e9a32c7b1bd01be25ce9bd2511da1362eb260befa36ad16606ed92378f' }, { acg: 'Asphalt031', sha256: '121070920d28b281c84bb5ef4d7122f8dae45f53b35ca988237ddcfd1933bdb3' },
  // town and path surfaces (ground detail, 2026-12-05)
  { acg: 'PavingStones046', sha256: '5da0a179a36b882a59b28358e97ceeeea92a92895f352f38a38229da09c4a380' }, { acg: 'PavingStones119', sha256: '3d2509600005ea3f5dc8e83905b881788393ea27078bac5858509f5121ce5d12' },
  { acg: 'PavingStones006', sha256: '3ac945b152c4a3e4703eab104e0bc91086acd6ddc41adf5936a596fc66faf3f2' }, { acg: 'Ground054', sha256: '19aafb7d257cff80eca5374b097abacb714149aa899891be82572e82fbac1326' },
  // desert and snow ground for the hero maps Brightmesa and Hollowmere (2026-12-08)
  { acg: 'Ground097', sha256: 'ea8e44e3c6a4805f53f77799d9d5e676b0421dd296cfb34eb236c3bbf6b062b8' }, { acg: 'Rock029', sha256: 'b8d3517cc73bf317a32ad1c3ca8bb4e4c7b8aed0eab30ee24a00c623374a8764' },
  { acg: 'Snow001', sha256: '41e2c9f4930ba174343fa89fc13affa100eebf1c672f4588d0d27c9b23b1de13' }, { acg: 'Ice002', sha256: '3bf100bb50073abb1bb22d636ce6c174aeafef85a9b812cec1f9a260616fefa4' },
];

/** Terrain types of the set, in the order the biome's slots read them (the biome names the ones a generated map paints with). */
const TILES: Tile[] = [
  { key: 'grass', id: 'u2050.terrain.Grass', className: 'grass', acg: 'Grass001', use: 'ground, main' },
  { key: 'meadow', id: 'u2050.terrain.Meadow', className: 'grass', acg: 'Grass004', use: 'ground, second (moisture patches)' },
  { key: 'mossgrass', id: 'u2050.terrain.MossyGrass', className: 'grass', acg: 'Grass007', use: 'ground, third (rare patches)' },
  { key: 'loam', id: 'u2050.terrain.Loam', className: 'dirt', acg: 'Ground037', use: 'forest floor, editor' },
  { key: 'dirt', id: 'u2050.terrain.Dirt', className: 'dirt', acg: 'Ground067', use: 'worn ground (lane floors, base pads)' },
  { key: 'clay', id: 'u2050.terrain.Clay', className: 'dirt', acg: 'Ground025', use: 'mud and clay, editor' },
  { key: 'sand', id: 'u2050.terrain.Sand', className: 'sand', acg: 'Ground080', use: 'shore of water' },
  { key: 'gravel', id: 'u2050.terrain.Gravel', className: 'gravel', acg: 'Gravel023', use: 'gravel, editor' },
  { key: 'rock', id: 'u2050.terrain.Rock', className: 'rock', acg: 'Rock047', use: 'bare rock, editor' },
  { key: 'cliff', id: 'u2050.terrain.Cliff', className: 'cliff', acg: 'Rock030', use: 'steep ground and cliff rims' },
  // Farm fields. ambientCG and Poly Haven have no CC0 ploughed-field texture (searched 2026-12-05), so these two are drawn here from pinned CC0 sources: the crop colour from `acg`, the soil between rows from Ground037.
  { key: 'croprows', id: 'u2050.terrain.CropRows', className: 'grass', acg: 'Grass004', use: 'farm field, green crop in furrowed rows (rows run along x), painted by map sources', field: 'crops' },
  { key: 'stubble', id: 'u2050.terrain.Stubble', className: 'dirt', acg: 'Grass007', use: 'harvested farm field, straw stubble with faint rows (rows run along x), painted by map sources', field: 'stubble' },
  // Town and path surfaces (ground detail, solar.io 2026-12-05: the references' ground is many hand-painted materials, cobbles, paving, packed dirt)
  { key: 'cobble', id: 'u2050.terrain.Cobble', className: 'pavement', acg: 'PavingStones046', use: 'town square and street apron, pale grey cobbles' },
  { key: 'cobbleold', id: 'u2050.terrain.CobbleOld', className: 'pavement', acg: 'PavingStones119', use: 'old cobbles, warm grey with moss in the joints (yards, lanes)' },
  { key: 'paving', id: 'u2050.terrain.Paving', className: 'pavement', acg: 'PavingStones006', use: 'concrete slabs, pavements and forecourts' },
  { key: 'path', id: 'u2050.terrain.Path', className: 'dirt', acg: 'Ground054', use: 'packed dirt, footpaths and farm tracks' },
  // Desert and snow ground (hero maps Brightmesa and Hollowmere, 2026-12-08)
  { key: 'desertsand', id: 'u2050.terrain.DesertSand', className: 'sand', acg: 'Ground097', use: 'warm orange desert sand with wind ripples (Brightmesa)' },
  { key: 'desertrock', id: 'u2050.terrain.DesertRock', className: 'rock', acg: 'Rock029', use: 'red-orange desert rock (Brightmesa)' },
  { key: 'snow', id: 'u2050.terrain.Snow', className: 'snow', acg: 'Snow001', use: 'fresh snow ground (Hollowmere)' },
  { key: 'ice', id: 'u2050.terrain.Ice', className: 'ice', acg: 'Ice002', use: 'frozen lake ice, cracked and teal (Hollowmere)' },
];
const SOIL = 'Ground037';

const ROADS: RoadSrc[] = [
  { key: 'gravel', id: 'u2050.road.Gravel', acg: 'Gravel040', width: 30, feather: 22, tint: [1, 0.97, 0.9], use: 'gravel track, the temperate biome road' },
  { key: 'asphalt', id: 'u2050.road.Asphalt', acg: 'Asphalt031', width: 36, feather: 6, tint: [0.62, 0.62, 0.64], use: 'paved road' },
];

const pin = process.argv.includes('--pin');
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

async function fetchZip(s: Source): Promise<string> {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, `${s.acg}_1K-PNG.zip`);
  if (!existsSync(file)) {
    const url = `https://ambientcg.com/get?file=${s.acg}_1K-PNG.zip`;
    const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    writeFileSync(file, new Uint8Array(await res.arrayBuffer()));
  }
  const got = sha(readFileSync(file));
  if (pin) console.log(`  { acg: '${s.acg}', sha256: '${got}' },`);
  else if (got !== s.sha256) throw new Error(`${s.acg}: SHA-256 ${got} is not the pinned ${s.sha256}`);
  return file;
}

interface Rgb { w: number; h: number; d: Float32Array }

/** The `_Color.png` of an archive as float RGB, halved once by a 2x2 box filter. */
async function colorOf(zip: string, acg: string): Promise<Rgb> {
  const png = new Uint8Array(execFileSync('unzip', ['-p', zip, `${acg}_1K-PNG_Color.png`], { maxBuffer: 1 << 28 }));
  const img = await decodePng(png);
  if (img.bitDepth !== 8 || img.channels < 3) throw new Error(`${acg}: expected 8-bit colour`);
  const w = img.width / 2;
  const h = img.height / 2;
  const d = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) s += img.data[((y * 2 + dy) * img.width + x * 2 + dx) * img.channels + c] as number;
    d[(y * w + x) * 3 + c] = s / 4;
  }
  return { w, h, d };
}

const clamp8 = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));

function rgbPng(t: Rgb): Uint8Array {
  const data = new Uint8Array(t.w * t.h * 3);
  for (let i = 0; i < data.length; i++) data[i] = clamp8(t.d[i] as number);
  return encodePngRaw({ width: t.w, height: t.h, channels: 3, bitDepth: 8, data }, { deflate });
}

/** Smoothstep. */
const sstep = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A small deterministic hash noise in 0..1. */
const hash2 = (x: number, y: number, s: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };

/** Furrow period in texels: 64 of 512 is one cell (the tile spans 8), so a 440 x 240 field carries 24 rows or more. Divides 512, so the rows tile. */
const ROW = 64;
const lum = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * A farm field tile drawn from two CC0 textures. Rows run along x (stripes vary with y), `ROW` texels apart. Crops: a green ridge over a dark furrow of soil; stubble: straw with faint, low rows of bare soil.
 * Each row gets its own brightness and a slow wobble along x (whole cycles per tile, so it tiles) so the field is not a ruler-ruled pattern.
 */
function fieldTile(crop: Rgb, soil: Rgb, kind: 'crops' | 'stubble'): Rgb {
  const out: Rgb = { w: SIZE, h: SIZE, d: new Float32Array(SIZE * SIZE * 3) };
  let mean = 0;
  for (let i = 0; i < crop.d.length; i += 3) mean += lum(crop.d[i] as number, crop.d[i + 1] as number, crop.d[i + 2] as number);
  mean /= crop.d.length / 3;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = (y * SIZE + x) * 3;
    const row = Math.floor(y / ROW);
    const ph = (y % ROW) / ROW;
    const ridge = 0.5 - 0.5 * Math.cos(ph * Math.PI * 2);
    const rowVar = 0.9 + 0.2 * hash2(row, 7, 3);
    const wobble = 1 + 0.07 * Math.sin((x / SIZE) * Math.PI * 2 * (1 + (row % 3))  + hash2(row, 1, 5) * 6.28);
    const gl = lum(crop.d[i] as number, crop.d[i + 1] as number, crop.d[i + 2] as number) / mean;
    // The soil is read as brightness only and tinted a field brown, so the moss in the source does not turn the furrows green.
    const sl = lum(soil.d[i] as number, soil.d[i + 1] as number, soil.d[i + 2] as number) * 1.15;
    const sr = sl * 1.0; const sg = sl * 0.76; const sb = sl * 0.55;
    let r: number; let g: number; let b: number;
    if (kind === 'crops') {
      const w = sstep(0.3, 0.62, ridge);
      const k = (0.55 + 0.45 * gl) * rowVar * wobble;
      const cr = 58 * k; const cg = 98 * k; const cb = 34 * k;
      const f = 0.62 + 0.38 * ridge;
      r = (sr * 0.62 * f) * (1 - w) + cr * w; g = (sg * 0.62 * f) * (1 - w) + cg * w; b = (sb * 0.62 * f) * (1 - w) + cb * w;
    } else {
      const soilShow = (1 - sstep(0.1, 0.5, ridge)) * 0.55;
      const k = (0.65 + 0.35 * gl) * rowVar * wobble;
      r = sr * 0.9 * soilShow + 190 * k * (1 - soilShow); g = sg * 0.9 * soilShow + 152 * k * (1 - soilShow); b = sb * 0.9 * soilShow + 92 * k * (1 - soilShow);
    }
    out.d[i] = r; out.d[i + 1] = g; out.d[i + 2] = b;
  }
  return out;
}

/**
 * One road atlas (512 x 512 RGBA). The straight strip is the 128 px band centred on row 85, tileable along u, its alpha feathered at both edges with a rough edge so a road is not a ruler
 * line. The junction and curve pieces stand where the engine's `load*` functions sample them (`roadJunctions.ts`): each offset there is the piece's ANCHOR (the joint), not a corner of its
 * picture, and 128 px is one road width. A piece is the road surface under the arms that meet there, each with the straight strip's own edge, so it joins the strips without a step.
 */
function roadAtlas(tex: Rgb, r: RoadSrc): Uint8Array {
  const data = new Uint8Array(SIZE * SIZE * 4);
  const body = (x: number, y: number): [number, number, number] => {
    const i = (((y % tex.h) + tex.h) % tex.h * tex.w + (((x % tex.w) + tex.w) % tex.w)) * 3;
    return [clamp8((tex.d[i] as number) * r.tint[0]), clamp8((tex.d[i + 1] as number) * r.tint[1]), clamp8((tex.d[i + 2] as number) * r.tint[2])];
  };
  const put = (x: number, y: number, a: number): void => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || a <= 0) return;
    const o = (y * SIZE + x) * 4;
    const [cr, cg, cb] = body(x, y);
    // never lower an alpha another piece already wrote
    if (a * 255 <= (data[o + 3] as number)) return;
    data[o] = cr; data[o + 1] = cg; data[o + 2] = cb; data[o + 3] = clamp8(a * 255);
  };
  const half = 64;
  const rough = (x: number, y: number): number => (hash2(x >> 2, y >> 2, 3) - 0.5) * 6;
  /** The road's alpha `d` pixels from its centre line. */
  const edge = (d: number, x: number, y: number): number => sstep(half + rough(x, y), half - r.feather + rough(x, y), d);
  // the straight strip: rows 21..149, centre 85
  for (let y = 0; y < 170; y++) for (let x = 0; x < SIZE; x++) put(x, y, edge(Math.abs(y - 85), x, y));
  // a piece: the alpha of the shape at (dx, dy) from its anchor, over the box x0..x1, y0..y1 round it
  const piece = (ax: number, ay: number, [x0, y0, x1, y1]: readonly [number, number, number, number], alpha: (dx: number, dy: number, x: number, y: number) => number): void => {
    for (let y = ay + y0; y <= ay + y1; y++) for (let x = ax + x0; x <= ax + x1; x++) put(x, y, alpha(x - ax, y - ay, x, y));
  };
  /** An arm running from the anchor toward (ux, uy): the distance to that ray. */
  const arm = (dx: number, dy: number, ux: number, uy: number): number => (dx * ux + dy * uy > 0 ? Math.abs(dx * uy - dy * ux) : Math.hypot(dx, dy));
  const D = Math.SQRT1_2;
  // tee: the through road runs up and down, the stem goes right. 4-way: both run through.
  piece(425, 255, [-67, -67, 67, 67], (dx, dy, x, y) => Math.max(edge(Math.abs(dx), x, y), dx >= 0 ? edge(Math.abs(dy), x, y) : 0));
  piece(425, 425, [-67, -67, 67, 67], (dx, dy, x, y) => Math.max(edge(Math.abs(dx), x, y), edge(Math.abs(dy), x, y)));
  // Y: one arm up, two down at 45 degrees
  piece(255, 226, [-101, -37, 101, 101], (dx, dy, x, y) => edge(Math.min(arm(dx, dy, 0, -1), arm(dx, dy, -D, D), arm(dx, dy, D, D)), x, y));
  // slanted tee: the through road runs up and down, the arm leaves down and to the right
  piece(202, 364, [-64, -35, 154, 138], (dx, dy, x, y) => edge(Math.min(Math.abs(dx), arm(dx, dy, D, D)), x, y));
  // the fade at a road's loose end: clear beyond it (left), solid where it meets the strip
  piece(106, 425, [-31, -68, 17, 68], (dx, dy, x, y) => edge(Math.abs(dy), x, y) * sstep(-31, 17, dx));
  // curves: 30 degrees of a ring, entering at the anchor's left heading right and turning UP (`loadCurve` bends to its left); its radius is 1.5 road widths, or half a width for a tight bend (`loadCurve`)
  const curve = (ay: number, radius: number): void => {
    const outer = radius + half + 3;
    piece(4, ay, [-4, -radius, Math.ceil(outer * 0.53), half + 3], (dx, dy, x, y) => {
      const turned = Math.atan2(dx, radius + dy);
      return turned < -0.03 || turned > Math.PI / 6 + 0.01 ? 0 : edge(Math.abs(Math.hypot(dx, radius + dy) - radius), x, y);
    });
  };
  curve(255, 192);
  curve(425, 64);
  return encodePngRaw({ width: SIZE, height: SIZE, channels: 4, bitDepth: 8, data }, { deflate });
}

async function main(): Promise<void> {
  const zips = new Map<string, string>();
  for (const s of SOURCES) zips.set(s.acg, await fetchZip(s));
  if (pin) return;
  mkdirSync(join(OUT, 'terrain'), { recursive: true });
  mkdirSync(join(OUT, 'textures'), { recursive: true });
  const colors = new Map<string, Rgb>();
  const colorFor = async (acg: string): Promise<Rgb> => { let c = colors.get(acg); if (c === undefined) { c = await colorOf(zips.get(acg) as string, acg); colors.set(acg, c); } return c; };
  const bytes: Record<string, number> = {};
  for (const t of TILES) {
    const png = rgbPng(t.field === undefined ? await colorFor(t.acg) : fieldTile(await colorFor(t.acg), await colorFor(SOIL), t.field));
    writeFileSync(join(OUT, `terrain/u2050-${t.key}.png`), png);
    bytes[`terrain/u2050-${t.key}.png`] = png.length;
  }
  const types = {
    schema: 'gen.terrain-types/0',
    types: TILES.map((t) => ({ id: t.id, texture: `terrain/u2050-${t.key}.png`, tilesAcross: SIZE / 64, className: t.className, blendEdges: true, restrictConstruction: false })).sort((a, b) => (a.id < b.id ? -1 : 1)),
  };
  writeFileSync(join(OUT, 'terrain/types.json'), `${JSON.stringify(types, null, 2)}\n`);
  const roads = { schema: 'gen.roads/0', roads: [] as unknown[], bridges: [] as unknown[] };
  for (const r of ROADS) {
    const png = roadAtlas(await colorFor(r.acg), r);
    writeFileSync(join(OUT, `textures/${r.key}-road.png`), png);
    bytes[`textures/${r.key}-road.png`] = png.length;
    roads.roads.push({ id: r.id, texture: `textures/${r.key}-road.png`, width: r.width, widthInTexture: 1 });
  }
  (roads.roads as { id: string }[]).sort((a, b) => (a.id < b.id ? -1 : 1));
  writeFileSync(join(OUT, 'roads.json'), `${JSON.stringify(roads, null, 2)}\n`);
  const assets = [...new Set([...TILES.map((t) => t.acg), ...ROADS.map((r) => r.acg)])].sort();
  const sources = {
    schema: 'gen.world-sources/0',
    pack: 'u2050.world',
    licence: { id: 'CC0-1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', note: 'ambientCG: "all assets are licensed under the Creative Commons CC0 1.0 Universal License" (https://docs.ambientcg.com/license/)' },
    assets: assets.map((acg) => ({
      asset: acg, page: `https://ambientcg.com/view?id=${acg}`, archive: `https://ambientcg.com/get?file=${acg}_1K-PNG.zip`, archiveSha256: (SOURCES.find((s) => s.acg === acg) as Source).sha256,
      file: `${acg}_1K-PNG_Color.png`, licence: 'CC0-1.0', usedFor: [...TILES.filter((t) => t.acg === acg).map((t) => `${t.id} (${t.use})`), ...ROADS.filter((r) => r.acg === acg).map((r) => `${r.id} (${r.use})`)],
    })),
    processing: 'Colour map only; 1024 px halved to 512 px by a 2x2 box filter (tileable stays tileable). Road atlases are drawn by tools/world/build-world.ts from the road surface texture.',
  };
  writeFileSync(join(OUT, 'licenses.json'), `${JSON.stringify(sources, null, 2)}\n`);
  mkdirSync(join(ROOT, 'content/world/u2050'), { recursive: true });
  writeFileSync(join(ROOT, 'content/world/u2050/sources.json'), `${JSON.stringify(sources, null, 2)}\n`);
  writeFileSync(join(OUT, 'pack.json'), `${JSON.stringify({ schema: 'gen.pack/0', id: 'u2050.world', kind: 'skin', version: '0.1.0', dependencies: [], generator: { name: 'tools/world/build-world.ts (ambientCG CC0 textures)', version: '0.1.0' } }, null, 2)}\n`);
  const total = Object.values(bytes).reduce((a, b) => a + b, 0);
  console.log(`wrote ${TILES.length} terrain tiles and ${ROADS.length} road atlases to ${OUT}: ${(total / 1024).toFixed(0)} KiB of images`);
  void dirname;
}

void main();
