// Stage 9, resources (docs/plans/maps-2050.md 4.3): supply sites by palette role, most important first (AoE2's rule).
//   mains        just outside each base's build-list footprint, at +-40 degrees from the direction to the centre (`resources`: low 1, standard 2, high 3)
//   expansions   `expansions` per start, on its lanes: the centre lane (twice), and the arcs on either side of it
//   contested    the centre ring and, on standard and high, the middle of an arc (and of an outer arc on high)
// Everything is the orbit of one representative's site, so every start has the same supply path distances by construction (the analyser measures it anyway).

import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import { OBJECTIVE_RULES } from '../analyze/objectives';
import type { ArmedReservation } from './armedSites';
import type { Rng } from '@threat-command/sim';
import { along, lengthOf } from './lanes';
import type { ArcPair, LaneGraph } from './lanes';
import type { ObjectSink } from './objects';
import type { ResolvedSettings } from './frame';
import type { SymGroup } from './symmetry';
import type { Starts } from './starts';
import type { RiverPlan } from './river';
import { LANE_HALF } from './lanes';
import { MAIN_BACK_ENEMIES_MIN, MAIN_BACK_ENEMIES_TARGET, MAIN_CLEAR_MIN, MAIN_CLEAR_TARGET, MAIN_FAN, MAIN_FAN_WIDE, MAIN_GATE_ANGLE_MIN, MAIN_GATE_ANGLE_TARGET, MAIN_NAME, MAIN_PASS_MIN, MAIN_PASS_TARGET, MAIN_SEPARATION, angleBetween, backOf, dist2, distToPolyline, gateAngle, gatesOf } from './supplyMetrics';

const COS40 = 0.766044443118978;
const SIN40 = 0.642787609686539;
const r1 = (n: number): number => Math.round(n);
/** Offset of a site from its lane's centre line; inside the cleared floor. */
export const SITE_OFFSET = 30;

/** A point `d` along a polyline offset sideways: positive is to the right of the direction of travel. */
export function beside(poly: readonly PtV0[], d: number, side: number): PtV0 {
  const { p, t } = along(poly, d);
  return [r1(p[0] + t[1] * side), r1(p[1] - t[0] * side)];
}

/** The sites along a cross lane (fraction of its length, side), in the order the expansions take them. The river runs about the middle, the contested sites are there. */
const DIVIDED_SITES: readonly [number, number][] = [[0.2, 1], [0.3, -1], [0.38, 1], [0.12, -1], [0.26, 1]];

/** A site must keep this far (beyond the river's half width) from the river's centre line: off the water, off the bank, with room for harvesters. */
const RIVER_CLEAR = 70;
const nearRiver = (river: RiverPlan | null, p: PtV0): boolean => river !== null && river.dist(p[0], p[1]) < river.width * 0.5 + RIVER_CLEAR;

/** `beside`, slid along the route (alternately toward each end) until it is off the river; the first free spot, or the original when none is within 250 units. */
function besideDry(poly: readonly PtV0[], d: number, side: number, river: RiverPlan | null): PtV0 {
  const first = beside(poly, d, side);
  if (!nearRiver(river, first)) return first;
  const len = lengthOf(poly);
  for (let step = 20; step <= 250; step += 20) {
    for (const sgn of [-1, 1]) {
      const dd = d + sgn * step;
      if (dd < len * 0.08 || dd > len * 0.92) continue;
      const p = beside(poly, dd, side);
      if (!nearRiver(river, p)) return p;
    }
  }
  return first;
}

const SITE_SEPARATION = 100;
const AXIS_STEPS: readonly PtV0[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

/** Shift the representative, not the image that happens to be blocked. If no safe slide exists, keep the site and let objective verification fall back. */
export function slideReservedSite(first: PtV0, poly: readonly PtV0[], side: number, sink: ObjectSink, reserve: readonly ArmedReservation[], ok: (p: PtV0) => boolean, opts: { occupied?: readonly PtV0[]; ringRadius?: number | undefined } = {}): PtV0 {
  if (!reserve.length) return first;
  const clear = (images: readonly PtV0[]): boolean => images.every((q) => reserve.every((r) => dist2(q, r.pos) >= OBJECTIVE_RULES.supplyGap + r.radius));
  const original = sink.orbitPositions(first);
  if (clear(original)) return first;
  const { g } = sink;
  const { occupied = [], ringRadius } = opts;
  const fixes = (k: number, p: PtV0): boolean => {
    const q = g.apply(k, p);
    return r1(q[0]) === r1(p[0]) && r1(q[1]) === r1(p[1]);
  };
  const stabilizer = g.elems.map((_, k) => fixes(k, first));
  const safe = (p: PtV0): boolean => {
    const images = sink.orbitPositions(p);
    return images.length === original.length && clear(images)
      && stabilizer.every((fixed, k) => fixed === fixes(k, p))
      && images.every((q, i) => q[0] >= 0 && q[1] >= 0 && q[0] <= 2 * g.cx && q[1] <= 2 * g.cy && ok(q)
        && occupied.every((o) => dist2(o, q) >= SITE_SEPARATION)
        && images.slice(0, i).every((o) => dist2(o, q) >= SITE_SEPARATION));
  };
  const len = lengthOf(poly);
  let at = 0;
  let best = Infinity;
  let walked = 0;
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1]!;
    const b = poly[i]!;
    const d = dist2(a, b);
    if (d === 0) continue;
    const frac = Math.max(0, Math.min(1, ((first[0] - a[0]) * (b[0] - a[0]) + (first[1] - a[1]) * (b[1] - a[1])) / (d * d)));
    const gap = dist2(first, [a[0] + frac * (b[0] - a[0]), a[1] + frac * (b[1] - a[1])]);
    if (gap < best) { best = gap; at = walked + d * frac; }
    walked += d;
  }
  for (let step = 20; step <= 240; step += 20) for (const sign of [-1, 1]) {
    const d = at + sign * step;
    if (d < len * 0.08 || d > len * 0.92) continue;
    const p = beside(poly, d, side);
    if (safe(p)) return p;
  }
  if (ringRadius !== undefined) {
    // The hub has no owning lane. Try its original ring before stepping outward.
    const centre = poly[0]!;
    const bearing = dmath.atan2(first[1] - centre[1], first[0] - centre[0]);
    for (let step = 0; step <= 240; step += 20) for (let deg = 5; deg <= 180; deg += 5) for (const sign of [-1, 1]) {
      const a = bearing + sign * deg * dmath.PI / 180;
      const p: PtV0 = [r1(centre[0] + (ringRadius + step) * dmath.cos(a)), r1(centre[1] + (ringRadius + step) * dmath.sin(a))];
      if (safe(p)) return p;
    }
  } else if (stabilizer.slice(1).some(Boolean)) {
    // A lane can leave the mirror axis immediately. Search along the fixed line instead.
    const axes = AXIS_STEPS.filter(([dx, dy]) => g.elems.every(({ a, b, c, d }, k) => !stabilizer[k] || (a * dx + b * dy === dx && c * dx + d * dy === dy)));
    for (let step = 10; step <= 360; step += 10) for (const [dx, dy] of axes) {
      const p: PtV0 = [first[0] + dx * step, first[1] + dy * step];
      if (safe(p)) return p;
    }
  }
  return first;
}

/** A site on an arc from fraction `f0`, stepped by `df` until it is a pad, a rim and a lane's width from every start (an arc leaves its own base's rim close by). */
function clearAlong(poly: readonly PtV0[], f0: number, df: number, side: number, st: Starts, river: RiverPlan | null = null): PtV0 {
  const len = lengthOf(poly);
  let p = beside(poly, len * f0, side);
  for (let f = f0; f > 0.1 && f < 0.9; f += df) {
    p = beside(poly, len * f, side);
    if (st.starts.every((sp) => Math.sqrt((p[0] - sp[0]) * (p[0] - sp[0]) + (p[1] - sp[1]) * (p[1] - sp[1])) >= st.padRadius + 130) && !nearRiver(river, p)) break;
  }
  return p;
}

/** The starts that stand for their orbit: every start for a Wild map, otherwise the representatives (the sink copies each item to its images). */
export function reps(g: SymGroup, n: number, st: Starts): number[] {
  return g.order === 1 ? Array.from({ length: n }, (_, i) => i) : st.rep.map((r, i) => (r === i ? i : -1)).filter((i) => i >= 0);
}

export function arcsOf(lg: LaneGraph, start: number): { next: ArcPair | undefined; prev: ArcPair | undefined } {
  return { next: lg.arcs.find((a) => a.from === start), prev: lg.arcs.find((a) => a.to === start) };
}

/**
 * 1.4.0: where a base's own supply goes. A base's gates are the places its lanes touch its start area; its back is the middle of the widest gap between them (opposite the way
 * out in the usual picture of gates on one side). The sites stand there at the radius they always had (just outside the build list's footprint, inside the start area), fanned
 * `MAIN_FAN` degrees either side (standard; low is one site straight behind; high adds a third). Candidates are tried from the back outward, then at a smaller radius, and the first
 * that meets the generator's aim is taken (else the one nearest the gate's bars): clear of every lane and road and of the way to the sites' own base, off the armies' ways between the
 * other bases (the straight lines between them stand for those), away from every gate and from the enemies. Drawn for each representative and copied by the group; a base the group
 * maps onto itself (a mirror through it) is judged by its worst image. Each main is named `MainSupply<player>-<n>` so the gate finds it.
 */
function backMains(g: SymGroup, palette: MapPaletteV0, st: Starts, lg: LaneGraph, s: ResolvedSettings, sink: ObjectSink, reach: number, sites: PtV0[]): void {
  const n = st.starts.length;
  const unitAt = (deg: number): [number, number] => [dmath.cos((deg * dmath.PI) / 180), dmath.sin((deg * dmath.PI) / 180)];
  const fans: number[] = s.resources === 'low' ? [0] : s.resources === 'standard' ? [MAIN_FAN, -MAIN_FAN] : [0, MAIN_FAN_WIDE, -MAIN_FAN_WIDE];
  const want = fans.length;
  const devs: number[] = [0];
  for (let d = 5; d <= 180; d += 5) devs.push(d, -d);
  const radii = [reach, reach - 30, reach - 60];
  const lanePts = lg.lanes.map((l) => l.points);
  const named = new Map<number, number>();
  for (const i of reps(g, n, st)) {
    const s0 = st.starts[i] as PtV0;
    const gates = gatesOf(s0, lanePts, st.padRadius);
    const unitTo = (p: readonly number[]): PtV0 | null => { const d = dist2(p, s0); return d === 0 ? null : [((p[0] as number) - s0[0]) / d, ((p[1] as number) - s0[1]) / d]; };
    const aimDir = unitTo(lg.aim?.[i] ?? lg.centre) ?? [1, 0];
    const back = backOf(gates) ?? [-aimDir[0], -aimDir[1]];
    const foesList: PtV0[] = [];
    st.starts.forEach((p, j) => { if (j === i || (st.teams[i] !== null && st.teams[j] === st.teams[i])) return; const u = unitTo(p); if (u !== null) foesList.push(u); });
    const fx = foesList.reduce((a, v) => a + v[0], 0) / Math.max(1, foesList.length);
    const fy = foesList.reduce((a, v) => a + v[1], 0) / Math.max(1, foesList.length);
    const fl = dmath.hypot(fx, fy);
    const foes: PtV0 | null = fl < 0.15 ? null : [fx / fl, fy / fl];
    const here: PtV0[] = [];
    // below 1: the worst of what the gate holds, as a fraction of its bar; from 1 up, all of the gate's bars are met and the rest is how near the generator's aim it is (2 = all met)
    const score = (p: PtV0): number => {
      const v = unitTo(p) as PtV0;
      let clear = Infinity;
      for (const r of lg.routes) clear = Math.min(clear, distToPolyline(p, r.pts));
      // the way from the base to the site must not cross a lane either
      let way = Infinity;
      for (let k = 1; k < 8; k++) {
        const q: PtV0 = [s0[0] + ((p[0] - s0[0]) * k) / 8, s0[1] + ((p[1] - s0[1]) * k) / 8];
        for (const r of lg.routes) way = Math.min(way, distToPolyline(q, r.pts));
      }
      const aGate = gateAngle(v, gates);
      const aFoe = foes === null ? 180 : angleBetween(v, foes);
      // the armies' ways between the other bases are taken as the straight lines between them
      let pass = Infinity;
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (a !== i && b !== i) pass = Math.min(pass, distToPolyline(p, [st.starts[a] as PtV0, st.starts[b] as PtV0]));
      const gate = Math.min(clear / MAIN_CLEAR_MIN, way / (LANE_HALF + 10), pass / MAIN_PASS_MIN, aGate / MAIN_GATE_ANGLE_MIN, aFoe / MAIN_BACK_ENEMIES_MIN);
      const aim = Math.min(clear / MAIN_CLEAR_TARGET, pass / MAIN_PASS_TARGET, aGate / MAIN_GATE_ANGLE_TARGET, aFoe / MAIN_BACK_ENEMIES_TARGET);
      return gate < 1 ? gate : 1 + Math.min(1, aim);
    };
    const back0 = dmath.atan2(back[1], back[0]);
    const cb = dmath.cos(back0);
    const sb = dmath.sin(back0);
    for (const fan of fans) {
      if (here.length >= want) break;
      let best: { p: PtV0; sc: number; orbit: PtV0[] } | null = null;
      for (const rad of radii) for (const dv of devs) {
        if (best !== null && best.sc >= 2) break;
        const [c, sn] = unitAt(fan + dv);
        const p: PtV0 = [r1(s0[0] + rad * (cb * c - sb * sn)), r1(s0[1] + rad * (sb * c + cb * sn))];
        const orbit = sink.orbitPositions(p);
        const mine = orbit.filter((q) => dist2(q, s0) < rad + 5);
        // not on a site already there (its own mirror image, or another fan), and not within a dock's room of one
        if (mine.some((q) => here.some((h) => dist2(q, h) < MAIN_SEPARATION))) continue;
        if (mine.length > want - here.length) continue;
        if (mine.some((q, a) => mine.some((o, b) => b > a && dist2(q, o) < MAIN_SEPARATION))) continue;
        // a base the group maps onto itself gets the images too: the worst of them counts
        const sc = Math.min(...mine.map((q) => score(q)));
        if (best === null || sc > best.sc) best = { p, sc, orbit };
      }
      if (best === null) continue;
      const first = sink.list.length;
      sites.push(...sink.addOrbit(palette.supply.main, best.p, 'neutral'));
      // each copy is named for the start it stands in
      for (let k = first; k < sink.list.length; k++) {
        const o = sink.list[k] as { pos: PtV0; name: string | null };
        let near = 0; let nd = Infinity;
        st.starts.forEach((p, j) => { const d = dist2(p, o.pos); if (d < nd) { nd = d; near = j; } });
        const seq = (named.get(near) ?? 0) + 1;
        named.set(near, seq);
        o.name = `${MAIN_NAME}${near + 1}-${seq}`;
      }
      here.push(...best.orbit.filter((q) => dist2(q, s0) < reach + 5));
    }
  }
}

export function placeResources(g: SymGroup, palette: MapPaletteV0, st: Starts, lg: LaneGraph, s: ResolvedSettings, rng: Rng, sink: ObjectSink, river: RiverPlan | null = null, areaScale = 1, back = false, fixedRing = false, reserve: readonly ArmedReservation[] = []): PtV0[] {
  const sites: PtV0[] = [];
  const reach = palette.starts.buildListRadius * areaScale + 20; // just outside the footprint (1.2.0: of the AI's build list, in the larger base)
  const n = st.starts.length;
  if (back) backMains(g, palette, st, lg, s, sink, reach, sites);
  else for (const i of reps(g, n, st)) {
    const s0 = st.starts[i] as PtV0;
    const goal = lg.aim?.[i] ?? lg.centre;
    const dx = goal[0] - s0[0];
    const dy = goal[1] - s0[1];
    const l = Math.sqrt(dx * dx + dy * dy);
    const ux = dx / l;
    const uy = dy / l;
    const angles: number[] = s.resources === 'low' ? [1] : s.resources === 'standard' ? [1, -1] : [1, -1, 0];
    for (const sgn of angles) {
      // sgn 0 is the third site, straight behind the base
      const vx = sgn === 0 ? -ux : ux * COS40 - sgn * uy * SIN40;
      const vy = sgn === 0 ? -uy : uy * COS40 + sgn * ux * SIN40;
      sites.push(...sink.addOrbit(palette.supply.main, [r1(s0[0] + vx * reach), r1(s0[1] + vy * reach)], 'neutral'));
    }
  }
  const rawSites = [...sites];
  const requests: { p: PtV0; lane: readonly PtV0[]; side: number; ringRadius: number | undefined; end: number }[] = [];
  const add = (p: PtV0, lane: readonly PtV0[], side: number, ringRadius?: number): void => {
    if (reserve.length === 0) {
      sites.push(...sink.addOrbit(palette.supply.expansion, p, 'neutral'));
      return;
    }
    rawSites.push(...sink.orbitPositions(p));
    requests.push({ p, lane, side, end: rawSites.length, ringRadius });
  };
  const placeRequested = (): PtV0[] => {
    for (const { p, lane, side, ringRadius, end } of requests) {
      const safe = (q: PtV0): boolean => !nearRiver(river, q)
        && st.starts.every((start) => dist2(start, q) >= Math.min(dist2(start, p), st.padRadius + 100));
      // Later originals may stay put. Give a moved dock room even if none of them can slide.
      const occupied = [...sites, ...rawSites.slice(end)];
      sites.push(...sink.addOrbit(palette.supply.expansion, slideReservedSite(p, lane, side, sink, reserve, safe, { occupied, ringRadius }), 'neutral'));
    }
    return sites;
  };
  // expansions. On a Wild map the lanes differ in length, so a site is a fixed DISTANCE along its lane (the same for every start) and not a fraction of it
  const wild = g.order === 1;
  // 1.3.0: bases that are not all images of one another (6 players on two sides) get a site a fixed distance along their lane, like a Wild map, so the distances agree
  const fixed = wild || n > g.order;
  const divided = lg.layout === 'fronts' || lg.layout === 'valley' || lg.layout === 'corridors';
  const minCentre = Math.min(...lg.centerRoutes.map((r) => lengthOf(r)));
  const minArc = lg.arcs.length === 0 ? 0 : Math.min(...lg.arcs.map((a) => lengthOf(a.inner)));
  for (let k = 1; k <= s.expansions; k++) {
    for (const i of reps(g, n, st)) {
      const centreRoute = lg.centerRoutes[i] as PtV0[];
      const cl = lengthOf(centreRoute);
      const { next, prev } = arcsOf(lg, i);
      let p: PtV0;
      let route = centreRoute;
      let offset = SITE_OFFSET;
      // 1.3.0: a cross lane runs all the way to the facing base and the ring layout's inner road runs between two bases, so a site is a shorter way along them
      const fz = lg.layout === 'fronts' || lg.layout === 'valley' || lg.layout === 'corridors' ? 0.55 : 1;
      const cf = (f: number): number => (fixed ? (minCentre * f * (fixedRing && lg.layout === 'ring' && f < 0.5 ? 0.62 : 1)) : cl * (lg.layout === 'ring' ? (f < 0.5 ? f * 0.62 : f) : f * fz));
      const af = (a: ArcPair, f: number): number => (fixed ? (minArc * f) / lengthOf(a.inner) : f);
      if (divided) {
        // two sides facing: every site is on the base's own cross lane (the same stretch of lane for every base, whatever its neighbours), alternately either side of it
        const [f, side] = DIVIDED_SITES[(k - 1) % DIVIDED_SITES.length] as [number, number];
        offset = side * SITE_OFFSET;
        p = besideDry(centreRoute, fixed ? minCentre * f : cl * f, offset, river);
      } else if (k === 1) p = besideDry(centreRoute, cf(0.45), SITE_OFFSET, river);
      else if (k === 2 && next) { route = next.inner; p = clearAlong(route, af(next, 0.16), 0.02, offset, st, river); }
      else if (k === 3 && prev) { route = prev.inner; p = clearAlong(route, 1 - af(prev, 0.16), -0.02, offset, st, river); }
      else if (k === 4) { offset = -SITE_OFFSET; p = besideDry(centreRoute, cf(0.72), offset, river); }
      else { offset = (k % 2 === 0 ? 1 : -1) * SITE_OFFSET; p = besideDry(centreRoute, cf(0.3 + 0.1 * k), offset, river); }
      add(p, route, offset);
    }
  }
  // contested: a ring about the centre, then the middle of an arc. A Wild map has none: every site belongs to its own start, so the shares are equal by count
  const th = rng.real(0, dmath.TWO_PI);
  if (wild) return placeRequested();
  const ringR = 120 + 6 * n;
  if (lg.hub === false) {
    // no hub to fight over: the contested sites are the middle of every cross lane (or inner road), on either side of it
    for (const i of reps(g, n, st)) {
      const route = lg.centerRoutes[i] as PtV0[];
      for (const side of [SITE_OFFSET, -SITE_OFFSET]) {
        const p = besideDry(route, lengthOf(route) / 2, side, river);
        if (!nearRiver(river, p)) add(p, route, side);
      }
    }
  } else {
    const [x, y] = lg.centre;
    const dx = dmath.cos(th);
    const dy = dmath.sin(th);
    const p: PtV0 = [r1(x + ringR * dx), r1(y + ringR * dy)];
    // Try the original radial slide before looking around the ring.
    add(p, [lg.centre, [x + (ringR + 280) * dx, y + (ringR + 280) * dy]], 0, ringR);
  }
  if (s.resources !== 'low' && !divided) {
    // the middle of every arc; an arc that is the image of one already done (its site is there) is skipped, so each ORBIT of arcs gets one site
    const seen = (p: PtV0): boolean => (reserve.length ? rawSites : sites).some((q) => Math.abs(q[0] - p[0]) <= 4 && Math.abs(q[1] - p[1]) <= 4);
    for (const a of lg.arcs) {
      const p = besideDry(a.inner, lengthOf(a.inner) / 2, SITE_OFFSET, river);
      if (!seen(p)) add(p, a.inner, SITE_OFFSET);
      if (s.resources === 'high' && a.outer) {
        const q = besideDry(a.outer, lengthOf(a.outer) / 2, SITE_OFFSET, river);
        if (!seen(q)) add(q, a.outer, SITE_OFFSET);
      }
    }
  }
  return placeRequested();
}
