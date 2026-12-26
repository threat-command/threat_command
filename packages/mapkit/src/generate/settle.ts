// Generator 1.6.0: the lots of a settlement block and the buildings that stand on them (docs/plans/maps-2050.md 4.11). The 1.5.0 lots were points 80 apart on a line 56 inside each side
// of the block, the building a circle; the larger class never fit (a circle of 42 needs 66 of road), the corners collided and the house turned a quarter one time in eight. Here a lot is
// the box of the building that stands on it, packed along the side from one corner to the other with a gap between neighbours, set back so that its facade is `FRONT_FACE` from the street
// centre line and turned to face the street (the heading is the direction from the building to the street: the art's front is its +Z and lands on the heading, so the heading is
// `atan2(-n)` for the block side's inward normal `n`). A lot is offered only where a street really runs along that stretch of the side (a cul-de-sac stops short of its block's far end).
// Which building stands where is the place's rule: a town is houses with shops at corners and on its main streets, a suburb ranches and two-storey houses, a core rows of shops with houses
// between them. Pure functions of the block, the street test and the stream, so a test can lay out one block and look.

import { dmath } from '@threat-command/sim';
import type { Rng } from '@threat-command/sim';
import { FOOTPRINTS } from './footprint';
import { dist, unit } from './netgeom';
import type { Pt } from './netgeom';

/** Street centre line to the facade of a building (a street is 36 wide: 20 to its kerb, a front yard about a car long). */
export const FRONT_FACE = 38;
/** A block corner is a street junction: the nearest face of a building along the side keeps this far from the cross street's centre line (road half width 18 and a margin). */
export const CORNER_CLEAR = 26;
/** Space between neighbouring buildings along a side: yards in a town and a suburb, an alley in a core (its shops make a near-continuous front). */
export const SIDE_GAP = { town: 26, suburb: 26, core: 10 } as const;
/** A side shorter than this holds no lot. */
export const MIN_SIDE = 110;

export type SettleKind = 'town' | 'suburb' | 'core';
export interface SettleTemplates { townHouse: string; ranch: string; suburbHouse: string; rowShop: string }
/** Which building each place kind puts where; chances per lot. A town's shops: on a main street, at a corner, anywhere else. A core's shops: on a side that is a row of them, on a side that is not. */
export const SHOP_CHANCE = { town: { main: 0.12, corner: 0.3, cross: 0.04 }, core: { row: 0.85, mixed: 0.3, rowSide: 0.6 } } as const;

export interface Lot {
  /** The building's centre and heading (the direction its facade faces: toward the street). */
  x: number; y: number; heading: number;
  template: string;
  /** The block side it stands on (0 and 2 are main streets, 1 and 3 cross streets), and whether it is the first or last lot of the side. */
  side: number; corner: boolean;
}

/** The unit tangent of the street at a point, or null where no street runs. */
export type StreetAt = (x: number, y: number) => Pt | null;

/** The half extents of a template; throws for one the table does not hold (the caller checks the palette first). */
export function footOf(template: string): { depth: number; frontage: number } {
  const f = FOOTPRINTS[template];
  if (f === undefined) throw new Error(`no footprint for ${template}`);
  return f;
}

/** The lots of one block, in side order and along each side from its first corner. The stream decides the buildings; positions follow from the sides. */
export function blockLots(kind: SettleKind, corners: readonly Pt[], names: SettleTemplates, rng: Rng, streetAt: StreetAt): Lot[] {
  const out: Lot[] = [];
  const cx = (corners[0]![0] + corners[1]![0] + corners[2]![0] + corners[3]![0]) / 4;
  const cy = (corners[0]![1] + corners[1]![1] + corners[2]![1] + corners[3]![1]) / 4;
  const gap = SIDE_GAP[kind];
  const narrow = footOf(kind === 'suburb' ? names.suburbHouse : names.townHouse).frontage * 2;
  for (let k = 0; k < 4; k++) {
    const A = corners[k] as Pt;
    const B = corners[(k + 1) % 4] as Pt;
    const len = dist(A, B);
    if (len < MIN_SIDE) continue;
    const t = unit([B[0] - A[0], B[1] - A[1]]);
    let nx = -t[1];
    let ny = t[0];
    if (nx * (cx - A[0]) + ny * (cy - A[1]) < 0) { nx = -nx; ny = -ny; }
    const heading = dmath.atan2(-ny, -nx);
    const main = k % 2 === 0;
    const rowSide = kind === 'core' && rng.real(0, 1) < SHOP_CHANCE.core.rowSide;
    const end = len - CORNER_CLEAR;
    let cursor = CORNER_CLEAR;
    let first = true;
    for (;;) {
      // the building this lot would hold, and the narrowest one that could take its place when it does not fit
      let name: string;
      const last = (w: number): boolean => cursor + w + gap + narrow > end;
      if (kind === 'suburb') name = rng.real(0, 1) < 0.5 ? names.ranch : names.suburbHouse;
      else if (kind === 'town') {
        const corner = first || last(narrow);
        name = rng.real(0, 1) < (corner ? SHOP_CHANCE.town.corner : main ? SHOP_CHANCE.town.main : SHOP_CHANCE.town.cross) ? names.rowShop : names.townHouse;
      } else name = rng.real(0, 1) < (rowSide ? SHOP_CHANCE.core.row : SHOP_CHANCE.core.mixed) ? names.rowShop : names.townHouse;
      let fp = footOf(name);
      if (cursor + 2 * fp.frontage > end) {
        name = kind === 'suburb' ? names.suburbHouse : names.townHouse;
        fp = footOf(name);
        if (cursor + 2 * fp.frontage > end) break;
      }
      const s = cursor + fp.frontage;
      const foot: Pt = [A[0] + t[0] * s, A[1] + t[1] * s];
      const aligned = (p: Pt): boolean => { const d = streetAt(p[0], p[1]); return d !== null && Math.abs(d[0] * t[1] - d[1] * t[0]) <= 0.3; };
      if (aligned(foot) && aligned([foot[0] - t[0] * fp.frontage, foot[1] - t[1] * fp.frontage]) && aligned([foot[0] + t[0] * fp.frontage, foot[1] + t[1] * fp.frontage])) {
        const d = FRONT_FACE + fp.depth;
        out.push({ x: foot[0] + nx * d, y: foot[1] + ny * d, heading, template: name, side: k, corner: first || last(2 * fp.frontage) });
      }
      cursor += 2 * fp.frontage + gap;
      first = false;
    }
  }
  return out;
}
