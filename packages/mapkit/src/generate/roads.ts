// Stage 8, roads (docs/plans/maps-2050.md 4.3): polylines along the lanes, smoothed and sampled every 40 units. `some`: every base to the centre along its centre lane. `many`: also
// the arcs between neighbouring bases (and the outer arcs). A run of samples under water is cut out, so a road ends at a lake and starts again after it; a river is crossed at its
// ford, which is dry. There are no bridges in v1: the world pack names none yet (docs/plans/maps-2050.md 9.2), and fords are enough.

import { dmath } from '@threat-command/sim';
import type { MapSrcRoadV0, PtV0 } from '@threat-command/packs';
import { CELL } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import { lengthOf, along } from './lanes';
import type { LaneGraph } from './lanes';
import type { WaterResult } from './water';

export const ROAD_SPACING = 40;
export const DEFAULT_ROAD_TYPE = 'generic.road.Dirt';

/** One Chaikin corner-cutting pass, keeping the end points (quarter and three-quarter points: exact in IEEE arithmetic). */
function chaikin(pts: readonly PtV0[]): PtV0[] {
  const out: PtV0[] = [pts[0] as PtV0];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as PtV0;
    const b = pts[i + 1] as PtV0;
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  out.push(pts[pts.length - 1] as PtV0);
  return out;
}

export function buildRoads(f: Frame, lg: LaneGraph, s: ResolvedSettings, w: WaterResult, type: string, uidStart = 1): MapSrcRoadV0[] {
  if (s.roads === 'none') return [];
  const lines: PtV0[][] = lg.centerRoutes.map((c) => c);
  if (lg.layout === 'fronts' || lg.layout === 'valley' || lg.layout === 'corridors') {
    // a cross lane is one road, not two laid over each other (one per base that uses it)
    const same = (a: readonly PtV0[], b: readonly PtV0[]): boolean => dmath.hypot(a[0]![0] - b[b.length - 1]![0], a[0]![1] - b[b.length - 1]![1]) < 3 && dmath.hypot(a[a.length - 1]![0] - b[0]![0], a[a.length - 1]![1] - b[0]![1]) < 3;
    for (let i = lines.length - 1; i >= 0; i--) if (lines.slice(0, i).some((o) => same(o, lines[i] as PtV0[]))) lines.splice(i, 1);
  }
  if (s.roads === 'many') for (const a of lg.arcs) {
    lines.push(a.inner);
    if (a.outer) lines.push(a.outer);
  }
  const wet = (p: PtV0): boolean => {
    const i = Math.round(p[0] / CELL) + f.border;
    const j = Math.round(p[1] / CELL) + f.border;
    return w.wet[j * f.sx + i] === 1;
  };
  const roads: MapSrcRoadV0[] = [];
  let uid = uidStart;
  for (const line of lines) {
    let pts: PtV0[] = line;
    for (let k = 0; k < 2; k++) pts = chaikin(pts);
    const total = lengthOf(pts);
    const n = Math.max(1, Math.round(total / ROAD_SPACING));
    let run: PtV0[] = [];
    const flush = (): void => {
      if (run.length >= 2) roads.push({ uid: `r${String(uid++).padStart(2, '0')}`, type, points: run, tight: false });
      run = [];
    };
    for (let q = 0; q <= n; q++) {
      const { p } = along(pts, (total * q) / n);
      const pt: PtV0 = [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
      if (pt[0] < 0 || pt[0] > f.w || pt[1] < 0 || pt[1] > f.h || wet(pt)) flush();
      else run.push(pt);
    }
    flush();
  }
  return roads;
}
