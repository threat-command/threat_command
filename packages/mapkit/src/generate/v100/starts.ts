// Stage 2, starts (docs/plans/maps-2050.md 4.3). Two starts, a 180 degree rotation apart, on integer cell corners. Each reserves a base pad that later stages keep flat,
// buildable and free of props: a disc of radius `buildListRadius + PAD_MARGIN` (the AI plan's whole build list must fit on buildable ground, 2.2).

import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import { CELL, rot } from './frame';
import type { Frame } from './frame';

export const PAD_MARGIN = 60;

export interface Starts { starts: PtV0[]; padRadius: number }

export function placeStarts(f: Frame, palette: MapPaletteV0, rng: Rng): Starts {
  const padRadius = palette.starts.buildListRadius + PAD_MARGIN;
  // the first start is in the south-west quarter, 18-26 % of the side from the centre on each axis; the second is its rotation
  const dx = Math.round((rng.real(0.18, 0.26) * f.w) / CELL) * CELL;
  const dy = Math.round((rng.real(0.18, 0.26) * f.h) / CELL) * CELL;
  const a: PtV0 = [f.w / 2 - dx, f.h / 2 - dy];
  return { starts: [a, rot(f, a)], padRadius };
}
