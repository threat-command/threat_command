// `map diff a b` (docs/plans/maps-2050.md 6.1): what differs between two source folders. map.json is canonical JSON with one entity per line, so a changed object, path or polygon
// is one removed and one added line; the rasters are compared sample by sample and the changed region is drawn.

import { encodePngRaw } from '@threat-command/formats';
import type { Deflate } from '@threat-command/formats';
import { canonicalJson } from '../json/canonical';
import type { MapSrcFolder } from '../source/folder';

export interface RasterDiff { name: string; changed: number; bbox: [number, number, number, number] | null }
export interface MapDiff {
  /** Lines of map.json only in `a`, and only in `b`. */
  removed: string[];
  added: string[];
  rasters: RasterDiff[];
  same: boolean;
  /** Present when the grids match: one pixel per height sample, north-first, red = height, blue = paint, yellow = passability (a cell is drawn at its south-west sample). */
  image: { width: number; height: number; data: Uint8Array } | null;
}

function lineDiff(a: string[], b: string[]): { removed: string[]; added: string[] } {
  const count = new Map<string, number>();
  for (const l of a) count.set(l, (count.get(l) ?? 0) + 1);
  const added: string[] = [];
  for (const l of b) { const c = count.get(l) ?? 0; if (c > 0) count.set(l, c - 1); else added.push(l); }
  const removed: string[] = [];
  for (const [l, c] of count) for (let i = 0; i < c; i++) removed.push(l);
  return { removed, added };
}

export function diffFolders(a: MapSrcFolder, b: MapSrcFolder): MapDiff {
  const { removed, added } = lineDiff(canonicalJson(a.doc).split('\n'), canonicalJson(b.doc).split('\n'));
  const gridSame = a.doc.grid.samplesX === b.doc.grid.samplesX && a.doc.grid.samplesY === b.doc.grid.samplesY;
  const rasters: RasterDiff[] = [];
  let image: MapDiff['image'] = null;
  if (gridSame) {
    const sx = a.doc.grid.samplesX;
    const sy = a.doc.grid.samplesY;
    const data = new Uint8Array(sx * sy * 3).fill(24);
    const one = (name: string, x: ArrayLike<number>, y: ArrayLike<number>, w: number, h: number, col: [number, number, number]): void => {
      let changed = 0;
      let bb: [number, number, number, number] | null = null;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        if (x[j * w + i] === y[j * w + i]) continue;
        changed++;
        bb = bb === null ? [i, j, i, j] : [Math.min(bb[0], i), Math.min(bb[1], j), Math.max(bb[2], i), Math.max(bb[3], j)];
        const k = ((sy - 1 - j) * sx + i) * 3;
        data[k] = Math.max(data[k] as number, col[0]); data[k + 1] = Math.max(data[k + 1] as number, col[1]); data[k + 2] = Math.max(data[k + 2] as number, col[2]);
      }
      rasters.push({ name, changed, bbox: bb });
    };
    one('height.png', a.height, b.height, sx, sy, [255, 60, 60]);
    one('paint.png', a.paint, b.paint, sx, sy, [60, 90, 255]);
    one('passability.png', a.passability, b.passability, sx - 1, sy - 1, [255, 220, 40]);
    image = { width: sx, height: sy, data };
  } else rasters.push({ name: 'grid', changed: -1, bbox: null });
  return { removed, added, rasters, same: removed.length === 0 && added.length === 0 && rasters.every((r) => r.changed === 0), image };
}

export function diffImagePng(d: MapDiff, deflate?: Deflate): Uint8Array | null {
  if (d.image === null) return null;
  return encodePngRaw({ width: d.image.width, height: d.image.height, channels: 3, bitDepth: 8, data: d.image.data }, deflate === undefined ? {} : { deflate });
}
