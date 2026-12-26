// The lookbook's fixed seed set (docs/plans/maps-quality.md S1): the maps every slice of the maps plan is shown against, before and after. Default settings (water mixed, roads some,
// density 50, layout auto) unless a recipe names a setting. The first is solar.io's map of 2026-11-13 (reports 20261113-214701 and -214935).

import type { MapGenSettingsV0 } from '@threat-command/packs';

export interface LookbookRecipe {
  id: string;
  seed: number;
  size: 'S' | 'M' | 'L' | 'XL';
  players: number;
  /** Settings beyond the defaults. */
  extra?: Partial<MapGenSettingsV0>;
  /** What the map is there to show. */
  note: string;
}

export const LOOKBOOK_RECIPES: readonly LookbookRecipe[] = [
  { id: 'owner-xl-2p', seed: 1492519326, size: 'XL', players: 2, note: "solar.io's map of 2026-11-13 (layout scatter): bases in the left half, the right half empty" },
  { id: 's-2p-1', seed: 1, size: 'S', players: 2, note: 'the smallest class' },
  { id: 'm-2p-2', seed: 2, size: 'M', players: 2, note: 'a 2-player Medium (no building at all before 1.8.0 on most seeds)' },
  { id: 'm-4p-3', seed: 3, size: 'M', players: 4, note: 'four bases on a Medium' },
  { id: 'l-2p-4', seed: 4, size: 'L', players: 2, note: 'a 2-player Large' },
  { id: 'l-4p-5', seed: 5, size: 'L', players: 4, note: 'four bases on a Large' },
  { id: 'xl-2p-6', seed: 6, size: 'XL', players: 2, note: 'a 2-player XL' },
  { id: 'xl-4p-7', seed: 7, size: 'XL', players: 4, note: 'four bases on an XL' },
  { id: 's-3p-8', seed: 8, size: 'S', players: 3, note: 'three bases on a Small' },
  { id: 'l-6p-9', seed: 9, size: 'L', players: 6, note: 'six bases' },
  { id: 'm-2p-10-roads', seed: 10, size: 'M', players: 2, extra: { roads: 'many' }, note: 'roads set to many' },
  { id: 'xl-3p-12', seed: 12, size: 'XL', players: 3, note: 'three bases on an XL' },
];

/** The four fixed camera spots of the in-game shots, as fractions of the way between positions the map defines (see tools/lookbook). */
export const LOOKBOOK_SPOTS = ['base', 'lane-crossing', 'outskirts', 'zoomed-out'] as const;
export type LookbookSpot = (typeof LOOKBOOK_SPOTS)[number];
