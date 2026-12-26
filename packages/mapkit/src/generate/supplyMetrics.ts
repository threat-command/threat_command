// Where each base's own ("main") supply stands, measured from a map source (docs/plans/maps-2050.md 4.9, generator 1.4.0). solar.io, 2026-10-26: "the starting supply areas [should be] in the
// back away from the enemy. Ours are upfront right on the roads our enemies are coming on." The generator's placement and the gate's checks (checks.ts) read the same numbers, so what is
// aimed at is what is held. Pure functions of the source document (and, for the army routes, the sim's own path probe); the arithmetic is `dmath`'s, so the generator may use it.

import type { MapSrcV0, PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { PathProbe } from '@threat-command/sim';

/** Placement: the fan of the mains either side of straight behind the base (degrees; the wide one is the third site of `resources: high`), and the room between two docks. */
export const MAIN_FAN = 25;
export const MAIN_FAN_WIDE = 45;
export const MAIN_SEPARATION = 180;
/** What the generator aims for; the gate's bars below are the least it accepts. */
export const MAIN_CLEAR_TARGET = 220;
export const MAIN_PASS_TARGET = 250;
export const MAIN_GATE_ANGLE_TARGET = 90;
export const MAIN_BACK_ENEMIES_TARGET = 100;

/**
 * The gate (generator 1.4.0, checks.ts), chosen from the measurements of the placement over six layouts and 2 to 8 players (docs/plans/maps-2050.md 4.9):
 *   back side      the main lies at least 45 degrees from the direction of every gate of its base (where a lane or road meets the start area) and at least 45 degrees from the mean direction
 *                  of the enemy bases; the usual picture is 155 degrees from the mean way out and 90 degrees from the nearest gate
 *   off the roads  at least 140 from every road, lane (whose corridor is 70 either side) and bridge: 70 of clear ground beside the corridor
 *   off the way    no army route between two bases comes within 100 of a main once outside every start area
 */
export const MAIN_CLEAR_MIN = 140;
export const MAIN_GATE_ANGLE_MIN = 45;
export const MAIN_BACK_ENEMIES_MIN = 45;
export const MAIN_PASS_MIN = 100;
/** The name of a main supply object ("MainSupply<player>-<n>"): the gate finds the mains by it (an expansion can stand inside a crowded map's start area). */
export const MAIN_NAME = 'MainSupply';

export interface MainSite { start: number; pos: PtV0; r: number }

export const dist2 = (a: readonly number[], b: readonly number[]): number => dmath.hypot((a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number));

export function distToPolyline(p: readonly number[], pts: readonly (readonly number[])[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as readonly number[]; const b = pts[i + 1] as readonly number[];
    const vx = (b[0] as number) - (a[0] as number); const vy = (b[1] as number) - (a[1] as number);
    const l2 = vx * vx + vy * vy;
    const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((((p[0] as number) - (a[0] as number)) * vx) + (((p[1] as number) - (a[1] as number)) * vy)) / l2));
    best = Math.min(best, dmath.hypot((p[0] as number) - ((a[0] as number) + vx * t), (p[1] as number) - ((a[1] as number) + vy * t)));
  }
  return best;
}

/** The main supply sites with the start whose area holds each: the objects named `MainSupply...`; a map without such names (an earlier generator's) has its supply inside a start area counted. */
export function mainSites(doc: MapSrcV0, supplyTemplates: ReadonlySet<string>, padRadius: number): MainSite[] {
  const out: MainSite[] = [];
  const named = doc.objects.some((o) => o.name !== null && o.name.startsWith(MAIN_NAME));
  for (const o of doc.objects) {
    if (!supplyTemplates.has(o.template)) continue;
    if (named && !(o.name !== null && o.name.startsWith(MAIN_NAME))) continue;
    let best = -1; let bd = Infinity;
    doc.players.forEach((p, i) => { const d = dist2(p.start, o.pos); if (d < bd) { bd = d; best = i; } });
    if (best >= 0 && bd < padRadius) out.push({ start: best, pos: [o.pos[0], o.pos[1]], r: bd });
  }
  return out;
}

const unit = (from: readonly number[], to: readonly number[]): PtV0 | null => {
  const d = dist2(from, to);
  return d === 0 ? null : [((to[0] as number) - (from[0] as number)) / d, ((to[1] as number) - (from[1] as number)) / d];
};
const mean = (vs: readonly PtV0[]): PtV0 | null => {
  if (vs.length === 0) return null;
  const x = vs.reduce((a, v) => a + v[0], 0) / vs.length; const y = vs.reduce((a, v) => a + v[1], 0) / vs.length;
  const l = dmath.hypot(x, y);
  return l < 0.15 ? null : [x / l, y / l];
};
/** The angle in degrees between two unit vectors. */
export const angleBetween = (a: readonly number[], b: readonly number[]): number => (dmath.acos(Math.max(-1, Math.min(1, (a[0] as number) * (b[0] as number) + (a[1] as number) * (b[1] as number)))) * 180) / dmath.PI;

/**
 * The gates of a base: the directions from the start to the places where the AI's lanes touch its start area (a lane's first or last point within `pad + 10`). The set of gates is the same
 * for every image of a base under the symmetry group, which the lanes each base is the TARGET of are not (a mirror swaps which arc is whose).
 */
export function gatesOf(s: readonly number[], lanes: readonly (readonly (readonly number[])[])[], pad: number): PtV0[] {
  const dirs: PtV0[] = [];
  const seen: (readonly number[])[] = [];
  for (const l of lanes) for (const e of [l[0], l[l.length - 1]]) {
    if (e === undefined || dist2(s, e) > pad + 10 || seen.some((q) => dist2(q, e) < 3)) continue;
    seen.push(e);
    const u = unit(s, e);
    if (u !== null) dirs.push(u);
  }
  return dirs;
}

/** The mean way out: the mean direction of the gates (null when they surround the base). */
export const meanOf = (gates: readonly PtV0[]): PtV0 | null => mean(gates);

/** The back of a base: the middle of the widest gap between its gates (opposite the mean way out when the gates are on one side), as a unit vector; null when it has no gates. */
export function backOf(gates: readonly PtV0[]): PtV0 | null {
  if (gates.length === 0) return null;
  const angs = gates.map((g) => dmath.atan2(g[1], g[0])).sort((a, b) => a - b);
  let bestGap = -1; let mid = 0;
  for (let i = 0; i < angs.length; i++) {
    const a = angs[i] as number;
    const b = i + 1 < angs.length ? (angs[i + 1] as number) : (angs[0] as number) + dmath.TWO_PI;
    if (b - a > bestGap) { bestGap = b - a; mid = a + (b - a) / 2; }
  }
  return [dmath.cos(mid), dmath.sin(mid)];
}

/** The least angle in degrees between a direction and any gate. */
export const gateAngle = (dir: readonly number[], gates: readonly PtV0[]): number => (gates.length === 0 ? 180 : Math.min(...gates.map((g) => angleBetween(dir, g))));

/** The direction to the enemies: the mean direction from the start to every other base that is not on its team (every other base when teams are not set). Null when they surround it. */
export function enemyDirection(doc: MapSrcV0, start: number): PtV0 | null {
  const s = doc.players[start];
  if (s === undefined) return null;
  const dirs: PtV0[] = [];
  doc.players.forEach((p, j) => {
    if (j === start || (s.team !== null && p.team === s.team)) return;
    const u = unit(s.start, p.start);
    if (u !== null) dirs.push(u);
  });
  return mean(dirs);
}

export interface MainReport {
  start: number; pos: PtV0; r: number;
  /** Angle (degrees) between the way from the start to the site and: the mean way out of the base; the nearest gate; the mean way to the enemies. Null when there is no such direction. */
  fromExits: number | null; fromGates: number; fromEnemies: number | null;
  /** Distance from the site to the nearest road, lane, and bridge. */
  road: number; lane: number; bridge: number;
}

export function reportMain(doc: MapSrcV0, m: MainSite, pad: number): MainReport {
  const s = (doc.players[m.start] as { start: PtV0 }).start;
  const dir = unit(s, m.pos) ?? [0, 0];
  const gates = gatesOf(s, doc.ai.lanes.map((l) => l.points), pad);
  const out = meanOf(gates);
  const foes = enemyDirection(doc, m.start);
  let road = Infinity; let lane = Infinity; let bridge = Infinity;
  for (const r of doc.roads) road = Math.min(road, distToPolyline(m.pos, r.points));
  for (const l of doc.ai.lanes) lane = Math.min(lane, distToPolyline(m.pos, l.points));
  for (const b of doc.bridges) bridge = Math.min(bridge, distToPolyline(m.pos, [b.from, b.to]));
  return { start: m.start, pos: m.pos, r: m.r, fromExits: out === null ? null : angleBetween(dir, out), fromGates: gateAngle(dir, gates), fromEnemies: foes === null ? null : angleBetween(dir, foes), road, lane, bridge };
}

/**
 * How near the attackers' routes come to the bases' main supplies. For every pair of bases, the pathfinder's route between them (the one an army takes) is cut to the part outside
 * every start area ("before reaching that base": the army is in a base inside one), and the least distance from that part to any base's main supply is returned, with where it was.
 */
export function approachClearance(doc: MapSrcV0, mains: readonly MainSite[], padRadius: number, probe: PathProbe): { min: number; at: PtV0 | null; pair: [number, number] | null; unreachable: number } {
  let min = Infinity; let at: PtV0 | null = null; let pair: [number, number] | null = null; let unreachable = 0;
  const n = doc.players.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const sa = (doc.players[a] as { start: PtV0 }).start; const sb = (doc.players[b] as { start: PtV0 }).start;
    const r = probe.search({ x: sa[0], y: sa[1] }, { x: sb[0], y: sb[1] });
    if (r.status !== 'found') { unreachable++; continue; }
    for (const q of r.points) {
      // inside a start area the army is in a base (its own, the target's, or one it passes through), not on the way to it
      if (doc.players.some((pl) => dist2([q.x, q.y], pl.start) < padRadius)) continue;
      for (const m of mains) {
        const d = dist2([q.x, q.y], m.pos);
        if (d < min) { min = d; at = [Math.round(q.x), Math.round(q.y)]; pair = [a + 1, b + 1]; }
      }
    }
  }
  return { min, at, pair, unreachable };
}
