// Random numbers of the generator (docs/plans/maps-2050.md 4.3): one xoshiro128** stream per stage, derived from the seed in a fixed order; new streams are appended only
// (OpenRA's rule), so a change to one stage cannot reshuffle another. Plus integer-hash value noise. Integer operations and IEEE basic arithmetic only (docs/components/rng.md).

import { createRng } from '@threat-command/sim';
import type { Rng } from '@threat-command/sim';

/** The stages, in append-only order. The index is part of the stream's identity: never reorder, only append. */
export const STAGES = ['frame', 'starts', 'lanes', 'height', 'water', 'paint', 'roads', 'resources', 'tech', 'props', 'ai', 'retry', 'erosion', 'fuzz', 'props12', 'layout', 'lines', 'landuse', 'streets', 'river'] as const;
export type Stage = (typeof STAGES)[number];

/** SplitMix32-style avalanche of a 32-bit word. */
export function mix32(x: number): number {
  let t = (x + 0x9e3779b9) | 0;
  t ^= t >>> 16;
  t = Math.imul(t, 0x85ebca6b);
  t ^= t >>> 13;
  t = Math.imul(t, 0xc2b2ae35);
  t ^= t >>> 16;
  return t >>> 0;
}

/** The stream of a stage for a seed and an attempt (attempt 0 is the first try). */
export function stageRng(seed: number, stage: Stage, attempt = 0): Rng {
  const idx = STAGES.indexOf(stage);
  return createRng(mix32((seed >>> 0) ^ Math.imul(idx + 1, 0x9e3779b1) ^ Math.imul(attempt + 1, 0x85ebca77)));
}

/** A pure hash of a lattice point in [-1, 1). */
export function latticeValue(seed: number, ix: number, iy: number): number {
  const h = mix32(Math.imul(ix | 0, 0x1f1f1f1f) ^ Math.imul(iy | 0, 0x2c1b3c6d) ^ (seed | 0));
  return (h >>> 8) / 8388608 - 1;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Value noise in [-1, 1] at world (x, y) with lattice spacing `scale`. */
export function valueNoise(seed: number, x: number, y: number, scale: number): number {
  const u = x / scale;
  const v = y / scale;
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  const fx = smooth(u - ix);
  const fy = smooth(v - iy);
  const a = latticeValue(seed, ix, iy);
  const b = latticeValue(seed, ix + 1, iy);
  const c = latticeValue(seed, ix, iy + 1);
  const d = latticeValue(seed, ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Fractal noise: `octaves` octaves, each half the amplitude and scale; normalised to [-1, 1]. */
export function fractalNoise(seed: number, x: number, y: number, scale: number, octaves: number): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let s = scale;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise((seed + Math.imul(o + 1, 0x632be5ab)) | 0, x, y, s);
    norm += amp;
    amp *= 0.5;
    s *= 0.5;
  }
  return sum / norm;
}

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
