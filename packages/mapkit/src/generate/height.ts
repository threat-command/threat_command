// Stage 4, the heightfield (docs/plans/maps-2050.md 4.3), built around the lane graph:
//   (a) positive relief noise (`relief`), weighted to zero on lane floors and base pads;
//   (b) plateaus: the base pads sit on a shelf `Lp` tiers (30 units each) above the plain, walled by a cliff rim; the lane floors ramp down from the shelf along the routes
//       (a station table per route), so the ramps are exactly where the lane graph crosses a level change. Plateau 2 adds a terrace on each centre lane, plateau 3 a raised hub;
//   (c) the lane corridors carved as floors of a width fixed by LANE_HALF, slope under 9.8 per cell;
//   (d) cliff-walled massifs between the lanes (`cliffs`); they are forced impassable, so they cannot wall clear ground off;
//   (e) thermal relaxation, then droplet erosion, copied through the symmetry group (erosion.ts);
//   (f) pads, shelves, rims and lane floors re-imposed (blended back by the `protect` weight);
//   (g) the whole field made G-invariant by sampling the fundamental domain (symmetry.ts).
// Water (water.ts) carves the final field. Every noise value is an integer-hashed lattice value; every distance uses `sqrt`.

import type { PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import { fractalNoise, smoothstep } from './rng';
import { CELL } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import { LANE_HALF, lengthOf } from './lanes';
import { distToLines } from './layouts';
import type { LaneGraph, Route } from './lanes';
import { erode } from './erosion';
import { symmetrize } from './symmetry';
import type { SymGroup } from './symmetry';
import type { Starts } from './starts';

/** Height of one plateau tier, world units (docs/plans/maps-2050.md 4.3: levels 30-40 apart). */
export const STEP = 30;
export const MASSIF_HEIGHT = 40;
/** Cliff rim of a shelf: from padRadius + RIM_FROM to + RIM_TO (24 units = 2.4 cells: a 30-unit step is then 12 per cell, over the 9.8 limit). */
const RIM_FROM = 36;
const RIM_TO = 60;
/** Shelf of the hub and of a terrace. */
/** A lane floor blends into the plain over this many units beyond its half width: wide enough that the side of a ramp is a slope a unit can use, not a wall. */
const LANE_BLEND = 110;
const LANE_BLEND_REACH = LANE_HALF + LANE_BLEND;
/**
 * 1.8.0 (docs/plans/maps-quality.md S1): a base pad is no longer a round shelf with a full cliff ring. Where a noise field (a function of position, so every image of a base gets the same
 * outline through the symmetry copy) is high the shelf bulges out by up to `ORGANIC_BULGE` beyond the circle (never inside it: the build list's circle is untouched), and where a second
 * noise is high the rim is a slope of `ORGANIC_GENTLE` units, not a cliff, so the base has ways on and off all round its edge. A pad on plateau level 0 has no shelf and so no rim.
 */
export const ORGANIC_BULGE = 140;
export const ORGANIC_GENTLE = 150;
export const HUB_RADIUS = 200;
export const TERRACE_RADIUS = 190;

export interface Terrain {
  /** Heights in world units, south-first. */
  h: Float64Array;
  laneDist: Float64Array;
  padDist: Float64Array;
  /** 0..1: how far inside a cliff-walled massif the sample is. */
  massif: Float64Array;
  /** 0..1: how firmly the designed height is kept against erosion and water. */
  protect: Float64Array;
  /** Samples protected by armed pads, not by the underlying landscape. */
  armedPad?: Uint8Array;
  /** Weight of the lane floor over the plain, 0..1 (1 on the floor). */
  laneWeight: Float64Array;
  /** The plain's level (tier 0) and the tier step. */
  base: number;
  lp: number;
  terraces: { c: PtV0; r: number }[];
}

/** The base level that keeps the highest point of the map under the 159-unit height range (MAP-Q11) for these settings. */
export function baseLevelFor(biomeBase: number, s: Pick<ResolvedSettings, 'plateaus' | 'relief'>): number {
  const top = Math.min(s.plateaus, 2) * STEP + MASSIF_HEIGHT + s.relief * 0.2 + 4;
  return Math.max(30, Math.min(biomeBase, 155 - top));
}

interface Seg { ax: number; ay: number; bx: number; by: number; len: number; route: number; s0: number }

/** Station table of a route: [distance along, tier] pairs, tiers interpolated smoothly between them. */
function stationsOf(r: Route, len: number, plateaus: number): [number, number][] {
  const lp = Math.min(plateaus, 2);
  if (plateaus === 0 || r.kind === 'link') return [[0, 0], [len, 0]];
  const ramp = Math.min(250, len * 0.4);
  if (r.kind === 'center') {
    if (plateaus === 1) return [[0, 1], [ramp, 0], [len, 0]];
    if (plateaus === 2) return [[0, lp], [len * 0.28, 1], [len * 0.62, 1], [len * 0.88, 0], [len, 0]];
    return [[0, lp], [len * 0.26, 1], [len * 0.5, 0], [len * 0.78, 0], [len, 1]];
  }
  return [[0, lp], [ramp, 0], [len - ramp, 0], [len, lp]];
}

function tierAt(st: readonly [number, number][], s: number): number {
  if (s <= (st[0] as [number, number])[0]) return (st[0] as [number, number])[1];
  for (let i = 0; i + 1 < st.length; i++) {
    const a = st[i] as [number, number];
    const b = st[i + 1] as [number, number];
    if (s <= b[0]) return a[1] + (b[1] - a[1]) * smoothstep(a[0], b[0], s);
  }
  return (st[st.length - 1] as [number, number])[1];
}

/**
 * 1.7.0 (docs/plans/2050-step6-maps-help-controls.md M1): the grade a lane ramp is built for, rise over run. The analyser's bar is the biome's `laneGradeMax` (0.15); the design sits under it
 * for the verge of a ramp and a touch of erosion. 1.6.0 laid a station table along each route (a smoothstep over at most 40% of a short lane, 60 units over 250) and averaged the tiers of every
 * lane within reach, so where lanes of different lengths met the floor climbed 30% to 100%. 1.7.0 gives every lane floor one height by POSITION: each base pad is a cone that falls by one
 * tier every `step / RAMP_GRADE` units from the pad's edge, each terrace and the hub likewise; the floor is the highest of them. A function of distance with slope 1/rl is never steeper than
 * the grade whatever lanes cross it, and two lanes at one point always agree.
 */
export const RAMP_GRADE = 0.1;

export interface HeightInputs {
  g: SymGroup;
  f: Frame;
  s: ResolvedSettings;
  st: Starts;
  lg: LaneGraph;
  seed: number;
  attempt: number;
  base: number;
  rng: Rng;
  erosionRng: Rng;
  /** 1.7.0: lane floors at a fixed grade (see `RAMP_GRADE`). */
  graded?: boolean;
  /** 1.8.0: the shelf of a base pad has an organic outline that always holds the pad's circle, with a cliff on part of its rim only (see `ORGANIC_BULGE`). */
  organic?: boolean;
}

/** Which samples must be computed: the fundamental domain and one sample around it (everything else is copied from there). */
function neededSamples(g: SymGroup, f: Frame): Uint8Array {
  const { sx, sy, border } = f;
  const need = new Uint8Array(sx * sy);
  if (g.name === 'none') return need.fill(1);
  for (let j = 0; j < sy; j++) {
    for (let i = 0; i < sx; i++) {
      const q = g.canon([(i - border) * CELL, (j - border) * CELL]);
      const fx = q[0] / CELL + border;
      const fy = q[1] / CELL + border;
      if (fx < 0 || fy < 0 || fx > sx - 1 || fy > sy - 1) { need[j * sx + i] = 1; continue; } // keeps its own value (symmetry.ts)
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      if (g.exact) { need[Math.round(fy) * sx + Math.round(fx)] = 1; continue; }
      for (let dj = -1; dj <= 2; dj++) for (let di = -1; di <= 2; di++) {
        const a = x0 + di;
        const b = y0 + dj;
        if (a >= 0 && b >= 0 && a < sx && b < sy) need[b * sx + a] = 1;
      }
    }
  }
  return need;
}

export function buildTerrain(inp: HeightInputs): Terrain {
  const { g, f, s, st, lg } = inp;
  const { sx, sy, border } = f;
  const n = st.starts.length;
  const N = sx * sy;
  const lp = Math.min(s.plateaus, 2);
  const graded = inp.graded === true;
  const rl = STEP / RAMP_GRADE;
  const seedRelief = (inp.seed + Math.imul(inp.attempt, 0x3779b1)) | 0;
  const seedMassif = (seedRelief ^ 0x5bd1e995) | 0;
  const amp = s.relief * 0.2;
  const thr = 0.75 - s.cliffs * 0.006;
  const organic = inp.organic === true && lp > 0;
  const seedPad = (inp.seed ^ 0x3c6ef372) | 0;
  const seedRim = (inp.seed ^ 0x1f83d9ab) | 0;

  // route segments with their station tables
  const segs: Seg[] = [];
  const stations: [number, number][][] = [];
  lg.routes.forEach((r, ri) => {
    const len = lengthOf(r.pts);
    stations.push(stationsOf(r, len, s.plateaus));
    let s0 = 0;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i] as PtV0;
      const b = r.pts[i + 1] as PtV0;
      const l = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
      segs.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], len: l, route: ri, s0 });
      s0 += l;
    }
  });
  const terraces: { c: PtV0; r: number }[] = [];
  if (s.plateaus === 2) {
    lg.routes.forEach((r) => {
      if (r.kind !== 'center') return;
      const len = lengthOf(r.pts);
      let left = len * 0.45;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i] as PtV0;
        const b = r.pts[i + 1] as PtV0;
        const l = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
        if (left <= l || i + 2 === r.pts.length) { const t = left / l; terraces.push({ c: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], r: TERRACE_RADIUS }); break; }
        left -= l;
      }
    });
  }
  // terraces on neighbouring centre lanes must leave room between them for a lane's width each side, or they join into a wall that closes pockets of plain off: shrink them to
  // fit, and drop them where they cannot (the lane then crosses the level as a causeway)
  if (terraces.length > 1) {
    let minD = Infinity;
    for (let i = 0; i < terraces.length; i++) for (let j = i + 1; j < terraces.length; j++) {
      const a = (terraces[i] as { c: PtV0 }).c;
      const b = (terraces[j] as { c: PtV0 }).c;
      minD = Math.min(minD, Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])));
    }
    const r = Math.min(TERRACE_RADIUS, (minD - 2 * LANE_HALF - 60) / 2);
    if (r < 100) terraces.length = 0;
    else for (const t of terraces) t.r = r;
  }
  const hubTier = s.plateaus === 3 && lg.hub !== false ? 1 : 0;
  // 1.3.0: walls of cliff along the divide or beside the cross lanes, and the ring layout's crater
  const wallLines = [...(lg.rails ?? []), ...(lg.lineKind === 'ridge' && lg.lines !== undefined ? lg.lines : [])];
  const walls = wallLines.length > 0 ? wallLines : null;
  const wallHalf = walls === null ? 0 : Math.max(...walls.map((l) => l.half));
  const crater = lg.crater != null && lg.crater.kind === 'massif' ? lg.crater : null;
  const need = neededSamples(g, f);

  const h = new Float64Array(N);
  const laneDist = new Float64Array(N);
  const padDist = new Float64Array(N);
  const massif = new Float64Array(N);
  const protect = new Float64Array(N);
  const laneWeight = new Float64Array(N);
  const padR = st.padRadius;

  for (let j = 0; j < sy; j++) {
    const y = (j - border) * CELL;
    for (let i = 0; i < sx; i++) {
      const idx = j * sx + i;
      if (need[idx] === 0) continue;
      const x = (i - border) * CELL;
      // nearest lane point and its tier
      // every lane within reach pulls the floor toward its own tier, weighted by how close it is, so two lanes that cross or run side by side meet without a step
      let bd2 = Infinity;
      let sumW = 0;
      let sumWT = 0;
      let maxW = 0;
      for (const sg of segs) {
        const vx = sg.bx - sg.ax;
        const vy = sg.by - sg.ay;
        const l2 = vx * vx + vy * vy;
        let t = l2 === 0 ? 0 : ((x - sg.ax) * vx + (y - sg.ay) * vy) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - (sg.ax + vx * t);
        const ey = y - (sg.ay + vy * t);
        const d2 = ex * ex + ey * ey;
        if (d2 < bd2) bd2 = d2;
        if (d2 < LANE_BLEND_REACH * LANE_BLEND_REACH) {
          const w = 1 - smoothstep(LANE_HALF - 10, LANE_HALF + LANE_BLEND, Math.sqrt(d2));
          if (w > 0) {
            sumW += w;
            sumWT += w * tierAt(stations[sg.route] as [number, number][], sg.s0 + t * sg.len);
            if (w > maxW) maxW = w;
          }
        }
      }
      const dl = Math.sqrt(bd2);
      let dp = Infinity;
      for (const sp of st.starts) { const d = Math.sqrt((x - sp[0]) * (x - sp[0]) + (y - sp[1]) * (y - sp[1])); if (d < dp) dp = d; }
      laneDist[idx] = dl;
      padDist[idx] = dp;

      // 1.8.0: the shelf's outline and the rim's width round this sample: the pad's distance less the bulge (never more than the circle), and a cliff-wide or a gentle rim
      let dpe = dp;
      let rimTo = RIM_TO;
      if (organic) {
        dpe = dp - ORGANIC_BULGE * smoothstep(-0.15, 0.45, fractalNoise(seedPad, x, y, 260, 2));
        rimTo = RIM_FROM + (RIM_TO - RIM_FROM) + ORGANIC_GENTLE * smoothstep(-0.02, 0.3, fractalNoise(seedRim, x, y, 330, 2));
      }
      // the plain's shelf tiers: base pads, terraces, the hub
      let tier = lp * (1 - smoothstep(padR + RIM_FROM, padR + rimTo, dpe));
      for (const tc of terraces) {
        const d = Math.sqrt((x - tc.c[0]) * (x - tc.c[0]) + (y - tc.c[1]) * (y - tc.c[1]));
        tier = Math.max(tier, 1 - smoothstep(tc.r - 24, tc.r, d));
      }
      if (hubTier > 0) {
        const d = Math.sqrt((x - lg.centre[0]) * (x - lg.centre[0]) + (y - lg.centre[1]) * (y - lg.centre[1]));
        tier = Math.max(tier, hubTier * (1 - smoothstep(HUB_RADIUS - 24, HUB_RADIUS, d)));
      }

      // relief, massif
      const wRelief = Math.min(smoothstep(LANE_HALF, LANE_HALF + 140, dl), smoothstep(padR + 60, padR + 180, dpe));
      const relief = amp * (0.5 + 0.5 * fractalNoise(seedRelief, x, y, 320, 4)) * wRelief;
      const gate = smoothstep(LANE_HALF + 110, LANE_HALF + 200, dl) * smoothstep(padR + 80, padR + 180, dpe) * (1 - tier);
      let m = smoothstep(thr, thr + 0.04, fractalNoise(seedMassif, x, y, 420, 3)) * gate;
      if (walls !== null) m = Math.max(m, (1 - smoothstep(wallHalf - 25, wallHalf + 30, distToLines(walls, x, y))) * gate);
      if (crater !== null) m = Math.max(m, (1 - smoothstep(crater.r - 30, crater.r + 30, Math.sqrt((x - crater.c[0]) * (x - crater.c[0]) + (y - crater.c[1]) * (y - crater.c[1])))) * gate);
      massif[idx] = m;
      const plain = inp.base + STEP * tier + relief + MASSIF_HEIGHT * m;

      // the lane floor over the plain
      let laneTier = sumW > 0 ? sumWT / sumW : 0;
      if (graded) {
        laneTier = lp === 0 ? 0 : lp * (1 - Math.min(1, Math.max(0, (dp - padR) / (lp * rl))));
        for (const tc of terraces) {
          const d = Math.sqrt((x - tc.c[0]) * (x - tc.c[0]) + (y - tc.c[1]) * (y - tc.c[1]));
          laneTier = Math.max(laneTier, 1 - Math.min(1, Math.max(0, (d - tc.r) / rl)));
        }
        if (hubTier > 0) {
          const d = Math.sqrt((x - lg.centre[0]) * (x - lg.centre[0]) + (y - lg.centre[1]) * (y - lg.centre[1]));
          laneTier = Math.max(laneTier, hubTier * (1 - Math.min(1, Math.max(0, (d - HUB_RADIUS) / rl))));
        }
      }
      const laneH = inp.base + STEP * laneTier;
      const wl = maxW;
      laneWeight[idx] = wl;
      // a base pad is exactly flat at the shelf's level whatever the lanes at its edge do (the AI's whole build list must fit on it)
      const padW = 1 - smoothstep(padR - 20, padR + 10, dp);
      h[idx] = (plain * (1 - wl) + laneH * wl) * (1 - padW) + (inp.base + STEP * lp) * padW;
      // erosion and water leave the pads, the rims and the lane floors as designed
      protect[idx] = Math.max(wl, 1 - smoothstep(padR + 20, padR + 90, dpe), tier > 0.02 ? 1 : 0, m > 0.02 ? 0.9 : 0);
    }
  }
  void n;
  const shape = { sx, sy, border };
  const sym = <T extends Float64Array>(a: T): T => symmetrize(g, shape, a);
  const t: Terrain = {
    h: sym(h), laneDist: sym(laneDist), padDist: sym(padDist), massif: sym(massif), protect: sym(protect), laneWeight: sym(laneWeight),
    base: inp.base, lp, terraces,
  };

  // erosion, on the symmetric field, copied through G; the designed parts are protected
  if (s.relief > 0 || s.cliffs > 0) {
    const droplets = Math.round(((sx * sy) / 3) * (0.25 + s.relief / 130));
    erode({ h: t.h, sx, sy, border, g, rng: inp.erosionRng, protect: t.protect, droplets });
  }
  t.h = sym(t.h);
  return t;
}
