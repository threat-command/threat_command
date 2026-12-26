// Stage 7, paint (docs/plans/maps-2050.md 4.3), v0: the biome's rules per height sample in priority order: steep or massif ground is rock; lane floors and base pads are worn
// ground; the rest mixes the biome's two ground types by a moisture noise. The texture list is the biome's four types in priority order (a higher slot is drawn over a lower).

import type { MapBiomeV0 } from '@threat-command/packs';
import { HEIGHT_UNIT } from '../../source/folder';
import { CELL } from './frame';
import type { Frame } from './frame';
import { LANE_HALF } from './lanes';
import { fractalNoise } from '../rng';
import { symmetrize } from './height';
import type { HeightFields } from './height';

export function biomeTextures(b: MapBiomeV0): { type: string; tilesAcross: number }[] {
  const g0 = b.ground[0];
  const g1 = b.ground[1] ?? b.ground[0];
  if (g0 === undefined || g1 === undefined) throw new Error(`biome ${b.id} needs at least one ground type`);
  return [g0, g1, b.worn, b.rock].map((t) => ({ type: t.type, tilesAcross: t.tilesAcross }));
}

export const SLOT = { ground0: 0, ground1: 1, worn: 2, rock: 3 } as const;

export function paintTerrain(f: Frame, fields: HeightFields, padRadius: number, seed: number): Uint8Array {
  const { sx, sy, border } = f;
  const paint = new Uint8Array(sx * sy);
  const seedP = (seed ^ 0x27d4eb2f) | 0;
  const step = HEIGHT_UNIT;
  for (let j = 0; j < sy; j++) {
    for (let i = 0; i < sx; i++) {
      const idx = j * sx + i;
      const h = fields.height[idx] as number;
      let slope = 0;
      if (i > 0) slope = Math.max(slope, Math.abs(h - (fields.height[idx - 1] as number)));
      if (i < sx - 1) slope = Math.max(slope, Math.abs(h - (fields.height[idx + 1] as number)));
      if (j > 0) slope = Math.max(slope, Math.abs(h - (fields.height[idx - sx] as number)));
      if (j < sy - 1) slope = Math.max(slope, Math.abs(h - (fields.height[idx + sx] as number)));
      let s: number;
      if (slope * step > 6 || (fields.massif[idx] as number) > 0.3) s = SLOT.rock;
      else if ((fields.laneDist[idx] as number) < LANE_HALF + 20 || (fields.padDist[idx] as number) < padRadius) s = SLOT.worn;
      else s = fractalNoise(seedP, (i - border) * CELL, (j - border) * CELL, 260, 3) > 0.1 ? SLOT.ground1 : SLOT.ground0;
      paint[idx] = s;
    }
  }
  return symmetrize(paint, sx, sy);
}
