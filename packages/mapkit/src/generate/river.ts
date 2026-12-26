// Generator 1.2.0 rivers and bridges (docs/plans/maps-2050.md 4.7). The river is a closed wavy ring about the centre that obeys the symmetry group (a period of its rotation fold, a mirror
// about its mirror line), as before, but it is NOT dry where a lane meets it: the lane crosses it on a BRIDGE. The plan is analytic (a distance function), so it can be checked against the
// lane graph before anything is carved:
//   - the ring keeps clear of the bases, of the hub (the contested supply ring) and of the map edge;
//   - every place a lane (centre route, inner or outer arc) meets the ring is a clean crossing (the lane enters the band and leaves it again, and not along the river);
//   - a crossing is where one bridge goes, of whole segments (BRIDGE_ABUTMENT at both ends, k BRIDGE_SEGMENT between), along the river's normal.
// `placeBridges` measures the carved water at each crossing to size the span, so the abutments stand on dry ground.

import type { MapSrcBridgeV0, PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { Rng } from '@threat-command/sim';
import { CELL } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import { along, lengthOf } from './geom';
import type { LaneGraph, Route } from './lanes';
import { distToLines } from './layouts';
import type { Line } from './layouts';
import type { SymGroup } from './symmetry';
import type { Starts } from './starts';

/** The bridge template of the 2050 world pack (content/packs/u2050-world/roads.json): deck 60 wide (minY -30, maxY 30, scale 1). */
export const BRIDGE_TEMPLATE = 'u2050.bridge.Span';
export const BRIDGE_DECK_WIDTH = 60;
/** The kit: an abutment at each end and `k >= 1` tiling segments between (docs/plans/map-props-art.md 3). */
export const BRIDGE_ABUTMENT = 25;
export const BRIDGE_SEGMENT = 50;
/** Dry ground a span keeps beyond the water at each end. */
const BRIDGE_LAND = 30;

export interface RiverCrossing { at: PtV0; /** Unit normal of the river at `at` (outward from the centre). */ n: PtV0; route: number }

export interface RiverPlan {
  width: number;
  r0: number;
  /** Distance from (x, y) to the river's centre line, world units. */
  dist(x: number, y: number): number;
  /** The centre line, counter-clockwise, as sampled points. */
  centerline: PtV0[];
  crossings: RiverCrossing[];
  /** 1.3.0: false for a river that runs from one edge of the map to another (the ring is closed). */
  closed?: boolean;
  /** 1.11.0: a river of several courses (the images of one bank-to-bank course under the symmetry group): each course in flow direction. `centerline` is the first. */
  centerlines?: PtV0[][];
}

const hyp = (dx: number, dy: number): number => Math.sqrt(dx * dx + dy * dy);

/** Candidates tried before a map goes without a river. */
const TRIES = 60;
const ROUTE_STEP = 12;

/** Why the candidates of the last `planRiver` were refused, by reason (for tests and tuning). */
export const planDiag: Record<string, number> = {};
const why = (k: string): void => { planDiag[k] = (planDiag[k] ?? 0) + 1; };

export interface PlanInputs { g: SymGroup; f: Frame; s: ResolvedSettings; st: Starts; lg: LaneGraph; rng: Rng }

/** Plans the ring river, or null when no ring fits between the bases and the hub. */
export function planRiver(inp: PlanInputs): RiverPlan | null {
  const { g, f, s, st, lg, rng } = inp;
  const amountK = s.waterAmount / 100;
  const fold = g.name === 'none' ? 2 : g.fold;
  const centre = lg.centre;
  const rFree = lg.riverLimit ?? Math.min(...lg.exits.map((e) => hyp(e.center[0] - centre[0], e.center[1] - centre[1])));
  const hubR = s.plateaus === 3 ? 200 : 0;
  const contestR = Math.max(hubR, 120 + 6 * st.starts.length);
  const width = Math.min(130, Math.max(50, f.w * (0.022 + 0.022 * amountK) * rng.real(0.85, 1.2)));
  const bandHalf = width * 0.5 + 40;
  for (const k of Object.keys(planDiag)) if (!k.startsWith('bank')) delete planDiag[k];
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const alpha = g.mirrorAxis ?? rng.real(0, dmath.TWO_PI);
    const wave = rng.real(0.04, 0.22);
    const wave2 = rng.real(0, 0.08);
    const phase = rng.real(0, dmath.TWO_PI);
    // the ring lies between the hub and the exits of the bases: its outer bank (and the band a lane crosses it in) stays clear of every exit point
    const lo = (contestR + 30 + width * 0.5 + 15) / (1 - wave - wave2);
    const hi = (rFree - bandHalf - 40) / (1 + wave + wave2);
    if (lo > hi) { why('room'); continue; }
    const r0 = rng.real(lo, hi);
    const ph2 = g.mirrorAxis === null ? phase : 0;
    const radius = (th: number): number => r0 * (1 + wave * dmath.cos(fold * (th - alpha)) + wave2 * dmath.cos(2 * fold * (th - alpha) + ph2));
    const dradius = (th: number): number => r0 * (-wave * fold * dmath.sin(fold * (th - alpha)) - wave2 * 2 * fold * dmath.sin(2 * fold * (th - alpha) + ph2));
    const dist = (x: number, y: number): number => {
      const u = x - g.cx;
      const v = y - g.cy;
      const rho = hyp(u, v);
      const th = dmath.atan2(v, u);
      const r = radius(th);
      // near the hub (rho -> 0) the slope term would blow up: the ring is then simply `r - rho` away
      const q = dradius(th) / Math.max(rho, 0.5 * r);
      return Math.abs(rho - r) / Math.sqrt(1 + q * q);
    };
    // the ring's extent and its distance from the bases
    const rMin = r0 * (1 - wave - wave2);
    const rMax = r0 * (1 + wave + wave2);
    if (rMin - width * 0.5 - 15 < contestR + 30 || rMax + width * 0.5 + 15 > (f.w / 2) * 0.8) { why('extent'); continue; }
    const centerline: PtV0[] = [];
    const N = 120;
    let ok = true;
    for (let i = 0; i < N && ok; i++) {
      const th = (dmath.TWO_PI * i) / N;
      const r = radius(th);
      const p: PtV0 = [Math.round((g.cx + r * dmath.cos(th)) * 10) / 10, Math.round((g.cy + r * dmath.sin(th)) * 10) / 10];
      centerline.push(p);
      for (const sp of st.starts) if (hyp(p[0] - sp[0], p[1] - sp[1]) < st.padRadius + width * 0.5 + 80) { ok = false; break; }
    }
    if (!ok) { why('bases'); continue; }
    // every meeting of a lane with the band is one clean crossing
    const crossings: RiverCrossing[] = [];
    let clean = true;
    lg.routes.forEach((r, ri) => {
      if (!clean) return;
      const len = lengthOf(r.pts);
      const n = Math.max(2, Math.ceil(len / ROUTE_STEP));
      let runStart = -1;
      let best = Infinity;
      let bestAt: PtV0 = [0, 0];
      let bestT: PtV0 = [1, 0];
      const closeRun = (end: number): void => {
        if (runStart === 0 || end > n) { why(`route-end-${r.kind}-${runStart === 0 ? 'start' : 'end'}`); clean = false; return; }
        if ((end - runStart) * (len / n) > 4 * bandHalf) { why('run-long'); clean = false; return; }
        // the lane must cross the river, not run along it
        const e = 2;
        const gx = (dist(bestAt[0] + e, bestAt[1]) - dist(bestAt[0] - e, bestAt[1])) / (2 * e);
        const gy = (dist(bestAt[0], bestAt[1] + e) - dist(bestAt[0], bestAt[1] - e)) / (2 * e);
        const gl = hyp(gx, gy);
        if (gl < 0.5 || Math.abs((gx * bestT[0] + gy * bestT[1]) / gl) < 0.45) { why('oblique'); clean = false; return; }
        // river normal, outward from the centre
        const ux = bestAt[0] - g.cx;
        const uy = bestAt[1] - g.cy;
        const sgn = gx * ux + gy * uy >= 0 ? 1 : -1;
        crossings.push({ at: [Math.round(bestAt[0] * 10) / 10, Math.round(bestAt[1] * 10) / 10], n: [(sgn * gx) / gl, (sgn * gy) / gl], route: ri });
      };
      for (let i = 0; i <= n && clean; i++) {
        const { p, t } = along(r.pts, (len * i) / n);
        const d = dist(p[0], p[1]);
        if (d < bandHalf) {
          if (runStart < 0) { runStart = i; best = Infinity; }
          if (d < best) { best = d; bestAt = p; bestT = t; }
        } else if (runStart >= 0) { closeRun(i); runStart = -1; }
      }
      if (runStart >= 0 && clean) closeRun(n + 1);
    });
    if (!clean) { why('crossing'); continue; }
    // a crossing of the river by two lanes within a deck width of one another is one bridge
    const kept: RiverCrossing[] = [];
    for (const c of crossings) if (!kept.some((k) => hyp(k.at[0] - c.at[0], k.at[1] - c.at[1]) < BRIDGE_DECK_WIDTH + 20)) kept.push(c);
    return { width, r0, dist, centerline, crossings: kept };
  }
  return null;
}

/** The span lengths a bridge can have: abutments plus `k` whole segments. */
export const bridgeLength = (k: number): number => 2 * BRIDGE_ABUTMENT + k * BRIDGE_SEGMENT;

/**
 * One bridge per crossing, along the river's normal: measures the water on that line in the carved field (`wet`, 1 under water) and picks the least `k` whose span clears the water by
 * `BRIDGE_LAND` at both ends. Returns the bridges and the crossings it could not span (no dry ground within reach).
 */
export function placeBridges(plan: RiverPlan, f: Frame, wet: Uint8Array, uidStart = 1): { bridges: MapSrcBridgeV0[]; failed: PtV0[] } {
  const isWet = (x: number, y: number): boolean => {
    const i = Math.round(x / CELL) + f.border;
    const j = Math.round(y / CELL) + f.border;
    return i >= 0 && j >= 0 && i < f.sx && j < f.sy && wet[j * f.sx + i] === 1;
  };
  const bridges: MapSrcBridgeV0[] = [];
  const failed: PtV0[] = [];
  let uid = uidStart;
  const reach = plan.width * 2 + 120;
  for (const c of plan.crossings) {
    // march from the crossing out each way until two metres of dry samples in a row
    const edge = (dir: number): number => {
      let dry = 0;
      let last = 0;
      for (let d = 0; d <= reach; d += 4) {
        if (isWet(c.at[0] + c.n[0] * d * dir, c.at[1] + c.n[1] * d * dir)) { dry = 0; last = d; } else if (++dry >= 3) return last;
      }
      return -1;
    };
    const a = edge(1);
    const b = edge(-1);
    if (a < 0 || b < 0) { failed.push(c.at); continue; }
    // wet from -b to +a along n; the span is centred on that stretch
    const mid = (a - b) / 2;
    const need = a + b + 2 * BRIDGE_LAND;
    const k = Math.max(1, Math.ceil((need - 2 * BRIDGE_ABUTMENT) / BRIDGE_SEGMENT));
    const half = bridgeLength(k) / 2;
    const cx = c.at[0] + c.n[0] * mid;
    const cy = c.at[1] + c.n[1] * mid;
    const r1 = (v: number): number => Math.round(v * 10) / 10;
    // from the outer bank (larger distance from the centre) to the inner
    bridges.push({ uid: `b${String(uid++).padStart(2, '0')}`, template: BRIDGE_TEMPLATE, from: [r1(cx + c.n[0] * half), r1(cy + c.n[1] * half)], to: [r1(cx - c.n[0] * half), r1(cy - c.n[1] * half)], name: null });
  }
  return { bridges, failed };
}


/**
 * Where the routes meet a river band (a distance under `bandHalf` from its centre line): one clean crossing per meeting, or null when a meeting is not clean (a route that starts or ends in
 * the band, runs along it for long, or meets it at under 45 degrees). The same test `planRiver` applies to the ring.
 */
export function crossingsOf(routes: readonly Route[], dist: (x: number, y: number) => number, bandHalf: number, centre: PtV0): RiverCrossing[] | null {
  const crossings: RiverCrossing[] = [];
  let clean = true;
  routes.forEach((r, ri) => {
    if (!clean) return;
    const len = lengthOf(r.pts);
    const n = Math.max(2, Math.ceil(len / ROUTE_STEP));
    let runStart = -1;
    let best = Infinity;
    let bestAt: PtV0 = [0, 0];
    let bestT: PtV0 = [1, 0];
    const closeRun = (end: number): void => {
      if (runStart === 0 || end > n) { why(`route-end-${r.kind}-${runStart === 0 ? 'start' : 'end'}`); clean = false; return; }
      if ((end - runStart) * (len / n) > 4 * bandHalf) { why('run-long'); clean = false; return; }
      const e = 2;
      const gx = (dist(bestAt[0] + e, bestAt[1]) - dist(bestAt[0] - e, bestAt[1])) / (2 * e);
      const gy = (dist(bestAt[0], bestAt[1] + e) - dist(bestAt[0], bestAt[1] - e)) / (2 * e);
      const gl = hyp(gx, gy);
      if (gl < 0.5 || Math.abs((gx * bestT[0] + gy * bestT[1]) / gl) < 0.45) { why('oblique'); clean = false; return; }
      const ux = bestAt[0] - centre[0];
      const uy = bestAt[1] - centre[1];
      const sgn = gx * ux + gy * uy >= 0 ? 1 : -1;
      crossings.push({ at: [Math.round(bestAt[0] * 10) / 10, Math.round(bestAt[1] * 10) / 10], n: [(sgn * gx) / gl, (sgn * gy) / gl], route: ri });
    };
    for (let i = 0; i <= n && clean; i++) {
      const { p, t } = along(r.pts, (len * i) / n);
      const d = dist(p[0], p[1]);
      if (d < bandHalf) {
        if (runStart < 0) { runStart = i; best = Infinity; }
        if (d < best) { best = d; bestAt = p; bestT = t; }
      } else if (runStart >= 0) { closeRun(i); runStart = -1; }
    }
    if (runStart >= 0 && clean) closeRun(n + 1);
  });
  if (!clean) return null;
  const kept: RiverCrossing[] = [];
  for (const c of crossings) if (!kept.some((k) => hyp(k.at[0] - c.at[0], k.at[1] - c.at[1]) < BRIDGE_DECK_WIDTH + 20)) kept.push(c);
  return kept;
}

/** 1.3.0: the river along the layout's lines (the divide of fronts and valley, the walls of corridors when the water says river, the wandering river of a scattered map), or null. */
export function planLineRiver(inp: Pick<PlanInputs, 'lg'>): RiverPlan | null {
  const lines: readonly Line[] | undefined = inp.lg.lines;
  if (lines === undefined || lines.length === 0 || inp.lg.lineKind !== 'river') return null;
  const width = (lines[0] as Line).half * 2;
  const crossings = crossingsOf(inp.lg.routes, (x, y) => distToLines(lines, x, y), width * 0.5 + 40, inp.lg.centre);
  if (crossings === null) return null;
  const main = lines.reduce((a, b) => (lengthOf(b.pts) > lengthOf(a.pts) ? b : a));
  return { width, r0: 0, dist: (x, y) => distToLines(lines, x, y), centerline: main.pts, crossings, closed: false };
}

/** Spacing of the points of a bank-to-bank course, world units. */
const COURSE_STEP = 20;
/** Candidates tried before a map goes without a bank-to-bank river (a candidate is cheap: most fail on the bases). */
const BANK_TRIES = 150;

/** The part of the curve `pts` (sampled in order, running past the map) that lies in the playable square, as one polyline cut on the map edge at both ends; null when none of it does. */
function clipToMap(pts: readonly PtV0[], w: number, h: number): PtV0[] | null {
  const inside = (p: PtV0): boolean => p[0] >= 0 && p[0] <= w && p[1] >= 0 && p[1] <= h;
  // the longest run of samples inside the square
  let bestA = -1;
  let bestB = -1;
  for (let i = 0; i < pts.length; ) {
    if (!inside(pts[i] as PtV0)) { i++; continue; }
    let j = i;
    while (j + 1 < pts.length && inside(pts[j + 1] as PtV0)) j++;
    if (bestA < 0 || j - i > bestB - bestA) { bestA = i; bestB = j; }
    i = j + 1;
  }
  if (bestA < 0) return null;
  // where the segment from the inside point `a` to the outside point `b` meets the square's edge
  const cut = (a: PtV0, b: PtV0): PtV0 => {
    let u = 1;
    for (const [hi, k] of [[w, 0], [h, 1]] as const) {
      const d = b[k] - a[k];
      if (d > 0 && b[k] > hi) u = Math.min(u, (hi - a[k]) / d);
      if (d < 0 && b[k] < 0) u = Math.min(u, (0 - a[k]) / d);
    }
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  };
  const out = pts.slice(bestA, bestB + 1);
  if (bestA > 0) out.unshift(cut(pts[bestA] as PtV0, pts[bestA - 1] as PtV0));
  if (bestB + 1 < pts.length) out.push(cut(pts[bestB] as PtV0, pts[bestB + 1] as PtV0));
  return out;
}

/** Cell of the land-connectivity grid of `landJoined`, world units. */
const JOIN_CELL = 40;

/**
 * True when the dry land the river leaves is one piece once the bridges are counted: the land is cut into regions (4-connected cells off the water), and each crossing joins the regions on its two
 * banks. A region no bridge reaches (a strip between a course and the map edge) would hold supply sites no start can walk to, so such a candidate is refused. Regions of under 4 cells are ignored.
 */
export function landJoined(f: Frame, dist: (x: number, y: number) => number, width: number, crossings: readonly RiverCrossing[]): boolean {
  const nx = Math.ceil(f.w / JOIN_CELL);
  const ny = Math.ceil(f.h / JOIN_CELL);
  const label = new Int32Array(nx * ny).fill(-1);
  const dry = (i: number, j: number): boolean => dist((i + 0.5) * JOIN_CELL, (j + 0.5) * JOIN_CELL) > width * 0.5 + 20;
  const size: number[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (label[j * nx + i] !== -1 || !dry(i, j)) continue;
    const id = size.length;
    let count = 0;
    const stack = [j * nx + i];
    label[j * nx + i] = id;
    while (stack.length > 0) {
      const k = stack.pop() as number;
      count++;
      const ci = k % nx;
      const cj = (k - ci) / nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const a = ci + di;
        const b = cj + dj;
        if (a < 0 || b < 0 || a >= nx || b >= ny || label[b * nx + a] !== -1 || !dry(a, b)) continue;
        label[b * nx + a] = id;
        stack.push(b * nx + a);
      }
    }
    size.push(count);
  }
  const parent = size.map((_, k) => k);
  const root = (k: number): number => { let r = k; while (parent[r] !== r) r = parent[r] as number; return r; };
  const regionAt = (x: number, y: number): number => {
    const i = Math.min(nx - 1, Math.max(0, Math.floor(x / JOIN_CELL)));
    const j = Math.min(ny - 1, Math.max(0, Math.floor(y / JOIN_CELL)));
    return label[j * nx + i] as number;
  };
  for (const c of crossings) {
    let a = -1;
    let b = -1;
    for (let d = width * 0.5 + 40; d <= width * 0.5 + 160 && (a < 0 || b < 0); d += 40) {
      if (a < 0) a = regionAt(c.at[0] + c.n[0] * d, c.at[1] + c.n[1] * d);
      if (b < 0) b = regionAt(c.at[0] - c.n[0] * d, c.at[1] - c.n[1] * d);
    }
    if (a >= 0 && b >= 0) parent[root(a)] = root(b);
  }
  const big = size.map((n, k) => (n >= 4 ? root(k) : -1)).filter((r) => r >= 0);
  return big.every((r) => r === big[0]);
}

/**
 * 1.11.0 (docs/plans/maps-2050.md 4.7, plan row M2): a river from one bank of the map to the other, for the star and ring layouts, which had the closed ring alone. A ring is closed about
 * the hub and needs the room between the bases and the hub (a Small 2-player map has none); a wavy chord of the map does not. The chord (a straight line at an angle and an offset from
 * the centre, bent by two waves) is made invariant by taking its whole orbit under the symmetry group, so the river is the same for every start:
 *   - a mirror group takes chords along or across its mirror line (a chord across it, with an even wave, is its own image), `mxy` along either axis, a rotation of order 2 or no symmetry any angle;
 *   - a rotation of order 3 or more (and the dihedral group) has none: the images of a chord cross one another, so those maps keep the ring.
 * A candidate stands when its courses keep clear of the bases, the exits and the hub, keep apart from one another, and every lane that meets them does so cleanly (`crossingsOf`), at least twice.
 */
export function planBankRiver(inp: PlanInputs): RiverPlan | null {
  const { g, f, s, st, lg, rng } = inp;
  if (g.fold >= 3) { why('bank-group'); return null; }
  const amountK = s.waterAmount / 100;
  const hubR = s.plateaus === 3 ? 200 : 0;
  const contestR = Math.max(hubR, 120 + 6 * st.starts.length);
  const width = Math.min(130, Math.max(50, f.w * (0.022 + 0.022 * amountK) * rng.real(0.85, 1.2)));
  const bandHalf = width * 0.5 + 40;
  const reach = hyp(f.w, f.h) / 2 + 60;
  const centre: PtV0 = [g.cx, g.cy];
  const r1 = (v: number): number => Math.round(v * 10) / 10;
  const mirrored = g.mirrorAxis !== null;
  const exitPts: PtV0[] = lg.exits.flatMap((e) => [e.center, e.next, e.prev]);
  // the chord keeps off the hub and stays on the map: between the hub and the bases, or out beyond them
  const offLo = contestR + width * 0.5 + 60;
  const offHi = 0.4 * Math.min(f.w, f.h);
  for (const k of Object.keys(planDiag)) if (k.startsWith('bank')) delete planDiag[k];
  for (let attempt = 0; attempt < BANK_TRIES; attempt++) {
    // the chord's direction, side and offset, and its two waves
    let theta: number;
    if (g.name === 'mxy') theta = rng.int(0, 1) * dmath.HALF_PI;
    else if (mirrored) theta = (g.mirrorAxis as number) + rng.int(0, 1) * dmath.HALF_PI;
    else theta = rng.real(0, dmath.PI);
    const dx = dmath.cos(theta);
    const dy = dmath.sin(theta);
    const side = rng.int(0, 1) === 0 ? 1 : -1;
    const offset = side * rng.real(offLo, offHi);
    const a1 = rng.real(0.008, 0.045) * f.w;
    const a2 = rng.real(0, 0.02) * f.w;
    const k1 = dmath.TWO_PI / (rng.real(0.5, 0.95) * f.w);
    const k2 = dmath.TWO_PI / (rng.real(0.25, 0.45) * f.w);
    // an even wave when there is a mirror (so a chord across the mirror line is its own image), any phase otherwise
    const p1 = mirrored ? 0 : rng.real(0, dmath.TWO_PI);
    const p2 = mirrored ? 0 : rng.real(0, dmath.TWO_PI);
    const raw: PtV0[] = [];
    for (let t = -reach; t <= reach; t += COURSE_STEP) {
      const bend = offset + a1 * dmath.cos(k1 * t + p1) + a2 * dmath.cos(k2 * t + p2);
      raw.push([g.cx + t * dx - bend * dy, g.cy + t * dy + bend * dx]);
    }
    const first = clipToMap(raw, f.w, f.h);
    if (first === null || lengthOf(first) < 0.6 * Math.min(f.w, f.h)) { why('bank-short'); continue; }
    // the images of the course; the ones that coincide (a chord across a mirror line) are one course
    const courses: PtV0[][] = [];
    for (let k = 0; k < g.order; k++) {
      const img = first.map((p) => { const q = g.apply(k, p); return [r1(q[0]), r1(q[1])] as PtV0; });
      const len = lengthOf(img);
      const probe = [0.25, 0.5, 0.75].map((u) => along(img, len * u).p);
      if (courses.some((c) => probe.every((p) => distToLines([{ pts: c, half: 0 }], p[0], p[1]) < 3))) continue;
      courses.push(img);
    }
    const lines: Line[] = courses.map((pts) => ({ pts, half: width * 0.5 }));
    let fault = '';
    for (let ci = 0; ci < courses.length && fault === ''; ci++) {
      const pts = courses[ci] as PtV0[];
      const others = lines.filter((_, j) => j !== ci);
      const len = lengthOf(pts);
      for (let d = 0; d <= len && fault === ''; d += COURSE_STEP) {
        const p = along(pts, d).p;
        if (hyp(p[0] - centre[0], p[1] - centre[1]) < contestR + width * 0.5 + 30) fault = 'bank-hub';
        else if (st.starts.some((sp) => hyp(p[0] - sp[0], p[1] - sp[1]) < st.padRadius + width * 0.5 + 80)) fault = 'bank-bases';
        else if (exitPts.some((e) => hyp(p[0] - e[0], p[1] - e[1]) < bandHalf + 40)) fault = 'bank-exit';
        else if (others.length > 0 && distToLines(others, p[0], p[1]) < 2 * bandHalf + 60) fault = 'bank-apart';
      }
    }
    if (fault !== '') { why(fault); continue; }
    const dist = (x: number, y: number): number => distToLines(lines, x, y);
    const crossings = crossingsOf(lg.routes, dist, bandHalf, centre);
    if (crossings === null) { why('bank-crossing'); continue; }
    if (crossings.length < 2) { why('bank-few-crossings'); continue; }
    if (!landJoined(f, dist, width, crossings)) { why('bank-island'); continue; }
    return { width, r0: 0, dist, centerline: courses[0] as PtV0[], centerlines: courses, crossings, closed: false };
  }
  return null;
}
