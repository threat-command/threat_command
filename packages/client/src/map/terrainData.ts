// Pure packing of map pack data into the arrays the terrain shader reads (Milestone 3 plan 6.5). No Babylon.
//
// cells.png and height.png rows run north to south; the shader and the mesh index south-first, so rows are
// flipped once here.
import { CELL_NONE, decodeCell } from '@threat-command/packs';
import type { MapLookV0 } from '@threat-command/packs';

/** Entries per row of the cliff data texture; each entry takes 3 RGBA32F texels. */
export const CLIFF_ENTRIES_PER_ROW = 512;
/** Slots addressable by a cell (8 bits). */
export const MAX_SLOTS = 256;

/** Re-orders `rows` rows of `rowLength` items from north-first to south-first (a new array). */
export function flipRows<T extends Uint8Array | Uint16Array | Float32Array>(src: T, rowLength: number, rows: number): T {
  if (src.length !== rowLength * rows) throw new RangeError(`expected ${rowLength * rows} items, got ${src.length}`);
  const out = new (src.constructor as new (n: number) => T)(src.length);
  for (let r = 0; r < rows; r++) out.set(src.subarray((rows - 1 - r) * rowLength, (rows - r) * rowLength), r * rowLength);
  return out;
}

export interface CellStats { cells: number; blend: number; extra: number; cliff: number; none: number; flipped: number }

export interface PackedCells {
  /** RGBA32F texel data, south-first: the 16-bit channels of cells.png as floats (exact). */
  texels: Float32Array;
  /** One byte per cell, south-first: 1 when the cell is split on diagonal 1-3. */
  flips: Uint8Array;
  stats: CellStats;
}

/** `cells` is the RGBA16 pixel array of cells.png (row 0 = north). */
export function packCells(cells: Uint16Array, cellsX: number, cellsY: number): PackedCells {
  if (cells.length !== cellsX * cellsY * 4) throw new RangeError(`cells has ${cells.length} values, expected ${cellsX * cellsY * 4}`);
  const south = flipRows(cells, cellsX * 4, cellsY);
  const texels = new Float32Array(south.length);
  const flips = new Uint8Array(cellsX * cellsY);
  const stats: CellStats = { cells: cellsX * cellsY, blend: 0, extra: 0, cliff: 0, none: 0, flipped: 0 };
  for (let c = 0; c < cellsX * cellsY; c++) {
    const r = south[c * 4]!, g = south[c * 4 + 1]!, b = south[c * 4 + 2]!, a = south[c * 4 + 3]!;
    texels[c * 4] = r; texels[c * 4 + 1] = g; texels[c * 4 + 2] = b; texels[c * 4 + 3] = a;
    const cell = decodeCell(r, g, b, a);
    if (cell.geomFlip) { flips[c] = 1; stats.flipped++; }
    if (cell.blend) stats.blend++;
    if (cell.extra) stats.extra++;
    if (cell.cliff !== 0) stats.cliff++;
    if (cell.base === CELL_NONE || cell.blend?.slot === CELL_NONE || cell.extra?.slot === CELL_NONE) stats.none++;
  }
  return { texels, flips, stats };
}

/** Heights (south-first) as RGBA32F texels with the height byte in R, for the water depth lookup. */
export function packHeightTexels(heightsSouth: Uint8Array): Float32Array {
  const out = new Float32Array(heightsSouth.length * 4);
  for (let i = 0; i < heightsSouth.length; i++) out[i * 4] = heightsSouth[i]!;
  return out;
}

export interface PackedCliffs { texels: Float32Array; width: number; height: number; entries: number }

/**
 * Cliff UV entries for the shader: entry i (cell value i + 1) occupies 3 texels at x = 3 * (i % 512) + k, y = floor(i / 512):
 * (u0, v0, u1, v1), (u2, v2, u3, v3), (slot, 0, 0, 0). Always at least one (empty) row so the texture exists.
 */
export function packCliffs(cliffUvs: MapLookV0['cliffUvs']): PackedCliffs {
  const rows = Math.max(1, Math.ceil(cliffUvs.length / CLIFF_ENTRIES_PER_ROW));
  const width = CLIFF_ENTRIES_PER_ROW * 3;
  const texels = new Float32Array(width * rows * 4);
  cliffUvs.forEach((entry, i) => {
    const o = ((Math.floor(i / CLIFF_ENTRIES_PER_ROW) * width) + 3 * (i % CLIFF_ENTRIES_PER_ROW)) * 4;
    texels.set(entry.uv.slice(0, 4), o);
    texels.set(entry.uv.slice(4, 8), o + 4);
    texels[o + 8] = entry.slot;
    // texel 2 g, b, a stay 0; slot 0 with default entries is legal, so "no entry" is cell cliff index 0, never slot 0
  });
  return { texels, width, height: rows, entries: cliffUvs.length };
}

/** Per-slot data for the shader: RGBA32F, 256 x 1, R = tilesAcross (W), G = 1 when the slot has a texture, B the relief layer + 1 (envGround.ts), A how much of the map's season the type takes (look/season.ts; 0 in summer, when nothing reads it). */
export function packSlotInfo(textures: MapLookV0['textures'], present: readonly boolean[], take: (type: string) => number = () => 0): Float32Array {
  const out = new Float32Array(MAX_SLOTS * 4);
  textures.forEach((t, i) => {
    if (i >= MAX_SLOTS) return;
    out[i * 4] = Math.max(1, t.tilesAcross);
    out[i * 4 + 1] = present[i] ? 1 : 0;
    out[i * 4 + 3] = take(t.type);
  });
  return out;
}
