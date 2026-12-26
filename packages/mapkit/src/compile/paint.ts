// Paint to cells.png (docs/plans/maps-2050.md 3.3, "Paint to cells.png"): the one non-trivial derivation. Each height sample holds a texture index; each cell becomes
// EA's encoding: a base slot plus up to two blend layers whose corner masks are among the 12 shapes EA draws (docs/formats/maps.md, "Shape table").
//
// Corner numbering as the runtime: 0 = (x, y) SW, 1 = (x+1, y) SE, 2 = (x+1, y+1) NE, 3 = (x, y+1) NW. Priority is the slot index (a higher slot is drawn over a lower one).

import { CELL_NONE, encodeCell } from '@threat-command/packs';
import type { Cell, CellLayer } from '@threat-command/packs';

/** The 12 corner masks EA's blend shapes can produce: 4 singles, 4 adjacent pairs, 4 triples (bit i = corner i). */
export const LEGAL_MASKS: readonly number[] = [0b0001, 0b0010, 0b0100, 0b1000, 0b0110, 0b1001, 0b1100, 0b0011, 0b0111, 0b1110, 0b1101, 0b1011];
const LEGAL = new Set(LEGAL_MASKS);

const bit = (i: number): number => 1 << i;

/** The triangle split a layer of this shape uses. Singles and triples take the diagonal that EA's table gives their single (a single or its inverse triple share it); pairs use 0-2. */
export function flipOf(mask: number): boolean {
  switch (mask) {
    case 0b0001: case 0b1110: return true;      // corner 0 / missing 0
    case 0b0010: case 0b1101: return false;     // corner 1
    case 0b0100: case 0b1011: return true;      // corner 2
    case 0b1000: case 0b0111: return false;     // corner 3
    default: return false;
  }
}

export interface PaintStats { approximated: number; dropped: number }

/** The layers of one cell from its four corner slots, or null for a single-type cell. `stats` counts cells that could not be drawn exactly. */
export function layersOf(corners: readonly [number, number, number, number], stats: PaintStats): { base: number; layers: CellLayer[] } {
  const distinct = [...new Set(corners)].sort((a, b) => a - b);
  const base = distinct[0] as number;
  const higher = distinct.slice(1);
  if (higher.length === 0) return { base, layers: [] };
  // a layer covers whatever is under it, so its mask is every corner holding that type or a higher one
  const masks = higher.map((t) => ({ t, mask: corners.reduce((m, c, i) => (c >= t ? m | bit(i) : m), 0) }));
  let used = masks;
  if (used.length > 2) {
    used = used.slice(used.length - 2); // four distinct types: the lowest non-base type is dropped
    stats.dropped++;
  }
  const out: CellLayer[] = [];
  for (const { t, mask } of used) {
    if (LEGAL.has(mask)) { out.push({ slot: t, corners: mask, flip: flipOf(mask) }); continue; }
    // an opposite pair {0,2} or {1,3}: two single-corner layers of the same type when both layer slots are free
    if (used.length === 1 && (mask === 0b0101 || mask === 0b1010)) {
      const a = mask === 0b0101 ? 0b0001 : 0b0010;
      const b = mask === 0b0101 ? 0b0100 : 0b1000;
      out.push({ slot: t, corners: a, flip: flipOf(a) }, { slot: t, corners: b, flip: flipOf(b) });
      continue;
    }
    // otherwise the nearest legal mask: the opposite pair becomes its first corner alone
    const first = mask & -mask;
    out.push({ slot: t, corners: first, flip: flipOf(first) });
    stats.approximated++;
  }
  return { base, layers: out };
}

/** The cells image (RGBA16, `cx * cy * 4` samples, SOUTH-first) from the paint raster and the 8-bit heights (for `geomFlip`). */
export function deriveCells(paint: Uint8Array, heights8: Uint8Array, sx: number, sy: number, textureCount: number, stats: PaintStats): Uint16Array {
  const cx = sx - 1;
  const cy = sy - 1;
  const out = new Uint16Array(cx * cy * 4);
  const slotAt = (i: number, j: number): number => {
    const p = paint[j * sx + i] as number;
    return p === CELL_NONE || p >= textureCount ? 0 : p;
  };
  for (let j = 0; j < cy; j++) {
    for (let i = 0; i < cx; i++) {
      const corners: [number, number, number, number] = [slotAt(i, j), slotAt(i + 1, j), slotAt(i + 1, j + 1), slotAt(i, j + 1)];
      const { base, layers } = layersOf(corners, stats);
      const h = (a: number, b: number): number => heights8[b * sx + a] as number;
      const geomFlip = layers.length > 0 ? (layers[0] as CellLayer).flip : Math.abs(h(i, j) - h(i + 1, j + 1)) > Math.abs(h(i + 1, j) - h(i, j + 1));
      const cell: Cell = { base, geomFlip, blend: layers[0] ?? null, extra: layers[1] ?? null, cliff: 0 };
      const [r, g, b, a] = encodeCell(cell);
      const o = (j * cx + i) * 4;
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a;
    }
  }
  return out;
}
