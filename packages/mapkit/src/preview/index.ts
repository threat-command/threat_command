// The map preview (docs/plans/maps-2050.md 3.3): a 512 px image of a source folder for a library card or a contact sheet. A pure function of the source (no GPU, no DOM), so the
// CLI and the browser draw the same picture: slope-shaded ground tinted by the paint of each sample, water, roads, then the supply sites, tech buildings and the starts in the
// player colours. It is DERIVED: never hashed, never needed to load a map.

import { dmath } from '@threat-command/sim';
import { encodePngRaw } from '@threat-command/formats';
import type { Deflate } from '@threat-command/formats';
import { FLAT_WATER, seasonFlat, seasonOf } from '@threat-command/packs';
import type { MapPaletteV0, MapSeasonV0 } from '@threat-command/packs';
import type { MapSrcFolder } from '../source/folder';
import { HEIGHT_UNIT } from '../source/folder';

export const PREVIEW_SIZE = 512;
const PLAYER = [[59, 111, 224], [217, 58, 58], [63, 176, 74], [224, 181, 38], [155, 71, 201], [47, 181, 181], [224, 122, 38], [191, 191, 191]] as const;

/** A colour for a terrain type id: by the words in its name (grass, rock, sand, snow ...), else a stable hash. */
export function typeColour(type: string): [number, number, number] {
  const t = type.toLowerCase();
  if (/rock|cliff|stone|mountain/.test(t)) return [128, 124, 118];
  if (/worn|road|path|gravel/.test(t)) return [152, 136, 106];
  if (/sand|desert|dune/.test(t)) return [214, 190, 130];
  if (/snow|ice/.test(t)) return [235, 240, 245];
  if (/dirt|mud|earth|soil|crack/.test(t)) return [124, 98, 68];
  if (/grass|moss|field|forest/.test(t)) return [92, 136, 66];
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) | 0;
  return [80 + ((h >>> 0) % 120), 80 + ((h >>> 8) % 120), 80 + ((h >>> 16) % 120)];
}

/** What a season changes besides the ground: trees, water, and roads that are pale in summer and would vanish on snow. */
const PREVIEW_INKS: Readonly<Record<MapSeasonV0, { tree: readonly [number, number, number]; water: readonly [number, number, number]; road: readonly [number, number, number]; paved: readonly [number, number, number] }>> = {
  summer: { tree: [30, 80, 36], water: [40, 110, 190], road: [226, 206, 150], paved: [244, 240, 228] },
  autumn: { tree: [150, 62, 24], water: FLAT_WATER.autumn, road: [226, 206, 150], paved: [244, 240, 228] },
  winter: { tree: [96, 106, 116], water: FLAT_WATER.winter, road: [112, 98, 82], paved: [66, 68, 76] },
};

export interface PreviewOptions {
  size?: number;
  /** Draws the palette's supply sites and tech buildings as dots. */
  palette?: MapPaletteV0;
}

/** RGB, north-first, `size * size * 3`. The playable square (or rectangle, scaled to fit) fills the image. */
export function renderPreviewPixels(f: MapSrcFolder, opts: PreviewOptions = {}): { width: number; height: number; data: Uint8Array } {
  const { samplesX: sx, samplesY: sy, border } = f.doc.grid;
  const px = (sx - 1 - 2 * border) * 10;
  const py = (sy - 1 - 2 * border) * 10;
  const size = opts.size ?? PREVIEW_SIZE;
  const scale = size / Math.max(px, py);
  const W = Math.max(1, Math.round(px * scale));
  const H = Math.max(1, Math.round(py * scale));
  const data = new Uint8Array(W * H * 3);
  const season = seasonOf(f.doc.meta.season);
  const ink = PREVIEW_INKS[season];
  const cols = f.doc.textures.map((t) => seasonFlat(season, t.type, typeColour(t.type)));
  const hAt = (i: number, j: number): number => (f.height[Math.max(0, Math.min(sy - 1, j)) * sx + Math.max(0, Math.min(sx - 1, i))] as number) * HEIGHT_UNIT;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const wx = (x + 0.5) / scale;
      const wy = py - (y + 0.5) / scale;
      const i = Math.min(sx - 1, Math.max(0, Math.round(wx / 10) + border));
      const j = Math.min(sy - 1, Math.max(0, Math.round(wy / 10) + border));
      const slot = f.paint[j * sx + i] as number;
      const c = cols[slot] ?? [100, 110, 100];
      // shade by the slope toward the north-west light, plus a little by height
      const shade = 1 + Math.max(-0.4, Math.min(0.4, ((hAt(i - 1, j + 1) - hAt(i + 1, j - 1)) * 0.5) / 6)) + (hAt(i, j) - 50) * 0.002;
      const k = (y * W + x) * 3;
      data[k] = Math.max(0, Math.min(255, c[0] * shade));
      data[k + 1] = Math.max(0, Math.min(255, c[1] * shade));
      data[k + 2] = Math.max(0, Math.min(255, c[2] * shade));
    }
  }
  const dot = (wx: number, wy: number, r: number, col: readonly [number, number, number]): void => {
    const cx = wx * scale;
    const cy = (py - wy) * scale;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (x < 0 || y < 0 || x >= W || y >= H || (x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r) continue;
      const k = (y * W + x) * 3;
      data[k] = col[0]; data[k + 1] = col[1]; data[k + 2] = col[2];
    }
  };
  // water: even-odd scanline fill
  for (const w of f.doc.water) {
    const pts = w.points;
    for (let y = 0; y < H; y++) {
      const wy = py - (y + 0.5) / scale;
      const j0 = Math.min(sy - 1, Math.max(0, Math.round(wy / 10) + border));
      const xs: number[] = [];
      for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
        const p = pts[a] as [number, number];
        const q = pts[b] as [number, number];
        if (p[1] > wy !== q[1] > wy) xs.push(p[0] + ((wy - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
      }
      xs.sort((u, v) => u - v);
      for (let n = 0; n + 1 < xs.length; n += 2) {
        for (let x = Math.max(0, Math.floor((xs[n] as number) * scale)); x <= Math.min(W - 1, Math.floor((xs[n + 1] as number) * scale)); x++) {
          // under water only where the ground is below the surface: nested outlines (a river's two banks) fill a ring, not the island inside
          if (hAt(Math.min(sx - 1, Math.max(0, Math.round((x + 0.5) / scale / 10) + border)), j0) >= w.height) continue;
          const k = (y * W + x) * 3;
          for (let c3 = 0; c3 < 3; c3++) data[k + c3] = (data[k + c3] as number) * 0.35 + (ink.water[c3] as number) * 0.65;
        }
      }
    }
  }
  for (const r of f.doc.roads) for (const p of r.points) dot(p[0], p[1], /Asphalt/.test(r.type) ? 2 : 1, /Asphalt/.test(r.type) ? ink.paved : ink.road);
  // bridges as a grey bar, then the scenery as small dots (trees, buildings, cars)
  for (const b of f.doc.bridges) {
    const len = dmath.hypot(b.to[0] - b.from[0], b.to[1] - b.from[1]);
    for (let d = 0; d <= len; d += 6) dot(b.from[0] + ((b.to[0] - b.from[0]) * d) / len, b.from[1] + ((b.to[1] - b.from[1]) * d) / len, 2, [150, 150, 156]);
  }
  for (const o of f.doc.objects) {
    if (o.template.includes('.prop.Tree')) dot(o.pos[0], o.pos[1], 0.8, ink.tree);
    else if (o.template.includes('.prop.Civ')) dot(o.pos[0], o.pos[1], 1.6, [96, 60, 44]);
    else if (o.template.includes('.prop.Car')) dot(o.pos[0], o.pos[1], 0.8, [200, 60, 60]);
    else if (o.template.includes('.prop.Rock') || o.template.includes('.prop.Boulder')) dot(o.pos[0], o.pos[1], 1, [120, 120, 124]);
  }
  const supply = new Set(opts.palette === undefined ? [] : [opts.palette.supply.main, opts.palette.supply.expansion]);
  const tech = new Set(opts.palette?.tech.map((t) => t.template) ?? []);
  for (const o of f.doc.objects) {
    if (supply.has(o.template)) dot(o.pos[0], o.pos[1], 2.5, [255, 255, 255]);
    else if (tech.has(o.template)) dot(o.pos[0], o.pos[1], 2.5, [255, 150, 40]);
  }
  f.doc.players.forEach((p, i) => { dot(p.start[0], p.start[1], 6.5, [0, 0, 0]); dot(p.start[0], p.start[1], 5, PLAYER[i % PLAYER.length] as readonly [number, number, number]); });
  return { width: W, height: H, data };
}

/** The preview as a PNG (`deflate` compresses it; without one the PNG is stored uncompressed, valid and larger). */
export function renderPreview(f: MapSrcFolder, opts: PreviewOptions & { deflate?: Deflate } = {}): Uint8Array {
  const img = renderPreviewPixels(f, opts);
  return encodePngRaw({ width: img.width, height: img.height, channels: 3, bitDepth: 8, data: img.data }, opts.deflate === undefined ? {} : { deflate: opts.deflate });
}
