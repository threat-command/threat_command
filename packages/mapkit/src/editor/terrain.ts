// What the editor's view needs of the ground, derived from the source the same way the compiler derives it (docs/plans/maps-2050.md 5.4: "The paint to cells derivation re-runs for the
// dirty cells plus a one-cell ring"). The runtime height bytes, the per-cell blend data and the cliff classes, for the whole map or for the part an edit touched. The compiler stays
// the one authority: these call its own `heightByte`, `deriveCells` and cliff rule, so a map that looks right in the editor compiles to the same ground.

import { PASS_BLOCK, PASS_OPEN } from '../source/folder';
import type { MapSrcFolder } from '../source/folder';
import { CLIFF_SLOPE_LIMIT, HEIGHT_STEP, heightByte } from '../compile';
import { deriveCells } from '../compile/paint';
import type { PaintStats } from '../compile/paint';

export interface SampleBox { x0: number; y0: number; x1: number; y1: number }

/** Runtime height bytes, south-first, one per sample. */
export function heightBytes(f: MapSrcFolder, into?: Uint8Array): Uint8Array {
  const out = into ?? new Uint8Array(f.height.length);
  for (let i = 0; i < out.length; i++) out[i] = heightByte(f.height[i] as number);
  return out;
}

/** The same bytes for a box of samples, written into `into` (the whole-map array the view keeps). */
export function heightBytesRegion(f: MapSrcFolder, box: SampleBox, into: Uint8Array): void {
  const sx = f.doc.grid.samplesX;
  for (let j = Math.max(0, box.y0); j <= Math.min(f.doc.grid.samplesY - 1, box.y1); j++) {
    for (let i = Math.max(0, box.x0); i <= Math.min(sx - 1, box.x1); i++) into[j * sx + i] = heightByte(f.height[j * sx + i] as number);
  }
}

/** The blend data (RGBA16 per cell, south-first) of the whole map. */
export function cellData(f: MapSrcFolder, h8: Uint8Array): { cells: Uint16Array; stats: PaintStats } {
  const stats: PaintStats = { approximated: 0, dropped: 0 };
  const { samplesX, samplesY } = f.doc.grid;
  return { cells: deriveCells(f.paint, h8, samplesX, samplesY, f.doc.textures.length, stats), stats };
}

/**
 * Recomputes the blend data of the cells that have a corner in `box`, in place in `cells` (the whole-map array). Cell derivation reads a cell's four corners only, so a crop of the
 * grid one cell wider on each side gives exactly the cells the whole-map pass would.
 */
export function cellDataRegion(f: MapSrcFolder, h8: Uint8Array, box: SampleBox, cells: Uint16Array): { x0: number; y0: number; x1: number; y1: number } {
  const g = f.doc.grid;
  const cx = g.samplesX - 1;
  const cy = g.samplesY - 1;
  const c0x = Math.max(0, box.x0 - 1);
  const c0y = Math.max(0, box.y0 - 1);
  const c1x = Math.min(cx - 1, box.x1);
  const c1y = Math.min(cy - 1, box.y1);
  if (c1x < c0x || c1y < c0y) return { x0: c0x, y0: c0y, x1: c1x, y1: c1y };
  const w = c1x - c0x + 2;
  const h = c1y - c0y + 2;
  const paint = new Uint8Array(w * h);
  const heights = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      paint[j * w + i] = f.paint[(c0y + j) * g.samplesX + c0x + i] as number;
      heights[j * w + i] = h8[(c0y + j) * g.samplesX + c0x + i] as number;
    }
  }
  const crop = deriveCells(paint, heights, w, h, f.doc.textures.length, { approximated: 0, dropped: 0 });
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const from = (j * (w - 1) + i) * 4;
      const to = ((c0y + j) * cx + c0x + i) * 4;
      for (let n = 0; n < 4; n++) cells[to + n] = crop[from + n] as number;
    }
  }
  return { x0: c0x, y0: c0y, x1: c1x, y1: c1y };
}

export const CELL_OPEN = 0;
export const CELL_CLIFF = 1;
export const CELL_FORCED_BLOCK = 2;
export const CELL_FORCED_OPEN = 3;

/** What the compiler will make of each cell, south-first: open ground, a derived cliff, a forced-impassable cell, or a steep cell forced passable (a ramp). */
export function cellClasses(f: MapSrcFolder, h8: Uint8Array, box?: SampleBox, into?: Uint8Array): Uint8Array {
  const g = f.doc.grid;
  const cx = g.samplesX - 1;
  const cy = g.samplesY - 1;
  const out = into ?? new Uint8Array(cx * cy);
  const x0 = Math.max(0, (box?.x0 ?? 0) - 1);
  const y0 = Math.max(0, (box?.y0 ?? 0) - 1);
  const x1 = Math.min(cx - 1, box?.x1 ?? cx - 1);
  const y1 = Math.min(cy - 1, box?.y1 ?? cy - 1);
  for (let j = y0; j <= y1; j++) {
    for (let i = x0; i <= x1; i++) {
      const o = f.passability[j * cx + i] as number;
      const a = h8[j * g.samplesX + i] as number;
      const b = h8[j * g.samplesX + i + 1] as number;
      const c = h8[(j + 1) * g.samplesX + i] as number;
      const d = h8[(j + 1) * g.samplesX + i + 1] as number;
      const steep = (Math.max(a, b, c, d) - Math.min(a, b, c, d)) * HEIGHT_STEP > CLIFF_SLOPE_LIMIT;
      out[j * cx + i] = o === PASS_BLOCK ? CELL_FORCED_BLOCK : o === PASS_OPEN ? (steep ? CELL_FORCED_OPEN : CELL_OPEN) : steep ? CELL_CLIFF : CELL_OPEN;
    }
  }
  return out;
}
