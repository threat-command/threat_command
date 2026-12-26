// The analyser's objectives metric (docs/plans/2050-objectives-build.md section 4, slice O6a): where the four capturable structures stand and how fair that is to every start. Pure
// functions of the compiled map's placements, the palette's `objectives` roles and the starts, so a generated map, a hand-made core map and a test's synthetic map are judged by one rule.
// Distances are straight lines (the note also asks for route distance within 10% where routes exist; the report keeps the straight line, the bar the generator and the core maps are held to).
//
// Slice O6g (merge owner, 2026-12-13): a cannon must not cover every ground route between neighbouring starts. The check walks the sim's own passable grid (the same one the route and
// chokepoint metrics use) with every cell within a cannon's reach removed, and a pair of neighbouring starts (ring neighbours, the analyser's own order) must still be connected. The reach and
// each structure's blocking footprint come from the palette's `objectiveRules`, which a test keeps equal to the ruleset: the largest weapon range of the cannon plus its own bounding circle
// (the sim measures range on the gap between bounding circles). Where the palette has no such view the check is skipped, as is the box footprint: the built-in radii stay as a fallback.

import type { MapFindingV0, MapObjectiveRoleV0, MapPaletteGeometryV0, MapPaletteV0, MapReportObjectivesV0, PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { PathProbe } from '@threat-command/sim';
import { INF, distanceField, distanceFieldCells, walkable } from './fields';
import { MIN_ROUTE_WIDTH_CELLS, keyRoutePairs } from './routes';
import { boxOf, pointBoxDist } from '../generate/footprint';
import type { GroupName } from '../generate/symmetry';

export const OBJECTIVE_ROLES: readonly MapObjectiveRoleV0[] = ['cannon', 'droneTower', 'factory', 'solar'];

/** The template ids of the design note, used by the palette until the rules slice (O4) makes them real. */
export const OBJECTIVE_TEMPLATES: Readonly<Record<MapObjectiveRoleV0, string>> = {
  cannon: 'u2050.obj.MisfireCannon', droneTower: 'u2050.obj.DroneTower', factory: 'u2050.obj.WarFactory', solar: 'u2050.obj.SolarTower',
};

/** The rules of section 4, as data (a different answer from solar.io is a change here, not in the placer). */
export const OBJECTIVE_RULES = {
  /** Spread of the starts' nearest distance to a role, (farthest - nearest) / nearest: the bar a map is held to. */
  spreadBar: 0.05,
  /** The same for a map whose bases are not all alike (6 players on two sides, 8 on a double mirror, a Wild map): the generator drops a role above it. */
  looseSpreadBar: 0.15,
  /** The three roles between the bases stand at this share of the start ring's radius from the centre (the cannon alone in the centre is the other case). */
  band: [0.35, 0.60],
  /** Solar towers stand at least this share of the way from the centre to the playable edge in their direction. */
  outskirts: 0.75,
  /** At least this far outside every base pad, and for solar at least this many pad radii from every start. */
  padMargin: 250,
  solarPads: 1.5,
  /** At least this far from a supply site and from any other structure. */
  supplyGap: 150,
  apart: 200,
  /** The cannon's range (480) plus 50: the cannon must not reach any base pad. */
  cannonReach: 530,
  /**
   * Fallback clearance radius of each role's footprint, world units, for a palette with no `objectiveRules` (an older document, or a game with no structures): a map with the rules' geometry
   * uses the shape instead. Slice O6g keeps this only for that fallback; the generator and the analyser both take the box from the rules when the palette carries them.
   */
  radius: { cannon: 30, droneTower: 25, factory: 42, solar: 25 } as Readonly<Record<MapObjectiveRoleV0, number>>,
} as const;

/** The rules' view of the structures a palette carries (`MapPaletteV0.objectiveRules`): the largest weapon range of each armed role, and each role's body geometry. */
export interface ObjectiveRulesView {
  range: Partial<Record<MapObjectiveRoleV0, number>>;
  geometry: Partial<Record<MapObjectiveRoleV0, MapPaletteGeometryV0>>;
}

/** The circle round a body: a box's is round its corners (the same measure the sim's weapon range uses). */
export function footprintRadius(g: MapPaletteGeometryV0): number {
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

/** Points on a footprint: the centre, the four corners and the four edge middles of a box turned by `angle`; eight points on a cylinder's or sphere's circle. */
export function footprintPoints(g: MapPaletteGeometryV0, pos: PtV0, angle = 0): PtV0[] {
  const out: PtV0[] = [[pos[0], pos[1]]];
  if (g.shape === 'box') {
    const c = dmath.cos(angle);
    const s = dmath.sin(angle);
    for (const [u, v] of [[1, 1], [1, -1], [-1, -1], [-1, 1], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      out.push([pos[0] + u * g.majorRadius * c - v * g.minorRadius * s, pos[1] + u * g.majorRadius * s + v * g.minorRadius * c]);
    }
  } else {
    for (let k = 0; k < 8; k++) out.push([pos[0] + g.majorRadius * dmath.cos((k * Math.PI) / 4), pos[1] + g.majorRadius * dmath.sin((k * Math.PI) / 4)]);
  }
  return out;
}

/** The distance from a start to a structure's centre or, with the rules' geometry, to its footprint's edge (0 when the start is inside it). */
export function footprintGap(g: MapPaletteGeometryV0 | undefined, pos: PtV0, angle: number, s: readonly number[]): number {
  if (g === undefined) return hyp(pos, s);
  if (g.shape !== 'box') return Math.max(0, hyp(pos, s) - g.majorRadius);
  return pointBoxDist(boxOf(pos[0], pos[1], angle, { depth: g.majorRadius, frontage: g.minorRadius }), s[0] as number, s[1] as number);
}

/** How far a point is toward the playable edge from the map centre, in its own direction: 0 at the centre, 1 on the edge. */
export function edgeShare(p: Readonly<PtV0>, w: number, h: number): number {
  const u = p[0] - w / 2;
  const v = p[1] - h / 2;
  const d = Math.sqrt(u * u + v * v);
  if (d === 0) return 0;
  const k = Math.max(Math.abs(u) / (w / 2), Math.abs(v) / (h / 2));
  return k === 0 ? 0 : k;
}

export type ObjectiveCounts = Record<MapObjectiveRoleV0, number>;

const MIRRORS: ReadonlySet<GroupName> = new Set<GroupName>(['mx', 'my', 'md', 'mxy']);

/**
 * How many of each role a map has, as data (open question 2 of the design note; a different answer from solar.io is a change to this table). On 2 players the cannon sits alone in the centre
 * (or on the mirror axis) and the others come in pairs (a single one on the mirror axis for a mirrored map, except the solar towers, one at each end of it); 3 players have 3 of each, 4 have 2,
 * 6 have 3 and 8 have 4 (fairness first: with 6 or 8 starts two of a role cannot be equally far from every start); with 5 or 7 starts the cannon is alone in the centre and the rest one per start.
 */
export function objectiveCounts(players: number, group: GroupName, routes = false): ObjectiveCounts {
  const all = (n: number): ObjectiveCounts => ({ cannon: n, droneTower: n, factory: n, solar: n });
  // 1.12.0: the drone tower may take every route no cannon covers, so up to one per start is not above the table
  if (routes && players >= 3) return { ...objectiveCounts(players, group), droneTower: Math.max(objectiveCounts(players, group).droneTower, players) };
  if (players <= 2) return MIRRORS.has(group) ? { cannon: 1, droneTower: 1, factory: 1, solar: 2 } : { cannon: 1, droneTower: 2, factory: 2, solar: 2 };
  if (players === 3) return all(3);
  if (players === 4) return all(2);
  if (players === 5 || players === 7) return { cannon: 1, droneTower: players, factory: players, solar: players };
  return all(players / 2);
}

export interface ObjectiveInstance { role: MapObjectiveRoleV0; pos: PtV0; /** Authored turn about +z from +x, radians (the compiled map's `angle`); absent: 0. */ angle?: number }

/** The placements of the palette's objective templates, in object order, with the authored angle where the caller has one. */
export function objectiveInstances(objects: readonly { object: string; position: readonly number[]; angle?: number }[], palette: MapPaletteV0): ObjectiveInstance[] {
  const o = palette.objectives;
  if (o === undefined) return [];
  const roleOf = new Map<string, MapObjectiveRoleV0>(OBJECTIVE_ROLES.map((r) => [o[r], r] as const));
  const out: ObjectiveInstance[] = [];
  for (const x of objects) {
    const role = roleOf.get(x.object);
    if (role !== undefined) out.push({ role, pos: [x.position[0] as number, x.position[1] as number], ...(x.angle === undefined ? {} : { angle: x.angle }) });
  }
  return out;
}

/** The positions of the garrisonable buildings: objects whose template is a variant the palette's `garrisons` names. */
export function garrisonInstances(objects: readonly { object: string; position: readonly number[] }[], palette: MapPaletteV0): PtV0[] {
  const ids = new Set<string>(Object.values(palette.garrisons ?? {}));
  return objects.filter((x) => ids.has(x.object)).map((x) => [x.position[0] as number, x.position[1] as number] as PtV0);
}

const hyp = (a: readonly number[], b: readonly number[]): number => dmath.hypot((a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number));

/** Two distances this close are one distance: positions are whole units (a start and a building each off by up to half a unit on both axes), so a difference under 1.5 is the rounding. */
export const GARRISON_TIE = 1.5;

/**
 * The starts a garrison building counts for: the start it stands nearest to and every other start no farther than that by the rounding of positions (`GARRISON_TIE`). A building on the line
 * between two starts counts for both, so the count does not hand it to whichever start comes first. The analyser and the generator's own tally both use this one rule.
 */
export function nearestStarts(starts: readonly (readonly number[])[], p: readonly number[]): number[] {
  const ds = starts.map((s) => hyp(s, p));
  const lo = Math.min(...ds);
  const out: number[] = [];
  ds.forEach((d, k) => { if (d <= lo + GARRISON_TIE) out.push(k); });
  return out;
}

const byRole = <T>(f: (r: MapObjectiveRoleV0) => T): Record<MapObjectiveRoleV0, T> => ({ cannon: f('cannon'), droneTower: f('droneTower'), factory: f('factory'), solar: f('solar') });

/**
 * The report section for these instances; null when the map has none. With `rules` the pad gap is measured from the footprint's edge (a box's nearest point), as the rules shape it; without
 * it from the centre, as before.
 */
export function measureObjectives(instances: readonly ObjectiveInstance[], starts: readonly (readonly number[])[], padRadius: number, extent: readonly [number, number], garrisons?: readonly PtV0[], rules?: ObjectiveRulesView): MapReportObjectivesV0 | null {
  if (instances.length === 0 && (garrisons === undefined || garrisons.length === 0)) return null;
  const garrison: MapReportObjectivesV0['garrison'] | undefined = garrisons === undefined ? undefined : (() => {
    const ds = starts.map((s) => (garrisons.length === 0 ? null : Math.min(...garrisons.map((p) => hyp(s, p)))));
    const have = ds.filter((d): d is number => d !== null);
    const perStart = starts.map(() => 0);
    for (const p of garrisons) for (const k of nearestStarts(starts, p)) perStart[k] = (perStart[k] as number) + 1;
    return {
      count: garrisons.length, nearest: ds, perStart,
      padGap: garrisons.length === 0 || starts.length === 0 ? null : Math.min(...garrisons.map((p) => Math.min(...starts.map((s) => hyp(s, p))) - padRadius)),
      spread: have.length === 0 ? null : Math.min(...have) <= 0 ? 0 : (Math.max(...have) - Math.min(...have)) / Math.min(...have),
    };
  })();
  const of = (r: MapObjectiveRoleV0): ObjectiveInstance[] => instances.filter((i) => i.role === r);
  const nearest = byRole((r) => (of(r).length === 0 ? starts.map(() => null) : starts.map((s) => Math.min(...of(r).map((i) => hyp(s, i.pos))))));
  const spread = byRole((r) => {
    const ds = nearest[r].filter((d): d is number => d !== null);
    return ds.length < 2 || Math.min(...ds) <= 0 ? (ds.length === 0 ? null : 0) : (Math.max(...ds) - Math.min(...ds)) / Math.min(...ds);
  });
  const padGap = byRole((r) => (of(r).length === 0 || starts.length === 0 ? null : Math.min(...of(r).map((i) => Math.min(...starts.map((s) => footprintGap(rules?.geometry[r], i.pos, i.angle ?? 0, s))) - padRadius))));
  const sun = of('solar');
  return {
    counts: byRole((r) => of(r).length), nearest, spread, padGap,
    outskirts: sun.length === 0 ? null : Math.min(...sun.map((i) => edgeShare(i.pos, extent[0], extent[1]))),
    instances: instances.map((i) => ({ role: i.role, pos: [i.pos[0], i.pos[1]] as PtV0, ...(i.angle === undefined ? {} : { angle: i.angle }) })),
    ...(garrison === undefined ? {} : { garrison }),
  };
}

export interface ObjectiveGround {
  /** True when the cell at the world point is clear ground (not cliff, water or obstacle). */
  isClear(x: number, y: number): boolean;
  /** True when a ground unit could in principle get from a to b. */
  reachable(a: { x: number; y: number }, b: { x: number; y: number }): boolean;
}

/** A cannon and how far it reaches from its centre: its largest weapon range plus its own bounding circle (the sim measures range on the gap between bounding circles). */
export interface CannonReach { pos: PtV0; reach: number }

/** A passable-cell grid the free-route search walks: the sim's classified grid in the analyser, the placer's own walkable grid in the generator. */
export interface RouteGrid {
  cols: number;
  rows: number;
  /** True when a ground unit may stand in the cell. */
  clear(cell: number): boolean;
  /** World centre of a cell. */
  centre(cell: number): [number, number];
  /** The column and row a world coordinate falls in (clamped by the caller). */
  colOf(x: number): number;
  rowOf(y: number): number;
}

/** A start's exact cell can be too narrow even though the pad around it is open. Take the first clear cell in the nearest ring, within three cells. */
export function locateRouteCell(grid: Pick<RouteGrid, 'cols' | 'rows' | 'clear'>, cell: number): number {
  const { cols, rows } = grid;
  if (grid.clear(cell)) return cell;
  for (let r = 1; r <= 3; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = (cell % cols) + dx;
      const y = Math.floor(cell / cols) + dy;
      if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
      const c = y * cols + x;
      if (grid.clear(c)) return c;
    }
  }
  return -1;
}

/** The cells whose centre lies inside any cannon's disc: the mask a route search removes. Built once per cannon set and shared by its pairs. */
export function routeBlocked(grid: RouteGrid, blockers: readonly CannonReach[]): Uint8Array {
  const { cols, rows } = grid;
  const blocked = new Uint8Array(cols * rows);
  for (const b of blockers) {
    const [bx, by] = b.pos;
    const x0 = Math.max(0, grid.colOf(bx - b.reach) - 1);
    const x1 = Math.min(cols - 1, grid.colOf(bx + b.reach) + 1);
    const y0 = Math.max(0, grid.rowOf(by - b.reach) - 1);
    const y1 = Math.min(rows - 1, grid.rowOf(by + b.reach) + 1);
    const r2 = b.reach * b.reach;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [cx, cy] = grid.centre(y * cols + x);
        const dx = cx - bx;
        const dy = cy - by;
        if (dx * dx + dy * dy <= r2) blocked[y * cols + x] = 1;
      }
    }
  }
  return blocked;
}

/**
 * True when a ground unit can drive from one cell to another without entering any cannon's disc: a breadth-first search over the grid's clear cells, with the cells whose centre lies
 * inside a disc removed. Eight directions, no corner cutting (a diagonal step needs both cells beside it), the way the pathfinder moves. This is a real passable path on the grid, not a
 * straight line: one cell of clear ground in a wall is a route a vehicle can take, and none is not. `mask` is `routeBlocked` when the caller tests several pairs of one cannon set.
 */
export function routeOutside(grid: RouteGrid, from: number, to: number, blockers: readonly CannonReach[], mask?: Uint8Array): boolean {
  const { cols, rows } = grid;
  const blocked = mask ?? routeBlocked(grid, blockers);
  const open = (c: number): boolean => blocked[c] === 0 && grid.clear(c);
  // A base inside the reach has no free way out, whatever the cell beside it. Snap to clear ground first, then check the cannon mask.
  const source = locateRouteCell(grid, from);
  const target = locateRouteCell(grid, to);
  if (source < 0 || target < 0 || !open(source) || !open(target)) return false;
  const seen = new Uint8Array(cols * rows);
  const queue: number[] = [source];
  seen[source] = 1;
  for (let h = 0; h < queue.length; h++) {
    const c = queue[h] as number;
    if (c === target) return true;
    const x = c % cols;
    const y = (c - x) / cols;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const n = ny * cols + nx;
        if (seen[n] === 1 || !open(n)) continue;
        // a diagonal step may not squeeze between two blocked cells
        if (dx !== 0 && dy !== 0 && (!open(y * cols + nx) || !open(ny * cols + x))) continue;
        seen[n] = 1;
        queue.push(n);
      }
    }
  }
  return false;
}

/** The least clearance a cell needs to be on a route: the corridor width the existing route metrics use (`MIN_ROUTE_WIDTH_CELLS`). */
export const ROUTE_MIN_CLEARANCE = (MIN_ROUTE_WIDTH_CELLS + 1) / 2;

/** The ground-route distance from a cell of a route grid to every cell, in world units: the analyser's 16-step metric (`fields.distanceField`), 10 a cell, no corner cutting. */
export function groundDistanceField(grid: RouteGrid, source: number): Float64Array {
  return distanceFieldCells(grid.cols, grid.rows, (c) => grid.clear(c), source);
}

/**
 * The spread of a set of distances, (farthest - nearest) / nearest: null when a start has no route (a distance at or above `INF`), so a caller cannot mistake two unreachable starts
 * for a perfectly fair pair. Distances are world units.
 */
export function distanceSpread(ds: readonly number[]): number | null {
  if (ds.length < 2) return null;
  if (ds.some((d) => !(d >= 0 && d < INF))) return null;
  const lo = Math.min(...ds);
  if (!(lo > 0)) return null;
  return (Math.max(...ds) - lo) / lo;
}

/**
 * Clearance of every cell in cells, the 3-4 chamfer `fields.clearance` uses (kept here because the generator has no probe): 0 off the clear ground, and a corridor `W` cells wide has
 * `(W + 1) / 2` on its middle line.
 */
export function routeClearance(cols: number, rows: number, clear: (cell: number) => boolean): Float64Array {
  const d = new Int32Array(cols * rows);
  const BIG = 1 << 28;
  for (let c = 0; c < d.length; c++) d[c] = clear(c) ? BIG : 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const c = y * cols + x;
      if (d[c] === 0) continue;
      let v = d[c] as number;
      v = Math.min(v, x === 0 ? 3 : (d[c - 1] as number) + 3, y === 0 ? 3 : (d[c - cols] as number) + 3);
      if (x > 0 && y > 0) v = Math.min(v, (d[c - cols - 1] as number) + 4);
      else v = Math.min(v, 4);
      if (x < cols - 1 && y > 0) v = Math.min(v, (d[c - cols + 1] as number) + 4);
      d[c] = v;
    }
  }
  for (let y = rows - 1; y >= 0; y--) {
    for (let x = cols - 1; x >= 0; x--) {
      const c = y * cols + x;
      if (d[c] === 0) continue;
      let v = d[c] as number;
      v = Math.min(v, x === cols - 1 ? 3 : (d[c + 1] as number) + 3, y === rows - 1 ? 3 : (d[c + cols] as number) + 3);
      if (x < cols - 1 && y < rows - 1) v = Math.min(v, (d[c + cols + 1] as number) + 4);
      else v = Math.min(v, 4);
      if (x > 0 && y < rows - 1) v = Math.min(v, (d[c + cols - 1] as number) + 4);
      d[c] = v;
    }
  }
  const out = new Float64Array(d.length);
  for (let c = 0; c < d.length; c++) out[c] = (d[c] as number) / 3;
  return out;
}

/**
 * The free-route check over the analyser's own probe (the sim's classified grid, bridge decks included): a route is a path over cells whose clearance is at least
 * `ROUTE_MIN_CLEARANCE`, the width the existing route metrics demand, so a one-cell gap is not a route a vehicle can drive. `clr` lets the caller reuse the field for several pairs.
 */
export function freeGroundRoute(probe: PathProbe, a: PtV0, b: PtV0, blockers: readonly CannonReach[], clr?: Float64Array): boolean {
  const g = probe.grid;
  const field = clr ?? routeClearance(g.cols, g.rows, (c) => walkable(probe, c));
  const grid: RouteGrid = {
    cols: g.cols, rows: g.rows,
    clear: (c) => (field[c] as number) >= ROUTE_MIN_CLEARANCE,
    centre: (c) => { const p = probe.centerOf(c); return [p.x, p.y]; },
    colOf: (x) => g.cellX(x),
    rowOf: (y) => g.cellY(y),
  };
  return routeOutside(grid, probe.cellOf(a[0], a[1]), probe.cellOf(b[0], b[1]), blockers);
}

/** The cannons of a section and their reach, from the palette's rules view; empty when it has no cannon range. */
export function cannonReaches(section: MapReportObjectivesV0, rules: ObjectiveRulesView | undefined): CannonReach[] {
  const range = rules?.range.cannon;
  if (range === undefined) return [];
  const geo = rules?.geometry.cannon;
  const own = geo === undefined ? OBJECTIVE_RULES.radius.cannon : footprintRadius(geo);
  return section.instances.filter((i) => i.role === 'cannon').map((i) => ({ pos: i.pos, reach: range + own }));
}

/**
 * The neighbouring start pairs, one per pair: the starts in angular order about the centre of their bounding box (the analyser's own ring order for the route metrics), each with the next
 * (on a two player map, the one pair).
 */
export function neighbourPairs(starts: readonly (readonly number[])[]): [number, number][] {
  const n = starts.length;
  if (n < 2) return [];
  const xs = starts.map((s) => s[0] as number);
  const ys = starts.map((s) => s[1] as number);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const angle = (i: number): number => { const a = dmath.atan2((ys[i] as number) - cy, (xs[i] as number) - cx); return a < 0 ? a + dmath.TWO_PI : a; };
  const order = starts.map((_, i) => i).sort((a, b) => angle(a) - angle(b) || a - b);
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    if (n === 2 && k === 1) break;
    const i = order[k] as number;
    const j = order[(k + 1) % n] as number;
    out.push([Math.min(i, j), Math.max(i, j)]);
  }
  return out;
}

/** What the route and footprint checks need beyond the section and the ground: the probe they walk, the rules' view, and whether the map is generated (an error) or hand-made (a warning). */
export interface ObjectiveFindingOptions {
  /** The sim's path probe; absent, the free-route check is skipped (a test's synthetic ground has no grid). */
  probe?: PathProbe;
  /** The palette's rules view; absent, the built-in radii are used and the cannon route and ground checks are skipped. */
  rules?: ObjectiveRulesView;
  /** True on a generated map: a cannon that covers every route, or a two player single cannon fair in a straight line but not on the ground, is an error the retry acts on. False or absent on a hand-made map: a warning until it is redrawn. */
  generated?: boolean;
  /** 1.10.0 uses the same playable-centre ring as coverage. Older maps keep their own ring. */
  routeExtent?: [number, number];
  /** Each start's distance field over the probe (`fields.distanceField`), when the caller has them: the two player single cannon's ground-route check reuses them instead of walking again. */
  fields?: readonly Float64Array[];
}

/**
 * The findings of a section. Errors: a structure inside a base pad, on ground that is not clear (its footprint's sample points), or that a start cannot reach on the ground. Warnings: a
 * role's spread over the bar (`OBJECTIVE_RULES.spreadBar`), a solar tower short of the outskirts. Slice O6g: with the probe and the rules' view, a pair of neighbouring starts with no ground
 * route outside every cannon's reach is an error on a generated map (`objective-cannon-route`) and a warning on a hand-made one.
 */
export function objectiveFindings(section: MapReportObjectivesV0, starts: readonly (readonly number[])[], ground: ObjectiveGround, table?: ObjectiveCounts, opts: ObjectiveFindingOptions = {}): MapFindingV0[] {
  const out: MapFindingV0[] = [];
  const add = (severity: 'error' | 'warning', code: string, message: string, pos: PtV0 | null): void => void out.push({ code, severity, message, pos });
  for (const inst of section.instances) {
    const [x, y] = inst.pos;
    const geo = opts.rules?.geometry[inst.role];
    if (geo === undefined) {
      // a palette with no rules view: the built-in clearance radius, as before
      const r = OBJECTIVE_RULES.radius[inst.role];
      const spots: [number, number][] = [[x, y], [x + r, y], [x - r, y], [x, y + r], [x, y - r]];
      if (spots.some(([a, b]) => !ground.isClear(a, b))) add('error', 'objective-blocked', `the ${inst.role} at (${x}, ${y}) does not stand on clear ground`, inst.pos);
      else if (starts.some((s) => !ground.reachable({ x: s[0] as number, y: s[1] as number }, { x, y }))) add('error', 'objective-unreachable', `a start cannot reach the ${inst.role} at (${x}, ${y}) on the ground`, inst.pos);
      continue;
    }
    // the rules' box, turned as it will stand (slice O6g): its centre is the old error; a corner or edge off clear ground is the shape's own finding, an error on a generated map and a
    // warning on a hand-made one until it is redrawn (the core maps' staging for this slice)
    const blocked = !ground.isClear(x, y);
    if (blocked) add('error', 'objective-blocked', `the ${inst.role} at (${x}, ${y}) does not stand on clear ground`, inst.pos);
    else {
      const edge = footprintPoints(geo, inst.pos, inst.angle ?? 0).slice(1);
      if (edge.some(([a, b]) => !ground.isClear(a, b))) add(opts.generated === true ? 'error' : 'warning', 'objective-footprint', `the ${inst.role}'s footprint at (${x}, ${y}) does not stand on clear ground`, inst.pos);
      else if (starts.some((s) => !ground.reachable({ x: s[0] as number, y: s[1] as number }, { x, y }))) add('error', 'objective-unreachable', `a start cannot reach the ${inst.role} at (${x}, ${y}) on the ground`, inst.pos);
    }
  }
  for (const r of OBJECTIVE_ROLES) {
    const gap = section.padGap[r];
    if (gap !== null && gap < 0) add('error', 'objective-in-pad', `a ${r} stands ${(-gap).toFixed(0)} units inside a base pad`, null);
    const sp = section.spread[r];
    if (sp !== null && sp > OBJECTIVE_RULES.spreadBar) add('warning', 'objective-spread', `the nearest ${r} is ${(sp * 100).toFixed(1)}% farther for one start than another (bar ${OBJECTIVE_RULES.spreadBar * 100}%)`, null);
  }
  // a count above the table's is a finding of its own: the generator goes above only when no fair count at or below the table's exists on the ground.
  // Not on a two-player map: the rule there is "at least one of each", and the hand-made two-player maps have a mirrored pair of cannons
  if (table !== undefined && starts.length > 2) {
    for (const r of OBJECTIVE_ROLES) {
      if (section.counts[r] > table[r]) add('warning', 'objective-over-table', `the map has ${section.counts[r]} ${r} structures, above the table's ${table[r]} for ${starts.length} players`, null);
    }
  }
  const gar = section.garrison;
  if (gar?.perStart !== undefined && Math.min(...gar.perStart) !== Math.max(...gar.perStart)) {
    add('warning', 'garrison-unequal', `the starts have unequal numbers of garrison buildings nearest to them (${gar.perStart.join(', ')})`, null);
  }
  if (gar !== undefined && gar.padGap !== null && gar.padGap < 0) add('error', 'garrison-in-pad', `a garrison building stands ${(-gar.padGap).toFixed(0)} units inside a base pad`, null);
  if (gar !== undefined && gar.spread !== null && gar.spread > OBJECTIVE_RULES.looseSpreadBar) add('warning', 'garrison-spread', `the nearest garrison building is ${(gar.spread * 100).toFixed(1)}% farther for one start than another (bar ${OBJECTIVE_RULES.looseSpreadBar * 100}%)`, null);
  if (section.outskirts !== null && section.outskirts < OBJECTIVE_RULES.outskirts - 1e-9) add('warning', 'objective-outskirts', `a solar tower stands ${(section.outskirts * 100).toFixed(0)}% of the way to the edge (the outskirts start at ${OBJECTIVE_RULES.outskirts * 100}%)`, null);
  // slice O6g: a cannon must not cover every ground route between neighbouring starts. The check is a real passable path over the sim's grid with every cannon's reach removed; a map that fails
  // it would be "nobody can attack until someone takes the cannon", so a generated map's retry acts on it. Hand-made maps are reported as a warning until they are redrawn (the core maps are
  // hand-placed and the merge owner's staging for this slice).
  if (opts.probe !== undefined && opts.rules !== undefined) {
    const reaches = cannonReaches(section, opts.rules);
    if (reaches.length > 0) {
      const probe = opts.probe;
      const clr = routeClearance(probe.grid.cols, probe.grid.rows, (c) => walkable(probe, c));
      const covered = (opts.routeExtent === undefined ? neighbourPairs(starts) : keyRoutePairs(starts, opts.routeExtent)).filter(([i, j]) => !freeGroundRoute(probe, starts[i] as PtV0, starts[j] as PtV0, reaches, clr));
      if (covered.length > 0) {
        const pairs = covered.map(([i, j]) => `start ${i + 1} and start ${j + 1}`).join(', ');
        const at = reaches.map((r) => `(${Math.round(r.pos[0])}, ${Math.round(r.pos[1])})`).join(' and ');
        const reach = Math.round(Math.max(...reaches.map((r) => r.reach)));
        add(opts.generated === true ? 'error' : 'warning', 'objective-cannon-route', `no ground route between ${pairs} stays outside the range of every cannon (${reaches.length === 1 ? 'the cannon' : `the ${reaches.length} cannons`} at ${at}, reach ${reach})`, starts[covered[0]![0]] as PtV0);
      }
    }
  }
  // slice O6g (merge owner, 2026-12-13): on a two player map a single cannon's ground route must be fair too. Both starts reach it, and the spread of their ground distances is inside
  // the same 5% bar as the straight line; a cannon that is only fair as the crow flies is not placed (the generator filters its alternatives, then tries the mirrored pair, then none).
  // The distance is the analyser's own field to the cannon's cell (world units, bridge decks included); the caller's start fields are reused when it has them (`opts.fields`).
  if (opts.probe !== undefined && opts.rules !== undefined && starts.length === 2 && section.counts.cannon === 1) {
    const cannon = section.instances.find((i) => i.role === 'cannon');
    const probe = opts.probe;
    const target = cannon === undefined ? -1 : probe.cellOf(cannon.pos[0], cannon.pos[1]);
    // a cannon off the walkable ground is the blocked/unreachable finding's to report, not this one
    if (cannon !== undefined && target >= 0 && walkable(probe, target)) {
      const ground = starts.map((s, k) => {
        const field = opts.fields?.[k] ?? distanceField(probe, probe.cellOf(s[0] as number, s[1] as number));
        return field[target] as number;
      });
      const spread = distanceSpread(ground);
      if (spread === null || spread > OBJECTIVE_RULES.spreadBar + 1e-9) {
        const straight = starts.map((s) => dmath.hypot(cannon.pos[0] - (s[0] as number), cannon.pos[1] - (s[1] as number)));
        const message = spread === null
          ? `no ground route joins ${ground.some((d) => d >= INF) ? 'a start' : 'both starts'} to the cannon at (${cannon.pos[0]}, ${cannon.pos[1]})`
          : `the cannon's ground route is ${ground.map((d) => d.toFixed(1)).join(' and ')} units from the starts, ${(spread * 100).toFixed(1)}% farther for one than the other (bar ${OBJECTIVE_RULES.spreadBar * 100}%; straight ${straight.map((d) => d.toFixed(1)).join(' and ')})`;
        add(opts.generated === true ? 'error' : 'warning', 'objective-cannon-ground', message, cannon.pos);
      }
    }
  }
  return out;
}

const ROLE_LABEL: Readonly<Record<MapObjectiveRoleV0, string>> = { cannon: 'cannon', droneTower: 'drone', factory: 'factory', solar: 'solar' };

/** The section as a few lines for the map tool's report: counts, each start's nearest distance per role and the spread, and the solar towers' outskirts share. */
export function objectivesLines(sec: MapReportObjectivesV0): string[] {
  const out = [`  objectives: ${OBJECTIVE_ROLES.map((r) => `${ROLE_LABEL[r]} ${sec.counts[r]}`).join(', ')}`];
  for (const r of OBJECTIVE_ROLES) {
    if (sec.counts[r] === 0) continue;
    const sp = sec.spread[r];
    out.push(`    ${ROLE_LABEL[r].padEnd(7)} nearest ${sec.nearest[r].map((d) => (d === null ? '-' : Math.round(d))).join(' ')}; spread ${sp === null ? '-' : `${(sp * 100).toFixed(1)}%`}`);
  }
  if (sec.outskirts !== null) out.push(`    solar outskirts ${(sec.outskirts * 100).toFixed(0)}% of the way to the edge`);
  if (sec.garrison !== undefined) out.push(`    garrison ${sec.garrison.count} buildings; nearest ${sec.garrison.nearest.map((d) => (d === null ? '-' : Math.round(d))).join(' ')}; spread ${sec.garrison.spread === null ? '-' : `${(sec.garrison.spread * 100).toFixed(1)}%`}`);
  for (const inst of sec.instances) {
    if (inst.roadCoverage !== undefined) out.push(`    ${ROLE_LABEL[inst.role]} (${inst.pos.join(', ')}) drawn road in its zone: ${inst.roadCoverage.toFixed(1)}`);
    for (const row of inst.routeCoverage ?? []) {
      const result = row.coverage === null || row.distance === null ? 'disconnected' : `${row.coverage.toFixed(1)} covered, ${row.distance.toFixed(1)} from route`;
      out.push(`    ${ROLE_LABEL[inst.role]} (${inst.pos.join(', ')}) route ${row.from}-${row.to}: ${result}`);
    }
  }
  return out;
}
