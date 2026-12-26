// Writes the engine's own generic terrain textures (`content/packs/engine-generic/terrain/`): four 128 x 128 images made here from value noise, plus `types.json`. They are ours (no
// outside source, nothing from any game), deterministic, and small; the 2050 world pack (MK-5) replaces them with real CC0 sets. Run: `npx tsx tools/maps/make-terrain-textures.ts`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { encodePngRaw } from '@threat-command/formats';
import { fractalNoise } from '../../packages/mapkit/src/generate/rng';

const OUT = join(fileURLToPath(new URL('../../', import.meta.url)), 'content/packs/engine-generic/terrain');
const SIZE = 128;

interface Spec { key: string; id: string; base: [number, number, number]; variance: number; scale: number; seed: number }
const SPECS: Spec[] = [
  { key: 'grass', id: 'generic.terrain.Grass', base: [74, 112, 52], variance: 26, scale: 24, seed: 11 },
  { key: 'dirt', id: 'generic.terrain.Dirt', base: [128, 104, 72], variance: 24, scale: 20, seed: 23 },
  { key: 'worn', id: 'generic.terrain.Worn', base: [150, 134, 104], variance: 18, scale: 16, seed: 37 },
  { key: 'rock', id: 'generic.terrain.Rock', base: [112, 112, 116], variance: 34, scale: 12, seed: 41 },
];

mkdirSync(OUT, { recursive: true });
for (const s of SPECS) {
  const data = new Uint8Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      // wrap the lattice so the texture tiles: noise of (x, y) and of the shifted copies, blended by distance to the seam
      const n = (px: number, py: number): number => fractalNoise(s.seed, px, py, s.scale, 3);
      const u = x / SIZE;
      const v = y / SIZE;
      const a = n(x, y) * (1 - u) * (1 - v) + n(x - SIZE, y) * u * (1 - v) + n(x, y - SIZE) * (1 - u) * v + n(x - SIZE, y - SIZE) * u * v;
      for (let c = 0; c < 3; c++) data[(y * SIZE + x) * 3 + c] = Math.max(0, Math.min(255, Math.round((s.base[c] as number) + a * s.variance)));
    }
  }
  writeFileSync(join(OUT, `${s.key}.png`), encodePngRaw({ width: SIZE, height: SIZE, channels: 3, bitDepth: 8, data }, { deflate: (b) => new Uint8Array(deflateSync(b, { level: 9 })) }));
}
const types = {
  schema: 'gen.terrain-types/0',
  types: SPECS.map((s) => ({ id: s.id, texture: `terrain/${s.key}.png`, tilesAcross: SIZE / 64, className: s.key, blendEdges: true, restrictConstruction: false })).sort((a, b) => (a.id < b.id ? -1 : 1)),
};
writeFileSync(join(OUT, 'types.json'), `${JSON.stringify(types, null, 2)}\n`);
console.log(`wrote ${SPECS.length} textures and types.json to ${OUT}`);
