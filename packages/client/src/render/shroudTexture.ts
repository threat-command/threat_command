// The shroud as a texture (Milestone 6 plan 7.4 item 2): one byte per partition cell, 255 where the viewer sees, the fog level where it remembers, 0 in the
// dark. The renderer multiplies the scene by this (smoothed by the GPU's linear filter). Pure: the grid in, the bytes and the shader's mapping constants out.
import type { ShroudGrid } from '@threat-command/sim';

/** `GlobalData.ini` FogAlpha 127: fogged ground is drawn at about half brightness. */
export const DEFAULT_FOG_LEVEL = 127;

/** The multiplier byte of each cell: clear 255, fogged `fogLevel`, shrouded 0. */
export function shroudBytes(grid: ShroudGrid, fogLevel: number = DEFAULT_FOG_LEVEL): Uint8Array {
  const out = new Uint8Array(grid.cells.length);
  const fog = Math.max(0, Math.min(255, Math.round(fogLevel)));
  for (let i = 0; i < out.length; i++) {
    const c = grid.cells[i];
    out[i] = c === 0 ? 255 : c === 1 ? fog : 0;
  }
  return out;
}

/**
 * Where a world point lands in the texture: `u = (x - origin.x) / (cellsX * cellSize)`, `v = (y - origin.y) / (cellsY * cellSize)`. The shader takes the
 * scale and the origin as a vec4 `(1 / width, 1 / height, originX, originY)` in world units.
 */
export function shroudMapping(grid: Pick<ShroudGrid, 'cellsX' | 'cellsY' | 'cellSize'>, origin: { x: number; y: number } = { x: 0, y: 0 }): [number, number, number, number] {
  return [1 / (grid.cellsX * grid.cellSize), 1 / (grid.cellsY * grid.cellSize), origin.x, origin.y];
}

/** What a world point gets: the texel the GPU would sample without filtering (for tests and the minimap's fog overlay). */
export function shroudLevelAt(bytes: Uint8Array, grid: Pick<ShroudGrid, 'cellsX' | 'cellsY' | 'cellSize'>, x: number, y: number): number {
  const cx = Math.floor(x / grid.cellSize);
  const cy = Math.floor(y / grid.cellSize);
  if (cx < 0 || cy < 0 || cx >= grid.cellsX || cy >= grid.cellsY) return 0;
  return bytes[cy * grid.cellsX + cx] ?? 0;
}

/** One byte per cell to four, the multiplier in every channel (an R8 row that is not a multiple of 4 bytes wide breaks the GPU upload's alignment, so the layer uploads RGBA). */
export function rgba(one: Uint8Array): Uint8Array {
  const out = new Uint8Array(one.length * 4);
  for (let i = 0; i < one.length; i++) out.fill(one[i] as number, i * 4, i * 4 + 4);
  return out;
}
