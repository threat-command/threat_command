// Builds the normal and height pictures of the 2050 ground (docs/plans/environment-look.md E3, slice 4; on in every 2050 game since the ground-detail work): one per terrain type that has a photographed surface.
//   npx tsx tools/world/build-envlook-ground.ts
// Each comes out of the ambientCG `1K-PNG` archive that `tools/world/build-world.ts` already pins for that slot's colour map (same asset, same SHA-256, CC0 1.0; the archives are read from
// `.scratch/world-cache`, fetched when missing): its `_NormalGL.png` (tangent space, +Y up the picture) and `_Displacement.png`, each halved to 512 px by a 2x2 box filter (the normals are
// averaged as vectors and made unit length again), packed as one RGBA picture, red-green-blue the normal and alpha the height. `apps/game/src/render/envlook/ground-<slot>.png`.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { decodePng, encodePngRaw, type RawImage } from '@threat-command/formats';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CACHE = join(ROOT, '.scratch/world-cache');
const OUT = join(ROOT, 'apps/game/src/render/envlook');

/** The slots: the world pack's terrain type each one gives relief to and the ambientCG archive of its colour map (the SHA-256 is read from `content/world/u2050/sources.json`, the one pin). CropRows and Stubble are drawn by the tool and have none. */
const SLOT_LIST = [
  ['grass', 'Grass', 'Grass001'], ['meadow', 'Meadow', 'Grass004'], ['mossgrass', 'MossyGrass', 'Grass007'], ['loam', 'Loam', 'Ground037'], ['dirt', 'Dirt', 'Ground067'], ['clay', 'Clay', 'Ground025'],
  ['sand', 'Sand', 'Ground080'], ['gravel', 'Gravel', 'Gravel023'], ['rock', 'Rock', 'Rock047'], ['cliff', 'Cliff', 'Rock030'],
  ['cobble', 'Cobble', 'PavingStones046'], ['cobbleold', 'CobbleOld', 'PavingStones119'], ['paving', 'Paving', 'PavingStones006'], ['path', 'Path', 'Ground054'],
  ['desertsand', 'DesertSand', 'Ground097'], ['desertrock', 'DesertRock', 'Rock029'], ['snow', 'Snow', 'Snow001'], ['ice', 'Ice', 'Ice002'],
] as const;
const PINS = new Map((JSON.parse(readFileSync(join(ROOT, 'content/world/u2050/sources.json'), 'utf8')) as { assets: { asset: string; archiveSha256: string }[] }).assets.map((a) => [a.asset, a.archiveSha256]));
const SLOTS = SLOT_LIST.map(([key, name, acg]) => ({ key, type: `u2050.terrain.${name}`, acg, sha256: PINS.get(acg) as string }));

const deflate = (b: Uint8Array): Uint8Array => new Uint8Array(deflateSync(b, { level: 9 }));
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

async function fetchZip(acg: string, want: string): Promise<string> {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, `${acg}_1K-PNG.zip`);
  if (!existsSync(file)) {
    const url = `https://ambientcg.com/get?file=${acg}_1K-PNG.zip`;
    const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    writeFileSync(file, new Uint8Array(await res.arrayBuffer()));
  }
  const got = sha(readFileSync(file));
  if (got !== want) throw new Error(`${acg}: SHA-256 ${got} is not the pinned ${want}`);
  return file;
}

async function member(zip: string, name: string): Promise<RawImage> {
  return decodePng(new Uint8Array(execFileSync('unzip', ['-p', zip, name], { maxBuffer: 1 << 28 })));
}

/** One sample of an image as 0..1, whatever its depth. */
const unit = (img: RawImage, i: number): number => (img.data[i] as number) / (img.bitDepth === 16 ? 65535 : 255);

for (const slot of SLOTS) {
  const zip = await fetchZip(slot.acg, slot.sha256);
  const normal = await member(zip, `${slot.acg}_1K-PNG_NormalGL.png`);
  const height = await member(zip, `${slot.acg}_1K-PNG_Displacement.png`);
  if (normal.width !== 1024 || normal.height !== 1024 || normal.channels < 3 || height.width !== 1024 || height.height !== 1024) throw new Error(`${slot.acg}: expected 1024 px maps`);
  const size = 512;
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let nx = 0, ny = 0, nz = 0, h = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const p = (y * 2 + dy) * 1024 + x * 2 + dx;
      nx += unit(normal, p * normal.channels) * 2 - 1;
      ny += unit(normal, p * normal.channels + 1) * 2 - 1;
      nz += unit(normal, p * normal.channels + 2) * 2 - 1;
      h += unit(height, p * height.channels);
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    const o = (y * size + x) * 4;
    out[o] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
    out[o + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
    out[o + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
    out[o + 3] = Math.round((h / 4) * 255);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `ground-${slot.key}.png`), encodePngRaw({ width: size, height: size, channels: 4, bitDepth: 8, data: out }, { deflate }));
  console.log(`ground-${slot.key}.png  ${slot.type}  from ${slot.acg}`);
}
