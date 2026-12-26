import type { RawMap } from '@threat-command/formats';

/*
 * Logic cliff cells (EA `WorldHeightMap::getCliffState`, WorldHeightMap.cpp:733; read from BlendTileData at ~1091-1118;
 * used by `TerrainLogic::isCliffCell` and the pathfinder). One bit per grid index (x, y), x < samplesX, y < samplesY,
 * stored in rows of `(samplesX + 7) >> 3` bytes, bit `x & 7` of byte `x >> 3`.
 *
 * BlendTileData version 7 and later store the bits. For older versions the raw reader derives them from the heights the
 * way EA's `setCellCliffFlagFromHeights` does (corner spread above 9.8 world units, float32), so `RawMap.blendTiles.cliffState`
 * is always complete and this module only unpacks it.
 */

export interface CliffGrid {
  /** `samplesX * samplesY` bytes in grid order (row 0 = south), 255 = cliff */
  mask: Uint8Array;
  count: number;
  /** true when the file stored no bits (BlendTileData before version 7) and the reader derived them */
  derived: boolean;
}

export function cliffGrid(raw: RawMap): CliffGrid {
  const { width: w, height: h } = raw.heightMap;
  const mask = new Uint8Array(w * h);
  let count = 0;
  const stride = (w + 7) >> 3;
  const bits = raw.blendTiles.cliffState;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (((bits[y * stride + (x >> 3)] ?? 0) & (1 << (x & 7))) !== 0) { mask[y * w + x] = 255; count++; }
    }
  }
  return { mask, count, derived: raw.blendTiles.version < 7 };
}

/** The mask as PNG pixels: row 0 = north (grid row `h - 1`), like height.png. */
export function northFirst(grid: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) out.set(grid.subarray(y * w, (y + 1) * w), (h - 1 - y) * w);
  return out;
}
