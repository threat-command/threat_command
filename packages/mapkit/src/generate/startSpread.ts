import type { PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { Rng } from '@threat-command/sim';
import type { MapPaletteV0 } from '@threat-command/packs';
import { OBJECTIVE_RULES, footprintRadius } from '../analyze/objectives';
import { startRing } from '../analyze/routes';
import { CELL, START_AREA_SCALE } from './frame';
import type { Frame } from './frame';
import { orbitOf, snapFor } from './symmetry';
import type { SymGroup } from './symmetry';

/** 1.10.0: the shortest neighbour route a route tower can stand beside, with the band placer's 250 pad margin. 1.12.0 derives it (`towerPairMinOf`). */
export const TOWER_PAIR_MIN = 1300;
export const CANNON_PAIR_MIN = 1800;

/** Slack on top of the drone tower's reach, world units: the tower may not reach the build area by a hair. */
const TOWER_REACH_SLACK = 40;
/**
 * 1.12.0: how far outside a base pad a route drone tower must stand, from the rules and not from the band placer's taste (docs/plans/gen-routes-1.12.md lever 1). The pad is the build area plus
 * `PAD_MARGIN` (scaled); the tower's reach is its weapon range plus its body's circle; the tower must stand where its reach stops short of the build area: margin = reach - (pad - build area) +
 * slack. A palette without the rules keeps the band placer's 250.
 */
export function routeTowerMargin(palette: MapPaletteV0, padRadius: number): number {
  const range = palette.objectiveRules?.range.droneTower;
  const geo = palette.objectiveRules?.geometry.droneTower;
  if (range === undefined || geo === undefined) return OBJECTIVE_RULES.padMargin;
  const buildArea = palette.starts.buildListRadius * START_AREA_SCALE;
  return Math.ceil(range + footprintRadius(geo) - (padRadius - buildArea) + TOWER_REACH_SLACK);
}

/** The shortest neighbour route a drone tower can stand beside: half the chord holds the pad, the margin and the tower's body (10, as the 1,300 of 1.10.0 did with its 250). */
export const towerPairMinOf = (padRadius: number, margin: number): number => 2 * (padRadius + margin + 10);

/**
 * Pick from the cannon window, or leave the existing start stream untouched if this recipe has no window. Called only by the ring builders.
 *
 * 1.12.0 (`towerMin`, docs/plans/gen-routes-1.12.md lever 2): where no cannon window exists (5 and 7 players, 6 on a Large map, 2 to 4 on a Small one) the draw comes from the tower window
 * instead: orbits whose neighbour chords all reach `towerMin`. A cannon window also asks the family that is not the cannon's to reach it, so the towers can take that family's routes.
 */
export function chooseSpreadStart(g: SymGroup, f: Frame, rng: Rng, players: number, padRadius: number, towerMin?: number): PtV0 | null {
  if (g.name === 'none') return null;
  if (players !== 5 && players !== 7) {
    const cannon = windowCandidates(g, f, players, padRadius, CANNON_PAIR_MIN, towerMin ?? 0);
    if (cannon.length > 0) return cannon[rng.int(0, cannon.length - 1)]!;
  }
  if (towerMin === undefined) return null;
  const tower = windowCandidates(g, f, players, padRadius, towerMin, towerMin);
  return tower.length === 0 ? null : tower[rng.int(0, tower.length - 1)]!;
}

/**
 * The orbits whose neighbour chords fit a window: the family the cannon takes (even or odd ring edges, on 4 players and up) is at least `pairMin` long, the other at least `otherMin`.
 * With `pairMin` the cannon's and no `otherMin` this is generator 1.10.0's window, unchanged.
 */
function windowCandidates(g: SymGroup, f: Frame, players: number, padRadius: number, pairMin: number, otherMin: number): PtV0[] {
  const name = g.name;
  const edge = padRadius + 100;
  const cap = g.cx - edge;
  const min = pairMin / 2;
  const candidates: PtV0[] = [];
  const snap = g.exact ? ([x, y]: PtV0): PtV0 => [Math.round(x / CELL) * CELL, Math.round(y / CELL) * CELL] : snapFor(g);
  const seen = new Set<string>();
  const spacing = (a: PtV0, b: PtV0): number => dmath.hypot(a[0] - b[0], a[1] - b[1]);
  const add = (a: number, b: number): void => {
    const p = snap([g.cx + a, g.cy + b]);
    const key = p.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    const pts = orbitOf(g, p, g.exact ? (q) => q : snap).map(({ p: q }) => q);
    if (pts.length !== players || pts.some(([x, y]) => x < edge || y < edge || x > f.w - edge || y > f.h - edge)) return;
    if (pts.some((q, i) => pts.slice(i + 1).some((r) => spacing(q, r) < padRadius * 3))) return;
    const ring = startRing(pts, [f.w, f.h]);
    const widths = ring.slice(0, players === 2 ? 1 : players).map((i, k) => spacing(pts[i]!, pts[ring[(k + 1) % players]!]!));
    const qualifies = (parity: number): boolean => widths.every((w, i) => (players > 3 && i % 2 !== parity) ? w >= otherMin : w >= pairMin);
    if (!qualifies(0) && !qualifies(1)) return;
    candidates.push(p);
  };

  if (players === 2 && (name === 'mx' || name === 'my' || name === 'mxy')) {
    if (cap < min) return [];
    for (let a = min; a <= cap; a += 10) for (let b = 0; b <= (name === 'mxy' ? 0 : Math.min(cap, f.w * 0.2)); b += 20) {
      if (name !== 'my') add(-a, b);
      if (name === 'mxy' || name === 'my') add(b, -a);
      if (b > 0) add(...(name === 'my' ? [-b, -a] : [-a, -b]) as [number, number]);
    }
  } else if (name === 'md') {
    if (Math.SQRT2 * cap < min) return [];
    for (let a = 0; a <= cap; a += 10) for (let b = 0; b <= cap; b += 10) {
      if ((a + b) * Math.SQRT2 >= pairMin) add(a, -b);
    }
  } else if (name === 'mxy' || name === 'd4') {
    const start = name === 'd4' ? Math.ceil(padRadius * 1.5 / CELL) * CELL : min;
    for (let a = start; a <= cap; a += 10) for (let b = Math.ceil(padRadius * 1.5 / CELL) * CELL; b <= a; b += 10) {
      // A D4 octant has alternate axis and diagonal edges. Both far-edge families are legal production draws.
      if (name === 'd4' && (b * 2 < pairMin && (a - b) * Math.SQRT2 < pairMin)) continue;
      add(a, b);
      if (name === 'mxy' && a !== b) add(b, a);
    }
  } else {
    // the polar radius at which a neighbour chord is `pairMin`: 1.10.0's figures for the cannon window, the chord's own for any other
    const chord = Math.floor(pairMin / (2 * dmath.sin(dmath.PI / players)));
    const radius = pairMin === CANNON_PAIR_MIN ? (players === 2 ? min : players === 3 ? 1040 : players === 4 ? 1273 : CANNON_PAIR_MIN) : players === 2 ? min : chord;
    const max = players === 6 ? cap : Math.SQRT2 * cap;
    for (let r = radius; r <= max; r += 5) for (let deg = 0; deg < 360 / players; deg += 2) {
      if (players === 4 && f.w === 3200 && Math.abs(deg - 45) > 15) continue;
      const phase = deg * dmath.PI / 180;
      add(r * dmath.cos(phase), r * dmath.sin(phase));
    }
  }
  return candidates;
}
