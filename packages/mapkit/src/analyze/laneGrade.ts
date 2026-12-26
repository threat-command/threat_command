// The steepest stretch of a lane (docs/plans/2050-step6-maps-help-controls.md M1): the grade of the ground along a path, measured over a window so that a cell of noise is not a cliff.
// Pure: the caller gives the path, a height query and a way to leave bridge decks out (a path on a deck is not on the ground below it).

import type { Vec2 } from '@threat-command/sim';
import type { MapBiomeV0, MapSrcV0 } from '@threat-command/packs';
import { versionAtLeast } from '../generate/frame';

/** Samples along a path, world units apart. */
export const GRADE_STEP = 10;
/** The window the grade is measured over, world units: the rise between two samples this far apart along the path, over their distance. */
export const GRADE_WINDOW = 40;

export interface SteepestGrade {
  /** Rise over run of the steepest window (0.15 = 15%). 0 when no window was measured. */
  grade: number;
  /** The middle of that window. */
  at: Vec2 | null;
  /** How many windows were measured (a test can see that the check looked at something). */
  windows: number;
}

/** Points every `step` units along the polyline, the first and the last included. */
export function resample(pts: readonly Vec2[], step = GRADE_STEP): Vec2[] {
  const out: Vec2[] = [];
  if (pts.length === 0) return out;
  out.push(pts[0] as Vec2);
  let carry = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as Vec2;
    const b = pts[i + 1] as Vec2;
    const len = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
    if (len === 0) continue;
    let s = step - carry;
    for (; s <= len; s += step) out.push({ x: a.x + ((b.x - a.x) * s) / len, y: a.y + ((b.y - a.y) * s) / len });
    carry = len - (s - step);
  }
  const last = pts[pts.length - 1] as Vec2;
  const tail = out[out.length - 1] as Vec2;
  if (tail.x !== last.x || tail.y !== last.y) out.push(last);
  return out;
}

/** The steepest grade along a path. A window with an end on a bridge deck (`skip` true) is not measured. */
export function steepestGrade(path: readonly Vec2[], heightAt: (x: number, y: number) => number, skip: (p: Vec2) => boolean = () => false, step = GRADE_STEP, window = GRADE_WINDOW): SteepestGrade {
  const pts = resample(path, step);
  const k = Math.max(1, Math.round(window / step));
  const h = pts.map((p) => heightAt(p.x, p.y));
  const off = pts.map((p) => skip(p));
  let best = 0;
  let at: Vec2 | null = null;
  let windows = 0;
  for (let i = 0; i + k < pts.length; i++) {
    if (off[i] || off[i + k]) continue;
    const a = pts[i] as Vec2;
    const b = pts[i + k] as Vec2;
    const run = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
    if (run < window * 0.5) continue;
    windows++;
    const g = Math.abs((h[i + k] as number) - (h[i] as number)) / run;
    if (g > best) { best = g; at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  }
  return { grade: best, at, windows };
}

/**
 * The bar to hold a map's lanes to: the biome's `laneGradeMax`, for a hand-made map and a map of generator 1.7.0 or later. A map of an earlier generator is not held to it (its ramps were
 * built before the bar existed; `generateMap({ version })` must keep giving the maps their lineages name).
 */
export function laneGradeBarOf(doc: Pick<MapSrcV0, 'meta'>, biome: Pick<MapBiomeV0, 'laneGradeMax'> | undefined): number | undefined {
  const lin = doc.meta.lineage.generator;
  if (lin !== null && lin !== undefined && !versionAtLeast(lin.version, '1.7.0')) return undefined;
  return biome?.laneGradeMax;
}
