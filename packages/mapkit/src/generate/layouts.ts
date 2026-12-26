// Generator 1.3.0's layout families (docs/plans/maps-2050.md 4.8). 1.2.0 made one picture: bases on a ring, every lane through a hub. solar.io, 2026-10-26: "almost every map is in a star
// configuration. It doesn't change based on most of the sizes, lakes, rivers etc. being configured." A layout is the answer to four questions, asked in this order:
//   which group    (symmetry: the group the whole map is made invariant under; `none` for scattered bases)
//   where the bases stand       (a ring; two columns facing across a divide; scattered)
//   how the lanes join them     (spokes to a hub; a second ring road with no hub; a cross lane to the base facing it; spokes to uneven junctions)
//   what the ground does about it (a river or a ridge along the divide, walls beside the cross lanes, a crater or a lake where the hub would be)
// Everything here is a pure function of (settings, palette), drawn from the 'layout' and 'lines' streams, so nothing in an older version moves.
//
//   star       today's: ring of bases, centre routes to a hub, arcs between neighbours, a river ring about the hub
//   ring       the same ring of bases and the arcs, but no hub: a second, inner road between neighbours runs round a crater or a lake
//   fronts     two sides facing across a divide (a ridge, or a river when the water setting says so); a cross lane to the facing base; arcs along each side and over the ends
//   valley     fronts with a strongly meandering divide (the river valley), alone or twinned into an island strip
//   corridors  fronts with walls beside the cross lanes instead of a divide: each facing pair fights down its own corridor, the arcs go round the outside
//   scatter    no symmetry: bases at blue-noise places, spokes to one or two junctions that are not at the centre, bent arcs between neighbours

import { dmath } from '@threat-command/sim';
import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import { CELL, LAYOUTS, frameOf } from './frame';
import type { Frame, Layout, ResolvedSettings } from './frame';
import { stageRng } from './rng';
import { groupNameOf, orbitOf, snapFor } from './symmetry';
import type { GroupName, SymGroup } from './symmetry';
import { EDGE_MARGIN, MIN_SPACING_PADS, padRadiusOf } from './starts';
import type { Starts } from './starts';

export interface LayoutPlan {
  layout: Layout;
  group: GroupName;
  /** The divided layouts: 0 = the divide runs north-south (a side on the west, a side on the east), 1 = east-west. */
  orient: 0 | 1;
  /** What the divide is made of: a river when the water setting asks for one, else a ridge of cliff. */
  material: 'ridge' | 'river';
}

export const isDivided = (l: Layout): boolean => l === 'fronts' || l === 'valley' || l === 'corridors';
/** A wall or channel: its centre line in world units and its half width. */
export interface Line { pts: PtV0[]; half: number }

/** The default pad radius (the 2050 palette's build list radius 200, plus the margin, times 1.5): what the player-count checks assume when no palette is at hand (the setup screen). */
export const DEFAULT_PAD = (200 + 60) * 1.5;
const dist = (a: readonly number[], b: readonly number[]): number => dmath.hypot((a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number));

/** Why a layout cannot be made for these settings, in words for the player; null when it can. */
export function whyNot(layout: Layout, players: number, size: ResolvedSettings['size'], symmetry: string, pad = DEFAULT_PAD): string | null {
  if (layout === 'star' || layout === 'ring') {
    try { groupNameOf(symmetry, players); } catch (e) { return e instanceof Error ? e.message : String(e); }
    return null;
  }
  if (layout === 'scatter') {
    if (symmetry !== 'auto' && symmetry !== 'none') return 'puts the bases where they fall, so it has no symmetry (use symmetry auto or none)';
    const room = typeof size === 'string' ? { S: 3, M: 4, L: 6, XL: 8 }[size] : 8;
    return players > room ? `needs a larger map for ${players} players (scattered bases need more room than a ring)` : null;
  }
  if (players % 2 !== 0) return `needs an even number of players: two sides face each other (got ${players})`;
  if (symmetry === 'mirror-diag') return 'cannot be mirrored on the diagonal';
  if (symmetry === 'mirror-xy' && players % 4 !== 0) return `mirrored both ways needs 4 or 8 players (got ${players})`;
  const f = frameOf(size, true);
  const m = players / 2;
  const need = (m - 1) * MIN_SPACING_PADS * pad + 2 * (pad + EDGE_MARGIN);
  if (need > f.h) return `needs a larger map for ${players} players (two sides of ${m} bases do not fit in ${f.h} units)`;
  if (layout === 'corridors' && f.w < 3000) return 'needs a Medium map or larger: the walls beside the cross lane need room between the bases';
  return null;
}

/** The layouts that suit a player count, size and symmetry, for `auto` and for the setup screen. */
export function layoutsFor(players: number, size: ResolvedSettings['size'], symmetry = 'auto', pad = DEFAULT_PAD): Layout[] {
  return LAYOUTS.filter((l) => whyNot(l, players, size, symmetry, pad) === null);
}

/** The layout, group, orientation and divide material of settings: a pure function of them and the seed. */
export function planLayout(s: ResolvedSettings, pad = DEFAULT_PAD): LayoutPlan {
  const rng = stageRng(s.seed, 'layout', 0);
  const cands = layoutsFor(s.players, s.size, s.symmetry, pad);
  const pickAt = rng.int(0, Math.max(0, cands.length - 1));
  let layout: Layout;
  if (s.layout === 'auto') layout = (cands[pickAt] ?? 'star') as Layout;
  else {
    const why = whyNot(s.layout, s.players, s.size, s.symmetry, pad);
    if (why !== null) throw new Error(`layout ${s.layout} ${why}`);
    layout = s.layout;
  }
  const material = s.water === 'river' || s.water === 'mixed' ? 'river' : 'ridge';
  const orient = rng.int(0, 1) as 0 | 1;
  const coin = rng.int(0, 2);
  let group: GroupName;
  let o: 0 | 1 = 0;
  if (layout === 'star' || layout === 'ring') group = groupNameOf(s.symmetry, s.players);
  else if (layout === 'scatter') group = 'none';
  else {
    o = orient;
    if (s.symmetry === 'none') group = 'none';
    else if (s.symmetry === 'rotate') group = 'c2';
    else if (s.symmetry === 'mirror-x') { group = 'mx'; o = 0; }
    else if (s.symmetry === 'mirror-y') { group = 'my'; o = 1; }
    else if (s.symmetry === 'mirror-xy') group = 'mxy';
    else if (s.players % 4 === 0) group = 'mxy'; // 4 and 8: every base an image of another under both mirrors, so the bases are as alike as can be
    else if (s.players === 2 && coin === 2) group = o === 0 ? 'mx' : 'my';
    else group = 'c2';
  }
  return { layout, group, orient: o, material };
}

// ── starts

const gridPt = (p: PtV0): PtV0 => [Math.round(p[0] / CELL) * CELL, Math.round(p[1] / CELL) * CELL];

/** Player numbers by `order`, teams on consecutive slots: the tail of `placeStarts` for a layout that numbers its bases its own way. */
function finishStarts(pts: PtV0[], rep: number[], elem: number[], order: number[], s: Pick<ResolvedSettings, 'players' | 'teams'>, padRadius: number): Starts {
  const n = s.players;
  const ring = order.map((i) => pts[i] as PtV0);
  const ringRep = order.map((i) => order.indexOf(rep[i] as number));
  const ringElem = order.map((i) => elem[i] as number);
  const starts: PtV0[] = new Array(n);
  const rr: number[] = new Array(n);
  const ee: number[] = new Array(n);
  const teams: (number | null)[] = new Array(n).fill(null);
  if (s.teams === null) {
    ring.forEach((p, i) => { starts[i] = p; rr[i] = ringRep[i] as number; ee[i] = ringElem[i] as number; });
  } else {
    let slot = 0;
    const slotOfPlayer = new Map<number, number>();
    s.teams.forEach((team, ti) => team.forEach((p) => { slotOfPlayer.set(p, slot++); teams[p - 1] = ti; }));
    const playerOfSlot: number[] = new Array(n);
    for (const [p, sl] of slotOfPlayer) playerOfSlot[sl] = p - 1;
    ring.forEach((p, sl) => { starts[playerOfSlot[sl] as number] = p; });
    ring.forEach((_, sl) => { const pi = playerOfSlot[sl] as number; rr[pi] = playerOfSlot[ringRep[sl] as number] as number; ee[pi] = ringElem[sl] as number; });
  }
  return { starts, rep: rr, elem: ee, teams, padRadius };
}

const inBounds = (pts: readonly PtV0[], f: Frame, edge: number, minSp: number): boolean => {
  for (const p of pts) if (p[0] < edge || p[0] > f.w - edge || p[1] < edge || p[1] > f.h - edge) return false;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (dist(pts[i] as PtV0, pts[j] as PtV0) < minSp) return false;
  return true;
};

/** Two columns of bases facing across the middle: `m = players / 2` on each side, evenly spaced along it (so every base has the same nearest neighbour), the second side the first's image. */
export function placeStartsDivided(plan: LayoutPlan, g: SymGroup, f: Frame, palette: MapPaletteV0, rng: Rng, s: Pick<ResolvedSettings, 'players' | 'teams'>, areaScale: number): Starts {
  const pad = padRadiusOf(palette, areaScale);
  const minSp = MIN_SPACING_PADS * pad;
  const edge = pad + EDGE_MARGIN;
  const n = s.players;
  const m = n / 2;
  const A = plan.orient === 0 ? f.w : f.h;
  const L = plan.orient === 0 ? f.h : f.w;
  const world = (u: number, v: number): PtV0 => (plan.orient === 0 ? [u, v] : [v, u]);
  const snap = snapFor(g);
  const wild = g.name === 'none';
  const corridors = plan.layout === 'corridors';
  let pts: PtV0[] | null = null;
  let rep: number[] = [];
  let elem: number[] = [];
  for (let attempt = 0; attempt < 80 && pts === null; attempt++) {
    const wide = attempt >= 40;
    const u0 = Math.max(edge, rng.real(wide ? 0.12 : 0.14, wide ? 0.32 : 0.27) * A);
    const stagger = (g.name === 'mxy' || corridors ? 0 : 1) * rng.real(0, 0.05) * A;
    const spread = corridors ? 1 : rng.real(0.82, 1);
    const shift = rng.real(-0.2, 0.2);
    const vs: number[] = [];
    if (m === 1) vs.push(L / 2 + (corridors || g.name === 'mxy' ? 0 : shift) * L);
    else for (let j = 0; j < m; j++) vs.push(L / 2 + (j + 0.5 - m / 2) * (L / m) * spread);
    const left: PtV0[] = vs.map((v, j) => gridPt(world(u0 + (j % 2) * stagger, v)));
    const made: PtV0[] = [];
    const reps: number[] = [];
    const elems: number[] = [];
    if (wild) {
      left.forEach((p) => { reps.push(made.length); elems.push(0); made.push(p); });
      for (const p of left) {
        const u = plan.orient === 0 ? p[0] : p[1];
        const v = plan.orient === 0 ? p[1] : p[0];
        reps.push(made.length); elems.push(0);
        made.push(gridPt(world(A - u + rng.real(-0.012, 0.012) * A, v + rng.real(-0.012, 0.012) * L)));
      }
    } else {
      const seeds = g.name === 'mxy' ? left.filter((p) => (plan.orient === 0 ? p[1] : p[0]) < L / 2) : left;
      for (const r of seeds) {
        const orb = orbitOf(g, r, snap);
        const base = made.length;
        for (const o of orb) { made.push(o.p); reps.push(base); elems.push(o.k); }
      }
    }
    if (made.length !== n || !inBounds(made, f, edge, minSp)) continue;
    pts = made; rep = reps; elem = elems;
  }
  if (pts === null) throw new Error(`size ${f.cellsX} cells cannot hold ${n} players in two facing sides with room for their bases (pads ${pad} apart by ${MIN_SPACING_PADS}x); use a larger size`);
  // numbering: the first side from one end to the other, then the second back again, so a team of consecutive numbers holds one side
  const sideOf = (p: PtV0): number => ((plan.orient === 0 ? p[0] : p[1]) < A / 2 ? 0 : 1);
  const vOf = (p: PtV0): number => (plan.orient === 0 ? p[1] : p[0]);
  const order = pts.map((_, i) => i).sort((a, b) => {
    const pa = (pts as PtV0[])[a] as PtV0;
    const pb = (pts as PtV0[])[b] as PtV0;
    const sa = sideOf(pa);
    const sb = sideOf(pb);
    return sa !== sb ? sa - sb : sa === 0 ? vOf(pa) - vOf(pb) || a - b : vOf(pb) - vOf(pa) || a - b;
  });
  return finishStarts(pts, rep, elem, order, s, pad);
}

/** Blue-noise bases: each new base is the best of a few random candidates (the farthest from those placed), so they are spread but not on any curve. */
export function placeStartsScatter(f: Frame, palette: MapPaletteV0, rng: Rng, s: Pick<ResolvedSettings, 'players' | 'teams'>, areaScale: number): Starts {
  const pad = padRadiusOf(palette, areaScale);
  const minSp = MIN_SPACING_PADS * pad;
  const edge = pad + EDGE_MARGIN;
  const n = s.players;
  let pts: PtV0[] | null = null;
  for (let attempt = 0; attempt < 120 && pts === null; attempt++) {
    const cand: PtV0[] = [];
    const K = attempt < 40 ? 8 : attempt < 80 ? 14 : 40;
    for (let i = 0; i < n; i++) {
      let best: PtV0 | null = null;
      let bestD = -1;
      for (let k = 0; k < K; k++) {
        const p = gridPt([rng.real(edge, f.w - edge), rng.real(edge, f.h - edge)]);
        const d = cand.length === 0 ? rng.real(0, 1) : Math.min(...cand.map((q) => dist(p, q)));
        if (d > bestD) { bestD = d; best = p; }
      }
      cand.push(best as PtV0);
    }
    if (inBounds(cand, f, edge, minSp * (attempt < 80 ? 1.1 : 1))) pts = cand;
  }
  if (pts === null) throw new Error(`size ${f.cellsX} cells cannot hold ${n} scattered bases with room for their pads (${pad} apart by ${MIN_SPACING_PADS}x); use a larger size`);
  const ang = (p: PtV0): number => { const a = dmath.atan2(p[1] - f.h / 2, p[0] - f.w / 2); return a < 0 ? a + 2 * Math.PI : a; };
  const P: PtV0[] = pts;
  const order = P.map((_, i) => i).sort((a, b) => ang(P[a] as PtV0) - ang(P[b] as PtV0) || a - b);
  return finishStarts(P, P.map((_, i) => i), P.map(() => 0), order, s, pad);
}

// ── lines: the divide, the walls beside the cross lanes

const samePoly = (a: readonly PtV0[], b: readonly PtV0[]): boolean => {
  const fa = a[0] as PtV0; const la = a[a.length - 1] as PtV0; const fb = b[0] as PtV0; const lb = b[b.length - 1] as PtV0;
  return (dist(fa, fb) < 3 && dist(la, lb) < 3 && dist(a[a.length >> 1] as PtV0, b[b.length >> 1] as PtV0) < 3) || (dist(fa, lb) < 3 && dist(la, fb) < 3 && dist(a[a.length >> 1] as PtV0, b[b.length >> 1] as PtV0) < 3);
};

/** The lines and their images under the group, each once. */
export function closeLines(g: SymGroup, lines: readonly Line[]): Line[] {
  const out: Line[] = [];
  for (const l of lines) for (let k = 0; k < g.order; k++) {
    const pts = l.pts.map((p) => { const q = g.apply(k, p); return [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10] as PtV0; });
    if (!out.some((o) => samePoly(o.pts, pts))) out.push({ pts, half: l.half });
  }
  return out;
}

/** Distance from a point to the nearest of some lines. */
export function distToLines(lines: readonly Line[], x: number, y: number): number {
  let best = Infinity;
  for (const l of lines) {
    const p = l.pts;
    for (let i = 0; i + 1 < p.length; i++) {
      const a = p[i] as PtV0; const b = p[i + 1] as PtV0;
      const vx = b[0] - a[0]; const vy = b[1] - a[1];
      const l2 = vx * vx + vy * vy;
      const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - a[0]) * vx + (y - a[1]) * vy) / l2));
      const ex = x - (a[0] + vx * t); const ey = y - (a[1] + vy * t);
      const d = ex * ex + ey * ey;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

const SAMPLES = 56;

/**
 * The divide of fronts and valley: a curve across the map between the two sides, as `u = A/2 + a(v)`. Under a rotation it is a single S-shaped curve through the centre (`a` odd) or
 * a pair that frame an island strip; under a mirror it is either the straight axis or a pair either side of it. The amplitude shrinks until the whole curve (and its bank) keeps clear of
 * every base.
 */
export function dividerLines(plan: LayoutPlan, g: SymGroup, f: Frame, st: Starts, rng: Rng, half: number): Line[] {
  const A = plan.orient === 0 ? f.w : f.h;
  const L = plan.orient === 0 ? f.h : f.w;
  const world = (u: number, v: number): PtV0 => (plan.orient === 0 ? [u, v] : [v, u]);
  const mirror = g.name === 'mx' || g.name === 'my' || g.name === 'mxy';
  const valley = plan.layout === 'valley';
  const amp0 = (valley ? rng.real(0.05, 0.11) : rng.real(0.012, 0.04)) * A; // fronts and the divide of corridors are mild
  const double = rng.int(0, 2) === 0;
  const d0 = rng.real(0.09, 0.14) * A;
  const k1 = rng.int(1, 2);
  const k2 = rng.int(2, 4);
  const c2 = rng.real(0, 0.6);
  const ph1 = rng.real(0, 2 * Math.PI);
  const ph2 = rng.real(0, 2 * Math.PI);
  const clear = (lines: readonly Line[]): boolean => st.starts.every((p) => distToLines(lines, p[0], p[1]) >= st.padRadius + half + 90);
  const build = (k: number): Line[] => {
    const pts: PtV0[] = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const v = (L * i) / SAMPLES;
      const t = v / L;
      let a: number;
      if (double) {
        const w = (dmath.sin(k1 * Math.PI * t + ph1) + c2 * dmath.sin(k2 * Math.PI * t + ph2)) / (1 + c2);
        a = d0 + w * Math.min(amp0 * k, d0 - 0.03 * A);
      } else if (mirror) a = 0;
      else {
        // odd about the middle, so the curve is its own image under a half turn
        a = ((dmath.sin(Math.PI * (2 * t - 1)) + c2 * dmath.sin(k2 * Math.PI * (2 * t - 1))) / (1 + c2)) * amp0 * k * (valley ? 1 : 0.6);
      }
      pts.push(world(Math.round((A / 2 + a) * 10) / 10, Math.round(v * 10) / 10));
    }
    return closeLines(g, [{ pts, half }]);
  };
  for (const k of [1, 0.75, 0.5, 0.3, 0.15, 0]) {
    const lines = build(k);
    if (clear(lines)) return lines;
  }
  return build(0);
}

/** The walls of the corridors: beside each cross lane, between the bases' columns. */
export function railLines(plan: LayoutPlan, g: SymGroup, f: Frame, st: Starts, rng: Rng, half: number): Line[] {
  const A = plan.orient === 0 ? f.w : f.h;
  const L = plan.orient === 0 ? f.h : f.w;
  const world = (u: number, v: number): PtV0 => (plan.orient === 0 ? [u, v] : [v, u]);
  const uOf = (p: PtV0): number => (plan.orient === 0 ? p[0] : p[1]);
  const m = st.starts.length / 2;
  const sideU = Math.max(...st.starts.map((p) => (uOf(p) < A / 2 ? uOf(p) : A - uOf(p))));
  const ua = sideU + st.padRadius + 140;
  const gap = rng.real(0.15, 0.2) * L;
  const levels: number[] = [];
  if (m === 1) levels.push(L / 2 - gap, L / 2 + gap);
  else for (let j = 1; j < m; j++) levels.push(L / 2 + (j - m / 2) * (L / m));
  if (A - 2 * ua < 500) return [];
  const lines: Line[] = levels.map((v) => ({ pts: [world(ua, v), world(A * 0.5, v + rng.real(-0.012, 0.012) * L), world(A - ua, v)].map((p) => [Math.round(p[0]), Math.round(p[1])] as PtV0), half }));
  return closeLines(g, lines);
}

/** A wandering line across the map for the scattered layout's river: a few random harmonics between two edge points, kept clear of every base. */
export function wanderLine(f: Frame, st: Starts, rng: Rng, half: number): Line[] {
  for (let attempt = 0; attempt < 40; attempt++) {
    const horizontal = rng.int(0, 1) === 0;
    const lo = rng.real(0.25, 0.75);
    const hi = rng.real(0.25, 0.75);
    const k1 = rng.real(1, 2.2);
    const ph = rng.real(0, 2 * Math.PI);
    const amp = rng.real(0.03, 0.1);
    const pts: PtV0[] = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const t = i / SAMPLES;
      const across = lo + (hi - lo) * t + amp * dmath.sin(2 * Math.PI * k1 * t + ph) * dmath.sin(Math.PI * t);
      const a = Math.min(0.98, Math.max(0.02, across));
      pts.push(horizontal ? [Math.round(f.w * t * 10) / 10, Math.round(f.h * a * 10) / 10] : [Math.round(f.w * a * 10) / 10, Math.round(f.h * t * 10) / 10]);
    }
    const lines = [{ pts, half }];
    if (st.starts.every((p) => distToLines(lines, p[0], p[1]) >= st.padRadius + half + 100)) return lines;
  }
  return [];
}
