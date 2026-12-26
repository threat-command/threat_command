// Pure terrain mesh construction (Milestone 3 plan 6.5): typed arrays only, so node tests need no Babylon.
//
// Shared vertices on the sample grid, positions ((i - border) * 10, (j - border) * 10, h * 0.625) in EA world units
// (x east, y north, z up). Each cell is two triangles, split on the diagonal 0-2, or 1-3 when the cell is flagged
// (EA FLIP_TRIANGLES: the flag rotates the four vertices). The grid is cut into patches of 64x64 cells so the
// renderer can frustum-cull; every patch owns its vertices (edge rows are duplicated) and a bounding box.
import { CELL_SIZE, HEIGHT_STEP, type Vec3 } from './lighting';

export const PATCH_CELLS = 64;

export interface TerrainGridSpec { samplesX: number; samplesY: number; border: number }

export interface TerrainPatchData {
  /** First cell of the patch and its size in cells. */
  cellX0: number; cellY0: number; cellsX: number; cellsY: number;
  positions: Float32Array;
  /** RGBA, vertex colours of the matching samples. */
  colors: Float32Array;
  indices: Uint16Array;
  min: Vec3;
  max: Vec3;
}

/** World position of sample (i, j) given the height byte. */
export function samplePosition(spec: TerrainGridSpec, i: number, j: number, heightByte: number): Vec3 {
  return [(i - spec.border) * CELL_SIZE, (j - spec.border) * CELL_SIZE, heightByte * HEIGHT_STEP];
}

/** Triangle indices of one cell from its four vertex indices (v0 = (x,y), v1 = (x+1,y), v2 = (x+1,y+1), v3 = (x,y+1)). */
export function cellIndices(v0: number, v1: number, v2: number, v3: number, flip: boolean): [number, number, number, number, number, number] {
  return flip ? [v1, v2, v3, v1, v3, v0] : [v0, v1, v2, v0, v2, v3];
}

/**
 * Builds the patches. `heights` is the south-first height grid (index j * samplesX + i), `flips` the south-first cell
 * flags ((samplesX - 1) * (samplesY - 1), non-zero = split on diagonal 1-3), `colors` the per-sample RGBA from lighting.ts.
 */
export function buildTerrainPatches(
  spec: TerrainGridSpec, heights: Uint8Array, flips: Uint8Array, colors: Float32Array, patchCells: number = PATCH_CELLS,
): TerrainPatchData[] {
  const { samplesX, samplesY } = spec;
  const cellsX = samplesX - 1;
  const cellsY = samplesY - 1;
  if (heights.length !== samplesX * samplesY) throw new RangeError(`heights has ${heights.length} samples, expected ${samplesX * samplesY}`);
  if (flips.length !== cellsX * cellsY) throw new RangeError(`flips has ${flips.length} cells, expected ${cellsX * cellsY}`);
  if (colors.length !== samplesX * samplesY * 4) throw new RangeError(`colors has ${colors.length} floats, expected ${samplesX * samplesY * 4}`);
  if ((patchCells + 1) * (patchCells + 1) > 65535) throw new RangeError('patch too large for 16-bit indices');

  const patches: TerrainPatchData[] = [];
  for (let cy0 = 0; cy0 < cellsY; cy0 += patchCells) {
    for (let cx0 = 0; cx0 < cellsX; cx0 += patchCells) {
      patches.push(buildTerrainPatch(spec, heights, flips, colors, cx0, cy0, Math.min(patchCells, cellsX - cx0), Math.min(patchCells, cellsY - cy0)));
    }
  }
  return patches;
}

/** One patch: the `nx` x `ny` cells from cell (cx0, cy0). `buildTerrainPatches` makes them all; the map editor remakes the ones an edit touched (MK-8, `TerrainView.updateRegion`). */
export function buildTerrainPatch(
  spec: TerrainGridSpec, heights: Uint8Array, flips: Uint8Array, colors: Float32Array, cx0: number, cy0: number, nx: number, ny: number,
): TerrainPatchData {
  const { samplesX } = spec;
  const cellsX = samplesX - 1;
  const vw = nx + 1;
  const vh = ny + 1;
  const positions = new Float32Array(vw * vh * 3);
  const pcolors = new Float32Array(vw * vh * 4);
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let jj = 0; jj < vh; jj++) {
    for (let ii = 0; ii < vw; ii++) {
      const i = cx0 + ii;
      const j = cy0 + jj;
      const p = samplePosition(spec, i, j, heights[j * samplesX + i]!);
      const o = (jj * vw + ii) * 3;
      positions[o] = p[0]; positions[o + 1] = p[1]; positions[o + 2] = p[2];
      for (let k = 0; k < 3; k++) { if (p[k]! < min[k]!) min[k] = p[k]!; if (p[k]! > max[k]!) max[k] = p[k]!; }
      const c = (jj * vw + ii) * 4;
      const s = (j * samplesX + i) * 4;
      pcolors[c] = colors[s]!; pcolors[c + 1] = colors[s + 1]!; pcolors[c + 2] = colors[s + 2]!; pcolors[c + 3] = colors[s + 3]!;
    }
  }
  const indices = new Uint16Array(nx * ny * 6);
  let n = 0;
  for (let jj = 0; jj < ny; jj++) {
    for (let ii = 0; ii < nx; ii++) {
      const v0 = jj * vw + ii;
      const tri = cellIndices(v0, v0 + 1, v0 + 1 + vw, v0 + vw, flips[(cy0 + jj) * cellsX + cx0 + ii] !== 0);
      for (const v of tri) indices[n++] = v;
    }
  }
  return { cellX0: cx0, cellY0: cy0, cellsX: nx, cellsY: ny, positions, colors: pcolors, indices, min, max };
}
