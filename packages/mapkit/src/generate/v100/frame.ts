// Stage 1, the frame (docs/plans/maps-2050.md 4.3): the settings with their defaults, the grid, and the symmetry. This slice (gen.mapgen/1 v0) builds 2-player maps with
// a 180 degree rotation about the centre, which is exact on the sample grid; the other symmetry groups arrive with MK-3b (`symmetry.ts`).

import type { MapGenSettingsV0 } from '@threat-command/packs';

export const GENERATOR_ID = 'gen.mapgen/1';
export const GENERATOR_VERSION = '1.0.0';
export const BORDER = 30;
export const CELL = 10;

/** Playable cells per side of the size presets (MAP-Q1: 2,000 / 2,800 / 3,600 / 4,800 world units square). */
export const SIZE_CELLS = { S: 200, M: 280, L: 360, XL: 480 } as const;

export type ResolvedSettings = Required<Omit<MapGenSettingsV0, 'teams' | 'size' | 'layout' | 'objectives' | 'season'>> & { teams: number[][] | null; size: keyof typeof SIZE_CELLS | { cells: [number, number] } };

/** Fills every default. `{ schema, generator, seed }` alone is valid. */
export function resolveSettings(s: MapGenSettingsV0): ResolvedSettings {
  if (s.generator !== GENERATOR_ID) throw new Error(`unknown generator "${s.generator}" (this build has ${GENERATOR_ID})`);
  if (!Number.isInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff) throw new Error(`seed ${s.seed} is not a u32`);
  const r: ResolvedSettings = {
    schema: 'gen.mapgen-settings/0', generator: GENERATOR_ID, seed: s.seed,
    players: s.players ?? 2, teams: s.teams ?? null, size: s.size ?? 'S', biome: s.biome ?? 'generic.temperate', symmetry: s.symmetry ?? 'auto',
    relief: s.relief ?? 50, plateaus: s.plateaus ?? 1, cliffs: s.cliffs ?? 40, water: s.water ?? 'none', waterAmount: s.waterAmount ?? 30,
    roads: s.roads ?? 'none', resources: s.resources ?? 'standard', expansions: s.expansions ?? 2, tech: s.tech ?? 'none', density: s.density ?? 50,
    lanes: s.lanes ?? 3, baseExits: s.baseExits ?? 2,
  };
  if (r.players !== 2) throw new Error(`gen.mapgen/1 v0 builds 2-player maps (players = ${r.players}); more players arrive with the symmetry stage (MK-3b)`);
  if (r.symmetry !== 'auto' && r.symmetry !== 'rotate') throw new Error(`gen.mapgen/1 v0 supports symmetry "auto" and "rotate" (got "${r.symmetry}")`);
  for (const k of ['relief', 'cliffs', 'density', 'waterAmount'] as const) if (!(r[k] >= 0 && r[k] <= 100)) throw new Error(`${k} must be 0..100`);
  if (!Number.isInteger(r.expansions) || r.expansions < 0 || r.expansions > 4) throw new Error('expansions must be an integer 0..4');
  if (!Number.isInteger(r.lanes) || r.lanes < 2 || r.lanes > 3) throw new Error('lanes must be 2 or 3 (a centre lane and a flank lane at least)');
  return r;
}

export interface Frame {
  cellsX: number; cellsY: number;
  /** Playable world extent. */
  w: number; h: number;
  sx: number; sy: number; border: number;
}

export function frameOf(size: ResolvedSettings['size']): Frame {
  const [cellsX, cellsY] = typeof size === 'string' ? [SIZE_CELLS[size], SIZE_CELLS[size]] : size.cells;
  if (cellsX !== cellsY) throw new Error('gen.mapgen/1 v0 builds square maps');
  if (!Number.isInteger(cellsX) || cellsX < 80 || cellsX > 640 || cellsX % 8 !== 0) throw new Error(`cells must be a multiple of 8 between 80 and 640 (got ${cellsX})`);
  return { cellsX, cellsY, w: cellsX * CELL, h: cellsY * CELL, sx: cellsX + 1 + 2 * BORDER, sy: cellsY + 1 + 2 * BORDER, border: BORDER };
}

export const sizeClassOf = (size: ResolvedSettings['size']): 'S' | 'M' | 'L' | 'XL' | 'custom' => (typeof size === 'string' ? size : 'custom');

/** The point under the map's 180 degree rotation. */
export const rot = (f: Frame, p: readonly [number, number]): [number, number] => [f.w - p[0], f.h - p[1]];
