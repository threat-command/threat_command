// The data of a map's small top-down picture (docs/plans/maps-2050.md 5.3: the library card's preview, the generate screen's overview): heights, paint and water sampled over the
// playable area, and where the starts and supply sites are. The screens colour it with their theme (`ui/previewImage.ts`). Pure, so Node tests cover it.
import { HEIGHT_UNIT, NO_PAINT } from '@threat-command/mapkit';
import type { MapSrcFolder } from '@threat-command/mapkit';
import type { MapPreview } from './api';

const CELL = 10;

/** True when a point is inside a polygon (even-odd rule). */
export function insidePolygon(x: number, y: number, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as readonly [number, number];
    const b = poly[j] as readonly [number, number];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/**
 * The preview of a source folder: the longer side of the playable area is `size` pixels, north up. A pixel takes the nearest height sample and paint of its centre; it is water when
 * its centre lies in a water polygon whose surface is above the ground there.
 */
export function previewOf(folder: MapSrcFolder, size: number, isSupply: (template: string) => boolean): MapPreview {
  const d = folder.doc;
  const g = d.grid;
  const w = (g.samplesX - 1 - 2 * g.border) * CELL;
  const h = (g.samplesY - 1 - 2 * g.border) * CELL;
  const n = Math.max(8, Math.round(size));
  const width = w >= h ? n : Math.max(1, Math.round((n * w) / h));
  const height = h >= w ? n : Math.max(1, Math.round((n * h) / w));
  const ground = new Float32Array(width * height);
  const paint = new Uint8Array(width * height).fill(NO_PAINT);
  const water = new Uint8Array(width * height);
  const toWorld = (px: number, py: number): [number, number] => [((px + 0.5) / width) * w, h - ((py + 0.5) / height) * h];
  const toPixel = (x: number, y: number): [number, number] => [(x / w) * width, ((h - y) / h) * height];
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const [x, y] = toWorld(px, py);
      const i = Math.min(g.samplesX - 1, Math.max(0, Math.round(x / CELL + g.border)));
      const j = Math.min(g.samplesY - 1, Math.max(0, Math.round(y / CELL + g.border)));
      const k = py * width + px;
      const z = (folder.height[j * g.samplesX + i] as number) * HEIGHT_UNIT;
      ground[k] = z;
      paint[k] = folder.paint[j * g.samplesX + i] as number;
      for (const body of d.water) if (body.height > z && insidePolygon(x, y, body.points)) { water[k] = 1; break; }
    }
  }
  return {
    width, height, scale: w / width, ground, paint, water,
    textures: d.textures.map((t) => t.type),
    starts: d.players.map((p) => toPixel(p.start[0], p.start[1])),
    supplies: d.objects.filter((o) => isSupply(o.template)).map((o) => toPixel(o.pos[0], o.pos[1])),
    ...(d.meta?.season === undefined ? {} : { season: d.meta.season }),
  };
}
