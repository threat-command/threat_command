// Generator 1.5.0, the land-use plan (docs/plans/maps-2050.md 4.10). Each map gets a plan of places drawn from what US places measured (docs/research/road-patterns.md): small towns,
// suburbs, a small gridded core on the large maps, farmland and forest. A place is a rectangle of blocks (a forest: a disc) on flat dry ground clear of every start area, supply site and
// lane corridor; it is drawn once and copied by the symmetry group (`PatchImage`), so a symmetric map has symmetric places. The street network, the buildings and the trees follow the plan.
//
// Scale (docs/research/road-patterns.md): 1 km = 4,500 world units, 1 m = 4.5 units. An XL map is 4,800 units, 1.07 km on a side. The blocks are drawn about a fifth smaller than the
// measured medians so that a town of 3 by 3 blocks fits a 1 km map beside two bases and their lanes (docs/plans/maps-2050.md 4.10).

import type { PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import { CELL } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import { LANE_HALF } from './lanes';
import type { Terrain } from './height';
import type { Starts } from './starts';
import type { SymGroup } from './symmetry';
import type { WaterResult } from './water';
import { dist, nearOnLine, unit } from './netgeom';
import type { Pt } from './netgeom';

export const UNITS_PER_M = 4.5;
export type PatchKind = 'town' | 'suburb' | 'core' | 'farm' | 'forest';

/** What a settlement's street lattice is made of (landuse.ts picks them, streets.ts draws them). Lengths in world units. */
export interface LatticeParams {
  /** Spacing of the cross streets along U and of the main streets along V (the gap between neighbouring parallel streets). */
  gu: number; gv: number;
  /** Chance that a row of cross streets lines up with the row before it (a 4-way) instead of sitting half a block over (a T). */
  p4: number;
  /** Chance that a cross street stops short of the next main street (a cul-de-sac) instead of joining it. */
  pCul: number;
  /** Chance that a corner of the edge of the place carries a street that runs on past it as a dead end (a spur of a few tens of metres). */
  pSpur: number;
  /** Chance, per place, of a diagonal street across one block (an avenue cutting a corner). */
  pDiag: number;
  /** Chance that a block on the edge of the place is left out (a ragged edge). */
  rag: number;
  /** A gentle bend of the whole lattice, as a share of the half extent (suburbs bend their collectors). */
  warp: number;
  /** The lattice's second axis is the perpendicular tilted by this (0 = square blocks). */
  skew: number;
}

export interface PatchRep {
  id: number; kind: PatchKind; c: PtV0;
  /** Half extents along the unit axis U (main streets) and along W (U turned a quarter); a forest is a disc, hu = hv = its radius. */
  hu: number; hv: number;
  /** The radius of the disc that holds the place. */
  r: number;
  /** The unit axis along the main streets, and the lattice's other axis (W tilted by the skew). */
  u: Pt; v: Pt;
  /** Blocks across (along U) and down (along V). */
  nx: number; ny: number;
  lattice: LatticeParams;
  /** A seed for the place's own noise and stream. */
  seed: number;
}
/** One copy of a place: the representative's element k of the symmetry group (the image's centre; its axes are the representative's through the element). */
export interface PatchImage { rep: number; k: number; c: PtV0; /** The image's main axis. */ u: Pt }

export interface LandUse {
  reps: PatchRep[];
  images: PatchImage[];
  /** Area of the map the places take, by kind (world units squared, all images). */
  area: Record<PatchKind, number>;
}

export const EMPTY_PLAN: LandUse = { reps: [], images: [], area: { town: 0, suburb: 0, core: 0, farm: 0, forest: 0 } };

type Range = readonly [number, number];
type Sizes = readonly (readonly [number, number])[];
/** The measured ranges the places draw from (docs/research/road-patterns.md), world units. `sizes`: blocks across by blocks down, tried largest first, by the map's size class. */
export const PLACE: Record<'town' | 'suburb' | 'core', { gu: Range; gv: Range; p4: Range; pCul: Range; pSpur: Range; pDiag: Range; rag: Range; warp: Range; skew: Range; sizes: Record<'big' | 'mid' | 'small', Sizes> }> = {
  town: { gu: [470, 540], gv: [430, 500], p4: [0.5, 0.8], pCul: [0.05, 0.12], pSpur: [0.6, 0.9], pDiag: [0.4, 0.6], rag: [0.1, 0.25], warp: [0, 0.04], skew: [0, 0.1], sizes: { big: [[3, 3], [3, 2], [2, 2]], mid: [[3, 3], [3, 2], [2, 2]], small: [[3, 2], [2, 2]] } },
  suburb: { gu: [400, 450], gv: [560, 660], p4: [0.3, 0.5], pCul: [0.3, 0.5], pSpur: [0.5, 0.8], pDiag: [0.15, 0.35], rag: [0.1, 0.2], warp: [0.08, 0.16], skew: [0, 0.06], sizes: { big: [[4, 3], [4, 2], [3, 2], [2, 2]], mid: [[4, 2], [3, 2], [2, 2]], small: [[3, 2], [2, 2]] } },
  core: { gu: [330, 380], gv: [330, 380], p4: [0.7, 0.9], pCul: [0, 0.02], pSpur: [0, 0.15], pDiag: [0.5, 0.8], rag: [0, 0.1], warp: [0, 0.02], skew: [0, 0.04], sizes: { big: [[4, 3], [3, 3], [3, 2]], mid: [], small: [] } },
};
/** Farm: half extents of the rectangle, and the gap between its parallel roads. Forest: the radius. */
export const FARM = { hu: [800, 1100], hv: [500, 700], gap: [1500, 2300] } as const;
export const FOREST = { r: [550, 850] } as const;
/** A settlement keeps this far from every lane's centre line (the lane road is the edge of its streets; the buildings keep the corridor and more clear on their own). */
export const LANE_CLEAR = 62;

/** Flatness a place needs: the mean and the greatest slope (rise over run) of the ground inside it. */
const FLAT: Record<PatchKind, { mean: number; max: number }> = {
  town: { mean: 0.045, max: 0.14 }, suburb: { mean: 0.045, max: 0.14 }, core: { mean: 0.04, max: 0.14 }, farm: { mean: 0.06, max: 0.14 }, forest: { mean: 1, max: 0.14 },
};

export interface PlanInputs {
  g: SymGroup; f: Frame; s: ResolvedSettings; t: Terrain; w: WaterResult; st: Starts;
  /** Supply sites and tech buildings. */
  avoid: readonly PtV0[];
  /** The lane roads (simplified polylines): the places' axes follow them. */
  laneLines: readonly (readonly Pt[])[];
  rng: Rng; seed: number;
}

/** Share of the map a kind may take (all images together, by the area of its rectangle), by the `roads` setting. */
function budgetFor(kind: PatchKind, roads: ResolvedSettings['roads'], big: boolean): number {
  if (roads === 'none') return 0;
  const many = roads === 'many';
  switch (kind) {
    case 'town': return many ? 0.18 : 0.1;
    case 'suburb': return many ? 0.16 : 0.09;
    case 'core': return big && many ? 0.07 : 0;
    case 'farm': return many ? 0.2 : 0.08;
    case 'forest': return many ? 0.2 : 0.08;
  }
}

const pick = (rng: Rng, range: Range): number => (range[0] === range[1] ? range[0] : rng.real(range[0], range[1]));
const areaOf = (rep: Pick<PatchRep, 'kind' | 'hu' | 'hv' | 'r'>): number => (rep.kind === 'forest' ? Math.PI * rep.r * rep.r : 4 * rep.hu * rep.hv);

/** The local coordinates of (x, y) in a place's frame (a along its main axis, b across it): `u` is the image's main axis. */
export function localOf(c: readonly number[], u: readonly number[], x: number, y: number): [number, number] {
  const dx = x - (c[0] as number);
  const dy = y - (c[1] as number);
  return [dx * (u[0] as number) + dy * (u[1] as number), -dx * (u[1] as number) + dy * (u[0] as number)];
}

/** The main axis of an image: the representative's axis through the element (a direction, so only the linear part of the element acts). */
export function imageAxis(g: SymGroup, rep: PatchRep, k: number): Pt {
  const a = g.apply(k, rep.c);
  const b = g.apply(k, [rep.c[0] + rep.u[0] * 100, rep.c[1] + rep.u[1] * 100]);
  return unit([b[0] - a[0], b[1] - a[1]]);
}

/** Whether (x, y) lies within `margin` of the place image (a rectangle, or a disc for a forest). */
export function insidePlace(rep: PatchRep, c: readonly number[], u: readonly number[], x: number, y: number, margin: number): boolean {
  if (rep.kind === 'forest') return (x - (c[0] as number)) * (x - (c[0] as number)) + (y - (c[1] as number)) * (y - (c[1] as number)) <= (rep.r + margin) * (rep.r + margin);
  const [a, b] = localOf(c, u, x, y);
  return Math.abs(a) <= rep.hu + margin && Math.abs(b) <= rep.hv + margin;
}

/** Why candidate places were refused, by reason (for tests and tuning). */
export const planDiag: Record<string, number> = {};
const why = (k: string): null => { planDiag[k] = (planDiag[k] ?? 0) + 1; return null; };

export function planLandUse(inp: PlanInputs): LandUse {
  const { g, f, s, t, w, st, avoid, laneLines, rng } = inp;
  const plan: LandUse = { reps: [], images: [], area: { town: 0, suburb: 0, core: 0, farm: 0, forest: 0 } };
  if (s.roads === 'none') return plan;
  const { sx, border } = f;
  const idx = (x: number, y: number): number => (Math.round(y / CELL) + border) * sx + Math.round(x / CELL) + border;
  const hAt = (x: number, y: number): number => t.h[idx(x, y)] as number;
  const wetAt = (x: number, y: number): boolean => w.wet[idx(x, y)] === 1;
  const slopeAt = (x: number, y: number): number => {
    const dx = (hAt(x + 20, y) - hAt(x - 20, y)) / 40;
    const dy = (hAt(x, y + 20) - hAt(x, y - 20)) / 40;
    return Math.sqrt(dx * dx + dy * dy);
  };
  const mapArea = f.w * f.h;
  const cls: 'big' | 'mid' | 'small' = f.w >= 4000 ? 'big' : f.w >= 3200 ? 'mid' : 'small';
  const sizeK = cls === 'big' ? 1 : cls === 'mid' ? 0.85 : 0.7;
  const spent: Record<PatchKind, number> = { town: 0, suburb: 0, core: 0, farm: 0, forest: 0 };

  /** The images of a centre under the group (element k first): all distinct, or fewer when the place lies on a mirror line or at the centre. */
  const imagesOf = (c: PtV0): PtV0[] => {
    const out: PtV0[] = [];
    for (let k = 0; k < g.order; k++) { const q = g.apply(k, c); out.push([Math.round(q[0]), Math.round(q[1])]); }
    return out;
  };
  const distinct = (imgs: readonly PtV0[]): boolean => imgs.every((p, i) => imgs.every((q, j) => i === j || dist(p, q) > 400));

  /** Whether a candidate place (and all its images) is clear everywhere: sample points over its rectangle (and a margin), 100 units apart. Returns the ground's flatness, or null. */
  const check = (rep: PatchRep, imgs: readonly PtV0[]): { mean: number; max: number } | null => {
    const settle = rep.kind === 'town' || rep.kind === 'suburb' || rep.kind === 'core';
    const laneGap = LANE_CLEAR;
    const axes = imgs.map((_, k) => imageAxis(g, rep, k));
    let sum = 0;
    let max = 0;
    let n = 0;
    for (let k = 0; k < imgs.length; k++) {
      const c = imgs[k] as PtV0;
      const u = axes[k] as Pt;
      for (let a = -rep.hu - 30; a <= rep.hu + 30; a += 100) for (let b = -rep.hv - 30; b <= rep.hv + 30; b += 100) {
        if (rep.kind === 'forest' && a * a + b * b > (rep.r + 40) * (rep.r + 40)) continue;
        const x = c[0] + a * u[0] - b * u[1];
        const y = c[1] + a * u[1] + b * u[0];
        if (x < 60 || x > f.w - 60 || y < 60 || y > f.h - 60) { if (settle) return why('edge'); continue; }
        const i = idx(x, y);
        // open country (a farm, a forest) lies over whatever ground there is: its roads and tracks go round the water and the cliffs themselves
        if (settle) {
          if (wetAt(x, y) || wetAt(x + 30, y) || wetAt(x - 30, y) || wetAt(x, y + 30) || wetAt(x, y - 30)) return why('water');
          if ((t.massif[i] as number) > 0.05) return why('massif');
        }
        const sl = slopeAt(x, y);
        if (settle && sl > 0.14) return why('steep');
        if (settle && (t.laneDist[i] as number) < laneGap) return why('lane');
        for (const p of st.starts) if (dist([x, y], p) < st.padRadius + 100) return why('start');
        for (const p of avoid) if (dist([x, y], p) < 100) return why('site');
        for (const o of plan.images) {
          const orep = plan.reps[o.rep] as PatchRep;
          if (insidePlace(orep, o.c, o.u, x, y, settle ? 110 : 20)) return why('overlap');
        }
        // a copy of the candidate itself must not lie over it
        if (a >= -rep.hu && a <= rep.hu && b >= -rep.hv && b <= rep.hv) {
          for (let j = 0; j < imgs.length; j++) if (j !== k && insidePlace(rep, imgs[j] as PtV0, axes[j] as Pt, x, y, 110)) return why('self');
        }
        sum += sl; n++; if (sl > max) max = sl;
      }
    }
    return { mean: n === 0 ? 0 : sum / n, max };
  };

  const axisFor = (c: PtV0, kind: PatchKind): Pt => {
    // along the nearest lane road, most of the time (a town's main street is the road it stands on); a farm grid follows the map's own axes half the time (section lines)
    let best: { d: number; dir: Pt } | null = null;
    for (const l of laneLines) {
      const n = nearOnLine(c, l);
      if (best === null || n.d < best.d) {
        const a = l[n.i] as Pt;
        const b = l[n.i + 1] as Pt;
        best = { d: n.d, dir: unit([b[0] - a[0], b[1] - a[1]]) };
      }
    }
    const roll = rng.real(0, 1);
    if (kind === 'farm' && roll < 0.5) return rng.int(0, 1) === 0 ? [1, 0] : [0, 1];
    if (best !== null && roll < 0.8) return best.dir;
    return unit([rng.real(-1, 1), rng.real(-1, 1) + 0.01]);
  };

  const tryPlace = (kind: PatchKind): boolean => {
    const room = budgetFor(kind, s.roads, cls === 'big') * mapArea - spent[kind];
    if (room <= 0) return false;
    interface Cand { rep: PatchRep; imgs: PtV0[]; score: number }
    let best: Cand | null = null;
    // the sizes to try, largest first: a settlement's blocks across and down; a farm and a forest are drawn once
    const P = kind === 'town' || kind === 'suburb' || kind === 'core' ? PLACE[kind] : null;
    // sizes, largest first; when a map has many copies of a place (4 to 8 players) or little room, the same sizes again with the blocks drawn smaller
    const options: (readonly [number, number, number])[] = P === null ? [[0, 0, 1], [0, 0, 0.7], [0, 0, 0.5]] : [1, 0.85].flatMap((sc) => P.sizes[cls].map(([a, b]) => [a, b, sc] as const));
    for (const [nx, ny, sc] of options) {
      let found = 0;
      const lat: LatticeParams = P === null
        ? { gu: kind === 'farm' ? pick(rng, FARM.gap) * sizeK : 0, gv: 0, p4: 0, pCul: 0, pSpur: 0, pDiag: 0, rag: 0, warp: 0, skew: 0 }
        : { gu: pick(rng, P.gu) * sc, gv: pick(rng, P.gv) * sc, p4: pick(rng, P.p4), pCul: pick(rng, P.pCul), pSpur: pick(rng, P.pSpur), pDiag: pick(rng, P.pDiag), rag: pick(rng, P.rag), warp: pick(rng, P.warp), skew: (rng.int(0, 1) === 0 ? 1 : -1) * pick(rng, P.skew) };
      let hu: number; let hv: number;
      // open country is drawn smaller when the copies of it (up to eight) would take more than the kind's share of the map
      const fit = (area: number): number => Math.min(1, Math.sqrt((room * 1.2) / (area * g.order)));
      if (kind === 'forest') { const r0 = pick(rng, FOREST.r) * sizeK * sc; hu = hv = r0 * fit(Math.PI * r0 * r0); }
      else if (kind === 'farm') { const hu0 = pick(rng, FARM.hu) * sizeK * sc; const hv0 = pick(rng, FARM.hv) * sizeK * sc; const k = fit(4 * hu0 * hv0); hu = hu0 * k; hv = hv0 * k; }
      else { hu = (nx * lat.gu) / 2 + lat.gu * 0.25 + 20; hv = (ny * lat.gv) / 2 + 20; }
      if ((kind === 'forest' ? Math.PI * hu * hu : 4 * hu * hv) * g.order > room * 1.25) continue;
      if ((kind === 'farm' || kind === 'forest') && hu < 450) continue;
      for (let a = 0; a < 1500 && found < 6; a++) {
        const c: PtV0 = [Math.round(rng.real(150, f.w - 150)), Math.round(rng.real(150, f.h - 150))];
        const imgs = imagesOf(c);
        // a place that is its own image (on a mirror line, at the centre) would lie on top of itself
        if (!distinct(imgs)) { why('image'); continue; }
        // the axis along the nearest lane, else the map's own axes
        for (const u of [axisFor(c, kind), [1, 0] as Pt, [0, 1] as Pt]) {
          const v0: Pt = [-u[1], u[0]];
          const v = unit([v0[0] + u[0] * lat.skew, v0[1] + u[1] * lat.skew]);
          const rep: PatchRep = { id: plan.reps.length, kind, c, hu, hv, r: kind === 'forest' ? hu : Math.sqrt(hu * hu + hv * hv), u, v, nx, ny, lattice: lat, seed: 0 };
          if (areaOf(rep) * imgs.length > room * 1.25) break;
          const fl = check(rep, imgs);
          if (fl === null) continue;
          const lim = FLAT[kind];
          if (fl.mean > lim.mean || fl.max > lim.max) { why('flat'); continue; }
          found++;
          // flat ground first; a settlement stands near a lane (near enough to be reached), the others anywhere
          const lane = kind === 'forest' || kind === 'farm' ? 0 : Math.abs((t.laneDist[idx(c[0], c[1])] as number) - LANE_HALF - rep.r - 200) / 2000;
          const score = fl.mean * 10 + lane + rng.real(0, 0.3);
          if (best === null || score < best.score) best = { rep, imgs, score };
          break;
        }
      }
      if (best !== null) break;
    }
    if (best === null) return false;
    const rep = best.rep;
    rep.seed = rng.next32();
    plan.reps.push(rep);
    best.imgs.forEach((p, k) => plan.images.push({ rep: rep.id, k, c: p, u: imageAxis(g, rep, k) }));
    const a = areaOf(rep) * best.imgs.length;
    spent[kind] += a;
    plan.area[kind] += a;
    return true;
  };

  // settlements first (they need the flat ground), then the open country around them
  const order: PatchKind[] = ['town', 'suburb', 'core', 'town', 'suburb', 'farm', 'forest', 'farm', 'forest', 'town', 'suburb', 'farm', 'forest'];
  for (const kind of order) if (budgetFor(kind, s.roads, cls === 'big') > 0) tryPlace(kind);
  return plan;
}

/** The kind of place at (x, y), or null for open ground. */
export function placeAt(plan: LandUse, x: number, y: number): { kind: PatchKind; rep: number } | null {
  for (const im of plan.images) {
    const rep = plan.reps[im.rep] as PatchRep;
    if (insidePlace(rep, im.c, im.u, x, y, 0)) return { kind: rep.kind, rep: rep.id };
  }
  return null;
}
