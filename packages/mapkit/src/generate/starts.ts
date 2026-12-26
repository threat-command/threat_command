// Stage 2, starts (docs/plans/maps-2050.md 4.3). One start per orbit of the symmetry group on a ring about the centre (0.60 to 0.72 of the inscribed radius), team mates adjacent on
// the ring. Each start reserves a base pad that later stages keep flat, buildable and free of props: a disc of radius `buildListRadius + PAD_MARGIN` (the AI plan's whole build list
// must fit on buildable ground, 2.2). Wild maps (`symmetry: none`) place the starts one by one with a minimum spacing instead.

import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { Rng } from '@threat-command/sim';
import { PAD_MARGIN } from '../geometry';
import { CELL } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import { orbitOf, snapFor } from './symmetry';
import type { SymGroup } from './symmetry';
import { chooseSpreadStart, routeTowerMargin, towerPairMinOf } from './startSpread';

export { PAD_MARGIN };
/** The least distance between two starts, in pad radii, and from a start to the map edge (pad radius plus this margin). */
export const MIN_SPACING_PADS = 3;
export const EDGE_MARGIN = 100;

export interface Starts {
  /** In player order: player p (1-based) is `starts[p - 1]`. */
  starts: PtV0[];
  /** The start the position is the image of (its orbit representative), and the element of G that maps the representative to it. */
  rep: number[];
  elem: number[];
  /** Team index per player, or null. */
  teams: (number | null)[];
  padRadius: number;
}

const polar = (g: SymGroup, r: number, th: number): PtV0 => [g.cx + r * dmath.cos(th), g.cy + r * dmath.sin(th)];

/** The base pad radius of a palette at a start-area scale (1.2.0: 1.5): the build list's radius plus the margin, times the scale. */
export const padRadiusOf = (palette: MapPaletteV0, areaScale = 1): number => (palette.starts.buildListRadius + PAD_MARGIN) * areaScale;

export function placeStarts(g: SymGroup, f: Frame, palette: MapPaletteV0, rng: Rng, s: Pick<ResolvedSettings, 'players' | 'teams'>, areaScale = 1, spread = false, towerWindow = false): Starts {
  const padRadius = padRadiusOf(palette, areaScale);
  const minSpacing = MIN_SPACING_PADS * padRadius;
  const edge = padRadius + EDGE_MARGIN;
  const snap = snapFor(g);
  const grid = (p: PtV0): PtV0 => [Math.round(p[0] / CELL) * CELL, Math.round(p[1] / CELL) * CELL];
  const n = s.players;
  const ok = (pts: readonly PtV0[]): boolean => {
    for (const p of pts) if (p[0] < edge || p[0] > f.w - edge || p[1] < edge || p[1] > f.h - edge) return false;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i] as PtV0;
      const b = pts[j] as PtV0;
      if ((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) < minSpacing * minSpacing) return false;
    }
    return true;
  };

  let pts: PtV0[] | null = null;
  let rep: number[] = [];
  let elem: number[] = [];
  if (g.name === 'none') {
    // Wild: a ring of starts with jitter in angle and radius. (Pure Poisson placement fails the analyser's own 10% nearest-enemy bar nearly every time; a jittered ring keeps the map
    // asymmetric and fair enough for the tolerance bands to decide.)
    for (let attempt = 0; attempt < 80 && pts === null; attempt++) {
      const R = (attempt < 40 ? rng.real(0.58, 0.70) : rng.real(0.46, 0.76)) * (f.w / 2);
      const phase = rng.real(0, dmath.TWO_PI);
      const jit = 0.04; // nearest-enemy distances then differ by under 10% (a gap is 1 +- 2 jit of a step), the bar the analyser holds a map to
      const cand: PtV0[] = [];
      for (let i = 0; i < n; i++) {
        const ang = phase + (dmath.TWO_PI * (i + rng.real(-jit, jit))) / n;
        cand.push(grid(polar(g, R * (1 + rng.real(-0.02, 0.02)), ang)));
      }
      if (ok(cand)) pts = cand;
    }
    if (pts === null) throw new Error(`the map is too small for ${n} players with room for their bases (size ${f.cellsX} cells)`);
    rep = pts.map((_, i) => i);
    elem = pts.map(() => 0);
  } else {
    const orbitCount = n === g.order ? 1 : n === 2 && g.name === 'mxy' ? 1 : 0;
    if (orbitCount !== 1) throw new Error(`symmetry group ${g.name} cannot place ${n} players`);
    const spreadStart = spread ? chooseSpreadStart(g, f, rng, n, padRadius, towerWindow ? towerPairMinOf(padRadius, routeTowerMargin(palette, padRadius)) : undefined) : null;
    if (spreadStart !== null) {
      const orb = orbitOf(g, g.exact ? grid(spreadStart) : snap(spreadStart), g.exact ? (p) => p : snap);
      const cand = orb.map((o) => o.p);
      if (cand.length === n && ok(cand)) {
        pts = cand;
        rep = cand.map(() => 0);
        elem = orb.map((o) => o.k);
      }
    }
    for (let attempt = 0; attempt < 80 && pts === null; attempt++) {
      // later attempts pull the ring in, then out, to find a layout with room
      const rScale = attempt < 40 ? rng.real(0.60, 0.72) : rng.real(0.50, 0.78);
      const R = rScale * (f.w / 2);
      let r0: PtV0;
      const nm = g.name;
      if (nm === 'd4') r0 = polar(g, R, dmath.PI / 8 + rng.real(-0.12, 0.12));
      else if (nm === 'md') r0 = polar(g, R, rng.real(0.12, 0.62));
      else if (nm === 'mx') r0 = [g.cx - rng.real(0.2, 0.34) * f.w, g.cy + rng.real(-0.2, 0.2) * f.h];
      else if (nm === 'my') r0 = [g.cx + rng.real(-0.2, 0.2) * f.w, g.cy - rng.real(0.2, 0.34) * f.h];
      else if (nm === 'mxy') {
        if (n === 4) r0 = [g.cx - rng.real(0.14, 0.30) * f.w, g.cy - rng.real(0.14, 0.30) * f.h];
        else if (rng.int(0, 1) === 0) r0 = [g.cx - rng.real(0.28, 0.36) * f.w, g.cy];
        else r0 = [g.cx, g.cy - rng.real(0.28, 0.36) * f.h];
      } else r0 = polar(g, R, rng.real(0, dmath.TWO_PI / n)); // c2 .. c7: any phase is a valid map
      const base = g.exact ? grid(r0) : snap(r0);
      const orb = orbitOf(g, base, g.exact ? (p) => p : snap);
      if (orb.length !== n) continue;
      const cand = orb.map((o) => o.p);
      if (!ok(cand)) continue;
      pts = cand;
      rep = cand.map(() => 0);
      elem = orb.map((o) => o.k);
      // the representative is the first point of the orbit (element 0); every other start is its image under `elem`
    }
    if (pts === null) throw new Error(`size ${f.cellsX} cells cannot hold ${n} players on symmetry ${g.name} with room for their bases (needs pads ${padRadius} apart by ${MIN_SPACING_PADS}x); use a larger size`);
  }

  // ring order: by polar angle about the centre, from the east, counter-clockwise (the order the lane graph and the player numbers follow)
  const angle = (p: PtV0): number => { const a = dmath.atan2(p[1] - g.cy, p[0] - g.cx); return a < 0 ? a + dmath.TWO_PI : a; };
  const order = pts.map((_, i) => i).sort((a, b) => angle(pts![a] as PtV0) - angle(pts![b] as PtV0) || a - b);
  const ring = order.map((i) => pts![i] as PtV0);
  // rep / elem are indexes into the ring now
  const ringRep = order.map((i) => order.indexOf(rep[i] as number));
  const ringElem = order.map((i) => elem[i] as number);

  // player numbers: the ring order, or team mates adjacent (each team takes consecutive ring slots, in the order the teams list them)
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
    // a player's index in the output is its number - 1; its position is its ring slot
    const playerOfSlot: number[] = new Array(n);
    for (const [p, sl] of slotOfPlayer) playerOfSlot[sl] = p - 1;
    ring.forEach((p, sl) => { const pi = playerOfSlot[sl] as number; starts[pi] = p; });
    ring.forEach((_, sl) => { const pi = playerOfSlot[sl] as number; rr[pi] = playerOfSlot[ringRep[sl] as number] as number; ee[pi] = ringElem[sl] as number; });
  }
  return { starts, rep: rr, elem: ee, teams, padRadius };
}
