// The fuzz gate's checks for the road network of generator 1.5.0 (docs/plans/maps-2050.md 4.10), run on the map source next to the analyser. Each is a fault string of the form
// `code: message`; none is a repair. Pure functions of the source document, so a test can break a map and watch the named check fail.
//
//   road-in-start   no road comes into a start area (the lane roads end at its edge)
//   road-on-site    no road runs through a supply site or a tech building
//   road-water      no road runs through water (a bridge carries it; its ends are on dry ground)
//   road-cross      two roads that cross meet in a junction: they share a vertex there, or one ends on the other
//   road-orphan     no piece of road stands alone: every connected piece (joined at shared ends, and across a bridge) is at least ORPHAN_MIN long or touches a bridge
//   road-grade      no stretch of road climbs steeper than ROAD_GRADE_MAX over 40 units
//   prop-on-road    no blocking prop stands on a road, and no decoration on its surface

import type { MapSrcRoadV0, MapSrcV0, PtV0 } from '@threat-command/packs';
import { ORPHAN_MIN, SITE_ROAD_MIN } from './network';
import { SegIndex, crossAt, dist, lengthOfLine, resample } from './netgeom';
import { FOOTPRINTS, boxBounds, boxOf, segBoxDist } from './footprint';
import type { Pt } from './netgeom';

/** The steepest 40-unit stretch of road the gate accepts (the connectors stop at 12%; the lattices of the places stand on ground that is nowhere steeper than 14%). */
export const ROAD_GRADE_MAX = 0.2;
/** A road's half width (the widest road type is 36 across), and the gap a blocking prop keeps from its surface. */
export const ROAD_HALF = 18;
/** The grade is not held within this far of a lane (its flat floor, and the ramp that leads to it from a plateau). */
export const LANE_CORRIDOR = 260;

export interface RoadCheckEnv {
  doc: MapSrcV0;
  padR: number;
  /** Supply sites and tech buildings. */
  sites: readonly PtV0[];
  isUnderWater(x: number, y: number): boolean;
  hAt(x: number, y: number): number;
  /** The props of the map with their clearance radius and whether they block. */
  /** `angle` is the object's heading: a template with a footprint (1.6.0's settlement buildings) is measured as that box, the others as a circle of radius `r`. */
  props: readonly { pos: PtV0; template: string; r: number; blocking: boolean; cls: string; angle?: number }[];
}

const key = (p: readonly number[]): string => `${Math.round((p[0] as number) * 2)},${Math.round((p[1] as number) * 2)}`;

export function roadChecks(env: RoadCheckEnv): string[] {
  const { doc, padR } = env;
  const out: string[] = [];
  const roads: MapSrcRoadV0[] = doc.roads;
  if (roads.length === 0) return out;
  const laneIndex = new SegIndex(100);
  doc.ai.lanes.forEach((l, i) => laneIndex.addLine(l.points as Pt[], i));
  const said = new Map<string, number>();
  const say = (code: string, msg: string): void => { const n = said.get(code) ?? 0; said.set(code, n + 1); if (n < 3) out.push(`${code}: ${msg}`); };

  // road-in-start, road-on-site, road-water, road-grade: along every road, a point every 10 units
  for (const r of roads) {
    const dense = resample(r.points as Pt[], 10);
    for (let i = 0; i < dense.length; i++) {
      const p = dense[i] as Pt;
      for (let s = 0; s < doc.players.length; s++) {
        const st = (doc.players[s] as { start: PtV0 }).start;
        if (dist(p, st) < padR - 4) { say('road-in-start', `road ${r.uid} is ${Math.round(dist(p, st))} from start ${s + 1} at (${Math.round(p[0])}, ${Math.round(p[1])}); a start area is ${Math.round(padR)} wide`); break; }
      }
      for (const a of env.sites) if (dist(p, a) < SITE_ROAD_MIN - 1) { say('road-on-site', `road ${r.uid} runs ${Math.round(dist(p, a))} from a supply or tech site at (${a[0]}, ${a[1]})`); break; }
      if (env.isUnderWater(p[0], p[1])) say('road-water', `road ${r.uid} is under water at (${Math.round(p[0])}, ${Math.round(p[1])})`);
    }
    const four = resample(r.points as Pt[], 40);
    for (let i = 0; i + 1 < four.length; i++) {
      const a = four[i] as Pt; const b = four[i + 1] as Pt;
      const run = dist(a, b);
      if (run < 20) continue;
      // the lane floors (and the ramps of the plateaus down to them) are the terrain's own design: the grade is held for the roads that leave them
      if (laneIndex.nearest(a, LANE_CORRIDOR) !== null || laneIndex.nearest(b, LANE_CORRIDOR) !== null) continue;
      const g = Math.abs(env.hAt(b[0], b[1]) - env.hAt(a[0], a[1])) / run;
      if (g > ROAD_GRADE_MAX) { say('road-grade', `road ${r.uid} climbs ${(g * 100).toFixed(0)}% over ${Math.round(run)} units at (${Math.round(a[0])}, ${Math.round(a[1])})`); break; }
    }
  }

  // road-cross: every proper crossing of two segments of different roads, or of one road with itself, is a fault
  const index = new SegIndex(100);
  roads.forEach((r, i) => index.addLine(r.points as Pt[], i));
  for (const s of index.all) {
    for (const o of index.crossing(s.a, s.b, -1, 1.5)) {
      if (o === s || (o.line === s.line && Math.abs(o.idx - s.idx) <= 1)) continue;
      if (o.line < s.line || (o.line === s.line && o.idx < s.idx)) continue;
      if (crossAt(s.a, s.b, o.a, o.b, 1.5) !== null) say('road-cross', `roads ${(roads[s.line] as MapSrcRoadV0).uid} and ${(roads[o.line] as MapSrcRoadV0).uid} cross at about (${Math.round((s.a[0] + s.b[0]) / 2)}, ${Math.round((s.a[1] + s.b[1]) / 2)}) with no junction`);
    }
  }

  // road-cross also: a road's vertex that lies on the body of another road (not at its vertex) is a junction with no node, so the crossing is hidden from the segment test
  for (let i = 0; i < roads.length; i++) {
    const pts = (roads[i] as MapSrcRoadV0).points as Pt[];
    for (let k = 1; k + 1 < pts.length; k++) {
      const hit = index.nearest(pts[k] as Pt, 1.5, i);
      if (hit === null) continue;
      const segEnd = Math.min(dist(pts[k] as Pt, hit.seg.a), dist(pts[k] as Pt, hit.seg.b));
      if (segEnd > 3) say('road-cross', `road ${(roads[i] as MapSrcRoadV0).uid} runs over road ${(roads[hit.seg.line] as MapSrcRoadV0).uid} at (${Math.round((pts[k] as Pt)[0])}, ${Math.round((pts[k] as Pt)[1])}) with no junction`);
    }
  }

  // road-orphan: components joined at shared end points and across bridges
  const parent = roads.map((_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x] as number] as number; x = parent[x] as number; } return x; };
  const at = new Map<string, number>();
  const endOf = (r: MapSrcRoadV0): [PtV0, PtV0] => [r.points[0] as PtV0, r.points[r.points.length - 1] as PtV0];
  roads.forEach((r, i) => {
    for (const p of endOf(r)) {
      // an end that lies on the body of another road joins it too
      const hit = index.nearest(p, 2.5, i);
      if (hit !== null) parent[find(i)] = find(hit.seg.line);
      const k = key(p);
      const o = at.get(k);
      if (o === undefined) at.set(k, i); else parent[find(i)] = find(o);
    }
  });
  const bridgeEnds = doc.bridges.flatMap((b) => [b.from, b.to] as PtV0[]);
  for (const b of doc.bridges) {
    const ra = index.nearest(b.from, 4);
    const rb = index.nearest(b.to, 4);
    if (ra !== null && rb !== null) parent[find(ra.seg.line)] = find(rb.seg.line);
  }
  const len = new Map<number, number>();
  const anchored = new Set<number>();
  roads.forEach((r, i) => {
    const c = find(i);
    len.set(c, (len.get(c) ?? 0) + lengthOfLine(r.points as Pt[]));
    if (endOf(r).some((p) => bridgeEnds.some((b) => dist(p, b) < 4))) anchored.add(c);
  });
  const reported = new Set<number>();
  roads.forEach((r, i) => {
    const c = find(i);
    if (reported.has(c) || anchored.has(c) || (len.get(c) as number) >= ORPHAN_MIN) return;
    reported.add(c);
    say('road-orphan', `road ${r.uid} at (${Math.round((r.points[0] as PtV0)[0])}, ${Math.round((r.points[0] as PtV0)[1])}) belongs to a piece of road ${Math.round(len.get(c) as number)} long that joins no other road (the least is ${ORPHAN_MIN})`);
  });

  // prop-on-road: blocking props keep their radius and a road's half width between them and the centre line; decoration keeps off the surface
  for (const p of env.props) {
    if (p.cls === 'car' || p.cls === 'wreck') continue;
    const fp = FOOTPRINTS[p.template];
    if (fp !== undefined && p.blocking) {
      // 1.6.0: a building with a footprint keeps the road's half width from the box itself, not from a circle round it
      const bx = boxOf(p.pos[0], p.pos[1], p.angle ?? 0, fp);
      const bb = boxBounds(bx, ROAD_HALF);
      let worst: { d: number; line: number } | null = null;
      for (const sg of index.segmentsNear(bb.x0, bb.y0, bb.x1, bb.y1)) {
        const d = segBoxDist(bx, sg.a, sg.b);
        if (d < ROAD_HALF && (worst === null || d < worst.d)) worst = { d, line: sg.line };
      }
      if (worst !== null) say('prop-on-road', `${p.template} at (${p.pos[0]}, ${p.pos[1]}) has its footprint ${Math.round(worst.d)} from road ${(roads[worst.line] as MapSrcRoadV0).uid} (needs ${ROAD_HALF})`);
      continue;
    }
    const need = p.blocking ? ROAD_HALF + p.r : ROAD_HALF - 2;
    const hit = index.nearest(p.pos, need);
    if (hit !== null) say('prop-on-road', `${p.template} at (${p.pos[0]}, ${p.pos[1]}) is ${Math.round(hit.d)} from road ${(roads[hit.seg.line] as MapSrcRoadV0).uid} (needs ${Math.round(need)})`);
  }
  return out;
}
