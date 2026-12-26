// Stage 10, the capturable structures (generator 1.9.0; docs/plans/2050-objectives-build.md section 4): a misfiring cannon, a drone tower, a war factory and a solar tower, owned by the
// civilian player until someone captures them. Where they stand is fair by construction and then by measurement:
//
//   * every role has a count that depends on the player count (`expectedCounts`, data: solar.io's "at least one of each on a two person map, 2 of each on a 4 player map", and fairness first
//     on 3, 5, 6, 7 and 8 players: no two structures can be as far from every start of a six-sided map);
//   * a role's structures form one orbit of the symmetry group, or of a rotation subgroup of it (a c6 map's three cannons are one orbit of its c3 subgroup), on the perpendicular
//     bisector of two neighbouring starts, so every start is as far from its nearest one as every other start is (the analyser measures it anyway, `analyze/objectives.ts`);
//   * the structures are placed after the road network and keep off its roads, so the roads, the land use and the supply sites of an attempt are the ones it would have had without them;
//   * the cannon, drone tower and factory stand between the bases (35% to 60% of the start ring's radius from the centre), the solar tower in the outskirts (75% of the way to the edge);
//   * when no orbit is fair (bases not all alike, a Wild map, a layout with little open ground) the placer covers every start with `want` structures chosen from the candidates
//     (`searchSet`); when the table's count cannot be made fair it tries each smaller count down to one. The cannon and the drone tower, which shoot at everyone but their holder, never go
//     above the table, except the cannon of a two player map, which may be a mirrored pair where a single one cannot stand fairly; where no fair count at or below it exists the role is left
//     out. The factory and the solar tower may go to one per start when nothing at or below the table is fair;
//   * a role that no fair set exists for is left out, with its reason (`left` in the result, a warning line in the report), and so is a role whose places compete with the others': the
//     drone tower goes first, then the cannon, then the solar tower, the war factory last (`DROP_ORDER`). The generator's retry loop uses the same order when a map that passes without the
//     structures fails a check with them, so a structure never makes a map fail;
//   * the solar tower stands in the outskirts only (75% of the way to the edge, solar.io's words): no fair set there means no solar tower;
//   * slice O6g (merge owner, 2026-12-13): a cannon position that puts every ground route between some pair of neighbouring starts inside a cannon's range is not used. A fair single that
//     leaves a route free is preferred; where none does, a two player (or mirrored) map tries the mirrored pair, one cannon each side, before the cannon is left out. The route is a real
//     passable path over the placer's own walkable grid (the same ground `walkableOf` gives the placement), and the reach and footprint are the rules' (`palette.objectiveRules`), never a
//     typed radius. Both the blocked-ground rules and the clearance rules use each structure's box, turned as it will stand, when the palette has the rules' geometry.
//
// Nothing here draws a random number: the result is a function of the starts, the lanes, the terrain and the group. Ground rules are the props' (dry, level, not a cliff, clear of the
// lanes, the supply sites, the river and the bridges); `analyze/objectives.ts` checks the compiled map against the sim's own classification and the retry loop makes another attempt
// when the structures do not fit.

import type { MapArmedRoleV0, MapPaletteGeometryV0, MapPaletteV0, PtV0 } from '@threat-command/packs';
import type { MapObjectiveRoleV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import { OBJECTIVE_ROLES, OBJECTIVE_RULES, ROUTE_MIN_CLEARANCE, distanceSpread, edgeShare, footprintRadius, groundDistanceField, nearestStarts, neighbourPairs, objectiveCounts, routeBlocked, routeClearance, routeOutside } from '../analyze/objectives';
import type { CannonReach, ObjectiveCounts, ObjectiveRulesView, RouteGrid } from '../analyze/objectives';
import { keyRoutePairs } from '../analyze/routes';
import { boxBounds, boxOf, boxPoint, pointBoxDist, segBoxDist } from './footprint';
import type { Box } from './footprint';
import type { Frame } from './frame';
import { CELL } from './frame';
import { LANE_HALF } from './lanes';
import { roundObjectAngle } from './objects';
import type { ObjectSink } from './objects';
import type { Terrain } from './height';
import type { WaterResult } from './water';
import type { LandUse, PatchKind } from './landuse';
import type { NetResult } from './network';
import { BLOCKING_LANE_GAP } from './props12';
import type { Starts } from './starts';
import { routeTowerMargin } from './startSpread';
import { orbitOf } from './symmetry';
import type { GroupName, SymGroup } from './symmetry';

export type { ObjectiveCounts };
export { objectiveCounts };

/**
 * The counts a map may have, largest first: the table's, then each fewer down to one, then, for the roles that may go above the table (`aboveTableAllowed`), one per start. The table's count
 * is what solar.io asked for; a smaller count is the fair alternative when no set of the table's count stands equally far from every start on this ground (a two-sided 3 against 3 map's three
 * cannons become two, mirrored); one per start is used only when no fair count at or below the table's exists (`placeObjectives` tries them in this order, and the feature line says which it
 * used and why). A role may also be left out (`DROP_ORDER`), which is no count here. Every count is judged by the same rule: each start has the same distance to its nearest. One per start
 * covers the two player cannon's mirrored pair (`aboveTableAllowed`: a single cannon cannot stand fairly on that ground, the pair can).
 */
export function expectedCounts(players: number, group: GroupName, routes = false): Record<MapObjectiveRoleV0, number[]> {
  const c = objectiveCounts(players, group);
  // 1.12.0: a drone tower may stand on every route no cannon covers, so any count up to one per route is a count a map may have
  const above = (r: MapObjectiveRoleV0): number[] => (routes && r === 'droneTower' ? Array.from({ length: players - c[r] }, (_, k) => players - k) : [players]);
  const list = (r: MapObjectiveRoleV0): number[] => [...Array.from({ length: c[r] }, (_, k) => c[r] - k), ...(players > c[r] && aboveTableAllowed(r, players, routes) ? above(r) : [])];
  return { cannon: list('cannon'), droneTower: list('droneTower'), factory: list('factory'), solar: list('solar') };
}

/** Attempts of a map that ship equal garrison counts only: the fallback (fewer garrison buildings) comes from the next attempt on. */
export const STRICT_ATTEMPTS = 2;

/**
 * How many attempts after the earliest one that passes the generator tries when that attempt leaves a structure type out, to ship the fullest set it can find (merge owner, 2026-12-13: "try
 * up to 3 further attempts and ship the fullest fair set: most types present first, then most structures in total, then the earliest attempt"). The earliest passing attempt stays the
 * fallback, so no recipe fails and none ships more than this many attempts later than it would with the structures off.
 */
export const FURTHER_ATTEMPTS = 3;

/**
 * Whether a role may have more structures than the table gives it (one per start) when no fair count at or below the table's exists: the war factory and the solar tower, which hurt no one,
 * and the cannon of a two player map, where one cannon can stand nearer one player than the other and a mirrored pair, one each, is the fair count (solar.io: "on a two person map there should be
 * at least one of each"; merge owner, 2026-12-13). The drone tower never does, and the cannon of a map with more players does not (the drone tower "shoots everyone but its holder, so 8 of
 * them is the same problem as 8 cannons"). Data, so another answer changes here, not in the placer. `players` is absent where it is not known: the cannon is then not allowed.
 * 1.12.0 (`routes`; solar.io, 2026-12-14, and the track owner, 2026-12-20): the drone tower may go up to one per route, so it can take the routes no cannon covers (a cannon that cannot stand, six
 * bases on a Large map). The cannon stays at the table.
 *
 * A later slice checks that a cannon leaves a route free between the bases; the pair is placed by the same rules as any structure and nothing here depends on that check, so it adds a
 * test of the pair's places, not a change to this rule.
 */
export function aboveTableAllowed(role: MapObjectiveRoleV0, players: number = Infinity, routes = false): boolean {
  return role === 'factory' || role === 'solar' || (role === 'cannon' && players <= 2) || (routes && role === 'droneTower' && players >= 3);
}

/** The most structures of a role a map may have: the table's, or one per start where `aboveTableAllowed`. The generator's check that an armed role is never above the table uses it. */
export function mostAllowed(role: MapObjectiveRoleV0, players: number, table: ObjectiveCounts, routes = false): number {
  return aboveTableAllowed(role, players, routes) ? Math.max(table[role], players) : table[role];
}

/**
 * The order in which a role is left out when the roles cannot all stand fairly together or a map fails a check with them: the drone tower first, then the cannon, then the solar tower, the
 * war factory last (merge owner, 2026-12-13). The weight of a set of left-out roles is the sum of their `DROP_WEIGHT`, so a set that spares a later role in the order is the lighter.
 */
export const DROP_ORDER: readonly MapObjectiveRoleV0[] = ['droneTower', 'cannon', 'solar', 'factory'];
const DROP_WEIGHT: Readonly<Record<MapObjectiveRoleV0, number>> = { droneTower: 1, cannon: 2, solar: 4, factory: 8 };
const weightOf = (roles: readonly MapObjectiveRoleV0[]): number => roles.reduce((a, r) => a + DROP_WEIGHT[r], 0);

/** What each role is called in a report line. */
export const ROLE_NAME: Readonly<Record<MapObjectiveRoleV0, string>> = { cannon: 'cannon', droneTower: 'drone tower', factory: 'war factory', solar: 'solar tower' };

/** A role the map has none of on purpose, and why (the report says so as a warning; it is not a missing role). */
export interface LeftOut { role: MapObjectiveRoleV0; reason: string }

/**
 * The roles whose count is not one of the counts a map of this player count and group may have (for the generator's retry check and the tests). A role in `leftOut` is absent by rule and
 * is not reported.
 */
export function missingObjectives(players: number, group: GroupName, have: Record<MapObjectiveRoleV0, number>, leftOut: readonly MapObjectiveRoleV0[] = [], routes = false): { role: MapObjectiveRoleV0; have: number; want: number[] }[] {
  const want = expectedCounts(players, group, routes);
  return OBJECTIVE_ROLES.filter((r) => !(have[r] === 0 && leftOut.includes(r)) && !want[r].includes(have[r])).map((r) => ({ role: r, have: have[r], want: want[r] }));
}

/** True when every start is an image of the first under the group: the bases are all alike, so an orbit of the group is as fair to each as to any other. */
export function startsAlike(g: SymGroup, starts: readonly PtV0[]): boolean {
  return orbitOf(g, starts[0] as PtV0, (p) => [Math.round(p[0]), Math.round(p[1])]).length === starts.length;
}

/** The place the roles are made in: between the bases first, the outskirts last. */
const ORDER: readonly MapObjectiveRoleV0[] = ['cannon', 'droneTower', 'factory', 'solar'];

/**
 * The rule levels, strictest first. The note's numbers (level 0) do not fit every map (a Small 4 player map has no room for 250 outside every pad and a cannon that cannot reach one); a
 * level is used only when the one above it left a role out, and the level used is in the feature line. No level moves the solar tower out of the outskirts (solar.io: "in the outskirts of the
 * maps"): a layout with no fair solar set there gets no solar tower.
 */
const LEVELS: readonly { margin: number; reach: boolean; band: [number, number]; apart: number; lane: number }[] = [
  { margin: OBJECTIVE_RULES.padMargin, reach: true, band: [OBJECTIVE_RULES.band[0] as number, OBJECTIVE_RULES.band[1] as number], apart: OBJECTIVE_RULES.apart, lane: 20 },
  { margin: 150, reach: false, band: [0.30, 0.66], apart: OBJECTIVE_RULES.apart, lane: 20 },
  { margin: 80, reach: false, band: [0.20, 0.78], apart: OBJECTIVE_RULES.apart, lane: 10 },
  { margin: 60, reach: false, band: [0.15, 0.90], apart: 150, lane: 0 },
  // a Small map with 3 or 4 bases has hardly any ground between the pads: the structure may stand at the lane's edge
  { margin: 30, reach: false, band: [0.05, 1.20], apart: 100, lane: -LANE_HALF + 10 },
];
/** Where on the bisector a role prefers to stand: the middle of its band; for the solar tower this share of the way to the edge. */
const SOLAR_TARGET = 0.82;
/**
 * Where in its band (share of the start ring's radius) each role prefers to stand: the cannon, which must keep out of reach of the pads, on the inside, the factory on the outside, the
 * drone tower between. Two roles then fit one bisector 200 apart, which the 3 roles on 2 (4 players) or 3 kinds of ray (6 and 8 players) need.
 */
const BAND_TARGET: Readonly<Record<'cannon' | 'droneTower' | 'factory', number>> = { cannon: 0.38, droneTower: 0.475, factory: 0.57 };
/** How near the edge a solar tower may stand (its footprint and the props' edge margin). */
const SOLAR_MAX = 0.96;
const STEP = 20;
/** Half the width of a bridge's deck, with a margin: ground a unit crosses on. */
const OBJECTIVE_DECK = 40;
/** Clear ground beyond a structure's own radius: the sim grows cliffs and shores by a cell, and a unit must be able to stand beside it. */
const CLEAR_MARGIN = 40;
/** The lattice's spacing about the map centre. */
const LATTICE = 40;

export interface ObjectivesInput {
  g: SymGroup;
  f: Frame;
  palette: MapPaletteV0;
  st: Starts;
  t: Terrain;
  w: WaterResult;
  /** The cliff bit of every cell, as the compiler makes it (`cliffBits`: 255 is a cliff), in the layout of `cliffs.png` (cell (i, j) at `j * sx + i`). */
  cliff: Uint8Array;
  /** Supply sites and tech buildings: kept clear. */
  avoid: readonly PtV0[];
  sink: ObjectSink;
  players: number;
  /** The attempt of the retry loop (0 first), kept for the callers' records: the counts a role may have do not depend on it. */
  attempt?: number;
  /** The road network, when it is built before the structures: they keep off its roads. */
  net?: NetResult;
  /** Roles the caller leaves out (the retry loop, when a map fails a check with them), each with the reason the report gives; the placer places the rest. */
  off?: readonly LeftOut[];
  /** 1.10.0 verified orbits. Nonempty roles do not go through the band search. */
  armed?: Record<MapArmedRoleV0, PtV0[]>;
  /** Generator 1.12.0 and later (`V_ROUTES`): a route drone tower keeps the margin the rules derive, not the band placer's. */
  routes?: boolean;
}

export interface ObjectivesResult {
  positions: PtV0[];
  placed: Record<MapObjectiveRoleV0, PtV0[]>;
  /** Roles left out, with why: the caller's `off`, then the roles the placer found no fair set for or whose places compete with the others'. */
  left: LeftOut[];
  level: number;
  /** The report line: counts, the level and the roles left out. */
  feature: string;
}

const hyp = (dx: number, dy: number): number => Math.sqrt(dx * dx + dy * dy);
const dist = (a: readonly number[], b: readonly number[]): number => hyp((a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number));
const same = (a: PtV0, b: PtV0): boolean => Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 1;

function distSeg(x: number, y: number, a: PtV0, b: PtV0): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  const k = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - a[0]) * vx + (y - a[1]) * vy) / l2));
  return hyp(x - (a[0] + vx * k), y - (a[1] + vy * k));
}

/** The element sets (indices into `g.elems`) a role's orbit may be made by: the whole group, its rotations, and each rotation subgroup. */
function subgroups(g: SymGroup): number[][] {
  const all = g.elems.map((_, k) => k);
  const rot = all.filter((k) => !(g.elems[k] as { mirror: boolean }).mirror);
  const out: number[][] = [all];
  const add = (ks: number[]): void => { if (!out.some((o) => o.length === ks.length && o.every((k, i) => k === ks[i]))) out.push(ks); };
  add(rot);
  for (let m = 1; m < rot.length; m++) {
    if (rot.length % m !== 0) continue;
    add(rot.filter((k) => { const q = ((g.elems[k] as { angle: number }).angle * m) / dmath.TWO_PI; return Math.abs(q - Math.round(q)) < 1e-6; }));
  }
  return out;
}

/**
 * Candidate points: the centre, a lattice about it (a whole orbit of the group is as fair as any other for starts that are all alike, wherever it stands), and the perpendicular bisector of
 * every pair of neighbouring starts (each start's two nearest) every `STEP` units, where an orbit of a subgroup (3 cannons of a 6 player map) is fair.
 */
function candidates(starts: readonly PtV0[], f: Frame): PtV0[] {
  const out: PtV0[] = [];
  const seen = new Set<string>();
  const push = (x: number, y: number): void => {
    const p: PtV0 = [Math.round(x), Math.round(y)];
    if (p[0] < 0 || p[0] > f.w || p[1] < 0 || p[1] > f.h) return;
    const key = `${p[0]},${p[1]}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(p);
  };
  push(f.w / 2, f.h / 2);
  for (let j = -Math.floor(f.h / 2 / LATTICE); j <= Math.floor(f.h / 2 / LATTICE); j++) for (let i = -Math.floor(f.w / 2 / LATTICE); i <= Math.floor(f.w / 2 / LATTICE); i++) push(f.w / 2 + i * LATTICE, f.h / 2 + j * LATTICE);
  const pairs = new Set<string>();
  starts.forEach((a, i) => {
    const near = starts.map((b, j) => ({ j, d: j === i ? Infinity : dist(a, b) })).sort((x, y) => x.d - y.d || x.j - y.j).slice(0, 2);
    for (const nb of near) if (nb.d < Infinity) pairs.add(`${Math.min(i, nb.j)}-${Math.max(i, nb.j)}`);
  });
  const reach = hyp(f.w, f.h);
  for (const key of [...pairs].sort()) {
    const [i, j] = key.split('-').map(Number) as [number, number];
    const a = starts[i] as PtV0;
    const b = starts[j] as PtV0;
    const l = dist(a, b);
    if (l === 0) continue;
    const ux = -(b[1] - a[1]) / l;
    const uy = (b[0] - a[0]) / l;
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    for (let s = -reach; s <= reach; s += STEP) push(mx + ux * s, my + uy * s);
  }
  return out;
}

/**
 * The ground a unit can walk, as the compiler will make it: cells that are not cliff, not wet (but the decks of the bridges), joined to `start`, and no nearer than two cells to a cliff.
 * Shared by the structures and the garrison buildings.
 */
export function walkableOf(f: Frame, w: WaterResult, cliff: Uint8Array, bridges: readonly { from: PtV0; to: PtV0 }[], start: PtV0): (x: number, y: number) => boolean {
  const border = f.border;
  const cells = f.sx - 1;
  const cellsY = f.sy - 1;
  const cellAt = (x: number, y: number): number => (Math.floor(y / CELL) + border) * f.sx + Math.floor(x / CELL) + border;
  const solid = new Uint8Array(f.sx * f.sy);
  for (let j = 0; j < cellsY; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * f.sx + i;
      if (cliff[a] === 255 || w.wet[a] === 1 || w.wet[a + 1] === 1 || w.wet[a + f.sx] === 1 || w.wet[a + f.sx + 1] === 1) solid[a] = 1;
    }
  }
  for (const b of bridges) {
    const len = dist(b.from, b.to);
    for (let d = 0; d <= len; d += CELL / 2) {
      for (let s = -OBJECTIVE_DECK; s <= OBJECTIVE_DECK; s += CELL / 2) {
        const cx0 = b.from[0] + ((b.to[0] - b.from[0]) * d) / len - ((b.to[1] - b.from[1]) * s) / len;
        const cy0 = b.from[1] + ((b.to[1] - b.from[1]) * d) / len + ((b.to[0] - b.from[0]) * s) / len;
        if (cx0 >= 0 && cx0 < f.w && cy0 >= 0 && cy0 < f.h) solid[cellAt(cx0, cy0)] = 0;
      }
    }
  }
  const reach = new Uint8Array(f.sx * f.sy);
  {
    const queue: number[] = [cellAt(start[0], start[1])];
    reach[queue[0] as number] = 1;
    for (let h = 0; h < queue.length; h++) {
      const a = queue[h] as number;
      const i = a % f.sx;
      const j = (a - i) / f.sx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= cells || nj >= cellsY) continue;
        const b = nj * f.sx + ni;
        if (reach[b] === 0 && solid[b] === 0) { reach[b] = 1; queue.push(b); }
      }
    }
  }
  const apron = new Uint8Array(f.sx * f.sy);
  for (let j = 0; j < cellsY; j++) {
    for (let i = 0; i < cells; i++) {
      let near = reach[j * f.sx + i] === 1;
      for (let dj = -2; dj <= 2 && near; dj++) for (let di = -2; di <= 2 && near; di++) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= cells || nj >= cellsY || cliff[nj * f.sx + ni] === 255) near = false;
      }
      apron[j * f.sx + i] = near ? 1 : 0;
    }
  }
  return (x, y) => x >= 0 && y >= 0 && x < f.w && y < f.h && apron[cellAt(x, y)] === 1;
}

/** The same site rules serve the band and route placers; a route replaces the radial band, not the ground checks. */
export function objectiveSiteRules(inp: Omit<ObjectivesInput, 'sink' | 'players'>, existingWalkable?: (x: number, y: number) => boolean) {
  const { f, palette, st, t, w, cliff, avoid } = inp;
  const starts = st.starts;
  const centre: PtV0 = [f.w / 2, f.h / 2];
  const ring = starts.reduce((a, p) => a + dist(p, centre), 0) / starts.length;
  const sx = f.sx;
  const border = f.border;
  const idx = (x: number, y: number): number => (Math.round(y / CELL) + border) * sx + Math.round(x / CELL) + border;
  const wetAt = (x: number, y: number): boolean => w.wet[idx(x, y)] === 1;
  const hAt = (x: number, y: number): number => t.h[idx(x, y)] as number;
  // Only a marked reservation may use its intentionally protected floor.
  const badTerrain = (k: number, padded: boolean): boolean => (t.massif[k] as number) > 0.05 ||
    ((t.protect[k] as number) > 0.5 && !(padded && t.armedPad?.[k] === 1));
  const river = w.river ?? null;
  const bridges = w.bridges ?? [];
  const bridgeEnds: PtV0[] = bridges.flatMap((b) => [b.from, b.to]);
  // the ground a unit can walk, as the compiler will make it: cells that are not cliff, not wet (but the decks of the bridges), joined to the first start, and no nearer than two cells to a cliff
  const walkable = existingWalkable ?? walkableOf(f, w, cliff, bridges, starts[0] as PtV0);

  // slice O6g: the rules' view of the structures (the palette carries it: `objectiveRules`, kept equal to the ruleset by a test). Without it the built-in radii and the old rules stand.
  const rules = palette.objectiveRules;
  const geoOf = (role: MapObjectiveRoleV0): MapPaletteGeometryV0 | undefined => rules?.geometry[role];
  /** The cannon's range plus the design margin, for the rule that it must not reach a base pad; the rules' range when the palette has it. */
  const cannonPadReach = rules?.range.cannon === undefined ? OBJECTIVE_RULES.cannonReach : rules.range.cannon + 50;
  const headingAt = (p: PtV0): number => dmath.atan2(centre[1] - (p[1] as number), centre[0] - (p[0] as number));
  const cellsX = f.sx - 1 - 2 * f.border;
  const cellsY = f.sy - 1 - 2 * f.border;
  /** The terrain samples whose world point lies under a box (with a cell of rounding, so a cell the box cuts counts). */
  const boxSamples = (b: Box): { k: number; x: number; y: number }[] => {
    const bounds = boxBounds(b, 0);
    const reach = CELL * 0.75;
    const out: { k: number; x: number; y: number }[] = [];
    const seen = new Set<number>();
    const i0 = Math.max(0, Math.floor(bounds.x0 / CELL) - 1);
    const i1 = Math.min(cellsX, Math.ceil(bounds.x1 / CELL) + 1);
    const j0 = Math.max(0, Math.floor(bounds.y0 / CELL) - 1);
    const j1 = Math.min(cellsY, Math.ceil(bounds.y1 / CELL) + 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * CELL;
      const y = j * CELL;
      if (pointBoxDist(b, x, y) > reach) continue;
      const k = idx(x, y);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ k, x, y });
    }
    return out;
  };
  /** The corners and edge middles of a box: the points that must stand on clear ground. */
  const boxPerimeter = (b: Box): PtV0[] => [[1, 1], [1, -1], [-1, -1], [-1, 1], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([d, s]) => boxPoint(b, (d as number) * b.hd, (s as number) * b.hf)) as PtV0[];

  /** The rules of a structure whose body is the ruleset's box: its turned box against the pads, lanes, water, props and slopes (slice O6g). */
  const baseRulesBox = (role: MapObjectiveRoleV0, lv: (typeof LEVELS)[number], p: PtV0, geo: MapPaletteGeometryV0, onRoute: boolean, geometryOnly: boolean, padded: boolean): string | null => {
    const [x, y] = p;
    const face = headingAt(p);
    const footprint = { depth: geo.majorRadius, frontage: geo.minorRadius };
    const box = boxOf(x, y, face, footprint);
    const bounds = boxBounds(box, 0);
    if (bounds.x0 < 40 || bounds.x1 > f.w - 40 || bounds.y0 < 40 || bounds.y1 > f.h - 40) return 'edge';
    // Route cannons must clear the pad at the heading written by ObjectSink. Keep legacy band placement unchanged.
    const padBox = onRoute && role === 'cannon' ? boxOf(x, y, roundObjectAngle(face), footprint) : box;
    for (const s of starts) {
      const d = pointBoxDist(padBox, s[0] as number, s[1] as number);
      if (d < st.padRadius + lv.margin) return 'pad-gap';
      if (role === 'solar' && d < OBJECTIVE_RULES.solarPads * st.padRadius) return 'pad-gap';
      if (role === 'cannon' && lv.reach && d - st.padRadius < cannonPadReach) return 'pad-reach';
    }
    if (role === 'solar') {
      const share = edgeShare(p, f.w, f.h);
      if (share < OBJECTIVE_RULES.outskirts || share > SOLAR_MAX) return 'band';
    } else if (!onRoute) {
      const rho = dist(p, centre);
      if (!(role === 'cannon' && rho < 1) && (rho < lv.band[0] * ring || rho > lv.band[1] * ring)) return 'band';
    }
    if (!geometryOnly) for (const q of avoid) if (pointBoxDist(box, q[0] as number, q[1] as number) < OBJECTIVE_RULES.supplyGap) return 'supply-gap';
    const samples = boxSamples(box);
    for (const s of samples) {
      if ((t.laneDist[s.k] as number) < LANE_HALF + lv.lane) return 'lane-clearance';
      if (!geometryOnly && badTerrain(s.k, padded)) return 'terrain';
      if (!geometryOnly && (w.wet[s.k] === 1)) return 'water';
      if (!geometryOnly && (!walkable(s.x, s.y))) return 'standing-room';
      if (!geometryOnly && (inp.net !== undefined && inp.net.index.distance([s.x, s.y], 80) < 18 + 6)) return 'road-clearance';
    }
    for (const [px, py] of boxPerimeter(box)) {
      const k = idx(px, py);
      if ((t.laneDist[k] as number) < LANE_HALF + lv.lane) return 'lane-clearance';
      if (!geometryOnly && badTerrain(k, padded)) return 'terrain';
      if (!geometryOnly && (w.wet[k] === 1)) return 'water';
    }
    if (!geometryOnly && (Math.abs(hAt(x + CELL, y) - hAt(x - CELL, y)) > 5 || Math.abs(hAt(x, y + CELL) - hAt(x, y - CELL)) > 5)) return 'slope';
    const h0 = geometryOnly ? 0 : hAt(x, y);
    for (const s of samples) if (!geometryOnly && (Math.abs((t.h[s.k] as number) - h0) > 3)) return 'slope';
    if (!geometryOnly && (!walkable(x, y))) return 'standing-room';
    for (const [ex, ey] of boxPerimeter(box)) if (!geometryOnly && (!walkable(ex, ey))) return 'standing-room';
    // the margin round it: the pathfinder grows cliffs and the shore by a cell, and a unit must be able to stand beside the box
    for (const [ex, ey] of boxPerimeter(boxOf(x, y, headingAt(p), { depth: geo.majorRadius + CLEAR_MARGIN, frontage: geo.minorRadius + CLEAR_MARGIN }))) if (!geometryOnly && (!walkable(ex, ey))) return 'standing-room';
    if (river !== null) for (const s of samples) if (river.dist(s.x, s.y) < river.width * 0.5 + 25) return 'river-clearance';
    for (const br of bridges) if (segBoxDist(box, br.from, br.to) < 60) return 'bridge-clearance';
    for (const q of bridgeEnds) if (pointBoxDist(box, q[0] as number, q[1] as number) < 120) return 'bridge-clearance';
    return null;
  };
  const baseRules = (role: MapObjectiveRoleV0, lv: (typeof LEVELS)[number], p: PtV0, onRoute = false, geometryOnly = false, padded = false): string | null => {
    const geo = geoOf(role);
    if (geo !== undefined && geo.shape === 'box') return baseRulesBox(role, lv, p, geo, onRoute, geometryOnly, padded);
    // a palette without the rules' geometry (or a body that is not a box) is held to the built-in clearance radius
    const r = geo === undefined ? OBJECTIVE_RULES.radius[role] : Math.ceil(geo.majorRadius);
    const [x, y] = p;
    if (x < 40 + r || x > f.w - 40 - r || y < 40 + r || y > f.h - 40 - r) return 'edge';
    for (const s of starts) {
      const d = dist(p, s);
      if (d < st.padRadius + lv.margin) return 'pad-gap';
      if (role === 'solar' && d < OBJECTIVE_RULES.solarPads * st.padRadius) return 'pad-gap';
      if (role === 'cannon' && lv.reach && d - st.padRadius < cannonPadReach) return 'pad-reach';
    }
    if (role === 'solar') {
      const share = edgeShare(p, f.w, f.h);
      if (share < OBJECTIVE_RULES.outskirts || share > SOLAR_MAX) return 'band';
    } else if (!onRoute) {
      const rho = dist(p, centre);
      if (!(role === 'cannon' && rho < 1) && (rho < lv.band[0] * ring || rho > lv.band[1] * ring)) return 'band';
    }
    if (!geometryOnly) for (const q of avoid) if (dist(p, q) < OBJECTIVE_RULES.supplyGap + r) return 'supply-gap';
    const k = idx(x, y);
    if ((t.laneDist[k] as number) < LANE_HALF + r + lv.lane) return 'lane-clearance';
    if (!geometryOnly && badTerrain(k, padded)) return 'terrain';
    if (!geometryOnly && (inp.net !== undefined && inp.net.index.distance([x, y], 80) < 18 + r + 6)) return 'road-clearance';
    if (!geometryOnly && (wetAt(x, y) || wetAt(x + r, y) || wetAt(x - r, y) || wetAt(x, y + r) || wetAt(x, y - r))) return 'water';
    // level ground: the slope under the footprint's centre and its four edge points
    if (!geometryOnly && (Math.abs(hAt(x + CELL, y) - hAt(x - CELL, y)) > 5 || Math.abs(hAt(x, y + CELL) - hAt(x, y - CELL)) > 5)) return 'slope';
    const h0 = geometryOnly ? 0 : hAt(x, y);
    for (const hh of [hAt(x + r, y), hAt(x - r, y), hAt(x, y + r), hAt(x, y - r)]) if (!geometryOnly && (Math.abs(hh - h0) > 3)) return 'slope';
    // the footprint and a margin round it (the pathfinder grows cliffs and the shore by a cell, and a unit must be able to stand beside it) are walkable ground the first start can reach
    if (!geometryOnly && (!walkable(x, y))) return 'standing-room';
    for (const [ox, oy] of [[r, 0], [-r, 0], [0, r], [0, -r]] as const) if (!geometryOnly && (!walkable(x + ox, y + oy))) return 'standing-room';
    const m = r + CLEAR_MARGIN;
    const dm = m * 0.7071067811865476;
    for (const [ox, oy] of [[m, 0], [-m, 0], [0, m], [0, -m], [dm, dm], [-dm, dm], [dm, -dm], [-dm, -dm]] as const) if (!geometryOnly && (!walkable(x + ox, y + oy))) return 'standing-room';
    if (river !== null && river.dist(x, y) < river.width * 0.5 + 25 + r) return 'river-clearance';
    for (const b of bridges) if (distSeg(x, y, b.from, b.to) < 60 + r) return 'bridge-clearance';
    for (const q of bridgeEnds) if (dist(p, q) < 120) return 'bridge-clearance';
    return null;
  };
  // 1.12.0: a route drone tower stands as near a pad as its reach allows (`routeTowerMargin`); every other site keeps the first level's margin
  const towerLevel = inp.routes === true ? { ...LEVELS[0]!, margin: routeTowerMargin(palette, st.padRadius) } : LEVELS[0]!;
  return { walkable, failure: (role: MapObjectiveRoleV0, p: PtV0, geometryOnly = false, padded = false) => baseRules(role, role === 'droneTower' ? towerLevel : LEVELS[0]!, p, true, geometryOnly, padded), bandOk: (role: MapObjectiveRoleV0, level: number, p: PtV0) => baseRules(role, LEVELS[level]!, p) === null };
}

export function placeObjectives(inp: ObjectivesInput): ObjectivesResult {
  const { g, f, palette, st, sink } = inp;
  const none: ObjectivesResult = { positions: [], placed: { cannon: [], droneTower: [], factory: [], solar: [] }, left: [], level: 0, feature: 'objectives none' };
  const tpl = palette.objectives;
  if (tpl === undefined) return none;
  const starts = st.starts;
  const n = starts.length;
  const centre: PtV0 = [f.w / 2, f.h / 2];
  const ring = starts.reduce((a, p) => a + dist(p, centre), 0) / n;
  // the table's count is what solar.io asked for, and the largest fair count at or below it is what a map gets when the table's cannot stand fairly; a count above the table's (one per start) is
  // tried only when none at or below it is fair on any rule level, and only where `aboveTableAllowed` (the factory and the solar tower, and the cannon of a two player map)
  const table = objectiveCounts(inp.players, g.name);
  const atOrBelow = Object.fromEntries(OBJECTIVE_ROLES.map((r) => [r, Array.from({ length: table[r] }, (_, k) => table[r] - k)])) as Record<MapObjectiveRoleV0, number[]>;
  const withAbove = Object.fromEntries(OBJECTIVE_ROLES.map((r) => [r, [...atOrBelow[r], ...(inp.players > table[r] && aboveTableAllowed(r, inp.players) ? [inp.players] : [])]])) as Record<MapObjectiveRoleV0, number[]>;
  const callerOff = new Set<MapObjectiveRoleV0>((inp.off ?? []).map((o) => o.role));
  // all starts alike (one orbit of the group) means the bar is the note's 5%; otherwise 15% and a role may be dropped
  const bar = OBJECTIVE_RULES.spreadBar;
  const fixed: Record<MapObjectiveRoleV0, PtV0[]> = {
    cannon: callerOff.has('cannon') ? [] : inp.armed?.cannon ?? [],
    droneTower: callerOff.has('droneTower') ? [] : inp.armed?.droneTower ?? [], factory: [], solar: [],
  };
  const fixedPositions = [...fixed.cannon, ...fixed.droneTower];
  const site = objectiveSiteRules(inp);
  const { walkable } = site;
  const cands = candidates(starts, f);
  const subs = subgroups(g);
  const round = (p: readonly number[]): PtV0 => [Math.round(p[0] as number), Math.round(p[1] as number)];
  const rules = palette.objectiveRules;

  const targetOf = (role: MapObjectiveRoleV0, p: PtV0): number => (role === 'solar' ? Math.abs(edgeShare(p, f.w, f.h) - SOLAR_TARGET) : Math.abs(dist(p, centre) / ring - BAND_TARGET[role]));

  // slice O6g: the placer's own free-route grid, made once: the walkable ground it places on, with the rules' cannon reach removed per candidate. The route is a breadth-first path (the
  // same `routeOutside` the analyser walks), not a straight line. The same ground carries the two player single cannon's ground-distance fields, made once per attempt (two Dijkstras;
  // a candidate is then one array lookup), and reused by every alternative.
  const routeSetup = (() => {
    const range = rules?.range.cannon;
    const geo = rules?.geometry.cannon;
    if (range === undefined || geo === undefined) return null;
    const reach = range + footprintRadius(geo);
    const cols = f.sx - 1;
    const rows = f.sy - 1;
    const open = new Uint8Array(cols * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = (i + 0.5) * CELL;
      const y = (j + 0.5) * CELL;
      open[j * cols + i] = x < f.w && y < f.h && walkable(x, y) ? 1 : 0;
    }
    // a route must be as wide as the existing route metrics demand, or a one-cell slit would count as a lane a vehicle can drive
    const clr = routeClearance(cols, rows, (c) => open[c] === 1);
    const colOf = (x: number): number => Math.min(cols - 1, Math.max(0, Math.floor(x / CELL)));
    const rowOf = (y: number): number => Math.min(rows - 1, Math.max(0, Math.floor(y / CELL)));
    const grid: RouteGrid = {
      cols, rows,
      clear: (c) => (clr[c] as number) >= ROUTE_MIN_CLEARANCE,
      centre: (c) => { const i = c % cols; const j = (c - i) / cols; return [(i + 0.5) * CELL, (j + 0.5) * CELL]; },
      colOf, rowOf,
    };
    // the same grid without the route width: the ground a unit walks for the distance metric (the analyser walks the probe's walkable cells, not only its wide corridors)
    const walkGrid: RouteGrid = { ...grid, clear: (c) => open[c] === 1 };
    const startCells = starts.map((s) => rowOf(s[1] as number) * cols + colOf(s[0] as number));
    const pairs = (inp.armed === undefined ? neighbourPairs(starts) : keyRoutePairs(starts, [f.w, f.h])).map(([i, j]) => [startCells[i] as number, startCells[j] as number] as [number, number]);
    return { reach, grid, walkGrid, startCells, pairs };
  })();
  /** True when at least one ground route between every neighbouring pair stays outside every cannon's reach; remembered per set (the grid and the reach do not depend on the level). */
  let cannonRouteRejected = false;
  const routeMemo = new Map<string, boolean>();
  const cannonRouteOk = (pts: readonly PtV0[]): boolean => {
    if (routeSetup === null) return true;
    const key = pts.map((p) => `${p[0]},${p[1]}`).sort().join('|');
    const hit = routeMemo.get(key);
    if (hit !== undefined) return hit;
    const blockers: CannonReach[] = pts.map((p) => ({ pos: p, reach: routeSetup.reach }));
    const mask = routeBlocked(routeSetup.grid, blockers);
    const ok = routeSetup.pairs.every(([from, to]) => routeOutside(routeSetup.grid, from, to, blockers, mask));
    routeMemo.set(key, ok);
    return ok;
  };
  // slice O6g (merge owner, 2026-12-13): on a two player map a single cannon must also be fair by the ground route (both starts reach it; the spread of their ground distances is inside
  // the 5% bar). The two start fields are made once per attempt, over the placer's own walkable grid, and every candidate is one lookup in each.
  let cannonGroundRejected = false;
  let groundFields: Float64Array[] | null = null;
  const cannonGroundOk = (p: PtV0): boolean => {
    if (routeSetup === null) return true;
    if (groundFields === null) groundFields = routeSetup.startCells.map((c) => groundDistanceField(routeSetup.walkGrid, c));
    const cell = routeSetup.walkGrid.rowOf(p[1]) * routeSetup.walkGrid.cols + routeSetup.walkGrid.colOf(p[0]);
    const spread = distanceSpread(groundFields.map((field) => field[cell] as number));
    if (spread === null || spread > OBJECTIVE_RULES.spreadBar + 1e-9) { cannonGroundRejected = true; return false; }
    return true;
  };

  /** The rules of one structure by itself (level, ground, clearances), by role and level; the others placed are `fits`. */
  const memo = new Map<string, boolean>();
  const baseOk = (role: MapObjectiveRoleV0, li: number, p: PtV0): boolean => {
    const key = `${role}|${li}|${p[0]}|${p[1]}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const v = site.bandOk(role, li, p);
    memo.set(key, v);
    return v;
  };
  /** A structure of a role may stand at p given the structures already placed; the centre is the cannon's only when it stands alone. */
  const fits = (role: MapObjectiveRoleV0, li: number, p: PtV0, others: readonly PtV0[], single: boolean): boolean => {
    if (role === 'cannon' && !single && dist(p, centre) < 1) return false;
    if (fixedPositions.some((q) => dist(p, q) < OBJECTIVE_RULES.apart)) return false;
    for (const q of others) if (dist(p, q) < (LEVELS[li] as (typeof LEVELS)[number]).apart) return false;
    return baseOk(role, li, p);
  };

  const spreadOf = (pts: readonly PtV0[]): number => {
    if (pts.length === 0) return Infinity;
    const ds = starts.map((s) => Math.min(...pts.map((q) => dist(s, q))));
    const lo = Math.min(...ds);
    return lo <= 0 ? Infinity : (Math.max(...ds) - lo) / lo;
  };

  /** How many alternatives of each role the search keeps, and how far apart two alternatives stand (so they differ in where, not by a lattice step). */
  const KEEP = 5;
  const DIVERSE = 150;
  /** How many of a cannon's alternatives the free-route check walks before it gives up on the count (each is one breadth-first search: a bound, not a rule). */
  const ROUTE_TRIES = 24;
  const before = (x: readonly number[], y: readonly number[]): boolean => { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return (x[i] as number) < (y[i] as number); return false; };

  /** The structures of one role, best first: orbits of the right size within the bar (a few that differ), else the one fairest searched group. */
  const optionsFor = (role: MapObjectiveRoleV0, want: number, li: number, others: readonly PtV0[]): PtV0[][] => {
    const apart = (LEVELS[li] as (typeof LEVELS)[number]).apart;
    const found: { key: number[]; pts: PtV0[] }[] = [];
    cands.forEach((p0, order) => {
      if (!baseOk(role, li, p0)) return;
      for (const ks of subs) {
        if (ks.length < want) continue;
        const pts: PtV0[] = [];
        for (const k of ks) {
          const q = round(g.apply(k, p0));
          if (!pts.some((o) => same(o, q))) pts.push(q);
        }
        if (pts.length !== want) continue;
        let ok = true;
        for (let i = 0; i < pts.length && ok; i++) {
          if (!fits(role, li, pts[i] as PtV0, others, want === 1)) ok = false;
          for (let j = i + 1; j < pts.length && ok; j++) if (dist(pts[i] as PtV0, pts[j] as PtV0) < apart) ok = false;
        }
        if (!ok) continue;
        const sp = spreadOf(pts);
        if (sp > bar) continue;
        const crowd = others.length === 0 ? 500 : Math.min(500, Math.min(...pts.map((q) => Math.min(...others.map((o) => dist(q, o))))));
        const dev = pts.reduce((a, q) => a + (role === 'cannon' && want === 1 ? dist(q, centre) / ring : targetOf(role, q)), 0) / pts.length;
        found.push({ key: [Math.round(sp * 100), -Math.floor(crowd / 50), Math.round(dev * 1000), order], pts });
      }
    });
    found.sort((x, y) => (before(x.key, y.key) ? -1 : before(y.key, x.key) ? 1 : 0));
    const out: PtV0[][] = [];
    let tried = 0;
    for (const c of found) {
      if (out.length >= KEEP || tried >= ROUTE_TRIES) break;
      tried++;
      // slice O6g: a two player single cannon that is fair in a straight line but not by the ground route is not an alternative; a cannon set that leaves no ground route between some
      // neighbouring pair is not one either
      if (role === 'cannon' && want === 1 && starts.length === 2 && !cannonGroundOk(c.pts[0] as PtV0)) continue;
      if (role === 'cannon' && !cannonRouteOk(c.pts)) { cannonRouteRejected = true; continue; }
      if (out.every((o) => o.every((q) => c.pts.every((r) => dist(q, r) >= DIVERSE)))) out.push(c.pts);
    }
    if (out.length > 0) return out;
    const one = searchSet(role, want, li, others);
    if (one === null) return [];
    if (role === 'cannon' && want === 1 && starts.length === 2 && !cannonGroundOk(one.pts[0] as PtV0)) return [];
    if (role === 'cannon' && !cannonRouteOk(one.pts)) { cannonRouteRejected = true; return []; }
    return [one.pts];
  };

  /**
   * No orbit fits (a map whose bases are not all alike, or a layout whose group is smaller than the count): choose `want` single structures so that every start has one within
   * [lo, lo * (1 + x)] and none nearer. For each spread `x` of `spreads` (least first) and each `lo` of a grid, the points that are no nearer than `lo` to any start are grouped by which starts
   * they are near enough to, and a depth-first search covers all the starts with `want` groups; the first `x` with a cover wins (the spread is then at most `x`), then the cover
   * whose structures stand nearest where the role prefers. The result is a function of the candidates only.
   */
  const searchSet = (role: MapObjectiveRoleV0, want: number, li: number, others: readonly PtV0[], spreads: readonly number[] = [bar]): { pts: PtV0[]; x: number } | null => {
    const apart = (LEVELS[li] as (typeof LEVELS)[number]).apart;
    const singles = cands.filter((p) => fits(role, li, p, others, want === 1)).map((p, order) => ({ p, order, d: starts.map((s) => dist(s, p)), dev: role === 'cannon' && want === 1 ? dist(p, centre) / ring : targetOf(role, p) }));
    if (singles.length < want) return null;
    const near = singles.map((q) => Math.min(...q.d));
    const full = (1 << starts.length) - 1;
    const loMin = Math.min(...near);
    const loMax = Math.max(...near);
    for (const x of spreads) {
      let best: { pts: PtV0[]; dev: number } | null = null;
      for (let lo = Math.max(1, Math.floor(loMin / 25) * 25); lo <= loMax; lo += 25) {
        const hi = lo * (1 + x);
        const groups = new Map<number, typeof singles>();
        const pad: typeof singles = [];
        singles.forEach((q, i) => {
          if ((near[i] as number) < lo) return;
          let mask = 0;
          q.d.forEach((d, k) => { if (d <= hi) mask |= 1 << k; });
          if (mask === 0) pad.push(q);
          else groups.set(mask, [...(groups.get(mask) ?? []), q]);
        });
        let union = 0;
        for (const m of groups.keys()) union |= m;
        if (union !== full) continue;
        const masks = [...groups.entries()].map(([m, qs]) => ({ m, qs: qs.sort((a, b) => a.dev - b.dev || a.order - b.order).slice(0, 8), pop: m.toString(2).replace(/0/g, '').length }));
        masks.sort((a, b) => b.pop - a.pop || a.qs[0]!.dev - b.qs[0]!.dev || a.m - b.m);
        let nodes = 0;
        let found: PtV0[] | null = null;
        const dfs = (chosen: PtV0[], covered: number): void => {
          if (found !== null || nodes++ > 4000) return;
          if (covered === full) { found = chosen; return; }
          if (chosen.length === want) return;
          let u = 0;
          while ((covered >> u) & 1) u++;
          for (const g of masks) {
            if (!((g.m >> u) & 1)) continue;
            for (const q of g.qs) {
              if (chosen.some((o) => dist(o, q.p) < apart)) continue;
              dfs([...chosen, q.p], covered | g.m);
              if (found !== null) return;
              break;
            }
          }
        };
        dfs([], 0);
        if (found === null) continue;
        const pts: PtV0[] = found;
        const rest = [...[...groups.values()].flat(), ...pad].sort((a, b) => a.dev - b.dev || a.order - b.order);
        for (const q of rest) {
          if (pts.length >= want) break;
          if (pts.every((o) => dist(o, q.p) >= apart)) pts.push(q.p);
        }
        if (pts.length !== want) continue;
        const dev = pts.reduce((a, q) => a + (role === 'cannon' && want === 1 ? dist(q, centre) / ring : targetOf(role, q)), 0) / pts.length;
        if (best === null || dev < best.dev - 1e-9) best = { pts, dev };
      }
      if (best !== null && spreadOf(best.pts) <= x + 1e-9) return { pts: best.pts, x };
    }
    return null;
  };

  /** One level: roles in order, each trying its alternatives (a later role that has no room sends the search back to the earlier roles' next alternative). */
  const runLevel = (li: number, counts: Record<MapObjectiveRoleV0, number[]>, off: ReadonlySet<MapObjectiveRoleV0>): { placed: Record<MapObjectiveRoleV0, PtV0[]>; dropped: MapObjectiveRoleV0[] } => {
    let bestPlaced = fixed;
    let bestDropped: MapObjectiveRoleV0[] = ORDER.filter((r) => !off.has(r) && fixed[r].length === 0);
    let tries = 0;
    const go = (k: number, placed: Record<MapObjectiveRoleV0, PtV0[]>, dropped: MapObjectiveRoleV0[]): boolean => {
      if (k === ORDER.length) {
        if (weightOf(dropped) < weightOf(bestDropped)) { bestDropped = dropped; bestPlaced = placed; }
        return dropped.length === 0;
      }
      if (tries++ > 200) return false;
      const role = ORDER[k] as MapObjectiveRoleV0;
      if (off.has(role) || fixed[role].length > 0) return go(k + 1, placed, dropped);
      const others = ORDER.filter((r) => r !== role).flatMap((r) => placed[r]);
      for (const want of counts[role]) {
        for (const pts of optionsFor(role, want, li, others)) {
          if (go(k + 1, { ...placed, [role]: pts }, dropped)) return true;
        }
      }
      return go(k + 1, placed, [...dropped, role]);
    };
    go(0, fixed, []);
    return { placed: bestPlaced, dropped: bestDropped };
  };

  type Run = { placed: Record<MapObjectiveRoleV0, PtV0[]>; dropped: MapObjectiveRoleV0[]; level: number };
  /** The lighter set of left-out roles first (the drone tower goes before the cannon, the cannon before the solar tower, the factory last), then the smaller shortfall from the table's counts. */
  const shortfall = (r: Run, off: ReadonlySet<MapObjectiveRoleV0>): number => OBJECTIVE_ROLES.reduce((a, k) => a + (r.dropped.includes(k) || off.has(k) ? 0 : Math.max(0, table[k] - r.placed[k].length)), 0);
  const better = (a: Run, b: Run, off: ReadonlySet<MapObjectiveRoleV0>): boolean => weightOf(a.dropped) < weightOf(b.dropped) || (weightOf(a.dropped) === weightOf(b.dropped) && shortfall(a, off) < shortfall(b, off));
  const search = (counts: Record<MapObjectiveRoleV0, number[]>, off: ReadonlySet<MapObjectiveRoleV0>): Run => {
    let best: Run | null = null;
    for (let li = 0; li < LEVELS.length; li++) {
      const run: Run = { ...runLevel(li, counts, off), level: li };
      if (best === null || better(run, best, off)) best = run;
      if (best.dropped.length === 0 && shortfall(best, off) === 0) break;
    }
    return best as Run;
  };
  /**
   * The roles stand fairly together, or the lightest set is left out: each prefix of `DROP_ORDER` (nothing, the drone tower, the drone tower and the cannon, ...) is tried, and a prefix is
   * worth trying only while it weighs less than the best set so far and some role that is out can stand fairly by itself (a role with no fair set alone is out whatever the others do, and
   * stays in `dropped`; one that stands once an earlier role of the order is out is `competing`).
   */
  const settle = (counts: Record<MapObjectiveRoleV0, number[]>): Run & { competing: MapObjectiveRoleV0[]; weight: number } => {
    let best: (Run & { competing: MapObjectiveRoleV0[]; weight: number }) | null = null;
    for (let k = 0; k <= DROP_ORDER.length; k++) {
      const prefix = DROP_ORDER.slice(0, k).filter((r) => !callerOff.has(r) && fixed[r].length === 0);
      if (best !== null && weightOf(prefix) >= best.weight) break;
      const off = new Set<MapObjectiveRoleV0>([...callerOff, ...prefix]);
      const run = search(counts, off);
      const weight = weightOf(prefix) + weightOf(run.dropped);
      if (best === null || weight < best.weight) best = { ...run, competing: prefix, weight };
      if (run.dropped.length === 0) break;
      // leaving out an earlier role only helps a role that has a fair set when it stands alone
      const alone = (r: MapObjectiveRoleV0): boolean => !search(counts, new Set<MapObjectiveRoleV0>(OBJECTIVE_ROLES.filter((x) => x !== r))).dropped.includes(r);
      if (!run.dropped.some(alone)) break;
    }
    return best as Run & { competing: MapObjectiveRoleV0[]; weight: number };
  };
  let chosen = settle(atOrBelow);
  // a role that may go above the table (the factory, the solar tower) and has no fair count at or below it on any rule level: one per start. A role that has a fair count keeps it.
  const needAbove = chosen.dropped.filter((r) => withAbove[r].length > atOrBelow[r].length && !callerOff.has(r));
  if (needAbove.length > 0) {
    const next = settle(Object.fromEntries(OBJECTIVE_ROLES.map((r) => [r, needAbove.includes(r) ? withAbove[r] : atOrBelow[r]])) as Record<MapObjectiveRoleV0, number[]>);
    if (next.weight < chosen.weight) chosen = next;
    // a role may also have to go above the table so that the armed roles can stand (a factory of one per start leaves room that a fair three does not): every role that may, when that leaves out less
    if (chosen.weight > 0 && OBJECTIVE_ROLES.some((r) => withAbove[r].length > atOrBelow[r].length && !needAbove.includes(r) && !callerOff.has(r))) {
      const all = settle(withAbove);
      if (all.weight < chosen.weight) chosen = all;
    }
  }
  const level = chosen.level;

  const reasonOf = (role: MapObjectiveRoleV0): string => {
    if (role === 'solar') return `no fair set stands in the outskirts (${OBJECTIVE_RULES.outskirts * 100}% of the way to the edge or more) on this ground`;
    // slice O6g: a cannon that covers every ground route between neighbouring bases, or (two players) a single one that is more than 5% longer for one start than the other by the
    // ground route, is not used, and the report says so
    if (role === 'cannon' && (cannonGroundRejected || cannonRouteRejected)) {
      const why = [cannonGroundRejected ? 'is more than 5% farther from one start than the other by the ground route' : '', cannonRouteRejected ? "puts a ground route between neighbouring bases inside a cannon's range" : ''].filter(Boolean).join(', or ');
      return `every fair cannon position (a single one${aboveTableAllowed('cannon', inp.players) ? ', and the mirrored pair' : ''}) ${why}, so the map has no cannon`;
    }
    if (!aboveTableAllowed(role, inp.players) && (role === 'cannon' || role === 'droneTower')) return `no fair count of ${table[role]} or fewer stands on this ground, and the ${ROLE_NAME[role]} may not go above the table's ${table[role]}`;
    return 'no fair set stands on this ground';
  };
  const left: LeftOut[] = [
    ...(inp.off ?? []),
    ...chosen.competing.map((role) => ({ role, reason: 'its places compete with the other structures\' (the drone tower is left out first, then the cannon, the solar tower, the war factory last), so it is left out for the rest to stand fairly' })),
    ...chosen.dropped.map((role) => ({ role, reason: reasonOf(role) })),
  ];

  const positions: PtV0[] = [];
  for (const role of OBJECTIVE_ROLES) {
    for (const p of chosen.placed[role]) {
      const face = dmath.atan2(centre[1] - p[1], centre[0] - p[0]);
      sink.addAt(tpl[role], p, 'civilian', face);
      positions.push(p);
    }
  }
  const c = chosen.placed;
  // the report says when a role has more or fewer than the table's count, and why
  const above = OBJECTIVE_ROLES.filter((r) => c[r].length > table[r]);
  const below = OBJECTIVE_ROLES.filter((r) => c[r].length > 0 && c[r].length < table[r]);
  const routeCannon = above.includes('cannon') && (cannonGroundRejected || cannonRouteRejected) ? '; the cannon pair is fair to both starts by the ground route and leaves a ground route between them free where no single cannon is' : '';
  // 1.12.0: a route drone tower above the table stands on a route no cannon covers; that is not the fair-count fallback
  const routed = above.filter((r) => inp.routes === true && r === 'droneTower' && fixed[r].length > 0);
  const note = `${routed.length > 0 ? ` above-table=${routed.map((r) => `${r}:${c[r].length}`).join(',')} (one per route no cannon covers)` : ''}${above.length > routed.length ? ` above-table=${above.filter((r) => !routed.includes(r)).map((r) => `${r}:${c[r].length}`).join(',')} (no fair count of ${above.filter((r) => !routed.includes(r)).map((r) => `${table[r]} or fewer ${r}`).join(', ')} stands fairly with the other structures on this ground, so one per start${routeCannon})` : ''}${below.length > 0 ? ` below-table=${below.map((r) => `${r}:${c[r].length}of${table[r]}`).join(',')} (the table's count cannot stand fair to every start on this ground${below.includes('cannon') && cannonRouteRejected ? ', or leaves no ground route free' : ''})` : ''}`;
  return {
    positions, placed: c, left, level,
    feature: `objectives cannon=${c.cannon.length} drone=${c.droneTower.length} factory=${c.factory.length} solar=${c.solar.length} level=${level}${note}${left.length > 0 ? ` left-out=${left.map((l) => `${ROLE_NAME[l.role]} (${l.reason})`).join('; ')}` : ''}`,
  };
}

// ── garrisonable buildings (generator 1.9.0, docs/plans/2050-objectives-build.md section 3, slice O6b/O6c; solar.io: infantry enter certain neutral buildings and fire from inside; the merge owner's
// condition: "so a map does not become all bunkers"). A pass after the props are placed gives every start 2 garrison buildings, in whole orbits of the symmetry group (so each start has the same),
// outside the base pads and in the contested band. It draws no random number. First it swaps civic props the prop stage placed for their garrison variants (the palette's `garrisons`), the
// orbits that stand nearest the middle of the band first; where those leave a start short (a map with few civic buildings: a farm map, a forest, most 2 player maps) it builds the rest itself,
// in the same order of preference, of kinds that suit the land use where it stands (a farmhouse or a barn on farmland, a police station only in a town or a core), on ground a building may
// stand on: off the roads, bridges, water and cliffs, clear of every other object (trees, bushes and rocks under the footprint are taken out) and of the structures, and outside the cannon's
// minimum range.

/** The rules of the pass, as data. */
export const GARRISON_RULES = {
  /** Garrison buildings per start. */
  perStart: 2,
  /** At least this far outside every base pad. */
  padMargin: 150,
  /** The contested band, as a share of the start ring's radius from the map centre (the rest is the bases' own ground and the edge). */
  band: [0.25, 0.80] as readonly [number, number],
  /** The preferred distance from the centre inside the band. */
  target: 0.52,
  /** At least this far from every other garrison building (so two never stand as one bunker). */
  apart: 160,
  /** The cannon's minimum range: a garrison building stands outside it (plus its own footprint), so none is a place the cannon cannot hit. */
  cannonMinRange: 120,
  /** Clear ground between a built building and a lane's corridor, tried after the props' own (`BLOCKING_LANE_GAP`) left a start short. */
  nearLane: [20] as readonly number[],
  /** The spacing of the lattice the built garrison buildings are looked for on. */
  step: 15,
} as const;

/** Half extents (major, minor) of each garrison prop's footprint, from `tools/content/props.json` (a test keeps this table equal to the file). */
export const GARRISON_SIZES: Readonly<Record<string, readonly [number, number]>> = {
  PoliceStation: [16, 21], FireStation: [13, 18], Hospital: [28, 21], Church: [32, 19], Supermarket: [26, 27], CivBlock: [22, 22], RowShop: [19, 30], CivShop: [28, 20],
  CivWarehouse: [35, 23], TownHouse: [20, 16], CivHouse: [23, 17], Farmhouse: [20, 22], Barn: [26, 20], SkiLodge: [28, 33], Motel: [19.5, 51], CivCottage: [18, 15],
};

/**
 * The kinds of building that suit each land use, in the order a map takes them (the first orbit built takes the first, the next the second, and so on, so a map has a mix): a farm has a
 * farmhouse and a barn, a forest a cottage and a lodge, a suburb houses, a town shops and the civic buildings, a core blocks and the large civic buildings. The Motel is left out (its footprint
 * is 100 across).
 */
export const GARRISON_KINDS: Readonly<Record<PatchKind, readonly string[]>> = {
  farm: ['Farmhouse', 'Barn'],
  forest: ['CivCottage', 'SkiLodge'],
  suburb: ['CivHouse', 'CivCottage', 'TownHouse'],
  town: ['TownHouse', 'RowShop', 'CivShop', 'PoliceStation', 'FireStation', 'Church', 'CivHouse'],
  core: ['CivBlock', 'Supermarket', 'PoliceStation', 'FireStation', 'Hospital', 'CivWarehouse', 'Church', 'RowShop'],
};

/** Classes of prop that a new building clears away rather than keeps off: the scenery, not the settlements, cars and fences. */
const SCENERY: ReadonlySet<string> = new Set(['tree', 'deadtree', 'bush', 'rock', 'boulder']);

/** What the pass needs of the ground to build: the stage-10 inputs of the map. Without it the pass only swaps props. */
export interface GarrisonGround {
  t: Terrain;
  w: WaterResult;
  cliff: Uint8Array;
  /** Supply sites, tech buildings and the structures: kept clear. */
  avoid: readonly PtV0[];
  /** The palette's biome, for the radius and class of each prop template. */
  biome: string;
  net?: NetResult;
  plan?: LandUse;
}

export interface GarrisonsInput {
  g: SymGroup;
  f: Frame;
  palette: MapPaletteV0;
  st: Starts;
  sink: ObjectSink;
  ground?: GarrisonGround;
  /** True on the attempts that may ship fewer garrison buildings so that every start has the same number: the extra ones nearest to the other starts are left out. Before that an unequal result is left for the retry. */
  equalize?: boolean;
}

export interface GarrisonsResult {
  /** Buildings now garrisonable (swapped props and built buildings), and the number wanted (2 per start). */
  count: number;
  want: number;
  /** Of `count`, how many the pass built (the rest are swapped props). */
  built: number;
  /** Candidate orbits of civic props found (whole orbits of props of a template with a variant, outside the pads, in the band, none within `apart` of another of its own). */
  orbits: number;
  /** Why there are fewer than wanted; empty when there are not. */
  short: string;
  /** How many stand nearest to each start (a building counts for the start it stands nearest to, and for every start equally near it: `nearestStarts`). */
  perStart: number[];
  feature: string;
}

const sizeRadius = (name: string): number => {
  const z = GARRISON_SIZES[name];
  return z === undefined ? 35 : Math.ceil(hyp(z[0], z[1]));
};

export function placeGarrisons(inp: GarrisonsInput): GarrisonsResult {
  const { g, f, palette, st, sink } = inp;
  const variants = palette.garrisons;
  const starts = st.starts;
  const want = GARRISON_RULES.perStart * starts.length;
  if (variants === undefined) return { count: 0, want, built: 0, orbits: 0, short: 'the palette has no garrison buildings', perStart: starts.map(() => 0), feature: `garrisons 0/${want} (the palette has no garrison buildings)` };
  const centre: PtV0 = [f.w / 2, f.h / 2];
  const ring = starts.reduce((a, p) => a + dist(p, centre), 0) / starts.length;
  const [lo, hi] = GARRISON_RULES.band;
  // the placed props that have a variant, outside every pad and in the band
  const key = (p: readonly number[]): string => `${Math.round(p[0] as number)},${Math.round(p[1] as number)}`;
  const cand = new Map<string, number>();
  let civic = 0;
  sink.list.forEach((o, i) => {
    if (variants[o.template] === undefined) return;
    civic++;
    const rho = dist(o.pos, centre) / ring;
    if (rho < lo || rho > hi) return;
    if (starts.some((s) => dist(o.pos, s) < st.padRadius + GARRISON_RULES.padMargin)) return;
    cand.set(`${o.template}|${key(o.pos)}`, i);
  });
  const find = (template: string, p: PtV0): number | undefined => {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
      const hit = cand.get(`${template}|${key([p[0] + dx, p[1] + dy])}`);
      if (hit !== undefined) return hit;
    }
    return undefined;
  };
  // whole orbits: every image of the prop under the group is a candidate of the same template, and the images are `apart` from one another
  const taken = new Set<number>();
  const orbits: { members: number[]; dev: number; first: number }[] = [];
  for (const i of [...cand.values()].sort((a, b) => a - b)) {
    if (taken.has(i)) continue;
    const o = sink.list[i] as (typeof sink.list)[number];
    const images = sink.orbitPositions(o.pos);
    const members = images.map((q) => find(o.template, q));
    members.forEach((m) => { if (m !== undefined) taken.add(m); });
    if (images.length !== g.order || members.some((m) => m === undefined)) continue;
    const ms = members as number[];
    const at = ms.map((m) => (sink.list[m] as (typeof sink.list)[number]).pos as PtV0);
    let tight = false;
    for (let a = 0; a < at.length; a++) for (let b = a + 1; b < at.length; b++) if (dist(at[a] as PtV0, at[b] as PtV0) < GARRISON_RULES.apart) tight = true;
    if (tight) continue;
    orbits.push({ members: ms, dev: at.reduce((a, p) => a + Math.abs(dist(p, centre) / ring - GARRISON_RULES.target), 0) / at.length, first: i });
  }
  orbits.sort((a, b) => a.dev - b.dev || a.first - b.first);
  // each start gets `perStart`: a building counts for the start it stands nearest to and for every start equally near it (`nearestStarts`)
  const nearestStart = (p: readonly number[]): number[] => nearestStarts(starts, p);
  const need: number[] = starts.map(() => GARRISON_RULES.perStart);
  const chosen: PtV0[] = [];
  const swap: number[] = [];
  /** What the pass chose, in the order it prefers: a swapped orbit of props or a built orbit, each with the places of its buildings. */
  const units: { swap?: number[]; add?: BuiltGarrison; pts: PtV0[] }[] = [];
  for (const orb of orbits) {
    const pts = orb.members.map((m) => (sink.list[m] as (typeof sink.list)[number]).pos as PtV0);
    const tally = starts.map(() => 0);
    for (const p of pts) for (const k of nearestStart(p)) tally[k] = (tally[k] as number) + 1;
    if (tally.some((t, k) => t > (need[k] as number))) continue;
    if (pts.some((p) => chosen.some((c) => dist(p, c) < GARRISON_RULES.apart))) continue;
    tally.forEach((t, k) => { need[k] = (need[k] as number) - t; });
    chosen.push(...pts);
    swap.push(...orb.members);
    units.push({ swap: orb.members, pts });
    if (need.every((n) => n === 0)) break;
  }
  // the props gave too few: plan the rest (built after the choice is final)
  const plan = need.some((n) => n > 0) && inp.ground !== undefined ? buildGarrisons(inp, inp.ground, variants, need, chosen, nearestStart, ring) : null;
  if (plan !== null) for (const a of plan.adds) units.push({ add: a, pts: a.images });
  // every start the same number: while they differ, leave out the unit nearest the most-served start that the least-served start does not lose by (the latest chosen first)
  const tally = (us: typeof units): number[] => {
    const t = starts.map(() => 0);
    for (const u of us) for (const p of u.pts) for (const k of nearestStart(p)) t[k] = (t[k] as number) + 1;
    return t;
  };
  let kept = units;
  if (inp.equalize === true) {
    kept = [...units];
    for (;;) {
      const t = tally(kept);
      const lo = Math.min(...t);
      const hi = Math.max(...t);
      if (lo === hi) break;
      const top = t.indexOf(hi);
      const serves = (u: (typeof units)[number], k: number): boolean => u.pts.some((p) => nearestStart(p).includes(k));
      let drop = -1;
      for (let i = kept.length - 1; i >= 0 && drop < 0; i--) {
        const u = kept[i] as (typeof units)[number];
        if (!serves(u, top)) continue;
        const after = tally(kept.filter((_, j) => j !== i));
        if (Math.min(...after) >= lo) drop = i;
      }
      if (drop < 0) for (let i = kept.length - 1; i >= 0 && drop < 0; i--) if (serves(kept[i] as (typeof units)[number], top)) drop = i;
      kept = kept.filter((_, j) => j !== drop);
    }
  }
  for (const u of kept) {
    for (const i of u.swap ?? []) {
      const o = sink.list[i] as (typeof sink.list)[number];
      o.template = variants[o.template] as string;
    }
  }
  const swapped = kept.reduce((a, u) => a + (u.swap?.length ?? 0), 0);
  const built = plan === null ? 0 : plan.commit(kept.flatMap((u) => (u.add === undefined ? [] : [u.add])));
  const count = swapped + built;
  const perStart = tally(kept);
  const why = inp.ground !== undefined
    ? `only ${count} places on this ground take a building (whole symmetry orbits outside the pads, in the contested band, ${GARRISON_RULES.apart} apart, off roads, bridges, water and cliffs, clear of the structures and the cannon's minimum range)`
    : civic === 0 ? 'the map has no civic building of a garrison kind'
      : cand.size === 0 ? `none of its ${civic} civic buildings stands outside the pads in the contested band`
        : orbits.length === 0 ? `none of the ${cand.size} civic buildings outside the pads in the band forms a whole symmetry orbit ${GARRISON_RULES.apart} apart`
          : `only ${orbits.length} fair candidate orbit${orbits.length === 1 ? '' : 's'} (whole symmetry orbits of civic buildings outside the pads, in the band, ${GARRISON_RULES.apart} apart, that a start does not already have its ${GARRISON_RULES.perStart} of)`;
  const short = count >= want ? '' : why;
  const left = units.length > kept.length ? ` (${count} so that every start has ${Math.min(...perStart)}: the ground gave the starts unequal numbers)` : '';
  return { count, want, built, orbits: orbits.length, short, perStart, feature: `garrisons ${count}/${want}${short === '' ? '' : ` (${short})`}${left}` };
}

/**
 * Builds garrison buildings for the starts that the props left short: whole orbits of the group on a lattice of the contested band, nearest the preferred distance first, each of a kind that
 * suits the land use where it stands. Returns how many were placed. `need` and `chosen` are the pass's running state (the starts' remaining counts, the buildings so far), updated here.
 */
interface BuiltGarrison { template: string; p: PtV0; angle: number; images: PtV0[]; take: Set<{ at: number }> }

function buildGarrisons(inp: GarrisonsInput, ground: GarrisonGround, variants: Readonly<Record<string, string>>, need: number[], chosen: PtV0[], nearestStart: (p: readonly number[]) => number[], ring: number): { adds: BuiltGarrison[]; commit: (kept: BuiltGarrison[]) => number } {
  const { g, f, palette, st, sink } = inp;
  const { t, w, cliff, avoid, biome, net, plan } = ground;
  const starts = st.starts;
  const centre: PtV0 = [f.w / 2, f.h / 2];
  const [lo, hi] = GARRISON_RULES.band;
  const border = f.border;
  const idx = (x: number, y: number): number => (Math.round(y / CELL) + border) * f.sx + Math.round(x / CELL) + border;
  const wetAt = (x: number, y: number): boolean => w.wet[idx(x, y)] === 1;
  const hAt = (x: number, y: number): number => t.h[idx(x, y)] as number;
  const river = w.river ?? null;
  const bridges = w.bridges ?? [];
  const bridgeEnds: PtV0[] = bridges.flatMap((b) => [b.from, b.to]);
  const walkable = walkableOf(f, w, cliff, bridges, starts[0] as PtV0);
  const nameOf = (propId: string): string => propId.slice(propId.lastIndexOf('.') + 1);

  // what already stands: radius and whether a new building clears it away (scenery) or keeps off it (everything else)
  const classOf = new Map<string, { cls: string; r: number }>();
  for (const c of palette.props[biome] ?? []) for (const tp of c.templates) classOf.set(tp, { cls: c.class, r: c.radius ?? 12 });
  const back = new Map<string, string>(Object.entries(variants).map(([prop, v]) => [v, prop] as const));
  const objectiveRadius = new Map<string, number>();
  for (const r of OBJECTIVE_ROLES) {
    const id = palette.objectives?.[r];
    if (id === undefined) continue;
    const geo = palette.objectiveRules?.geometry[r];
    objectiveRadius.set(id, geo === undefined ? OBJECTIVE_RULES.radius[r] : Math.ceil(footprintRadius(geo)));
  }
  const cannonId = palette.objectives?.cannon;
  interface Ob { x: number; y: number; r: number; scenery: boolean; at: number }
  const grid = new Map<number, Ob[]>();
  const CELLG = 64;
  const gkey = (ix: number, iy: number): number => ix * 100003 + iy;
  const put = (o: Ob): void => {
    const k = gkey(Math.floor(o.x / CELLG), Math.floor(o.y / CELLG));
    const b = grid.get(k);
    if (b === undefined) grid.set(k, [o]); else b.push(o);
  };
  const cannons: PtV0[] = [];
  sink.list.forEach((o, at) => {
    const prop = back.get(o.template);
    if (o.template === cannonId) cannons.push(o.pos);
    const c = classOf.get(prop ?? o.template);
    const r = prop !== undefined ? (c?.r ?? sizeRadius(nameOf(prop))) : c !== undefined ? c.r : (objectiveRadius.get(o.template) ?? 20);
    put({ x: o.pos[0], y: o.pos[1], r, scenery: prop === undefined && c !== undefined && SCENERY.has(c.cls), at });
  });
  /** True when a building of radius `r` at (x, y) overlaps something it must keep off; scenery under it is added to `take`. */
  const clash = (x: number, y: number, r: number, take: Set<Ob>): boolean => {
    const reach = Math.ceil((r + 70) / CELLG);
    const gx = Math.floor(x / CELLG);
    const gy = Math.floor(y / CELLG);
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
      for (const o of grid.get(gkey(gx + i, gy + j)) ?? []) {
        const d = hyp(o.x - x, o.y - y);
        if (o.scenery) { if (d < r + o.r + 2) take.add(o); } else if (d < r + o.r + 8) return true;
      }
    }
    return false;
  };

  /** The ground rules of a building of radius `r` standing at (x, y), by itself. The clear ground beside a lane's corridor is the props' to begin with and `GARRISON_RULES.laneGaps`' next. */
  let laneGap = BLOCKING_LANE_GAP;
  const groundOk = (x: number, y: number, r: number): boolean => {
    if (x < 30 + r || x > f.w - 30 - r || y < 30 + r || y > f.h - 30 - r) return false;
    const rho = dist([x, y], centre) / ring;
    if (rho < lo || rho > hi) return false;
    for (const s of starts) if (dist([x, y], s) < st.padRadius + GARRISON_RULES.padMargin) return false;
    const k = idx(x, y);
    if ((t.laneDist[k] as number) < LANE_HALF + laneGap + r) return false;
    if ((t.massif[k] as number) > 0.05 || (t.protect[k] as number) > 0.5) return false;
    const d = r * 0.7071067811865476;
    for (const [ox, oy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [d, d], [-d, d], [d, -d], [-d, -d]] as const) if (wetAt(x + ox, y + oy)) return false;
    if (Math.abs(hAt(x + CELL, y) - hAt(x - CELL, y)) > 9 || Math.abs(hAt(x, y + CELL) - hAt(x, y - CELL)) > 9) return false;
    for (const q of avoid) if (hyp(q[0] - x, q[1] - y) < 80 + r) return false;
    for (const q of cannons) if (hyp(q[0] - x, q[1] - y) < GARRISON_RULES.cannonMinRange + r + 10) return false;
    if (net !== undefined && net.index.distance([x, y], 80) < 18 + r + 6) return false;
    if (river !== null && river.dist(x, y) < river.width * 0.5 + 25 + r) return false;
    for (const b of bridges) if (distSeg(x, y, b.from, b.to) < 60 + r) return false;
    for (const q of bridgeEnds) if (hyp(q[0] - x, q[1] - y) < 120) return false;
    if (!walkable(x, y)) return false;
    const m = r + 30;
    const dm = m * 0.7071067811865476;
    for (const [ox, oy] of [[r, 0], [-r, 0], [0, r], [0, -r], [m, 0], [-m, 0], [0, m], [0, -m], [dm, dm], [-dm, dm], [dm, -dm], [-dm, -dm]] as const) if (!walkable(x + ox, y + oy)) return false;
    return true;
  };

  // the land use where a building stands: the nearest place's kind when it is on or beside one, else the kind the map has most of
  const dominant = ((): PatchKind => {
    let best: PatchKind = 'suburb';
    let area = 0;
    if (plan !== undefined) for (const k of ['town', 'suburb', 'core', 'farm', 'forest'] as const) if (plan.area[k] > area) { area = plan.area[k]; best = k; }
    return best;
  })();
  const themeAt = (p: PtV0): PatchKind => {
    if (plan === undefined) return dominant;
    let best: { kind: PatchKind; gap: number } | null = null;
    for (const im of plan.images) {
      const rep = plan.reps[im.rep];
      if (rep === undefined) continue;
      const gap = dist(p, im.c) - rep.r;
      if (best === null || gap < best.gap) best = { kind: rep.kind, gap };
    }
    return best !== null && best.gap <= 300 ? best.kind : dominant;
  };
  const variantOfName = new Map<string, string>(Object.entries(variants).map(([prop, v]) => [nameOf(prop), v] as const));

  const adds: BuiltGarrison[] = [];
  let made = 0;
  // the props' clear ground beside a lane first; a start still short then takes ground nearer the corridor
  for (const gap of [BLOCKING_LANE_GAP, ...GARRISON_RULES.nearLane]) {
    if (need.every((n) => n === 0)) break;
    laneGap = gap;
    // the lattice about the map centre, one point per orbit, nearest the preferred distance first
    const spots: { p: PtV0; dev: number; order: number }[] = [];
    const seen = new Set<string>();
    const nx = Math.floor(f.w / 2 / GARRISON_RULES.step);
    const ny = Math.floor(f.h / 2 / GARRISON_RULES.step);
    let order = 0;
    for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++) {
      const c = g.canon([f.w / 2 + i * GARRISON_RULES.step, f.h / 2 + j * GARRISON_RULES.step]);
      const p: PtV0 = [Math.round(c[0]), Math.round(c[1])];
      const k = `${p[0]},${p[1]}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (!groundOk(p[0], p[1], 30)) continue;
      spots.push({ p, dev: Math.abs(dist(p, centre) / ring - GARRISON_RULES.target), order: order++ });
    }
    spots.sort((a, b) => a.dev - b.dev || a.order - b.order);

    for (const sp of spots) {
      if (need.every((n) => n === 0)) break;
      const images = sink.orbitPositions(sp.p);
      if (images.length !== g.order) continue;
      const tally = starts.map(() => 0);
      for (const q of images) for (const k of nearestStart(q)) tally[k] = (tally[k] as number) + 1;
      if (tally.some((n, k) => n > (need[k] as number))) continue;
      if (images.some((q, a) => chosen.some((c) => dist(q, c) < GARRISON_RULES.apart) || images.some((o, b) => b > a && dist(q, o) < GARRISON_RULES.apart))) continue;
      const names = GARRISON_KINDS[themeAt(sp.p)].filter((n) => variantOfName.has(n));
      for (let a = 0; a < names.length; a++) {
        const name = names[(made + a) % names.length] as string;
        const r = sizeRadius(name);
        const take = new Set<Ob>();
        if (!images.every((q) => groundOk(q[0], q[1], r) && !clash(q[0], q[1], r, take))) continue;
        const angle = dmath.atan2(centre[1] - sp.p[1], centre[0] - sp.p[0]);
        adds.push({ template: variantOfName.get(name) as string, p: sp.p, angle, images: images.map((q) => [q[0], q[1]] as PtV0), take });
        for (const q of images) put({ x: q[0], y: q[1], r, scenery: false, at: -1 });
        tally.forEach((n, k) => { need[k] = (need[k] as number) - n; });
        chosen.push(...images);
        made++;
        break;
      }
    }
  }
  /** Applies the buildings that are kept: the scenery under them goes and they are added. */
  const commit = (kept: BuiltGarrison[]): number => {
    const out = new Set<number>();
    for (const a of kept) for (const o of a.take) out.add(o.at);
    if (out.size > 0) {
      const keep = sink.list.filter((_, i) => !out.has(i));
      sink.list.length = 0;
      keep.forEach((o, i) => sink.list.push({ ...o, uid: `o${String(i + 1).padStart(4, '0')}` }));
    }
    let count = 0;
    for (const a of kept) count += sink.addOrbit(a.template, a.p, 'neutral', a.angle).length;
    return count;
  };
  return { adds, commit };
}
