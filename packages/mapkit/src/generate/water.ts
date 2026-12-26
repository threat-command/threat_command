// Stage 5, water (docs/plans/maps-2050.md 4.3, MAP-Q9: water is TERRAIN ONLY, no naval play). The field is carved first and the polygons are traced from it, so what the sim sees
// (a point is under water where it is inside a polygon and the terrain is below the polygon's height) is exactly what was carved.
//   lakes   bowls away from lanes, pads and massifs, their centres an orbit of the symmetry group
//   river   a closed wavy ring about the centre that obeys the group (period = its rotation fold, mirror about its mirror line); it is dry where it meets a lane corridor, so every
//           lane crosses it at a FORD, and near the base pads
//   coast   the outside of such a ring (the corners of the square and the edge strips); land bridges where lanes and pads reach it
// The water height is a constant below the plain, and nothing the designer made (lane floor, pad, ford) is ever below it.

import type { MapSrcBridgeV0, MapSrcWaterV0, PtV0 } from '@threat-command/packs';
import { polygonSelfIntersects } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { Rng } from '@threat-command/sim';
import { CELL } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import { LANE_HALF } from './lanes';
import { fractalNoise, smoothstep } from './rng';
import { orbitOf, symmetrize, snapFor } from './symmetry';
import type { SymGroup } from './symmetry';
import type { Terrain } from './height';
import type { Starts } from './starts';
import type { LaneGraph } from './lanes';
import { planRiver, planBankRiver, planLineRiver, placeBridges } from './river';
import { distToLines } from './layouts';
import type { RiverPlan } from './river';
import { applyArmedTerrainPads } from './terrainPads';
import type { ArmedPadPlan, ArmedPadResult } from './terrainPads';

export interface WaterResult {
  water: MapSrcWaterV0[];
  /** 1 where the sample is under water. */
  wet: Uint8Array;
  /** The water height, world units. */
  level: number;
  /** Lake and river centres, for the report. */
  features: string[];
  /** 1.2.0: the bridges that carry the lanes over the river, and the river's plan (null without one). */
  bridges?: MapSrcBridgeV0[];
  river?: RiverPlan | null;
  /** 1.2.0: a crossing no bridge could span (the generator's retry loop treats it as a failed attempt). */
  unspanned?: number;
  armedPads?: ArmedPadResult;
}

const HEIGHT_QUANTUM = 0.625;
const hyp = (dx: number, dy: number): number => Math.sqrt(dx * dx + dy * dy);
export const waterLevelFor = (base: number): number => Math.round((base - 2.5) / HEIGHT_QUANTUM) * HEIGHT_QUANTUM;

/** Distance from a polyline of closed contour points (Douglas-Peucker, open polyline). */
function dp(pts: readonly PtV0[], eps: number): PtV0[] {
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop() as [number, number];
    let worst = 0;
    let wi = -1;
    const pa = pts[a] as PtV0;
    const pb = pts[b] as PtV0;
    const vx = pb[0] - pa[0];
    const vy = pb[1] - pa[1];
    const l = Math.sqrt(vx * vx + vy * vy);
    for (let i = a + 1; i < b; i++) {
      const p = pts[i] as PtV0;
      const d = l === 0 ? Math.sqrt((p[0] - pa[0]) * (p[0] - pa[0]) + (p[1] - pa[1]) * (p[1] - pa[1])) : Math.abs(vx * (pa[1] - p[1]) - (pa[0] - p[0]) * vy) / l;
      if (d > worst) { worst = d; wi = i; }
    }
    if (worst > eps && wi > 0) { keep[wi] = 1; stack.push([a, wi], [wi, b]); }
  }
  return pts.filter((_, i) => keep[i] === 1);
}

function simplifyClosed(pts: readonly PtV0[], eps: number): PtV0[] {
  if (pts.length < 8) return [...pts];
  // split at the point farthest from the first so both halves are open polylines
  let far = 1;
  let fd = -1;
  for (let i = 1; i < pts.length; i++) { const d = (pts[i]![0] - pts[0]![0]) * (pts[i]![0] - pts[0]![0]) + (pts[i]![1] - pts[0]![1]) * (pts[i]![1] - pts[0]![1]); if (d > fd) { fd = d; far = i; } }
  const a = dp(pts.slice(0, far + 1), eps);
  const b = dp([...pts.slice(far), pts[0] as PtV0], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

const area2 = (p: readonly PtV0[]): number => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i] as PtV0; const r = p[(i + 1) % p.length] as PtV0; a += q[0] * r[1] - r[0] * q[1]; } return a; };

/** Closed contours of `value > 0` over a (W x H) field, by marching squares with the edge crossings linearly interpolated. Points are in field index units. */
export function contours(field: Float64Array, W: number, H: number): PtV0[][] {
  // an edge id: horizontal edge (i, j)-(i+1, j) = 2 (j W + i); vertical edge (i, j)-(i, j+1) = 2 (j W + i) + 1
  const pos = new Map<number, PtV0>();
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number): void => {
    (adj.get(a) ?? adj.set(a, []).get(a) as number[]).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b) as number[]).push(a);
  };
  const v = (i: number, j: number): number => field[j * W + i] as number;
  const hEdge = (i: number, j: number): number => {
    const id = 2 * (j * W + i);
    if (!pos.has(id)) { const a = v(i, j); const b = v(i + 1, j); pos.set(id, [i + a / (a - b), j]); }
    return id;
  };
  const vEdge = (i: number, j: number): number => {
    const id = 2 * (j * W + i) + 1;
    if (!pos.has(id)) { const a = v(i, j); const b = v(i, j + 1); pos.set(id, [i, j + a / (a - b)]); }
    return id;
  };
  for (let j = 0; j + 1 < H; j++) {
    for (let i = 0; i + 1 < W; i++) {
      const bl = v(i, j) > 0;
      const br = v(i + 1, j) > 0;
      const tr = v(i + 1, j + 1) > 0;
      const tl = v(i, j + 1) > 0;
      const code = (bl ? 1 : 0) | (br ? 2 : 0) | (tr ? 4 : 0) | (tl ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const bottom = (): number => hEdge(i, j);
      const top = (): number => hEdge(i, j + 1);
      const left = (): number => vEdge(i, j);
      const right = (): number => vEdge(i + 1, j);
      switch (code) {
        case 1: case 14: link(left(), bottom()); break;
        case 2: case 13: link(bottom(), right()); break;
        case 3: case 12: link(left(), right()); break;
        case 4: case 11: link(right(), top()); break;
        case 6: case 9: link(bottom(), top()); break;
        case 7: case 8: link(left(), top()); break;
        case 5: case 10: {
          // a saddle: the cell's mean decides whether the inside corners join
          const centre = (v(i, j) + v(i + 1, j) + v(i + 1, j + 1) + v(i, j + 1)) / 4 > 0;
          if ((code === 5) === centre) { link(left(), top()); link(bottom(), right()); } else { link(left(), bottom()); link(right(), top()); }
          break;
        }
      }
    }
  }
  const seen = new Set<number>();
  const out: PtV0[][] = [];
  for (const start of [...adj.keys()].sort((a, b) => a - b)) {
    if (seen.has(start)) continue;
    const loop: PtV0[] = [];
    let cur = start;
    let prev = -1;
    for (let guard = 0; guard < 1_000_000; guard++) {
      seen.add(cur);
      loop.push(pos.get(cur) as PtV0);
      const nb = adj.get(cur) as number[];
      const nxt = nb[0] === prev ? nb[1] : nb[0];
      if (nxt === undefined || nxt === start) break;
      prev = cur;
      cur = nxt;
      if (seen.has(cur)) break;
    }
    if (loop.length >= 3) out.push(loop);
  }
  return out;
}

export interface WaterInputs {
  g: SymGroup; f: Frame; s: ResolvedSettings; st: Starts; t: Terrain; rng: Rng; uidStart: number;
  /** 1.2.0 (rivers with bridges, lakes clear of the river): the lane graph the river is planned against. Absent: the earlier water. */
  modern?: { lg: LaneGraph };
  /** 1.8.0: lakes are basins traced from noise, not circles (see `LAKE_REACH`). */
  basins?: boolean;
  armedPads?: ArmedPadPlan;
  /** 1.11.0: the stream that chooses the river's shape (the closed ring or the bank-to-bank course) for the star and ring layouts; absent: the ring alone, as before. */
  shape?: Rng;
}

/**
 * 1.8.0 (docs/plans/maps-quality.md S1): the radius of a lake's bowl follows a noise field (a function of position, so every image of the lake is carved alike), between 0.55 and
 * `LAKE_REACH` of the design radius `R`: the shore is lobed and has bays, and the lake never reaches past the circle of 1.25 R + the margin that the placement kept clear of lanes,
 * pads and massifs.
 */
export const LAKE_REACH = 1.0;

/** The course of the river a water polygon outlines: the plan's only one, or (1.11.0, a bank-to-bank river of several courses) the one nearest the polygon's points. */
function courseOf(plan: RiverPlan, poly: readonly PtV0[]): PtV0[] {
  const courses = plan.centerlines;
  if (courses === undefined || courses.length < 2) return plan.centerline;
  let best = plan.centerline;
  let bd = Infinity;
  for (const c of courses) {
    let d = 0;
    for (const p of poly) d += distToLines([{ pts: c, half: 0 }], p[0], p[1]);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

/** Carves the terrain `t.h` (in place) and returns the water polygons. */
export function buildWater(inp: WaterInputs): WaterResult {
  const { g, f, s, st, t, rng } = inp;
  const { sx, sy, border } = f;
  const level = waterLevelFor(t.base);
  const depth = 12;
  const h = t.h;
  // nothing the terrain does is below the plain; the only water is what is carved here
  for (let k = 0; k < h.length; k++) if ((h[k] as number) < t.base) h[k] = t.base;
  const features: string[] = [];
  const snap = snapFor(g);
  const padR = st.padRadius;
  const fold = g.name === 'none' ? 2 : g.fold;
  const amountK = s.waterAmount / 100;
  const shape = { sx, sy, border };

  const carve = (cf: (x: number, y: number, k: number) => number, target: (x: number, y: number, k: number) => number): void => {
    for (let j = 0; j < sy; j++) {
      const y = (j - border) * CELL;
      for (let i = 0; i < sx; i++) {
        const k = j * sx + i;
        const x = (i - border) * CELL;
        const c = cf(x, y, k);
        if (c <= 0) continue;
        const tg = target(x, y, k);
        const hk = h[k] as number;
        const nv = hk * (1 - c) + tg * c;
        if (nv < hk) h[k] = nv;
      }
    }
  };
  // water never touches a lane corridor (a ford), a pad, or a massif
  const keepOut = (k: number): number => smoothstep(LANE_HALF + 5, LANE_HALF + 70, t.laneDist[k] as number) * smoothstep(padR + 40, padR + 200, t.padDist[k] as number) * (1 - Math.min(1, (t.massif[k] as number) * 20));

  const mode = s.water;
  const modern = inp.modern !== undefined;
  // 1.2.0: the river is planned first (against the lane graph) so that the lakes keep clear of it
  let riverPlan: RiverPlan | null = null;
  if (modern && (mode === 'river' || mode === 'mixed')) {
    const lgm = (inp.modern as { lg: LaneGraph }).lg;
    if (lgm.lineKind === 'river') {
      riverPlan = planLineRiver({ lg: lgm });
      features.push(riverPlan === null ? 'river: no clean crossing along the divide' : `river along the divide width=${Math.round(riverPlan.width)} crossings=${riverPlan.crossings.length}`);
    } else if (lgm.layout !== undefined && lgm.layout !== 'star' && lgm.layout !== 'ring') {
      features.push('river: the layout has a wall, not a river');
    } else if (inp.shape === undefined) {
      riverPlan = planRiver({ g, f, s, st, lg: lgm, rng });
      features.push(riverPlan === null ? 'river: no ring fits between the bases and the hub' : `river ring r=${Math.round(riverPlan.r0)} width=${Math.round(riverPlan.width)} crossings=${riverPlan.crossings.length}`);
    } else {
      // 1.11.0: half the maps try the bank-to-bank course first; whichever is tried second is the fallback (a Small 2-player map has no room for the ring)
      const bankFirst = inp.shape.int(0, 1) === 0;
      const ring = (): RiverPlan | null => planRiver({ g, f, s, st, lg: lgm, rng });
      const bank = (): RiverPlan | null => planBankRiver({ g, f, s, st, lg: lgm, rng: inp.shape as Rng });
      riverPlan = bankFirst ? bank() : ring();
      if (riverPlan === null) riverPlan = bankFirst ? ring() : bank();
      features.push(riverPlan === null ? 'river: neither a ring nor a bank-to-bank course fits'
        : riverPlan.closed === false ? `river bank-to-bank courses=${riverPlan.centerlines?.length ?? 1} width=${Math.round(riverPlan.width)} crossings=${riverPlan.crossings.length}`
          : `river ring r=${Math.round(riverPlan.r0)} width=${Math.round(riverPlan.width)} crossings=${riverPlan.crossings.length}`);
    }
  }
  if (mode === 'lakes' || (modern && mode === 'mixed')) {
    const count = mode === 'mixed' ? Math.max(1, Math.floor(s.waterAmount / 45)) : 1 + Math.floor(s.waterAmount / 35);
    const centres: { c: PtV0; r: number }[] = [];
    const crater = inp.modern?.lg.crater;
    if (crater != null && crater.kind === 'lake') {
      // the ring layout's middle: a lake where the hub would have been
      const R = crater.r * 0.8;
      centres.push({ c: crater.c, r: R * 1.3 });
      features.push(`lake r=${Math.round(R)} (the middle)`);
    }
    for (let li = 0; li < count; li++) {
      const R = f.w * (0.04 + 0.05 * amountK) * rng.real(0.8, 1.25);
      let placed = false;
      for (let tries = 0; tries < 60 && !placed; tries++) {
        const p0 = g.canon([rng.real(R, f.w - R), rng.real(R, f.h - R)]);
        const orb = orbitOf(g, p0, snap);
        if (orb.length > 1 && orb.some((a, ai) => orb.some((b, bi) => ai < bi && hyp(a.p[0] - b.p[0], a.p[1] - b.p[1]) < 2 * R * 1.4 + 60))) continue;
        let good = true;
        for (const o of orb) {
          if (o.p[0] < R * 1.3 || o.p[0] > f.w - R * 1.3 || o.p[1] < R * 1.3 || o.p[1] > f.h - R * 1.3) { good = false; break; }
          // clear of lanes, pads, massifs and the other lakes, all the way around
          for (let a = 0; a < 12 && good; a++) {
            const q: PtV0 = [o.p[0] + R * 1.3 * dmath.cos((a * dmath.TWO_PI) / 12), o.p[1] + R * 1.3 * dmath.sin((a * dmath.TWO_PI) / 12)];
            const ix = Math.round(q[0] / CELL) + border;
            const iy = Math.round(q[1] / CELL) + border;
            const k = iy * sx + ix;
            if ((t.laneDist[k] as number) < LANE_HALF + 70 || (t.padDist[k] as number) < padR + 80 || (t.massif[k] as number) > 0.01) good = false;
            if (riverPlan !== null && riverPlan.dist(q[0], q[1]) < riverPlan.width + 90) good = false;
          }
          if (riverPlan !== null && riverPlan.dist(o.p[0], o.p[1]) < R * 1.3 + riverPlan.width + 90) good = false;
          const k0 = (Math.round(o.p[1] / CELL) + border) * sx + Math.round(o.p[0] / CELL) + border;
          if ((t.laneDist[k0] as number) < R * 1.3 + LANE_HALF || (t.padDist[k0] as number) < R * 1.3 + padR) good = false;
          for (const c of centres) if (hyp(c.c[0] - o.p[0], c.c[1] - o.p[1]) < c.r + R * 1.3 + 60) good = false;
        }
        if (!good) continue;
        placed = true;
        for (const o of orb) centres.push({ c: o.p, r: R * 1.3 });
        features.push(`lake r=${Math.round(R)} x${orb.length}`);
      }
    }
    for (const c of centres) {
      const R = c.r / 1.3;
      const seedLake = (s.seed ^ 0x6a09e667) | 0;
      const bowl = inp.basins === true
        ? (x: number, y: number): number => {
          const k = 0.55 + (LAKE_REACH - 0.55) * smoothstep(-0.5, 0.5, fractalNoise(seedLake, x, y, R * 1.2, 3));
          const d = hyp(x - c.c[0], y - c.c[1]) / (R * k);
          return d > 1.25 ? 0 : 1 - smoothstep(0.45, 1.25, d);
        }
        : (x: number, y: number): number => { const d = hyp(x - c.c[0], y - c.c[1]) / R; return d > 1.25 ? 0 : 1 - smoothstep(0.45, 1.25, d); };
      carve(bowl, () => level - depth);
    }
  } else if ((mode === 'river' && !modern) || mode === 'coast') {
    const alpha = g.mirrorAxis ?? rng.real(0, dmath.TWO_PI);
    const wave = rng.real(0.04, 0.22);
    const wave2 = rng.real(0, 0.08);
    const phase = rng.real(0, dmath.TWO_PI);
    const half = f.w / 2;
    const r0 = mode === 'river' ? half * rng.real(0.26, 0.42) : half * (0.94 - 0.2 * amountK);
    const radius = (th: number): number => r0 * (1 + wave * dmath.cos(fold * (th - alpha)) + wave2 * dmath.cos(2 * fold * (th - alpha) + (g.mirrorAxis === null ? phase : 0)));
    const dradius = (th: number): number => r0 * (-wave * fold * dmath.sin(fold * (th - alpha)) - wave2 * 2 * fold * dmath.sin(2 * fold * (th - alpha) + (g.mirrorAxis === null ? phase : 0)));
    if (mode === 'river') {
      const width = f.w * (0.028 + 0.03 * amountK) * rng.real(0.85, 1.2);
      features.push(`river ring r=${Math.round(r0)} width=${Math.round(width)} fold=${fold}`);
      const dist = (x: number, y: number): number => {
        const u = x - g.cx;
        const v = y - g.cy;
        const rho = Math.sqrt(u * u + v * v);
        const th = dmath.atan2(v, u);
        const r = radius(th);
        const dr = dradius(th);
        const q = dr / Math.max(1, rho);
        return Math.abs(rho - r) / Math.sqrt(1 + q * q);
      };
      carve((x, y, k) => { const d = dist(x, y); return d > width * 0.5 + 10 ? 0 : keepOut(k) * (1 - smoothstep(width * 0.25, width * 0.5 + 10, d)); }, () => level - depth);
    } else {
      features.push(`coast r=${Math.round(r0)} fold=${fold}`);
      carve((x, y, k) => { const u = x - g.cx; const v = y - g.cy; const rho = Math.sqrt(u * u + v * v); const e = rho - radius(dmath.atan2(v, u)); return e < -40 ? 0 : keepOut(k) * smoothstep(-40, 60, e); }, () => level - depth);
    }
  }
  if (riverPlan !== null) {
    // a river is wet across a lane too (the bridge carries the lane); only bases, hub-side massifs and the map edge keep it out
    const plan = riverPlan;
    const riverKeep = (k: number): number => smoothstep(padR + 40, padR + 200, t.padDist[k] as number) * (1 - Math.min(1, (t.massif[k] as number) * 20));
    carve((x, y, k) => { const d = plan.dist(x, y); return d > plan.width * 0.5 + 10 ? 0 : riverKeep(k) * (1 - smoothstep(plan.width * 0.25, plan.width * 0.5 + 10, d)); }, () => level - depth);
  }
  const sym = symmetrize(g, shape, h);
  h.set(sym);

  // trace: the field is (level - h) over the playable samples, one dry sample of padding on every side so every contour closes
  const cells = f.cellsX;
  const W = cells + 1 + 2;
  const H = f.cellsY + 1 + 2;
  const field = new Float64Array(W * H).fill(-1);
  const wet = new Uint8Array(sx * sy);
  let any = false;
  for (let j = 0; j <= f.cellsY; j++) {
    for (let i = 0; i <= cells; i++) {
      const k = (j + border) * sx + i + border;
      const v = level - (h[k] as number);
      field[(j + 1) * W + i + 1] = v > 0 ? v : v === 0 ? -1e-9 : v;
      if (v > 0) { wet[k] = 1; any = true; }
    }
  }
  const water: MapSrcWaterV0[] = [];
  const finish = (result: WaterResult): WaterResult => {
    if (inp.armedPads !== undefined) result.armedPads = applyArmedTerrainPads(g, f, t, wet, level, inp.armedPads);
    return result;
  };
  if (!any) return finish({ water, wet, level, features, bridges: [], river: riverPlan, unspanned: 0 });
  let uid = inp.uidStart;
  const clampW = (v: number, m: number): number => Math.min(m, Math.max(0, v));
  const loops = contours(field, W, H).map((c) => c.map((p) => [clampW((p[0] - 1) * CELL, f.w), clampW((p[1] - 1) * CELL, f.h)] as PtV0));
  loops.sort((a, b) => a[0]![0] - b[0]![0] || a[0]![1] - b[0]![1]);
  for (const loop of loops) {
    // drop repeated points (the clamp at the map edge makes some)
    const pts: PtV0[] = [];
    for (const p of loop) { const q = pts[pts.length - 1]; if (q === undefined || Math.abs(q[0] - p[0]) > 1e-6 || Math.abs(q[1] - p[1]) > 1e-6) pts.push(p); }
    if (pts.length >= 2 && pts[0]![0] === pts[pts.length - 1]![0] && pts[0]![1] === pts[pts.length - 1]![1]) pts.pop();
    if (pts.length < 3) continue;
    if (Math.abs(area2(pts)) / 2 < 600) {
      // a puddle smaller than a few cells: filled in, so no sliver of water is left
      let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
      for (const p of pts) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
      for (let j = Math.floor(minY / CELL) - 1; j <= Math.ceil(maxY / CELL) + 1; j++) for (let i = Math.floor(minX / CELL) - 1; i <= Math.ceil(maxX / CELL) + 1; i++) {
        const k = (j + border) * sx + i + border;
        if (i >= 0 && j >= 0 && i <= cells && j <= f.cellsY && (h[k] as number) < level) { h[k] = level + 0.3; wet[k] = 0; }
      }
      continue;
    }
    let poly: PtV0[] = pts;
    for (const eps of [5, 2.5, 1]) {
      const cand = simplifyClosed(pts, eps).map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] as PtV0);
      if (cand.length >= 3 && !polygonSelfIntersects(cand)) { poly = cand; break; }
    }
    poly = poly.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] as PtV0);
    if (polygonSelfIntersects(poly)) continue;
    const entry: MapSrcWaterV0 = { uid: `w${String(uid++).padStart(2, '0')}`, kind: 'standing', height: level, points: poly };
    // the polygons that outline the river (not a lake) carry its course for the look
    if (riverPlan !== null && poly.some((p) => (riverPlan as RiverPlan).dist(p[0], p[1]) < (riverPlan as RiverPlan).width * 0.5 + 20)) entry.flow = { centerline: courseOf(riverPlan, poly), width: Math.round(riverPlan.width * 10) / 10, closed: riverPlan.closed ?? true };
    water.push(entry);
  }
  if (riverPlan === null) return finish({ water, wet, level, features, bridges: [], river: null, unspanned: 0 });
  const placed = placeBridges(riverPlan, f, wet);
  features.push(`bridges=${placed.bridges.length}${placed.failed.length > 0 ? ` unspanned=${placed.failed.length}` : ''}`);
  return finish({ water, wet, level, features, bridges: placed.bridges, river: riverPlan, unspanned: placed.failed.length });
}
