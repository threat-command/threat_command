// Stage 7, paint (docs/plans/maps-2050.md 4.3): the biome's rules per height sample in priority order: the shore of water, steep ground and cliff massifs are rock; lane floors and
// base pads are worn ground; the rest mixes the biome's two ground types by a moisture noise. The texture list is the biome's four types in priority order (a higher slot is
// drawn over a lower).

import type { MapBiomeV0 } from '@threat-command/packs';
import { CELL } from './frame';
import type { Frame } from './frame';
import { LANE_HALF } from './lanes';
import { fractalNoise } from './rng';
import { symmetrize } from './symmetry';
import type { SymGroup } from './symmetry';
import type { Terrain } from './height';
import type { WaterResult } from './water';

export function biomeTextures(b: MapBiomeV0): { type: string; tilesAcross: number }[] {
  const g0 = b.ground[0];
  const g1 = b.ground[1] ?? b.ground[0];
  if (g0 === undefined || g1 === undefined) throw new Error(`biome ${b.id} needs at least one ground type`);
  // the four base slots, then the optional ones: a shore margin, then a third ground (a biome without them keeps the four-slot list, so its maps are unchanged)
  const extra = [b.shore, b.ground[2]].filter((t): t is { type: string; tilesAcross: number } => t !== undefined);
  return [g0, g1, b.worn, b.rock, ...extra].map((t) => ({ type: t.type, tilesAcross: t.tilesAcross }));
}

export const SLOT = { ground0: 0, ground1: 1, worn: 2, rock: 3 } as const;

/** The slot numbers of a biome: the base four, then its shore and its third ground when it has them (`biomeTextures` order). */
export function slotsOf(b: MapBiomeV0): { shore: number; ground2: number | null } {
  let next = 4;
  const shore = b.shore === undefined ? SLOT.ground1 : next++;
  const ground2 = b.ground[2] === undefined ? null : next++;
  return { shore, ground2 };
}

/**
 * 1.8.0 (docs/plans/maps-quality.md S1, the lane and pad part of E5): a lane is a route, not a road, so its floor is the biome's ground like the land beside it, and a base pad is not a
 * disc of worn ground. Wear is scattered: patches round the middle of a base (within `WEAR_BASE` of its centre, where noise says so) and along the shoulders of a road (within
 * `WEAR_ROAD` of its centre line, in broken stretches). `roadDist` is the distance from a point to the nearest road, capped.
 */
export const WEAR_BASE = 0.42;
export const WEAR_ROAD = 30;
export interface WearInputs { roadDist: (x: number, y: number) => number }

export function paintTerrain(g: SymGroup, f: Frame, t: Terrain, w: WaterResult, padRadius: number, seed: number, biome?: MapBiomeV0, wear?: WearInputs): Uint8Array {
  const slots = biome === undefined ? { shore: SLOT.ground1 as number, ground2: null as number | null } : slotsOf(biome);
  const { sx, sy, border } = f;
  const paint = new Uint8Array(sx * sy);
  const seedP = (seed ^ 0x27d4eb2f) | 0;
  const h = t.h;
  for (let j = 0; j < sy; j++) {
    for (let i = 0; i < sx; i++) {
      const idx = j * sx + i;
      const hh = h[idx] as number;
      let slope = 0;
      if (i > 0) slope = Math.max(slope, Math.abs(hh - (h[idx - 1] as number)));
      if (i < sx - 1) slope = Math.max(slope, Math.abs(hh - (h[idx + 1] as number)));
      if (j > 0) slope = Math.max(slope, Math.abs(hh - (h[idx - sx] as number)));
      if (j < sy - 1) slope = Math.max(slope, Math.abs(hh - (h[idx + sx] as number)));
      // a sample within two of water is shore
      let shore = (w.wet[idx] as number) === 1;
      if (!shore) {
        for (let dj = -2; dj <= 2 && !shore; dj++) for (let di = -2; di <= 2 && !shore; di++) {
          const a = i + di;
          const b = j + dj;
          if (a >= 0 && b >= 0 && a < sx && b < sy && w.wet[b * sx + a] === 1) shore = true;
        }
      }
      let s: number;
      if (slope > 6 || (t.massif[idx] as number) > 0.3) s = SLOT.rock;
      else if (shore) s = slots.shore;
      else if (wear === undefined ? (t.laneDist[idx] as number) < LANE_HALF + 20 || (t.padDist[idx] as number) < padRadius : isWorn(wear, t, idx, (i - border) * CELL, (j - border) * CELL, padRadius, seedP)) s = SLOT.worn;
      else if (slots.ground2 !== null && fractalNoise((seedP ^ 0x1b873593) | 0, (i - border) * CELL, (j - border) * CELL, 150, 3) > 0.3) s = slots.ground2;
      else s = fractalNoise(seedP, (i - border) * CELL, (j - border) * CELL, 260, 3) > 0.1 ? SLOT.ground1 : SLOT.ground0;
      paint[idx] = s;
    }
  }
  return symmetrize(g, { sx, sy, border }, paint, true);
}

/** 1.8.0: whether scattered wear marks this sample (see `WEAR_BASE`, `WEAR_ROAD`). */
function isWorn(wear: WearInputs, t: Terrain, idx: number, x: number, y: number, padRadius: number, seedP: number): boolean {
  const dp = t.padDist[idx] as number;
  if (dp < padRadius * WEAR_BASE && fractalNoise((seedP ^ 0x68e31da4) | 0, x, y, 120, 2) > -0.05) return true;
  if (dp < padRadius * 0.8 && dp >= padRadius * WEAR_BASE && fractalNoise((seedP ^ 0x68e31da4) | 0, x, y, 70, 2) > 0.45) return true;
  if (fractalNoise((seedP ^ 0x1d8e4e27) | 0, x, y, 110, 2) > 0.0 && wear.roadDist(x, y) < WEAR_ROAD) return true;
  return false;
}
