// Generator 1.5.0, the road network (docs/plans/maps-2050.md 4.10). Roads are a graph: the lane roads between the bases (the structure of the map, straightened to segments with corners),
// the streets of each settlement of the land-use plan, connectors that join a settlement to the lane roads at a T, farm roads that run until they meet something, and forest tracks
// that wander in from a road at a grade the ground allows. Everything is drawn once for a place's representative and copied by the symmetry group.
//
// The rules the network keeps (the gate checks them in checks.ts):
//   * roads meet roads: an end that is not a dead end lies on another road (a T) or on another end; no two roads cross without a junction;
//   * no road enters a start area, comes within 20 units of a supply site or tech building, or runs through water (a lane road meets its bridge at the abutment);
//   * no piece of road stands alone: every connected piece is at least 250 units of road, or touches a bridge;
//   * connectors and tracks keep to the ground: a grade over 12% blocks a step, and the cost of a step grows with its grade squared.
// Only IEEE basic arithmetic, `sqrt` and comparisons are used.

import type { MapSrcBridgeV0, MapSrcRoadV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import { CELL } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import type { LaneGraph } from './lanes';
import type { Terrain } from './height';
import { insidePlace } from './landuse';
import type { LandUse, PatchRep } from './landuse';
import { farmRoads, latticeStreets } from './streets';
import type { Block, Farmstead, LineKind, RawLine, RoadClass } from './streets';
import { SegIndex, dist, lengthOfLine, nearOnLine, nearOnSegment, resample, rotateByHalfTan, round1, simplify, splitAtCrossings, unit } from './netgeom';
import type { Pt } from './netgeom';
import type { ArmedReservation } from './armedSites';
import type { Starts } from './starts';
import type { SymGroup } from './symmetry';
import type { WaterResult } from './water';

export const ROAD_STEP = 40;
/** A road comes no closer than this to a supply site or tech building. */
export const SITE_ROAD_MIN = 20;
// The objective rule keeps 24 clear of footprint samples (plus grid sampling and road clipping slack).
const roadReserve = (a: ArmedReservation): number => a.radius + 36;
/** The least length of a piece of road that stands apart (not joined to the rest and not at a bridge). */
export const ORPHAN_MIN = 250;
/** The greatest grade of a connector's step or a forest track's step. */
export const GRADE_BLOCK = 0.12;
const PAD_CLIP_SLACK = 3;
/** The streets, connectors, farm roads and tracks of a map keep this far outside every start area (the lane roads end at its edge). */
const NET_START_CLEAR = 60;
const JOIN = 4;

export interface Ground {
  hAt(x: number, y: number): number;
  wet(x: number, y: number): boolean;
  massif(x: number, y: number): number;
  slope(x: number, y: number): number;
  inMap(x: number, y: number, m: number): boolean;
}

export function groundOf(f: Frame, t: Terrain, w: WaterResult): Ground {
  const { sx, border } = f;
  const idx = (x: number, y: number): number => (Math.round(y / CELL) + border) * sx + Math.round(x / CELL) + border;
  const hAt = (x: number, y: number): number => t.h[idx(x, y)] as number;
  return {
    hAt,
    wet: (x, y) => w.wet[idx(x, y)] === 1,
    massif: (x, y) => t.massif[idx(x, y)] as number,
    slope: (x, y) => { const dx = (hAt(x + 20, y) - hAt(x - 20, y)) / 40; const dy = (hAt(x, y + 20) - hAt(x, y - 20)) / 40; return Math.sqrt(dx * dx + dy * dy); },
    inMap: (x, y, m) => x >= m && x <= f.w - m && y >= m && y <= f.h - m,
  };
}

/** Cuts a polyline into the pieces whose sampled points (every 10 units) are not `bad`; pieces under `minLen` are dropped; corners are kept to within 3 units. */
export function clipLine(pts: readonly Pt[], bad: (p: Pt) => boolean, minLen = 50): Pt[][] {
  const dense = resample(pts, 10);
  const out: Pt[][] = [];
  let run: Pt[] = [];
  const flush = (): void => {
    if (run.length >= 2) {
      const s = simplify(run, 3);
      if (lengthOfLine(s) >= minLen) out.push(s);
    }
    run = [];
  };
  for (const p of dense) { if (bad(p)) flush(); else run.push(p); }
  flush();
  return out;
}

export interface LaneRoadInputs {
  f: Frame; lg: LaneGraph; s: Pick<ResolvedSettings, 'roads'>; w: WaterResult; st: Starts;
  /** Supply sites and tech buildings. */
  avoid: readonly PtV0[];
  armed?: readonly ArmedReservation[];
  bridges: readonly MapSrcBridgeV0[];
}

/** The lane roads: the lanes' control polylines straightened to segments with corners, cut at water and at the start areas, and run on to the bridges. */
export function laneRoadLines(inp: LaneRoadInputs): RawLine[] {
  const { f, lg, s, w, st, avoid, bridges, armed } = inp;
  if (s.roads === 'none') return [];
  const lines: Pt[][] = lg.centerRoutes.map((c) => c);
  if (lg.layout === 'fronts' || lg.layout === 'valley' || lg.layout === 'corridors') {
    // a cross lane is one road, not two laid over each other (one per base that uses it)
    const same = (a: readonly Pt[], b: readonly Pt[]): boolean => dist(a[0] as Pt, b[b.length - 1] as Pt) < 3 && dist(a[a.length - 1] as Pt, b[0] as Pt) < 3;
    for (let i = lines.length - 1; i >= 0; i--) if (lines.slice(0, i).some((o) => same(o, lines[i] as Pt[]))) lines.splice(i, 1);
  }
  if (s.roads === 'many') for (const a of lg.arcs) {
    lines.push(a.inner);
    if (a.outer) lines.push(a.outer);
  }
  const { sx, border } = f;
  const wetAt = (p: Pt): boolean => w.wet[(Math.round(p[1] / CELL) + border) * sx + Math.round(p[0] / CELL) + border] === 1;
  const padR = st.padRadius;
  // a road keeps 8 units off the water's edge: the sim's own water (a polygon) and the generator's wet cells differ by about a cell at the shore
  const wetNear = (p: Pt): boolean => wetAt(p) || wetAt([p[0] + 8, p[1]]) || wetAt([p[0] - 8, p[1]]) || wetAt([p[0], p[1] + 8]) || wetAt([p[0], p[1] - 8]);
  const bad = (p: Pt): boolean => p[0] < 0 || p[0] > f.w || p[1] < 0 || p[1] > f.h || wetNear(p) || st.starts.some((q) => dist(p, q) < padR - PAD_CLIP_SLACK) || avoid.some((a) => dist(p, a) < SITE_ROAD_MIN) || armed?.some((a) => dist(p, a.pos) < roadReserve(a)) === true;
  const out: RawLine[] = [];
  const ends = bridges.flatMap((b) => [b.from, b.to] as Pt[]);
  // a lane that runs over another (a ring layout's inner road is also its centre road) is one road: only what is not within 14 units of an earlier line is kept
  const kept: Pt[][] = [];
  const laneIndex = new SegIndex(100);
  let laneId = 0;
  for (const line of lines) {
    const fresh = clipLine(line, (p) => kept.some((k) => nearOnLine(p, k).d < 14), 40);
    for (const part of fresh) kept.push(part);
    for (const part of fresh) {
      // the ends the cut made lie beside the road they were cut from: they meet it (a T)
      const meets = (e: Pt): boolean => kept.some((k) => k !== part && nearOnLine(e, k).d < 25);
      const sa = meets(part[0] as Pt);
      const sb = meets(part[part.length - 1] as Pt);
      const simple = straightenLane(part, avoid, armed);
      for (const piece of clipLine(simple, bad)) {
        const pts = piece;
        // run the road on to the abutment of a bridge it ends at (the deck carries it across the water)
        for (const end of [0, 1]) {
          const e = end === 0 ? (pts[0] as Pt) : (pts[pts.length - 1] as Pt);
          let best: Pt | null = null;
          let bd = 70;
          for (const b of ends) { const d = dist(e, b); if (d < bd && resample([e, b], 6).every((q) => !wetAt(q))) { bd = d; best = b; } }
          if (best !== null && bd > 0.5) { if (end === 0) pts.unshift([best[0], best[1]]); else pts.push([best[0], best[1]]); }
        }
        // two lane roads that cross meet there: the later one is cut into parts, each ending on the road it met
        const parts = splitAtCrossings(pts, laneIndex);
        parts.forEach((pt, k) => {
          const line2: RawLine = { pts: pt, cls: 'gravel', kind: 'lane', rep: -1, attachStart: k > 0 || sa, attachEnd: k < parts.length - 1 || sb };
          out.push(line2);
          laneIndex.addLine(pt, laneId++);
        });
      }
    }
  }
  return out;
}

/** A lane's control polyline straightened to segments with corners (Douglas-Peucker, 16 units), refined where a supply site stands within `SITE_ROAD_MIN + 4` of the result. */
export function straightenLane(line: readonly Pt[], avoid: readonly PtV0[], armed?: readonly ArmedReservation[]): Pt[] {
  let simple: Pt[] = line.map((p) => [p[0], p[1]] as Pt);
  for (const tol of [16, 8, 4, 0.01]) {
    simple = simplify(line, tol);
    if (avoid.every((a) => nearOnLine(a, simple).d >= SITE_ROAD_MIN + 4) && (armed?.every((a) => nearOnLine(a.pos, simple).d >= roadReserve(a)) ?? true)) break;
  }
  return simple;
}

// ── routing: a Dijkstra over a lattice aligned to the place's axis, 36 units a cell (one road width), with a penalty for turns and a cost that grows with the grade squared
const CELL_R = 36;
const GRID_N = 70;

interface RouteCtx {
  ground: Ground;
  blocked: (p: Pt) => boolean;
  /** Whether a lattice point lies on something to join (a road within 26 units). */
  goal: (p: Pt) => boolean;
}

class MinHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size(): number { return this.k.length; }
  push(key: number, val: number): void {
    let i = this.k.length;
    this.k.push(key); this.v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((this.k[p] as number) <= key) break;
      this.k[i] = this.k[p] as number; this.v[i] = this.v[p] as number; i = p;
    }
    this.k[i] = key; this.v[i] = val;
  }
  pop(): [number, number] {
    const rk = this.k[0] as number; const rv = this.v[0] as number;
    const lk = this.k.pop() as number; const lv = this.v.pop() as number;
    const n = this.k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && (this.k[c + 1] as number) < (this.k[c] as number)) c++;
        if ((this.k[c] as number) >= lk) break;
        this.k[i] = this.k[c] as number; this.v[i] = this.v[c] as number; i = c;
      }
      this.k[i] = lk; this.v[i] = lv;
    }
    return [rk, rv];
  }
}

/** The cheapest route from `from` (a lattice point, its cell free) to the first goal cell, as world points, or null. `axis` is the lattice's first unit axis. */
export function routeTo(ctx: RouteCtx, from: Pt, axis: Pt, maxCost = 9000): Pt[] | null {
  const W: Pt = [-axis[1], axis[0]];
  const N = GRID_N;
  const side = 2 * N + 1;
  const total = side * side;
  const world = (i: number, j: number): Pt => [from[0] + (i * axis[0] + j * W[0]) * CELL_R, from[1] + (i * axis[1] + j * W[1]) * CELL_R];
  const state = new Int8Array(total); // 0 unknown, 1 free, 2 blocked, 3 goal
  const cellState = (i: number, j: number): number => {
    const k = (j + N) * side + (i + N);
    let s = state[k] as number;
    if (s === 0) {
      const p = world(i, j);
      s = ctx.blocked(p) ? 2 : ctx.goal(p) ? 3 : 1;
      state[k] = s;
    }
    return s;
  };
  const best = new Float64Array(total * 4).fill(Infinity);
  const prev = new Int32Array(total * 4).fill(-1);
  const heap = new MinHeap();
  const DI = [1, 0, -1, 0];
  const DJ = [0, 1, 0, -1];
  for (let d = 0; d < 4; d++) { const k = (N * side + N) * 4 + d; best[k] = 0; heap.push(0, k); }
  let found = -1;
  while (heap.size > 0) {
    const [c, st] = heap.pop();
    if (c > (best[st] as number)) continue;
    if (c > maxCost) break;
    const cell = st >> 2;
    const dir = st & 3;
    const i = (cell % side) - N;
    const j = Math.floor(cell / side) - N;
    if (!(i === 0 && j === 0) && cellState(i, j) === 3) { found = st; break; }
    for (let nd = 0; nd < 4; nd++) {
      if (nd === ((dir + 2) & 3)) continue;
      const ni = i + (DI[nd] as number);
      const nj = j + (DJ[nd] as number);
      if (ni < -N || ni > N || nj < -N || nj > N) continue;
      const cs = cellState(ni, nj);
      if (cs === 2) continue;
      const p = world(i, j);
      const q = world(ni, nj);
      const grade = Math.abs(ctx.ground.hAt(q[0], q[1]) - ctx.ground.hAt(p[0], p[1])) / CELL_R;
      if (grade > GRADE_BLOCK) continue;
      const gk = grade / 0.025;
      const step = CELL_R * (1 + gk * gk) + (nd === dir ? 0 : 100);
      const nk = ((nj + N) * side + (ni + N)) * 4 + nd;
      const nc = c + step;
      if (nc < (best[nk] as number)) { best[nk] = nc; prev[nk] = st; heap.push(nc, nk); }
    }
  }
  if (found < 0) return null;
  const path: Pt[] = [];
  for (let st = found; st >= 0; st = prev[st] as number) {
    const cell = st >> 2;
    path.push(world((cell % side) - N, Math.floor(cell / side) - N));
  }
  path.reverse();
  path[0] = [from[0], from[1]];
  return path;
}

export interface NetInputs {
  g: SymGroup; f: Frame; s: ResolvedSettings; t: Terrain; w: WaterResult; st: Starts; plan: LandUse;
  lane: RawLine[];
  avoid: readonly PtV0[];
  armed?: readonly ArmedReservation[];
  bridges: readonly MapSrcBridgeV0[];
  /** The road type ids: paved and gravel. */
  types: { paved: string; gravel: string };
  rng: Rng;
}

/** Where a settlement's buildings stand: the blocks and farmsteads of each place's representative (the placement copies them by the group). */
export interface PlaceGeometry { rep: PatchRep; blocks: Block[]; farmsteads: Farmstead[] }

export interface NetResult {
  roads: MapSrcRoadV0[];
  /** The finished roads as polylines (not resampled), and an index of their segments for clearance queries. */
  lines: { pts: Pt[]; cls: RoadClass; kind: LineKind }[];
  index: SegIndex;
  places: PlaceGeometry[];
  stats: { lengthUnits: number; junctions: number; deadEnds: number; connectors: number; dropped: number };
}

const keyOf = (p: Pt): string => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;

export function buildNetwork(inp: NetInputs): NetResult {
  const { g, f, s, t, w, st, plan, lane, avoid, rng, armed } = inp;
  const ground = groundOf(f, t, w);
  const padR = st.padRadius;
  const accepted: RawLine[] = [];
  const index = new SegIndex(100);
  const places: PlaceGeometry[] = [];
  let connectors = 0;
  let dropped = 0;

  const bad = (p: Pt): boolean => !ground.inMap(p[0], p[1], 2) || ground.wet(p[0], p[1]) || ground.wet(p[0] + 8, p[1]) || ground.wet(p[0] - 8, p[1]) || ground.wet(p[0], p[1] + 8) || ground.wet(p[0], p[1] - 8) || st.starts.some((q) => dist(p, q) < padR + NET_START_CLEAR) || avoid.some((a) => dist(p, a) < SITE_ROAD_MIN) || armed?.some((a) => dist(p, a.pos) < roadReserve(a)) === true;
  const mapLine = (pts: readonly Pt[], k: number): Pt[] => pts.map((p) => { const q = g.apply(k, p); return [round1(q[0]), round1(q[1])] as Pt; });
  const add = (l: RawLine): void => {
    accepted.push(l);
    index.addLine(l.pts, accepted.length - 1);
  };
  for (const l of lane) add(l);

  /** Joins a candidate to what is already there: the first crossing ends it (a T); pieces in water, a start area or a site are cut away. */
  const admit = (cand: RawLine, priority: 'hard' | 'soft'): void => {
    for (const piece of clipLine(cand.pts, bad, priority === 'soft' ? 60 : 30)) {
      let pts = piece;
      let attachEnd = cand.attachEnd === true;
      // the first crossing ends the line there
      let cut = -1;
      let cutAt: Pt | null = null;
      let cutT = Infinity;
      for (let i = 0; i + 1 < pts.length && cut < 0; i++) {
        const hits = index.crossing(pts[i] as Pt, pts[i + 1] as Pt);
        for (const h of hits) {
          const a = pts[i] as Pt; const b = pts[i + 1] as Pt;
          const vx = b[0] - a[0]; const vy = b[1] - a[1];
          const cx = h.b[0] - h.a[0]; const cy = h.b[1] - h.a[1];
          const den = vx * cy - vy * cx;
          if (den === 0) continue;
          const tt = ((h.a[0] - a[0]) * cy - (h.a[1] - a[1]) * cx) / den;
          if (tt < cutT) { cutT = tt; cut = i; cutAt = [a[0] + vx * tt, a[1] + vy * tt]; }
        }
      }
      if (cut >= 0 && cutAt !== null) { pts = [...pts.slice(0, cut + 1), cutAt]; attachEnd = true; }
      if (lengthOfLine(pts) < 30) { dropped++; continue; }
      add({ ...cand, pts, attachEnd });
    }
  };

  // ── 1. settlements: their streets, then the connector that joins each to the lane roads
  const laneIndex = new SegIndex(100);
  lane.forEach((l, i) => laneIndex.addLine(l.pts, i));
  const reps = plan.reps;
  const imagesOf = (rep: PatchRep): number[] => plan.images.filter((im) => im.rep === rep.id).map((im) => im.k);
  const discBlocked = (p: Pt, skipRep: number, extra = 20): boolean => {
    for (const im of plan.images) {
      const r = reps[im.rep] as PatchRep;
      if (r.id === skipRep && im.k === 0) continue;
      if (insidePlace(r, im.c, im.u, p[0], p[1], extra)) return true;
    }
    return false;
  };
  const siteBlocked = (p: Pt): boolean => avoid.some((a) => dist(p, a) < 60);
  const baseBlocked = (p: Pt): boolean => {
    if (!ground.inMap(p[0], p[1], 40)) return true;
    if (ground.wet(p[0], p[1]) || ground.wet(p[0] + 30, p[1]) || ground.wet(p[0] - 30, p[1]) || ground.wet(p[0], p[1] + 30) || ground.wet(p[0], p[1] - 30)) return true;
    if (ground.massif(p[0], p[1]) > 0.05 || ground.slope(p[0], p[1]) > 0.14) return true;
    for (const q of st.starts) if (dist(p, q) < padR + 30) return true;
    return siteBlocked(p);
  };

  for (const rep of reps) {
    if (rep.kind === 'farm' || rep.kind === 'forest') continue;
    const sg = latticeStreets(rep);
    places.push({ rep, blocks: sg.blocks, farmsteads: [] });
    if (sg.lines.length === 0) continue;
    const ownIndex = new SegIndex(60);
    sg.lines.forEach((l, i) => ownIndex.addLine(l.pts, i));
    for (const k of imagesOf(rep)) for (const l of sg.lines) admit({ ...l, pts: k === 0 ? l.pts : mapLine(l.pts, k) }, 'hard');
    // gates: the nodes of the lattice nearest the lane roads
    const nodes = new Map<string, Pt>();
    const deg = new Map<string, number>();
    for (const l of sg.lines) for (const p of [l.pts[0] as Pt, l.pts[1] as Pt]) { const kk = keyOf(p); nodes.set(kk, p); deg.set(kk, (deg.get(kk) ?? 0) + 1); }
    const gateOf = (not: readonly Pt[], minApart: number): Pt | null => {
      let best: { d: number; p: Pt } | null = null;
      for (const [kk, p] of nodes) {
        if ((deg.get(kk) as number) > 3 || dist(p, rep.c) < 0.5 * rep.r) continue;
        if (not.some((q) => dist(p, q) < minApart)) continue;
        const near = laneIndex.nearest(p, 6000);
        const d = near === null ? 99999 : near.d;
        if (best === null || d < best.d) best = { d, p };
      }
      return best === null ? null : best.p;
    };
    const wanted = s.roads === 'many' && rep.kind !== 'town' ? 2 : 1;
    const gates: Pt[] = [];
    const paths: Pt[][] = [];
    const usedHosts = new Set<number>();
    for (let n = 0; n < wanted; n++) {
      const gate = gateOf(gates, 0.8 * rep.r);
      if (gate === null) break;
      const ctx: RouteCtx = {
        ground,
        blocked: (p) => {
          if (dist(p, gate) < 90) return false;
          if (baseBlocked(p) || discBlocked(p, rep.id)) return true;
          // the place's own streets are not to be crossed (a step is 36 units, a band of 40 cannot be jumped)
          if (ownIndex.distance(p, 40) < 20) return true;
          for (const q of paths) if (nearOnLine(p, q).d < 160) return true;
          return false;
        },
        goal: (p) => {
          const near = index.nearest(p, 26);
          if (near === null) return false;
          const host = accepted[near.seg.line] as RawLine;
          // a road of this place is no goal, and a second connector must reach a different road than the first
          return host.rep !== rep.id && !usedHosts.has(near.seg.line);
        },
      };
      const route = routeTo(ctx, gate, rep.u);
      if (route === null) break;
      // the last lattice point is within 26 units of a road: end on the road itself
      const lastPt = route[route.length - 1] as Pt;
      const hit = index.nearest(lastPt, 40);
      let pts = route.slice(0, -1);
      if (hit !== null) pts.push(hit.q);
      pts = simplify(pts, 30);
      // the simplified road must keep to dry open ground
      const okLine = (q: readonly Pt[]): boolean => resample(q, 12).every((p) => !baseBlocked(p) || dist(p, gate) < 90);
      if (!okLine(pts)) { pts = route.slice(0, -1); if (hit !== null) pts.push(hit.q); }
      gates.push(gate);
      paths.push(pts);
      if (hit !== null) usedHosts.add(hit.seg.line);
      connectors++;
      for (const k of imagesOf(rep)) admit({ pts: k === 0 ? pts : mapLine(pts, k), cls: 'paved', kind: 'connector', rep: rep.id, attachStart: true, attachEnd: true }, 'soft');
    }
  }

  // ── 2. farms and forests, which run out to meet what is there
  const rayEnd = (from: Pt, dir: Pt, rep: PatchRep): { p: Pt; hit: boolean } => {
    // walk in steps of 24 units until something is in the way; stops on a road (a T), or at the map's edge
    let last: Pt = from;
    for (let d = 24; d <= 3200; d += 24) {
      const p: Pt = [from[0] + dir[0] * d, from[1] + dir[1] * d];
      if (!ground.inMap(p[0], p[1], 6)) return { p: last, hit: false };
      const near = index.nearest(p, 24);
      if (near !== null && (accepted[near.seg.line] as RawLine).rep !== rep.id) return { p: near.q, hit: true };
      if (bad(p) || ground.massif(p[0], p[1]) > 0.05 || ground.slope(p[0], p[1]) > 0.14 || discBlocked(p, rep.id, 10)) return { p: last, hit: false };
      last = p;
    }
    return { p: last, hit: false };
  };
  for (const rep of reps) {
    if (rep.kind !== 'farm') continue;
    const fr = farmRoads(rep);
    places.push({ rep, blocks: [], farmsteads: fr.farmsteads });
    const lines: RawLine[] = fr.lines.map((l) => {
      if (l.attachStart !== true && l.attachEnd !== true) return l;
      // run the main roads out in both directions
      const a = l.pts[0] as Pt; const b = l.pts[l.pts.length - 1] as Pt;
      const d = unit([b[0] - a[0], b[1] - a[1]]);
      const e0 = rayEnd(a, [-d[0], -d[1]], rep);
      const e1 = rayEnd(b, d, rep);
      return { ...l, pts: [e0.p, a, b, e1.p], attachStart: e0.hit, attachEnd: e1.hit };
    });
    // the first image decides the roads; the others are its copies
    for (const k of imagesOf(rep)) for (const l of lines) admit({ ...l, pts: simplify(k === 0 ? l.pts : mapLine(l.pts, k), 0.5) }, 'soft');
  }
  for (const rep of reps) {
    if (rep.kind !== 'forest') continue;
    places.push({ rep, blocks: [], farmsteads: [] });
    const tracks = forestTracks(rep, ground, index, accepted, bad, rng);
    for (const k of imagesOf(rep)) for (const l of tracks) admit({ ...l, pts: k === 0 ? l.pts : mapLine(l.pts, k) }, 'soft');
  }

  return finish(accepted, inp, places, { connectors, dropped });
}

/** Forest tracks: from the nearest road, a gravel track that wanders into the forest keeping to a gentle grade, with a spur or two. About 40% of the track nodes are dead ends. */
function forestTracks(rep: PatchRep, ground: Ground, index: SegIndex, accepted: readonly RawLine[], bad: (p: Pt) => boolean, rng: Rng): RawLine[] {
  const out: RawLine[] = [];
  const near = index.nearest(rep.c, 2600);
  if (near === null) return out;
  const stepLen = 100;
  const walk = (from: Pt, h0: Pt, steps: number, wander: number): Pt[] => {
    const pts: Pt[] = [from];
    let h = h0;
    let p = from;
    for (let n = 0; n < steps; n++) {
      // candidate headings: straight, and 15 and 30 degrees either side (rational rotations)
      const cands: Pt[] = [h, rotateByHalfTan(h, 0.131), rotateByHalfTan(h, -0.131), rotateByHalfTan(h, 0.268), rotateByHalfTan(h, -0.268)];
      let bestH: Pt | null = null;
      let bestScore = Infinity;
      for (let ci = 0; ci < cands.length; ci++) {
        const c = cands[ci] as Pt;
        const q: Pt = [p[0] + c[0] * stepLen, p[1] + c[1] * stepLen];
        if (!ground.inMap(q[0], q[1], 30) || bad(q) || ground.massif(q[0], q[1]) > 0.05 || ground.slope(q[0], q[1]) > 0.14) continue;
        // the track may come in from outside, but never leaves the forest again
        if (dist(q, rep.c) > rep.r * 1.02 && dist(q, rep.c) >= dist(p, rep.c)) continue;
        const nr = index.nearest(q, 40);
        if (nr !== null && n > 1) continue;
        const grade = Math.abs(ground.hAt(q[0], q[1]) - ground.hAt(p[0], p[1])) / stepLen;
        if (grade > 0.08) continue;
        // keep straight unless the ground says otherwise; a little wander
        const score = grade * 100 + (ci === 0 ? 0 : 0.6) + (ci > 2 ? 0.4 : 0);
        if (score < bestScore) { bestScore = score; bestH = c; }
      }
      if (bestH === null) break;
      // wander: now and then take a small turn when the ground is as easy that way
      if (rng.real(0, 1) < wander) { const turn = rng.int(0, 1) === 0 ? 0.131 : -0.131; const c = rotateByHalfTan(bestH, turn); const q: Pt = [p[0] + c[0] * stepLen, p[1] + c[1] * stepLen]; if (ground.inMap(q[0], q[1], 30) && !bad(q) && ground.massif(q[0], q[1]) <= 0.05 && Math.abs(ground.hAt(q[0], q[1]) - ground.hAt(p[0], p[1])) / stepLen <= 0.05 && dist(q, rep.c) <= rep.r) bestH = c; }
      h = bestH;
      p = [p[0] + h[0] * stepLen, p[1] + h[1] * stepLen];
      pts.push(p);
    }
    return pts;
  };
  const start = near.q;
  const toC = unit([rep.c[0] - start[0], rep.c[1] - start[1]]);
  const main = walk(start, toC, 8 + rng.int(0, 8), 0.3);
  if (main.length >= 4) {
    out.push({ pts: simplify(main, 6), cls: 'gravel', kind: 'forest', rep: rep.id, attachStart: true });
    const spurs = 1 + rng.int(0, 1);
    for (let n = 0; n < spurs; n++) {
      const at = 2 + rng.int(0, Math.max(0, main.length - 4));
      const p = main[Math.min(at, main.length - 2)] as Pt;
      const d = unit([(main[Math.min(at + 1, main.length - 1)] as Pt)[0] - p[0], (main[Math.min(at + 1, main.length - 1)] as Pt)[1] - p[1]]);
      const h = rotateByHalfTan(d, rng.int(0, 1) === 0 ? 0.7 : -0.7);
      const sp = walk(p, h, 3 + rng.int(0, 4), 0.2);
      if (sp.length >= 3) out.push({ pts: simplify(sp, 6), cls: 'gravel', kind: 'forest', rep: rep.id, attachStart: true });
    }
  }
  void accepted;
  return out;
}

/** Joins the accepted lines into a graph: snaps the ends that meet a road, splits at junctions, merges the lines that continue, drops what stands alone, and writes the roads. */
function finish(accepted: RawLine[], inp: NetInputs, places: PlaceGeometry[], counts: { connectors: number; dropped: number }): NetResult {
  const { types, bridges } = inp;
  // each line becomes a mutable point list; ends snap onto other roads within JOIN units
  const lines = accepted.map((l) => ({ ...l, pts: l.pts.map((p) => [p[0], p[1]] as Pt) }));
  const inserts: { line: number; seg: number; t: number; p: Pt }[] = [];
  const idx = new SegIndex(100);
  lines.forEach((l, i) => idx.addLine(l.pts, i));
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] as RawLine;
    for (const end of [0, 1]) {
      const e = end === 0 ? (l.pts[0] as Pt) : (l.pts[l.pts.length - 1] as Pt);
      const attach = end === 0 ? l.attachStart === true : l.attachEnd === true;
      const near = idx.nearest(e, attach ? 40 : JOIN, i);
      if (near === null) continue;
      // an end that is already on an end or a vertex of the host takes its place; otherwise a vertex is inserted in the host
      const host = (lines[near.seg.line] as RawLine).pts;
      const a = host[near.seg.idx] as Pt;
      const b = host[near.seg.idx + 1] as Pt;
      let target: Pt;
      if (dist(near.q, a) < 6) target = a; else if (dist(near.q, b) < 6) target = b; else target = near.q;
      // the move must not run the road through a supply site or across another road (an end that is only near a road stays where it is)
      const prev = (end === 0 ? l.pts[1] : l.pts[l.pts.length - 2]) as Pt;
      if (inp.avoid.some((s0) => nearOnSegment(s0, prev, target).d < SITE_ROAD_MIN + 2) || inp.armed?.some((a) => nearOnSegment(a.pos, prev, target).d < roadReserve(a)) || idx.crossing(prev, target, i).some((x) => x.line !== near.seg.line)) continue;
      if (target === near.q) inserts.push({ line: near.seg.line, seg: near.seg.idx, t: near.t, p: near.q });
      if (end === 0) l.pts[0] = [target[0], target[1]]; else l.pts[l.pts.length - 1] = [target[0], target[1]];
    }
  }
  // apply the inserts to their hosts (from the end of each host backwards)
  const byLine = new Map<number, typeof inserts>();
  for (const ins of inserts) { const a = byLine.get(ins.line); if (a === undefined) byLine.set(ins.line, [ins]); else a.push(ins); }
  for (const [li, list] of byLine) {
    const l = lines[li] as RawLine;
    list.sort((p, q) => q.seg - p.seg || q.t - p.t);
    for (const ins of list) {
      const prev = l.pts[ins.seg] as Pt;
      const next = l.pts[ins.seg + 1] as Pt;
      if (dist(ins.p, prev) < 0.5 || dist(ins.p, next) < 0.5) continue;
      l.pts.splice(ins.seg + 1, 0, [ins.p[0], ins.p[1]]);
    }
  }
  // junction nodes: every end of every line; the host lines split there
  const nodeKeys = new Map<string, Pt>();
  for (const l of lines) for (const p of [l.pts[0] as Pt, l.pts[l.pts.length - 1] as Pt]) nodeKeys.set(keyOf(p), p);
  const pieces: RawLine[] = [];
  for (const l of lines) {
    let cur: Pt[] = [l.pts[0] as Pt];
    for (let i = 1; i < l.pts.length; i++) {
      const p = l.pts[i] as Pt;
      cur.push(p);
      if (i < l.pts.length - 1 && nodeKeys.has(keyOf(p))) { if (cur.length >= 2) pieces.push({ ...l, pts: cur }); cur = [p]; }
    }
    if (cur.length >= 2) pieces.push({ ...l, pts: cur });
  }
  // merge pieces that meet end to end where nothing else meets (a node of degree 2), when they are of one class
  const endsAt = new Map<string, { piece: number; end: 0 | 1 }[]>();
  pieces.forEach((pc, i) => {
    for (const e of [0, 1] as const) {
      const p = e === 0 ? (pc.pts[0] as Pt) : (pc.pts[pc.pts.length - 1] as Pt);
      const k = keyOf(p);
      const a = endsAt.get(k);
      if (a === undefined) endsAt.set(k, [{ piece: i, end: e }]); else a.push({ piece: i, end: e });
    }
  });
  const alive = new Array<boolean>(pieces.length).fill(true);
  for (const [, list] of endsAt) {
    if (list.length !== 2) continue;
    const [A, B] = list as [{ piece: number; end: 0 | 1 }, { piece: number; end: 0 | 1 }];
    if (A.piece === B.piece) continue;
    const pa = pieces[A.piece] as RawLine;
    const pb = pieces[B.piece] as RawLine;
    if (!alive[A.piece] || !alive[B.piece] || pa.cls !== pb.cls) continue;
    // roads join only where they continue: a street that turns a corner (more than 30 degrees) is a new road, so that every road is a straight run (or a gentle curve) between junctions
    const tipA = A.end === 0 ? (pa.pts[1] as Pt) : (pa.pts[pa.pts.length - 2] as Pt);
    const tipB = B.end === 0 ? (pb.pts[1] as Pt) : (pb.pts[pb.pts.length - 2] as Pt);
    const node = (A.end === 0 ? pa.pts[0] : pa.pts[pa.pts.length - 1]) as Pt;
    const ax = node[0] - tipA[0]; const ay = node[1] - tipA[1];
    const bx = tipB[0] - node[0]; const by = tipB[1] - node[1];
    const la = Math.sqrt(ax * ax + ay * ay); const lb = Math.sqrt(bx * bx + by * by);
    if (la > 0 && lb > 0 && (ax * bx + ay * by) / (la * lb) < 0.866) continue;
    // join pb onto pa
    let ap = pa.pts;
    let bp = pb.pts;
    if (A.end === 0) ap = [...ap].reverse();
    if (B.end === 1) bp = [...bp].reverse();
    const merged = [...ap, ...bp.slice(1)];
    const kind: LineKind = pa.kind === 'lane' || pb.kind === 'lane' ? 'lane' : pa.kind;
    const startKey = keyOf(ap[0] as Pt);
    const endKey = keyOf(bp[bp.length - 1] as Pt);
    pieces[A.piece] = { ...pa, kind, pts: merged };
    alive[B.piece] = false;
    // the merged piece's far ends now belong to it
    for (const e of endsAt.get(startKey) ?? []) if (e.piece === A.piece) e.end = 0;
    for (const e of endsAt.get(endKey) ?? []) if (e.piece === B.piece) { e.piece = A.piece; e.end = 1; }
  }
  const merged = pieces.filter((_, i) => alive[i]);

  // components: pieces sharing a node, joined across a bridge; a component under ORPHAN_MIN that touches no bridge is dropped
  const parent = merged.map((_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x] as number] as number; x = parent[x] as number; } return x; };
  const at = new Map<string, number>();
  merged.forEach((pc, i) => {
    for (const p of [pc.pts[0] as Pt, pc.pts[pc.pts.length - 1] as Pt]) {
      const k = keyOf(p);
      const o = at.get(k);
      if (o === undefined) at.set(k, i); else parent[find(i)] = find(o);
    }
  });
  const bridgeEnds = bridges.flatMap((b) => [b.from as Pt, b.to as Pt]);
  const touchesBridge = (pc: RawLine): boolean => [pc.pts[0] as Pt, pc.pts[pc.pts.length - 1] as Pt].some((p) => bridgeEnds.some((b) => dist(p, b) < 3));
  // a bridge joins the roads at its two ends
  for (const b of bridges) {
    const ia = merged.findIndex((pc) => dist(pc.pts[0] as Pt, b.from as Pt) < 3 || dist(pc.pts[pc.pts.length - 1] as Pt, b.from as Pt) < 3);
    const ib = merged.findIndex((pc) => dist(pc.pts[0] as Pt, b.to as Pt) < 3 || dist(pc.pts[pc.pts.length - 1] as Pt, b.to as Pt) < 3);
    if (ia >= 0 && ib >= 0) parent[find(ia)] = find(ib);
  }
  const len = new Map<number, number>();
  const anchored = new Set<number>();
  merged.forEach((pc, i) => { const r = find(i); len.set(r, (len.get(r) ?? 0) + lengthOfLine(pc.pts)); if (touchesBridge(pc)) anchored.add(r); });
  let dropped = counts.dropped;
  const keep = merged.filter((pc, i) => { const r = find(i); const ok = (len.get(r) as number) >= ORPHAN_MIN || anchored.has(r); if (!ok) dropped++; return ok; });

  // roads out: sampled every ROAD_STEP, rounded to a tenth
  const roads: MapSrcRoadV0[] = [];
  const finalLines: NetResult['lines'] = [];
  const index = new SegIndex(100);
  let total = 0;
  keep.forEach((pc, i) => {
    const pts = resample(pc.pts, ROAD_STEP).map((p) => [round1(p[0]), round1(p[1])] as Pt);
    roads.push({ uid: `r${String(i + 1).padStart(3, '0')}`, type: pc.cls === 'paved' ? types.paved : types.gravel, points: pts, tight: false });
    finalLines.push({ pts, cls: pc.cls, kind: pc.kind });
    index.addLine(pts, i);
    total += lengthOfLine(pts);
  });
  const deg = new Map<string, number>();
  for (const pc of keep) for (const p of [pc.pts[0] as Pt, pc.pts[pc.pts.length - 1] as Pt]) deg.set(keyOf(p), (deg.get(keyOf(p)) ?? 0) + 1);
  let junctions = 0;
  let deadEnds = 0;
  for (const [, v] of deg) { if (v >= 3) junctions++; else if (v === 1) deadEnds++; }
  return { roads, lines: finalLines, index, places, stats: { lengthUnits: total, junctions, deadEnds, connectors: counts.connectors, dropped } };
}
