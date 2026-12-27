// Terrain vertex lighting and water colour (Milestone 3 plan 3.4 and 3.5).
//
// EA bakes the terrain light into the vertex colour (BaseHeightMap.cpp doTheLight, called from HeightMap.cpp
// updateVB): shade = ambient of terrain light 0 only, plus for each of the three terrain lights
// clamp(dot(-lightPos, normal), 0, 1) * diffuse; every channel is clamped to 0..1 and then stored as a byte with
// REAL_TO_INT (truncation). The normal at a sample is normalize(cross((20, 0, dzx), (0, 20, dzy))) with dzx and dzy
// the central height differences (one-sided at the map edge, same divisor) scaled by MAP_HEIGHT_SCALE.
// m_useDepthFade is never enabled in the game source, so terrain below the water is not darkened.
import type { LightV0 } from '@threat-command/packs';

export const CELL_SIZE = 10;
export const HEIGHT_STEP = 0.625;

export type Vec3 = [number, number, number];

export interface TerrainLighting {
  /** Ambient of terrain light 0. The ambient of lights 1 and 2 is never used. */
  ambient: Vec3;
  /** The terrain lights as EA stores them: `direction` is `lightPos`, the ray TO the surface from the light. */
  lights: { diffuse: Vec3; direction: Vec3 }[];
}

export function terrainLighting(lights: readonly LightV0[]): TerrainLighting {
  const first = lights[0];
  return {
    ambient: first ? [...first.ambient] : [0, 0, 0],
    lights: lights.map((l) => ({ diffuse: [...l.diffuse], direction: [...l.direction] })),
  };
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** doTheLight: the vertex colour as bytes (0..255 integers, truncated like REAL_TO_INT). */
export function doTheLight(normal: Vec3, lighting: TerrainLighting): Vec3 {
  let r = lighting.ambient[0];
  let g = lighting.ambient[1];
  let b = lighting.ambient[2];
  for (const light of lighting.lights) {
    const shade = clamp01(-light.direction[0] * normal[0] - light.direction[1] * normal[1] - light.direction[2] * normal[2]);
    r += shade * light.diffuse[0];
    g += shade * light.diffuse[1];
    b += shade * light.diffuse[2];
  }
  return [Math.trunc(clamp01(r) * 255), Math.trunc(clamp01(g) * 255), Math.trunc(clamp01(b) * 255)];
}

/** Unit normal at sample (i, j) of a south-first height grid. */
export function terrainNormal(heights: Uint8Array, samplesX: number, samplesY: number, i: number, j: number): Vec3 {
  const il = Math.max(i - 1, 0);
  const ir = Math.min(i + 1, samplesX - 1);
  const jb = Math.max(j - 1, 0);
  const jt = Math.min(j + 1, samplesY - 1);
  const dzx = HEIGHT_STEP * (heights[j * samplesX + ir]! - heights[j * samplesX + il]!);
  const dzy = HEIGHT_STEP * (heights[jt * samplesX + i]! - heights[jb * samplesX + i]!);
  // cross((2*cell, 0, dzx), (0, 2*cell, dzy)) = (-2*cell*dzx, -2*cell*dzy, 4*cell^2)
  const nx = -2 * CELL_SIZE * dzx;
  const ny = -2 * CELL_SIZE * dzy;
  const nz = 4 * CELL_SIZE * CELL_SIZE;
  const len = Math.hypot(nx, ny, nz);
  return [nx / len, ny / len, nz / len];
}

/**
 * RGBA floats per sample, south-first, each colour channel a byte value / 255 as the game stores it. The alpha is 1, or with `slope` the up part of the sample's normal (1 level, 0 a wall),
 * which the ground of a map with a season reads (seasonShader.ts: snow does not lie on a cliff).
 */
export function terrainVertexColors(heights: Uint8Array, samplesX: number, samplesY: number, lighting: TerrainLighting, slope = false): Float32Array {
  const out = new Float32Array(samplesX * samplesY * 4);
  terrainVertexColorsInto(out, heights, samplesX, samplesY, lighting, { x0: 0, y0: 0, x1: samplesX - 1, y1: samplesY - 1 }, slope);
  return out;
}

/** Recomputes the colours of the samples in a box (inclusive) in place: what the map editor does after a brush stroke (a sample's colour depends on its neighbours, so pass the box grown by one). */
export function terrainVertexColorsInto(
  out: Float32Array, heights: Uint8Array, samplesX: number, samplesY: number, lighting: TerrainLighting, box: { x0: number; y0: number; x1: number; y1: number }, slope = false,
): void {
  for (let j = Math.max(0, box.y0); j <= Math.min(samplesY - 1, box.y1); j++) {
    for (let i = Math.max(0, box.x0); i <= Math.min(samplesX - 1, box.x1); i++) {
      const n = terrainNormal(heights, samplesX, samplesY, i, j);
      const c = doTheLight(n, lighting);
      const o = (j * samplesX + i) * 4;
      out[o] = c[0] / 255;
      out[o + 1] = c[1] / 255;
      out[o + 2] = c[2] / 255;
      out[o + 3] = slope ? n[2] : 1;
    }
  }
}

/**
 * Standing and river water colour (W3DWater.cpp ~3100): a white `StandingWaterColor` means "legacy lighting":
 * (ambient of terrain light 0 + sum over lights of max(0, -lightPos.z) * diffuse) times the water set's diffuse colour.
 * Any other colour is used as is (all zero means "unlit", i.e. white). Result in bytes, truncated.
 */
export function waterColor(lighting: TerrainLighting, setDiffuse: Vec3, standingColor: Vec3): Vec3 {
  if (standingColor[0] === 1 && standingColor[1] === 1 && standingColor[2] === 1) {
    let r = lighting.ambient[0];
    let g = lighting.ambient[1];
    let b = lighting.ambient[2];
    for (const light of lighting.lights) {
      const down = -light.direction[2];
      if (down > 0) {
        r += down * light.diffuse[0];
        g += down * light.diffuse[1];
        b += down * light.diffuse[2];
      }
    }
    // The game does not clamp here: the product is truncated to an int and packed into a D3DCOLOR byte, which wraps
    // above 255; a sum above 1 is not seen in stock data and clamping is the safe reading.
    return [
      Math.trunc(clamp01(r * setDiffuse[0]) * 255),
      Math.trunc(clamp01(g * setDiffuse[1]) * 255),
      Math.trunc(clamp01(b * setDiffuse[2]) * 255),
    ];
  }
  const c: Vec3 = [Math.trunc(standingColor[0] * 255), Math.trunc(standingColor[1] * 255), Math.trunc(standingColor[2] * 255)];
  if (c[0] === 0 && c[1] === 0 && c[2] === 0) return [255, 255, 255];
  return c;
}
