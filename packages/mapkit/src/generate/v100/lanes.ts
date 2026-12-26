// Stage 3, the lane graph (docs/plans/maps-2050.md 4.3). The layout is made first and the terrain is grown around it, so "the AI can play every generated map" holds by
// construction. Two starts E apart by a 180 degree rotation; each base has an exit on its pad edge toward the centre. Three routes join the exits:
//   centre   E1 - m1 - C - m2 - E2      the direct road through the middle
//   flank    E1 - P1 - P2 - E2          a wide arc to one side
//   backdoor E1 - Q1 - Q2 - E2          a wide arc to the other side
// Every point of the second half is the rotation of the first, so after the copy every start has the same lane lengths. The AI's approach paths are these lanes: path
// `<Label><n>` runs from the far end of the route to start n's exit (the fixture's convention, 2.2: far end first).

import type { MapSrcLaneV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import { CELL, rot } from './frame';
import type { Frame } from './frame';
import type { Starts } from './starts';

/** Half the width of a lane's cleared floor, world units. Vehicles take up to a 5-cell footprint and the pathfinder grows cliffs by one cell, so 14 cells is comfortable. */
export const LANE_HALF = 70;

export interface LaneGraph {
  lanes: MapSrcLaneV0[];
  /** Whole routes exit to exit through their middle, for carving the terrain. */
  routes: PtV0[][];
  centre: PtV0;
  exits: PtV0[];
}

const snap = (p: PtV0): PtV0 => [Math.round(p[0] / CELL) * CELL, Math.round(p[1] / CELL) * CELL];
const clampTo = (f: Frame, p: PtV0, m: number): PtV0 => [Math.min(f.w - m, Math.max(m, p[0])), Math.min(f.h - m, Math.max(m, p[1]))];

export function buildLanes(f: Frame, st: Starts, rng: Rng, laneCount: number): LaneGraph {
  const centre: PtV0 = [f.w / 2, f.h / 2];
  const s1 = st.starts[0] as PtV0;
  const dx = centre[0] - s1[0];
  const dy = centre[1] - s1[1];
  const len = Math.sqrt(dx * dx + dy * dy);
  const e1 = snap([s1[0] + (dx / len) * st.padRadius, s1[1] + (dy / len) * st.padRadius]);
  const e2 = rot(f, e1);
  const margin = f.w * 0.12;

  // the centre route bends a little so no seed is a straight line
  const bend = rng.real(-0.05, 0.05) * f.w;
  const m1: PtV0 = snap([(e1[0] + centre[0]) / 2 + (-dy / len) * bend, (e1[1] + centre[1]) / 2 + (dx / len) * bend]);
  const m2 = rot(f, m1);

  // flank arcs: perpendicular to the line between the exits
  const ex = e2[0] - e1[0];
  const ey = e2[1] - e1[1];
  const el = Math.sqrt(ex * ex + ey * ey);
  const nx = -ey / el;
  const ny = ex / el;
  const offP = rng.real(0.2, 0.26) * f.w;
  const offQ = rng.real(0.27, 0.33) * f.w;
  const p1 = clampTo(f, snap([e1[0] + ex * 0.28 + nx * offP, e1[1] + ey * 0.28 + ny * offP]), margin);
  const q1 = clampTo(f, snap([e1[0] + ex * 0.22 - nx * offQ, e1[1] + ey * 0.22 - ny * offQ]), margin);
  const p2 = rot(f, p1);
  const q2 = rot(f, q1);

  const lanes: MapSrcLaneV0[] = [
    { role: 'center', target: 1, points: [centre, m1, e1] }, { role: 'center', target: 2, points: [centre, m2, e2] },
    { role: 'flank', target: 1, points: [p2, p1, e1] }, { role: 'flank', target: 2, points: [p1, p2, e2] },
  ];
  const routes: PtV0[][] = [[e1, m1, centre, m2, e2], [e1, p1, p2, e2]];
  if (laneCount >= 3) {
    lanes.push({ role: 'backdoor', target: 1, points: [q2, q1, e1] }, { role: 'backdoor', target: 2, points: [q1, q2, e2] });
    routes.push([e1, q1, q2, e2]);
  }
  return { lanes, routes, centre, exits: [e1, e2] };
}
