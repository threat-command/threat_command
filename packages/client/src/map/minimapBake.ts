// The minimap's terrain picture (Milestone 6 plan 7.4 item 3): baked once per map from the look data and the heights. Each output pixel takes the average colour
// of the base texture of the cell under it (`cells.png` base slot, the decoded class image of that slot), shaded by the slope of the heights (light from the
// north-west) and tinted blue inside the map's water areas. Pure: decoded arrays in, RGBA out (row 0 = north), so it is tested without a GPU.
import { decodeCell } from '@threat-command/packs';
import type { MapV0 } from '@threat-command/packs';
import type { RgbaImage } from '@threat-command/formats';
import { FLAT_WATER, seasonFlat, type SeasonId } from '../look/season';

export interface MinimapBakeInput {
  map: Pick<MapV0, 'grid' | 'boundaries' | 'waterAreas'>;
  /** samplesX * samplesY height bytes, north first. */
  heights: Uint8Array;
  /** (samplesX - 1) * (samplesY - 1) RGBA16 cells, north first. */
  cells: Uint16Array;
  /** One decoded class image per look slot; null when missing. */
  slotImages: readonly (RgbaImage | null)[];
  /** The season the map is drawn in, with the terrain type of each look slot (look/season.ts `seasonFlat`); absent: summer, the textures' own colours. */
  season?: { id: SeasonId; types: readonly string[] };
}

export interface MinimapImage {
  width: number;
  height: number;
  /** RGBA8, row 0 = north. */
  data: Uint8ClampedArray;
  /** World units covered: the playable extent. */
  world: { width: number; height: number };
}

const FALLBACK: readonly [number, number, number] = [112, 118, 96];
const WATER: readonly [number, number, number] = [58, 104, 150];

/** The mean colour of an image (alpha-weighted; opaque grey when there is none). */
export function meanColor(img: RgbaImage | null): [number, number, number] {
  if (img === null || img.width * img.height === 0) return [FALLBACK[0], FALLBACK[1], FALLBACK[2]];
  let r = 0, g = 0, b = 0, n = 0;
  const step = Math.max(1, Math.floor((img.width * img.height) / 4096)); // a sample is enough
  for (let i = 0; i < img.width * img.height; i += step) {
    const a = img.data[i * 4 + 3] as number;
    if (a < 8) continue;
    r += img.data[i * 4] as number;
    g += img.data[i * 4 + 1] as number;
    b += img.data[i * 4 + 2] as number;
    n++;
  }
  return n === 0 ? [FALLBACK[0], FALLBACK[1], FALLBACK[2]] : [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

function inside(poly: readonly [number, number, number][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as [number, number, number];
    const b = poly[j] as [number, number, number];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** Bakes the picture at most `size` pixels on its longer side. */
export function bakeMinimap(input: MinimapBakeInput, size = 256): MinimapImage {
  const { map, heights, cells, slotImages } = input;
  const { samplesX, samplesY, border } = map.grid;
  const playW = (map.boundaries[0]?.[0] ?? samplesX - 1 - 2 * border) * 10;
  const playH = (map.boundaries[0]?.[1] ?? samplesY - 1 - 2 * border) * 10;
  const scale = size / Math.max(playW, playH);
  const w = Math.max(1, Math.round(playW * scale));
  const h = Math.max(1, Math.round(playH * scale));
  const season = input.season === undefined || input.season.id === 'summer' ? null : { id: input.season.id, types: input.season.types };
  const colors = slotImages.map((img, i) => (season === null ? meanColor(img) : seasonFlat(season.id, season.types[i] ?? '', meanColor(img))));
  const wet = season === null ? WATER : FLAT_WATER[season.id];
  const out = new Uint8ClampedArray(w * h * 4);
  const cellsX = samplesX - 1;
  const cellsY = samplesY - 1;
  // heights are north first: sample (i, j) with j counted from the south
  const hAt = (i: number, j: number): number => {
    const ci = Math.max(0, Math.min(samplesX - 1, i));
    const cj = Math.max(0, Math.min(samplesY - 1, j));
    return (heights[(samplesY - 1 - cj) * samplesX + ci] as number) ?? 0;
  };
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = ((px + 0.5) / w) * playW;
      const y = ((h - py - 0.5) / h) * playH; // row 0 is the north edge
      const ci = border + Math.floor(x / 10);
      const cj = border + Math.floor(y / 10);
      let base = 0;
      if (ci >= 0 && ci < cellsX && cj >= 0 && cj < cellsY) {
        const o = ((cellsY - 1 - cj) * cellsX + ci) * 4;
        base = decodeCell(cells[o] as number, cells[o + 1] as number, cells[o + 2] as number, cells[o + 3] as number).base;
      }
      const col = colors[base] ?? [FALLBACK[0], FALLBACK[1], FALLBACK[2]];
      // slope toward the south-east darkens, toward the north-west lights (EA's terrain light comes from the upper left)
      const dx = hAt(ci + 1, cj) - hAt(ci - 1, cj);
      const dy = hAt(ci, cj + 1) - hAt(ci, cj - 1);
      const shade = Math.max(0.55, Math.min(1.45, 1 + (dx - dy) * 0.045));
      let r = col[0] * shade, g = col[1] * shade, b = col[2] * shade;
      for (const a of map.waterAreas) {
        // a standing water area is a flat sheet at its own height: ground below it is under water, ground above it is dry land
        if (a.kind === 'standing' && hAt(ci, cj) * map.grid.heightStep < a.height && inside(a.points, x, y)) { r = r * 0.35 + wet[0] * 0.65; g = g * 0.35 + wet[1] * 0.65; b = b * 0.35 + wet[2] * 0.65; break; }
      }
      const o = (py * w + px) * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out, world: { width: playW, height: playH } };
}
