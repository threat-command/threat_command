// Stage 3, the lane graph (docs/plans/maps-2050.md 4.3). The layout is made first and the terrain is grown around it, so "the AI can play every generated map" holds by
// construction. Every item is drawn ONCE for the representative of its orbit under the symmetry group and copied by the group's elements, so every start has the same lane
// lengths; with `symmetry: none` (Wild) each start and each neighbour pair is its own representative.
//
//   exits      three per base on the pad edge: toward the centre, and 55-75 degrees to either side (the ramps of a base on a plateau). `baseExits` says how many exist.
//   centre     [exit, bend, C]          the direct road from a base to the hub C at the middle of the map
//   inner arc  between ring neighbours  exit(next side) -> exit(prev side of the neighbour), swung outward in polar form about C: the flank
//   outer arc  the same exits, swung further out toward the map edge: the backdoor (`lanes` = 3)
//
// The AI's approach paths are these lanes (4.4): path `<Label><n>` runs from the far end to start n's exit, far end first (the fixture's convention, 2.2).

import type { MapSrcLaneV0, PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { Rng } from '@threat-command/sim';
import type { Frame, Layout, ResolvedSettings } from './frame';
import { isDivided, railLines, dividerLines, distToLines, wanderLine } from './layouts';
import { crossingsOf } from './river';
import type { Line, LayoutPlan } from './layouts';
import { along, lengthOf } from './geom';
import { imageIndex } from './symmetry';
import type { SymGroup } from './symmetry';
import type { Starts } from './starts';

/** Half the width of a lane's cleared floor, world units. Vehicles take up to a 5-cell footprint and the pathfinder grows cliffs by one cell, so 14 cells is comfortable. */
export const LANE_HALF = 70;
/** Lanes and arcs stay inside this fraction of the half-extent from the centre (a circle, so the limit itself is symmetric under every group). */
export const RING_LIMIT = 0.84;

export interface Exits { center: PtV0; next: PtV0; prev: PtV0 }

export interface Route {
  kind: 'center' | 'inner' | 'outer' | 'spur' | 'link';
  pts: PtV0[];
  /** The start the route belongs to (centre routes and spurs) or its first start (arcs). */
  from: number;
}

export interface ArcPair {
  from: number; to: number; inner: PtV0[]; outer: PtV0[] | null;
  /** 1.3.0, the ring layout: the inner road between the same two bases, bowed toward the middle (it is that start's centre route). */
  core?: PtV0[] | null;
}

export interface LaneGraph {
  lanes: MapSrcLaneV0[];
  /** Everything the terrain is carved along. */
  routes: Route[];
  centre: PtV0;
  exits: Exits[];
  /** Per start: [exit, bend, centre]. */
  centerRoutes: PtV0[][];
  /** One per ring pair, in ring order of the first start. */
  arcs: ArcPair[];
  /** Ring neighbours by start index. */
  next: number[];
  prev: number[];
  /** Whether the exit of that side exists (`baseExits`). */
  hasNext: boolean;
  hasPrev: boolean;
  /** 1.3.0 (absent before): the layout, and what the layouts add to the lane graph. */
  layout?: Layout;
  /** Per start, the point its centre exit faces: the hub, the facing base, or its junction. */
  aim?: PtV0[];
  /** The uneven junctions of the scattered layout. */
  junctions?: PtV0[];
  /** Walls of cliff the terrain raises along these lines (the divide when it is a ridge; the corridors' walls). */
  lines?: Line[];
  /** What the lines are: a wall of cliff (a ridge) or a river channel. */
  lineKind?: 'ridge' | 'river';
  /** The corridors' walls, always cliff: beside each cross lane, so each facing pair fights down its own corridor. */
  rails?: Line[];
  /** The middle of a ring layout: a crater of cliff, or a lake when the map has water. Null when it does not fit. */
  crater?: { c: PtV0; r: number; kind: 'massif' | 'lake' } | null;
  /** A ring layout's river ring must stay inside this radius about the centre (its inner road runs there). */
  riverLimit?: number;
  /** False where the layout has no hub (no raised hub plateau, no contested ring at the centre). */
  hub?: boolean;
}

/** Distance a lane must keep from a start: the pad and the lane's own half width, plus a margin. */
const padClear = (st: { padRadius: number }): number => st.padRadius + LANE_HALF + 20;
const dist = (a: PtV0, b: PtV0): number => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export { along, lengthOf };

export function buildLanes(g: SymGroup, f: Frame, st: Starts, rng: Rng, s: Pick<ResolvedSettings, 'lanes' | 'baseExits' | 'water' | 'waterAmount'>, plan?: LayoutPlan): LaneGraph {
  const n = st.starts.length;
  const layout: Layout = plan?.layout ?? 'star';
  const divided = isDivided(layout);
  const whole = (p: PtV0): PtV0 => [Math.round(p[0]), Math.round(p[1])];
  const centre: PtV0 = [g.cx, g.cy];
  const limit = RING_LIMIT * (f.w / 2);
  const angleOf = (p: PtV0): number => { const a = dmath.atan2(p[1] - g.cy, p[0] - g.cx); return a < 0 ? a + dmath.TWO_PI : a; };
  const radiusOf = (p: PtV0): number => dist(p, centre);

  // ring order of the starts and their neighbours
  const byAngle = st.starts.map((_, i) => i).sort((a, b) => angleOf(st.starts[a] as PtV0) - angleOf(st.starts[b] as PtV0) || a - b);
  const next: number[] = new Array(n);
  const prev: number[] = new Array(n);
  byAngle.forEach((i, k) => { next[i] = byAngle[(k + 1) % n] as number; prev[i] = byAngle[(k + n - 1) % n] as number; });

  // images: img[k][i] = the start that element k maps start i to
  const img: number[][] = g.elems.map((_, k) => st.starts.map((p) => imageIndex(g, k, p, st.starts)));
  for (let k = 0; k < g.order; k++) if ((img[k] as number[]).some((x) => x < 0)) throw new Error(`symmetry ${g.name}: the starts are not closed under element ${k}`);
  const reps = st.starts.map((_, i) => i).filter((i) => st.rep[i] === i);
  const mapPts = (pts: readonly PtV0[], k: number): PtV0[] => pts.map((p) => whole(g.apply(k, p)));

  // 1.3.0: where each base's centre exit faces. The star and the ring face the hub; two sides face the base across from them; scattered bases face their junction.
  const aim: PtV0[] = st.starts.map(() => centre);
  const uOf = (p: PtV0): number => (plan?.orient === 1 ? p[1] : p[0]);
  const vOf = (p: PtV0): number => (plan?.orient === 1 ? p[0] : p[1]);
  const partner: number[] = st.starts.map(() => -1);
  let junctions: PtV0[] = [];
  const junctionOf: number[] = st.starts.map(() => 0);
  if (divided) {
    const half = (plan?.orient === 1 ? f.h : f.w) / 2;
    st.starts.forEach((p, i) => {
      let best = -1;
      let bd = Infinity;
      st.starts.forEach((q, j) => {
        if (j === i || (uOf(q) < half) === (uOf(p) < half)) return;
        const d = Math.abs(vOf(q) - vOf(p)) * 1000 + dist(p, q) / 1000;
        if (d < bd) { bd = d; best = j; }
      });
      partner[i] = best;
      aim[i] = st.starts[best] as PtV0;
    });
  } else if (layout === 'scatter' && n <= 3) {
    // two or three bases need no junction: each base's road winds to the nearest other base, every one bending the same way round (so the roads of a pair make a loop)
    const sgn = rng.int(0, 1) === 0 ? 1 : -1;
    st.starts.forEach((p, i) => {
      let best = -1;
      let bd = Infinity;
      st.starts.forEach((q, j) => { if (j !== i && dist(p, q) < bd) { bd = dist(p, q); best = j; } });
      partner[i] = best;
      const q = st.starts[best] as PtV0;
      const l = bd || 1;
      const off = sgn * rng.real(0.2, 0.34) * l;
      // two bases far apart near an edge swing the bend off the map, which the map source refuses: held at the edge
      aim[i] = whole([Math.min(f.w, Math.max(0, (p[0] + q[0]) / 2 + ((q[1] - p[1]) / l) * off * -1)), Math.min(f.h, Math.max(0, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / l) * off))]);
    });
  } else if (layout === 'scatter') {
    junctions = scatterJunctions(f, st, rng, padClear(st), junctionOf);
    st.starts.forEach((_, i) => { aim[i] = junctions[junctionOf[i] as number] as PtV0; });
  }

  // exits: drawn for each representative, copied to its orbit
  const exits: Exits[] = new Array(n);
  const rawExit = new Map<number, { c: PtV0; a: PtV0; b: PtV0 }>();
  for (const i of reps) {
    const s0 = st.starts[i] as PtV0;
    const target = aim[i] as PtV0;
    const d = dist(s0, target);
    const ux = (target[0] - s0[0]) / d;
    const uy = (target[1] - s0[1]) / d;
    const phi = rng.real(0.96, 1.30);
    const at = (ang: number): PtV0 => { const cs = dmath.cos(ang); const sn = dmath.sin(ang); return whole([s0[0] + st.padRadius * (ux * cs - uy * sn), s0[1] + st.padRadius * (ux * sn + uy * cs)]); };
    rawExit.set(i, { c: whole([s0[0] + st.padRadius * ux, s0[1] + st.padRadius * uy]), a: at(phi), b: at(-phi) });
  }
  for (let i = 0; i < n; i++) {
    const r = rawExit.get(st.rep[i] as number) as { c: PtV0; a: PtV0; b: PtV0 };
    const k = st.elem[i] as number;
    const c = whole(g.apply(k, r.c));
    const pa = whole(g.apply(k, r.a));
    const pb = whole(g.apply(k, r.b));
    // 'next' is the exit on the counter-clockwise side of the start (the side its ring neighbour lies on)
    const s0 = st.starts[i] as PtV0;
    const rx = s0[0] - g.cx;
    const ry = s0[1] - g.cy;
    const tx = -ry;
    const ty = rx;
    const side = (p: PtV0): number => (p[0] - s0[0]) * tx + (p[1] - s0[1]) * ty;
    exits[i] = side(pa) >= side(pb) ? { center: c, next: pa, prev: pb } : { center: c, next: pb, prev: pa };
  }
  // a mirror group's side exits come in pairs (the image of the next-side exit is a prev-side exit), so with mirrors both exist whatever `baseExits` says
  const mirrors = g.mirrorAxis !== null;
  const hasNext = s.baseExits >= 2 || mirrors;
  const hasPrev = s.baseExits >= 3 || mirrors;
  const exitNext = (i: number): PtV0 => (hasNext ? (exits[i] as Exits).next : (exits[i] as Exits).center);
  const exitPrev = (i: number): PtV0 => (hasPrev ? (exits[i] as Exits).prev : (exits[i] as Exits).center);

  // centre routes: to the hub; (ring) none, the inner road below stands in; (two sides) straight across to the facing base's gate; (scatter) to the base's junction
  const centerRoutes: PtV0[][] = new Array(n);
  if (divided) {
    for (let i = 0; i < n; i++) {
      const e0 = (exits[i] as Exits).center;
      const e1 = (exits[partner[i] as number] as Exits).center;
      centerRoutes[i] = [e0, whole([(e0[0] + e1[0]) / 2, (e0[1] + e1[1]) / 2]), e1];
    }
  } else if (layout === 'scatter' && n <= 3) {
    for (let i = 0; i < n; i++) {
      const bend = aim[i] as PtV0;
      const gates = [(exits[partner[i] as number] as Exits).center, (exits[partner[i] as number] as Exits).next, (exits[partner[i] as number] as Exits).prev];
      const end = gates.reduce((a, b) => (dist(a, bend) <= dist(b, bend) ? a : b));
      centerRoutes[i] = [(exits[i] as Exits).center, bend, end];
    }
  } else if (layout !== 'ring') {
    for (const i of reps) {
      const e0 = (exits[i] as Exits).center;
      const goal = aim[i] as PtV0;
      const dx = goal[0] - e0[0];
      const dy = goal[1] - e0[1];
      const len = Math.sqrt(dx * dx + dy * dy);
      const bend = rng.real(-0.10, 0.10) * len;
      const m: PtV0 = whole([e0[0] + dx * 0.5 + (-dy / len) * bend, e0[1] + dy * 0.5 + (dx / len) * bend]);
      centerRoutes[i] = [e0, m, goal];
    }
    for (let j = 0; j < n; j++) {
      if (st.rep[j] === j) continue;
      centerRoutes[j] = [(exits[j] as Exits).center, ...mapPts((centerRoutes[st.rep[j] as number] as PtV0[]).slice(1, 2), st.elem[j] as number), aim[j] as PtV0];
    }
  }

  // arcs between ring neighbours. Drawn for the first pair of an orbit, copied to its images.
  const pairKey = (a: number, b: number): string => `${a}>${b}`;
  const arcOf = new Map<string, ArcPair>();
  const arcFor = (a: number, b: number): PtV0[][] => {
    // polar interpolation about the centre from exit(next side of a) to exit(prev side of b), counter-clockwise
    const pa = exitNext(a);
    const pb = exitPrev(b);
    const ta = angleOf(pa);
    let sweep = angleOf(pb) - ta;
    if (sweep <= 0) sweep += dmath.TWO_PI;
    const ra = radiusOf(pa);
    const rb = radiusOf(pb);
    const steps = Math.max(2, Math.min(24, Math.ceil(sweep / (dmath.PI / 12))));
    const mk = (bulge: number): PtV0[] => {
      const pts: PtV0[] = [pa];
      for (let q = 1; q < steps; q++) {
        const t = q / steps;
        // sin squared: the arc leaves and joins its exits along the circle of their radius (no radial jump at an end, which would cut across a base pad)
        const sn = dmath.sin(dmath.PI * t);
        const r = Math.min(limit, lerp(ra, rb, t) + bulge * sn * sn);
        const th = ta + sweep * t;
        pts.push(whole([g.cx + r * dmath.cos(th), g.cy + r * dmath.sin(th)]));
      }
      pts.push(pb);
      return pts;
    };
    // an arc must not run through a base: every point of it, but the stretch near its own two exits, keeps a pad and a lane corridor from every start
    const free = padClear(st);
    const valid = (pts: readonly PtV0[]): boolean => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const u = pts[i] as PtV0;
        const v = pts[i + 1] as PtV0;
        const len = dist(u, v);
        const m = Math.max(1, Math.ceil(len / 30));
        for (let q = 0; q <= m; q++) {
          const p: PtV0 = [lerp(u[0], v[0], q / m), lerp(u[1], v[1], q / m)];
          if (dist(p, pa) < 200 || dist(p, pb) < 200) continue;
          for (const sp of st.starts) if (dist(p, sp) < free) return false;
        }
      }
      return true;
    };
    // the inner arc swings out a little; where the bases are too close for that it is the circle through the exits. The outer arc wraps round the outside of the ring of bases
    // and exists only where that fits inside the limit circle and clears the inner arc by three lane widths
    const wInner = rng.real(0.03, 0.07) * f.w;
    if (layout === 'scatter') {
      // bases that are not on a circle: the arc is a bent road that keeps off every other pad
      const sgn = rng.int(0, 1) === 0 ? 1 : -1;
      const mag = rng.real(0.14, 0.3);
      const bent = (off: number): PtV0[] => {
        const l = dist(pa, pb) || 1;
        const mx = (pa[0] + pb[0]) / 2 + ((pb[1] - pa[1]) / l) * off * l;
        const my = (pa[1] + pb[1]) / 2 - ((pb[0] - pa[0]) / l) * off * l;
        const pts: PtV0[] = [pa];
        for (const t of [0.25, 0.5, 0.75]) {
          const q = 1 - t;
          pts.push(whole([q * q * pa[0] + 2 * q * t * mx + t * t * pb[0], q * q * pa[1] + 2 * q * t * my + t * t * pb[1]]));
        }
        pts.push(pb);
        return pts;
      };
      const inFrame = (pts: readonly PtV0[]): boolean => pts.every((p) => p[0] > 60 && p[0] < f.w - 60 && p[1] > 60 && p[1] < f.h - 60);
      for (const off of [sgn * mag, -sgn * mag, sgn * mag * 1.7, -sgn * mag * 1.7, sgn * mag * 0.5, -sgn * mag * 0.5]) {
        const cand = bent(off);
        if (valid(cand) && inFrame(cand)) return [cand];
      }
      return [bent(0)];
    }
    let inner = mk(wInner);
    if (!valid(inner)) inner = mk(wInner * 0.4);
    if (!valid(inner)) inner = mk(0);
    // the ring layout's inner road: the same pair of gates joined by a road bowed toward the middle, where a hub would have been
    let core: PtV0[] | undefined;
    if (layout === 'ring') {
      const bow = rng.real(0.2, 0.34) * ((ra + rb) / 2);
      for (const k of [1, 0.7, 0.45, 0.25]) { const c = mk(-bow * k); if (valid(c)) { core = c; break; } }
      core ??= mk(0);
    }
    let outer: PtV0[] | null = null;
    if (s.lanes >= 3) {
      const rMax = Math.max(...st.starts.map((p) => radiusOf(p)));
      const rOut = rMax + st.padRadius + LANE_HALF + 50;
      if (rOut <= limit) {
        const o = mk(Math.max(0, rOut - (ra + rb) / 2));
        const mid = Math.floor(steps / 2);
        if (valid(o) && dist(inner[mid] as PtV0, o[mid] as PtV0) >= 3 * LANE_HALF) outer = o;
      }
    }
    const arcs3: PtV0[][] = outer === null ? [inner] : [inner, outer];
    if (core !== undefined) arcs3.push(core);
    return arcs3;
  };
  for (let i = 0; i < n; i++) {
    const j = next[i] as number;
    if (arcOf.has(pairKey(i, j))) continue;
    const made = arcFor(i, j);
    const inner = made[0] as PtV0[];
    const outer: PtV0[] | undefined = layout === 'ring' ? (made.length > 2 ? made[1] : undefined) : made[1];
    const core: PtV0[] | undefined = layout === 'ring' ? made[made.length - 1] : undefined;
    arcOf.set(pairKey(i, j), { from: i, to: j, inner, outer: outer ?? null, ...(layout === 'ring' ? { core: core ?? null } : {}) });
    for (let k = 1; k < g.order; k++) {
      const ii = (img[k] as number[])[i] as number;
      const jj = (img[k] as number[])[j] as number;
      const mappedInner = mapPts(inner, k);
      const mappedOuter = outer === undefined ? null : mapPts(outer, k);
      const mappedCore = core === undefined ? undefined : mapPts(core, k);
      // a rotation keeps the orientation (ii -> jj is a ring pair); a mirror reverses it (jj -> ii is), so the points are read backwards
      if (next[ii] === jj && !arcOf.has(pairKey(ii, jj))) arcOf.set(pairKey(ii, jj), { from: ii, to: jj, inner: mappedInner, outer: mappedOuter, ...(mappedCore === undefined ? {} : { core: mappedCore }) });
      else if (next[jj] === ii && !arcOf.has(pairKey(jj, ii))) arcOf.set(pairKey(jj, ii), { from: jj, to: ii, inner: [...mappedInner].reverse(), outer: mappedOuter === null ? null : [...mappedOuter].reverse(), ...(mappedCore === undefined ? {} : { core: [...mappedCore].reverse() }) });
    }
  }
  const arcs = [...arcOf.values()].sort((a, b) => a.from - b.from);

  // the AI's lanes: far end first
  const lanes: MapSrcLaneV0[] = [];
  const arcFrom = (a: number, b: number): ArcPair | undefined => arcOf.get(pairKey(a, b));
  // the ring layout's centre route is the inner road to the next base
  if (layout === 'ring') for (let i = 0; i < n; i++) { const a = arcFrom(i, next[i] as number); centerRoutes[i] = (a?.core ?? a?.inner ?? [(exits[i] as Exits).center, centre]) as PtV0[]; }
  for (let t = 0; t < n; t++) {
    lanes.push({ role: 'center', target: t + 1, points: [...(centerRoutes[t] as PtV0[])].reverse() });
  }
  for (let t = 0; t < n; t++) {
    const a = arcFrom(t, next[t] as number);
    if (a !== undefined) lanes.push({ role: 'flank', target: t + 1, points: [...a.inner].reverse() });
  }
  if (s.lanes >= 3) {
    for (let t = 0; t < n; t++) {
      const a = arcFrom(prev[t] as number, t);
      if (a?.outer) lanes.push({ role: 'backdoor', target: t + 1, points: [...a.outer] });
    }
  }

  const routes: Route[] = [];
  if (layout === 'ring') {
    for (const a of arcs) routes.push({ kind: 'inner', pts: (a.core ?? a.inner) as PtV0[], from: a.from });
  } else if (divided) {
    // a cross lane joins two bases, so it is one route (both ends step down from a shelf), not one per base
    const done = new Set<string>();
    for (let i = 0; i < n; i++) {
      const key = `${Math.min(i, partner[i] as number)}-${Math.max(i, partner[i] as number)}`;
      if (done.has(key)) continue;
      done.add(key);
      routes.push({ kind: 'inner', pts: centerRoutes[i] as PtV0[], from: i });
    }
  } else for (let i = 0; i < n; i++) routes.push({ kind: 'center', pts: centerRoutes[i] as PtV0[], from: i });
  for (const a of arcs) {
    routes.push({ kind: 'inner', pts: a.inner, from: a.from });
    if (a.outer) routes.push({ kind: 'outer', pts: a.outer, from: a.from });
  }
  if (plan === undefined || layout === 'star') return { lanes, routes, centre, exits, centerRoutes, arcs, next, prev, hasNext, hasPrev, layout, aim, hub: true };

  // 1.3.0: what the layout adds to the lane graph
  const half = (rIn: number, rOut: number): number => rIn + rng.real(0, 1) * (rOut - rIn);
  const extra: Partial<LaneGraph> = { layout, aim, hub: false };
  if (layout === 'scatter') {
    if (junctions.length > 1) routes.push({ kind: 'link', pts: [junctions[0] as PtV0, whole([((junctions[0] as PtV0)[0] + (junctions[1] as PtV0)[0]) / 2 + rng.real(-0.04, 0.04) * f.w, ((junctions[0] as PtV0)[1] + (junctions[1] as PtV0)[1]) / 2 + rng.real(-0.04, 0.04) * f.h]), junctions[1] as PtV0], from: -1 });
    extra.junctions = junctions;
    if (junctions.length > 0) extra.centre = junctions[0] as PtV0;
  }
  if (divided || (layout === 'scatter' && plan.material === 'river')) {
    const amountK = s.waterAmount / 100;
    // the width a river between the sides will have (the same formula the water stage uses for a ring), so the line is made for it
    const riverHalf = Math.min(130, Math.max(50, f.w * (0.022 + 0.022 * amountK))) / 2;
    // the corridors' walls stand beside the cross lanes whatever the water says; a river (when there is one) crosses the corridors as the divide of two fronts does
    if (layout === 'corridors') extra.rails = railLines(plan, g, f, st, rng, half(55, 80));
    const make = (h: number): Line[] => (layout === 'scatter' ? wanderLine(f, st, rng, h) : dividerLines(plan, g, f, st, rng, h));
    let kind: 'ridge' | 'river' = plan.material;
    let lines: Line[] = [];
    if (kind === 'river') {
      // a river only where every lane meets it cleanly (so every meeting is a bridge); else the divide is a wall
      let found: Line[] | null = null;
      for (let t = 0; t < 8 && found === null; t++) {
        const cand = make(riverHalf);
        if (cand.length > 0 && crossingsOf(routes, (x, y) => distToLines(cand, x, y), riverHalf + 40, centre) !== null) found = cand;
      }
      if (found !== null) lines = found; else kind = 'ridge';
    }
    if (kind === 'ridge' && divided && layout !== 'corridors') lines = make(half(70, 110));
    if (lines.length > 0) { extra.lines = lines; extra.lineKind = kind; }
  }
  if (layout === 'ring') {
    let dmin = Infinity;
    for (const a of arcs) for (const p of (a.core ?? a.inner) as PtV0[]) dmin = Math.min(dmin, dist(p, centre));
    const free = dmin - LANE_HALF - 70;
    extra.riverLimit = free;
    const rMax = Math.min(free, 0.22 * f.w);
    extra.crater = rMax >= 140 && s.water !== 'river' && s.water !== 'mixed' ? { c: centre, r: Math.round(rMax), kind: s.water === 'lakes' ? 'lake' : 'massif' } : null;
  }
  return { lanes, routes, centre, exits, centerRoutes, arcs, next, prev, hasNext, hasPrev, ...extra };
}

/**
 * The scattered layout's junctions: one when there are few bases, else two (the two clusters of a 2-means split of the bases), each near its cluster's middle but off it, and clear of every
 * base. `junctionOf` is filled with each base's junction.
 */
function scatterJunctions(f: Frame, st: Starts, rng: Rng, clearFrom: number, junctionOf: number[]): PtV0[] {
  const n = st.starts.length;
  const mean = (idx: readonly number[]): PtV0 => [idx.reduce((a, i) => a + (st.starts[i] as PtV0)[0], 0) / idx.length, idx.reduce((a, i) => a + (st.starts[i] as PtV0)[1], 0) / idx.length];
  let groups: number[][] = [st.starts.map((_, i) => i)];
  if (n >= 4) {
    let a = 0;
    let b = 1;
    let far = -1;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const d = dist(st.starts[i] as PtV0, st.starts[j] as PtV0); if (d > far) { far = d; a = i; b = j; } }
    let ca = st.starts[a] as PtV0;
    let cb = st.starts[b] as PtV0;
    let ga: number[] = [];
    let gb: number[] = [];
    for (let it = 0; it < 6; it++) {
      ga = []; gb = [];
      st.starts.forEach((p, i) => (dist(p, ca) <= dist(p, cb) ? ga : gb).push(i));
      if (ga.length === 0 || gb.length === 0) break;
      ca = mean(ga); cb = mean(gb);
    }
    if (ga.length >= 2 && gb.length >= 2) groups = [ga, gb];
  }
  const out: PtV0[] = [];
  groups.forEach((idx, k) => {
    const c = mean(idx);
    let p: PtV0 = [c[0] + rng.real(-0.07, 0.07) * f.w, c[1] + rng.real(-0.07, 0.07) * f.h];
    // push the junction off any base it is too close to, then into the map
    for (let it = 0; it < 8; it++) {
      for (const sp of st.starts) {
        const d = dist(p, sp);
        if (d < clearFrom + 120) { const ux = d === 0 ? 1 : (p[0] - sp[0]) / d; const uy = d === 0 ? 0 : (p[1] - sp[1]) / d; p = [p[0] + ux * (clearFrom + 120 - d), p[1] + uy * (clearFrom + 120 - d)]; }
      }
      p = [Math.min(f.w - 120, Math.max(120, p[0])), Math.min(f.h - 120, Math.max(120, p[1]))];
    }
    out.push([Math.round(p[0]), Math.round(p[1])]);
    idx.forEach((i) => { junctionOf[i] = k; });
  });
  return out;
}
