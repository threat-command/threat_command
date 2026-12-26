// Stage 4, the heightfield (docs/plans/maps-2050.md 4.3), v0: fractal relief, flattened to the biome's base level along the lane floors and over the base pads, with cliff-walled
// massifs rising between the lanes (they are forced impassable, so no clear ground is ever walled off). Pads and lane floors are re-imposed by construction: the relief is
// multiplied by a weight that is 0 on them. The whole field is then made 180 degree symmetric by copying the lower half of the sample order onto the upper.
// Erosion, plateaus with ramps and water arrive with MK-3b.

import type { PtV0 } from '@threat-command/packs';
import { HEIGHT_UNIT, PASS_BLOCK, PASS_DERIVE } from '../../source/folder';
import { fractalNoise, smoothstep } from '../rng';
import { CELL } from './frame';
import type { Frame } from './frame';
import { LANE_HALF } from './lanes';

export interface HeightFields {
  height: Uint16Array;
  passability: Uint8Array;
  /** Per sample: distance to the nearest lane route and to the nearest start, and the massif weight (0..1). Symmetric like the rest. */
  laneDist: Float64Array;
  padDist: Float64Array;
  massif: Float64Array;
}

function distToSegment(px: number, py: number, a: PtV0, b: PtV0): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  let t = l2 === 0 ? 0 : ((px - a[0]) * vx + (py - a[1]) * vy) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - (a[0] + vx * t);
  const dy = py - (a[1] + vy * t);
  return Math.sqrt(dx * dx + dy * dy);
}

/** Makes an array 180 degree symmetric: each sample takes the value of its image when the image has the lower index. */
export function symmetrize<T extends Uint8Array | Uint16Array | Float64Array>(a: T, w: number, h: number): T {
  const n = w * h;
  for (let k = 0; k < n; k++) {
    const partner = n - 1 - k;
    if (partner < k) a[k] = a[partner] as number;
  }
  return a;
}

export function buildHeight(f: Frame, routes: readonly PtV0[][], starts: readonly PtV0[], padRadius: number, seed: number, relief: number, cliffs: number, baseLevel: number): HeightFields {
  const { sx, sy, border } = f;
  const height = new Uint16Array(sx * sy);
  const laneDist = new Float64Array(sx * sy);
  const padDist = new Float64Array(sx * sy);
  const massif = new Float64Array(sx * sy);
  const amp = relief * 0.3;
  const thr = 0.75 - cliffs * 0.006;
  const seedRelief = seed | 0;
  const seedMassif = (seed ^ 0x5bd1e995) | 0;
  for (let j = 0; j < sy; j++) {
    const y = (j - border) * CELL;
    for (let i = 0; i < sx; i++) {
      const x = (i - border) * CELL;
      let dl = Infinity;
      for (const r of routes) for (let k = 0; k + 1 < r.length; k++) dl = Math.min(dl, distToSegment(x, y, r[k] as PtV0, r[k + 1] as PtV0));
      let dp = Infinity;
      for (const s of starts) dp = Math.min(dp, Math.sqrt((x - s[0]) * (x - s[0]) + (y - s[1]) * (y - s[1])));
      const idx = j * sx + i;
      laneDist[idx] = dl;
      padDist[idx] = dp;
      const w = Math.min(smoothstep(LANE_HALF, LANE_HALF + 140, dl), smoothstep(padRadius, padRadius + 120, dp));
      let h = baseLevel + amp * fractalNoise(seedRelief, x, y, 320, 4) * w;
      const g = smoothstep(LANE_HALF + 110, LANE_HALF + 200, dl) * smoothstep(padRadius + 80, padRadius + 180, dp);
      const m = smoothstep(thr, thr + 0.04, fractalNoise(seedMassif, x, y, 420, 3)) * g;
      massif[idx] = m;
      h += m * 55;
      height[idx] = Math.min(65280, Math.max(0, Math.round(h / HEIGHT_UNIT)));
    }
  }
  symmetrize(height, sx, sy);
  symmetrize(laneDist, sx, sy);
  symmetrize(padDist, sx, sy);
  symmetrize(massif, sx, sy);
  // a cell whose four corners average a massif weight over one half is forced impassable (the rock face and the top are one wall)
  const cx = sx - 1;
  const cy = sy - 1;
  const passability = new Uint8Array(cx * cy).fill(PASS_DERIVE);
  for (let j = 0; j < cy; j++) {
    for (let i = 0; i < cx; i++) {
      const m = (massif[j * sx + i] as number + (massif[j * sx + i + 1] as number) + (massif[(j + 1) * sx + i] as number) + (massif[(j + 1) * sx + i + 1] as number)) / 4;
      if (m > 0.5) passability[j * cx + i] = PASS_BLOCK;
    }
  }
  symmetrize(passability, cx, cy);
  return { height, passability, laneDist, padDist, massif };
}
