// A large synthetic terrain input for load and frame-rate measurements (Milestone 3 WP-C criterion 3): no game data.
// Heights are layered sines, cells use 43 texture slots of mixed sizes (up to 640 px, like the stock worst case) with
// blend layers on about 12% of the cells and a three-way layer on 1%.
import { encodeCell, type Cell } from '@threat-command/packs';
import type { RgbaImage } from '@threat-command/formats';
import { STUB_LIGHTS, stubMapAndLook, stubWaterSettings } from './stubMap';
import type { TerrainInput } from './terrainView';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noiseImage(size: number, seed: number): RgbaImage {
  const r = rng(seed);
  const base = [60 + r() * 150, 60 + r() * 150, 60 + r() * 150];
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const n = (r() - 0.5) * 50;
    data[i * 4] = Math.max(0, Math.min(255, base[0]! + n));
    data[i * 4 + 1] = Math.max(0, Math.min(255, base[1]! + n));
    data[i * 4 + 2] = Math.max(0, Math.min(255, base[2]! + n));
    data[i * 4 + 3] = 255;
  }
  return { width: size, height: size, data };
}

export function buildSyntheticInput(samples = 630, slots = 43): TerrainInput {
  const { map, look } = stubMapAndLook();
  const border = 30;
  const cellsN = samples - 1;
  const r = rng(42);

  const heightsSouth = new Uint8Array(samples * samples);
  for (let j = 0; j < samples; j++) {
    for (let i = 0; i < samples; i++) {
      const v = 70 + 40 * Math.sin(i / 23) * Math.cos(j / 31) + 25 * Math.sin((i + j) / 11) + 12 * Math.sin(i / 5 + j / 7);
      heightsSouth[j * samples + i] = Math.max(0, Math.min(255, Math.round(v)));
    }
  }
  const heights = new Uint8Array(samples * samples);
  for (let rrow = 0; rrow < samples; rrow++) heights.set(heightsSouth.subarray((samples - 1 - rrow) * samples, (samples - rrow) * samples), rrow * samples);

  const cells = new Uint16Array(cellsN * cellsN * 4);
  for (let y = 0; y < cellsN; y++) {
    for (let x = 0; x < cellsN; x++) {
      const region = ((Math.floor(x / 40) * 7 + Math.floor(y / 40) * 3) % slots);
      const cell: Cell = { base: region, geomFlip: r() < 0.08, blend: null, extra: null, cliff: 0 };
      if (r() < 0.12) cell.blend = { slot: (region + 1 + Math.floor(r() * 5)) % slots, corners: 1 + Math.floor(r() * 15), flip: r() < 0.5 };
      if (r() < 0.01) cell.extra = { slot: (region + 9) % slots, corners: 1 + Math.floor(r() * 15), flip: r() < 0.5 };
      cells.set(encodeCell(cell), ((cellsN - 1 - y) * cellsN + x) * 4);
    }
  }

  const sizes = [64, 128, 256, 512, 640];
  const slotImages = Array.from({ length: slots }, (_, i) => noiseImage(sizes[i % sizes.length]!, 1000 + i));
  const lighting = { terrain: STUB_LIGHTS, objects: STUB_LIGHTS };
  const size = (samples - 1 - border * 2) * 10;
  const lake: [number, number, number][] = [[size * 0.3, size * 0.3, 60], [size * 0.7, size * 0.3, 60], [size * 0.7, size * 0.7, 60], [size * 0.3, size * 0.7, 60]];
  return {
    map: { ...map, id: 'synthetic.grid', grid: { samplesX: samples, samplesY: samples, cellSize: 10, heightStep: 0.625, border }, waterAreas: [{ name: 'lake', kind: 'standing', height: 60, riverStart: null, points: lake }] },
    look: {
      ...look, id: 'synthetic.grid',
      textures: slotImages.map((_, i) => ({ type: `synthetic.T${i}`, tilesAcross: Math.max(1, Math.min(10, Math.floor(sizes[i % sizes.length]! / 64))) })),
      cliffUvs: [], lighting: { morning: lighting, afternoon: lighting, evening: lighting, night: lighting },
    },
    heights, cells, slotImages,
    macroImage: noiseImage(256, 7),
    water: { settings: stubWaterSettings(), texture: noiseImage(128, 9) },
  };
}
