// Where a placed object stands: EA's ground-height lookup and the instance matrix. Pure; no Babylon.
// Spec: BaseHeightMap.cpp getHeightMapHeight (856-944) and GameLogic.cpp object spawn (position = x, y, z + groundHeight; orientation about Z).
// All coordinates are EA world units, Z up, x east, y north (the `mapRoot` node does the conversion to the scene's Y-up).

export const MAP_XY_FACTOR = 10;
export const MAP_HEIGHT_SCALE = 0.625;

export interface HeightGrid {
  samplesX: number;
  samplesY: number;
  /** Border in cells: grid index i is world x = (i - border) * 10. */
  border: number;
  /** Row-major, `heights[j * samplesX + i]`, row j = 0 is the SOUTH edge (the reverse of height.png's row order). */
  heights: Uint8Array;
}

/** height.png is north-first (row 0 = grid row samplesY - 1); this flips it into a HeightGrid. */
export function heightGridFromImage(width: number, height: number, border: number, greyNorthFirst: Uint8Array): HeightGrid {
  if (greyNorthFirst.length < width * height) throw new Error('height image is smaller than its header says');
  const heights = new Uint8Array(width * height);
  for (let j = 0; j < height; j++) heights.set(greyNorthFirst.subarray((height - 1 - j) * width, (height - j) * width), j * width);
  return { samplesX: width, samplesY: height, border, heights };
}

/** A flat grid (every sample the same height step), for tests and the placeholder terrain. */
export function flatGrid(samplesX: number, samplesY: number, border: number, step = 0): HeightGrid {
  return { samplesX, samplesY, border, heights: new Uint8Array(samplesX * samplesY).fill(step) };
}

function clipHeight(g: HeightGrid, ix: number, iy: number): number {
  const x = ix < 0 ? 0 : ix > g.samplesX - 1 ? g.samplesX - 1 : ix;
  const y = iy < 0 ? 0 : iy > g.samplesY - 1 ? g.samplesY - 1 : iy;
  return g.heights[y * g.samplesX + x] as number;
}

/**
 * Terrain height at world (x, y), exactly as EA's logic reads it. Each cell is split on its 0-2 diagonal (corner 0 = (x, y), corner 2 = (x+1, y+1))
 * REGARDLESS of the cell's render-flip flag, and a point within one sample of the grid edge (or beyond) takes the nearest vertex height unblended.
 */
export function groundHeight(g: HeightGrid, x: number, y: number): number {
  const xdiv = x / MAP_XY_FACTOR;
  const ydiv = y / MAP_XY_FACTOR;
  const ixf = Math.floor(xdiv);
  const iyf = Math.floor(ydiv);
  const fx = xdiv - ixf;
  const fy = ydiv - iyf;
  const ix = ixf + g.border;
  const iy = iyf + g.border;
  if (ix > g.samplesX - 3 || iy > g.samplesY - 3 || iy < 1 || ix < 1) return clipHeight(g, ix, iy) * MAP_HEIGHT_SCALE;
  const idx = ix + iy * g.samplesX;
  const d = g.heights;
  const p0 = d[idx] as number;
  const p2 = d[idx + g.samplesX + 1] as number;
  if (fy > fx) {
    const p3 = d[idx + g.samplesX] as number; // upper triangle (0, 2, 3)
    return (p3 + (1 - fy) * (p0 - p3) + fx * (p2 - p3)) * MAP_HEIGHT_SCALE;
  }
  const p1 = d[idx + 1] as number; // lower triangle (0, 1, 2)
  return (p1 + fy * (p2 - p1) + (1 - fx) * (p0 - p1)) * MAP_HEIGHT_SCALE;
}

/** EA's normalizeAngle: into [-pi, pi]. */
export function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= 2 * Math.PI;
  while (r < -Math.PI) r += 2 * Math.PI;
  return r;
}

/**
 * The 16 floats of T(x, y, z + ground) . Rz(angle) in Babylon's layout (row-vector convention: v' = v . M, translation in the last row).
 * +x maps to (cos a, sin a, 0), so angle pi/2 turns +x into +y.
 */
export function placementMatrix(x: number, y: number, zOffset: number, angle: number, ground: number): Float32Array {
  const a = normalizeAngle(angle);
  const c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([
    c, s, 0, 0,
    -s, c, 0, 0,
    0, 0, 1, 0,
    x, y, zOffset + ground, 1,
  ]);
}

/** Matrices for a list of placements, packed for a thin-instance buffer. */
export function placementBuffer(g: HeightGrid, placements: ReadonlyArray<{ position: readonly [number, number, number]; angle: number }>): Float32Array {
  const out = new Float32Array(placements.length * 16);
  placements.forEach((p, i) => {
    out.set(placementMatrix(p.position[0], p.position[1], p.position[2], p.angle, groundHeight(g, p.position[0], p.position[1])), i * 16);
  });
  return out;
}
