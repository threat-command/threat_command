import type { MapArmedRoleV0, MapGeneratedObjectiveRouteV0, MapSrcV0, PtV0 } from '@threat-command/packs';
import { createPathProbe, createTerrain, fromMapPack } from '@threat-command/sim';
import { clearance, distanceField, markDecks, walkable } from '../analyze/fields';
import { OBJECTIVE_COVERAGE_BANDS, measureRoadCoverage, measureRouteCoverage, objectiveKeyRoutes } from '../analyze/objectiveRoutes';
import type { ObjectiveKeyRoute } from '../analyze/objectiveRoutes';
import { OBJECTIVE_RULES, ROUTE_MIN_CLEARANCE, distanceSpread, footprintRadius, freeGroundRoute, groundDistanceField, objectiveCounts, routeClearance } from '../analyze/objectives';
import type { RouteGrid } from '../analyze/objectives';
import { keyRoutePairs } from '../analyze/routes';
import { defaultBridgeTemplate, heightByte } from '../compile';
import { memoizedCannonRingCheck } from './cannonRoutes';
import { CELL } from './frame';
import { along, lengthOf } from './lanes';
import { objectiveSiteRules, startsAlike } from './objectives';
import type { ObjectivesInput } from './objectives';
import { CANNON_PAIR_MIN, TOWER_PAIR_MIN, routeTowerMargin, towerPairMinOf } from './startSpread';
import { imageIndex } from './symmetry';
import { nearOnLine } from './netgeom';
import type { ArmedPadPlan, ArmedPadResult } from './terrainPads';

const PAD_GROUND_FAILURES = new Set(['terrain', 'water', 'slope', 'standing-room']);

const ROLES = ['cannon', 'droneTower'] as const;
const FLOORS = { cannon: [600, 450], droneTower: [240, 200] } as const;
const TOWER_MIN_OFFSET = 40; // Route corridor half-width (25) plus the footprint (14), rounded up. Lane clearance is separate.

// Search gates in order. Ground failures are reported from the retained wet set, after it passes the set checks.
enum SearchGate {
  NoRoute, CandidateSeparation, Edge, PadGap, PadReach, Lane, River, Bridge, Coverage, Symmetry, SetSeparation, StartSpread, WalkSpread, CannonFreeRoute,
}
const GEOMETRY_GATE: Readonly<Record<string, SearchGate | undefined>> = {
  edge: SearchGate.Edge, 'pad-gap': SearchGate.PadGap, 'pad-reach': SearchGate.PadReach,
  'lane-clearance': SearchGate.Lane, 'river-clearance': SearchGate.River, 'bridge-clearance': SearchGate.Bridge,
};

const dist = (a: PtV0, b: PtV0): number => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
const round = ([x, y]: PtV0): PtV0 => [Math.round(x), Math.round(y)];
type Ground = Omit<ObjectivesInput, 'sink' | 'players'>;
type Pair = readonly [number, number];

export interface Site { pos: PtV0; pair: Pair; floor: number; terrainFailure: string | null; padded?: true }
interface RolePlan { sites: Site[]; reason: string }
export type ArmedPlan = Record<MapArmedRoleV0, RolePlan>;
export type VerifiedArmed = Record<MapArmedRoleV0, { sites: (Site & { coverage: number; roadCoverage: number })[]; reason: string }>;
export interface ArmedReservation { pos: PtV0; radius: number }

const key = (a: number, b: number): string => `${Math.min(a, b)}:${Math.max(a, b)}`;
const routeKey = (r: ObjectiveKeyRoute): string => key(r.from - 1, r.to - 1);

/** Matchings cover the ring without sharing a start. If the short side cannot take a tower both roles use the long matching. */
function assignments(pairs: Pair[], starts: PtV0[]): Record<MapArmedRoleV0, Pair[]>[] {
  const n = starts.length;
  const length = ([i, j]: Pair): number => dist(starts[i]!, starts[j]!);
  const take = (ps: Pair[], min: number): Pair[] => ps.every((p) => length(p) >= min) ? ps : [];
  if (n <= 3 || n % 2 !== 0) return [{ cannon: n <= 3 ? take(pairs, CANNON_PAIR_MIN) : [], droneTower: take(pairs, TOWER_PAIR_MIN) }];
  const match = [pairs.filter((_, i) => i % 2 === 0), pairs.filter((_, i) => i % 2 === 1)];
  match.sort((a, b) => Math.min(...b.map(length)) - Math.min(...a.map(length)));
  const alternate = match.flatMap((m, i) => take(m, CANNON_PAIR_MIN).length && take(match[1 - i]!, TOWER_PAIR_MIN).length
    ? [{ cannon: m, droneTower: match[1 - i]! }] : []);
  if (alternate.length) return alternate;
  const cannon = match.find((m) => take(m, CANNON_PAIR_MIN).length > 0) ?? [];
  return [{ cannon, droneTower: cannon.length ? cannon : match.find((m) => take(m, TOWER_PAIR_MIN).length > 0) ?? [] }];
}

/**
 * 1.12.0 (docs/plans/gen-routes-1.12.md lever 3): one armed site per neighbouring route. Cannons take the matching they qualify on (never above the table); drone towers take every route no
 * cannon covers. Tried in this order: a cannon on one matching with towers on the other; towers on every route (where the cannon has no window, or fails on the ground, its routes fall to
 * towers); a cannon alone; towers on the matching that stands. 2 and 3 players, and the odd counts, keep their roles on every route.
 */
export function routeAssignments(pairs: Pair[], starts: PtV0[], towerMin: number): Record<MapArmedRoleV0, Pair[]>[] {
  const n = starts.length;
  const length = ([i, j]: Pair): number => dist(starts[i]!, starts[j]!);
  const take = (ps: Pair[], min: number): Pair[] => ps.length > 0 && ps.every((p) => length(p) >= min) ? ps : [];
  if (n <= 3 || n % 2 !== 0) return [{ cannon: n <= 3 ? take(pairs, CANNON_PAIR_MIN) : [], droneTower: take(pairs, towerMin) }];
  const match = [pairs.filter((_, i) => i % 2 === 0), pairs.filter((_, i) => i % 2 === 1)];
  match.sort((a, b) => Math.min(...b.map(length)) - Math.min(...a.map(length)));
  const modes: Record<MapArmedRoleV0, Pair[]>[] = [];
  match.forEach((m, i) => { if (take(m, CANNON_PAIR_MIN).length && take(match[1 - i]!, towerMin).length) modes.push({ cannon: m, droneTower: match[1 - i]! }); });
  if (take(pairs, towerMin).length) modes.push({ cannon: [], droneTower: pairs });
  for (const m of match) if (take(m, CANNON_PAIR_MIN).length) modes.push({ cannon: m, droneTower: [] });
  for (const m of match) if (take(m, towerMin).length) modes.push({ cannon: [], droneTower: m });
  return modes;
}

interface Station { pos: PtV0; nx: number; ny: number }
const stationShifts = (count: number): number[] => [0, ...Array.from({ length: count }, (_, i) => [-(i + 1) * 20, (i + 1) * 20]).flat()];
const STATION_SHIFTS = stationShifts(20);
/** 1.12.0: the walk along a route reaches 35% of its length either side of the midpoint (never less than the 400 of 1.10.0). */
const WIDE_STATION_SHARE = 0.35;
const MIRROR_SHIFTS = [0, -20, 20, -40, 40];

/** Stations are arc lengths from the route's midpoint, nearest first. A local secant smooths the stair-stepped normal. */
export function routeStations(points: PtV0[], wide = false): Map<number, Station> {
  const half = lengthOf(points) / 2;
  const stations = new Map<number, Station>();
  for (const shift of wide ? stationShifts(Math.max(20, Math.floor(WIDE_STATION_SHARE * 2 * half / 20))) : STATION_SHIFTS) {
    if (Math.abs(shift) > half) break;
    const at = half + shift;
    const { p, t } = along(points, at);
    const a = along(points, at - 20).p;
    const b = along(points, at + 20).p;
    const d = dist(a, b);
    stations.set(shift, { pos: p, nx: d === 0 ? -t[1] : (a[1] - b[1]) / d, ny: d === 0 ? t[0] : (b[0] - a[0]) / d });
  }
  return stations;
}

const beside = ({ pos, nx, ny }: Station, offset: number): PtV0 => round([pos[0] + offset * nx, pos[1] + offset * ny]);

/**
 * 1.12.0, the late route pass (docs/plans/gen-routes-1.12.md lever 4a): the roles the finished ground refused are searched for again, with the other role's verified sites kept where they stand.
 * Only a site that stands on the finished ground as it is (no earthwork) is returned.
 */
export interface LatePass { roles: readonly MapArmedRoleV0[]; kept: Partial<Record<MapArmedRoleV0, readonly Site[]>> }

/** Reserve sites before supplies or roads. A geometric candidate that needs terrain work is retained for a later pad pass, not flattened here. */
export function planArmedSites(inp: Ground, height: Uint16Array, late?: LatePass): { plan: ArmedPlan; pads: ArmedPadPlan } {
  const { f, g, st, palette } = inp;
  const { starts } = st;
  const n = starts.length;
  const site = objectiveSiteRules(inp);
  const pairs = keyRoutePairs(starts, [f.w, f.h]);
  const v112 = inp.routes === true;
  const modes = v112 ? routeAssignments(pairs, starts, towerPairMinOf(st.padRadius, routeTowerMargin(palette, st.padRadius))) : assignments(pairs, starts);
  const table = objectiveCounts(n, g.name);
  if (modes.length === 0 || modes.every((m) => !m.cannon.length && !m.droneTower.length)) {
    return { plan: { cannon: { sites: [], reason: n === 5 || n === 7 ? 'band-only-player-count' : 'no-qualifying-pair' }, droneTower: { sites: [], reason: 'no-qualifying-pair' } }, pads: {} };
  }
  const probe = armedPathProbe(inp, height);
  const routes = objectiveKeyRoutes(probe, starts, [f.w, f.h], clearance(probe));
  // Keep the site grid for the existing cannon walk-spread and free-route checks, not for key routes.
  const cols = f.cellsX;
  const rows = f.cellsY;
  const centre = (c: number): PtV0 => [(c % cols + 0.5) * CELL, (Math.floor(c / cols) + 0.5) * CELL];
  const open = Uint8Array.from({ length: cols * rows }, (_, c) => site.walkable(...centre(c)) ? 1 : 0);
  const clear = routeClearance(cols, rows, (c) => open[c] === 1);
  const grid: RouteGrid = { cols, rows, centre, clear: (c) => clear[c]! >= ROUTE_MIN_CLEARANCE,
    colOf: (x) => Math.max(0, Math.min(cols - 1, Math.floor(x / CELL))), rowOf: (y) => Math.max(0, Math.min(rows - 1, Math.floor(y / CELL))) };
  const cellOf = ([x, y]: PtV0): number => grid.colOf(x) + cols * grid.rowOf(y);
  const cells = starts.map(cellOf);
  const routeOf = new Map(routes.map((r) => [routeKey(r), r]));
  const stationsOf = new Map(routes.flatMap((r) => r.points !== null && r.points.length > 1 ? [[routeKey(r), routeStations(r.points, v112)] as const] : []));
  const alike = startsAlike(g, starts);
  const rules = palette.objectiveRules;
  const cannonRange = rules?.range.cannon;
  const cannonGeo = rules?.geometry.cannon;
  const cannonReach = cannonRange === undefined ? undefined : cannonRange + (cannonGeo === undefined ? OBJECTIVE_RULES.radius.cannon : footprintRadius(cannonGeo));
  let cannonRingOk: ReturnType<typeof memoizedCannonRingCheck> | undefined;
  let groundFields: Float64Array[] | undefined;
  const fair = (sites: Site[]): boolean => {
    const spread = distanceSpread(starts.map((s) => Math.min(...sites.map((q) => dist(s, q.pos)))));
    return spread !== null && spread <= OBJECTIVE_RULES.spreadBar + 1e-9;
  };
  const cannonFailure = (sites: Site[]): string | null => {
    if (cannonReach === undefined || !sites.length) return null;
    if (n === 2 && sites.length === 1 && sites[0]!.terrainFailure === null) {
      groundFields ??= cells.map((c) => groundDistanceField({ ...grid, clear: (i) => open[i] === 1 }, c));
      const spread = distanceSpread(groundFields.map((d) => d[cellOf(sites[0]!.pos)]!));
      if (spread === null || spread > OBJECTIVE_RULES.spreadBar + 1e-9) return 'walk-spread';
    }
    cannonRingOk ??= memoizedCannonRingCheck(grid, cells, cannonReach);
    return cannonRingOk(sites.map(({ pos }) => pos)) ? null : 'cannon-free-route';
  };

  function options(role: MapArmedRoleV0, slots: Pair[], towers: Site[], used: Site[]): { dry: Site[][]; wet?: Site[]; reason: string } {
    const dry: Site[][] = [];
    let wet: Site[] | undefined;
    let reason = role === 'cannon' && (n === 5 || n === 7) ? 'band-only-player-count' : 'no-qualifying-pair';
    if (!slots.length) return { dry, reason };
    const first = slots[0]!;
    const firstKey = key(...first);
    const double = slots.length === 1 && role === 'droneTower' && table[role] === 2;
    const mirrorPair = double && n === 2 && g.name === 'c2';
    const images = (p: PtV0, pair: Pair): PtV0[] => g.elems.flatMap((_, k) => {
      const a = imageIndex(g, k, starts[first[0]]!, starts);
      const b = imageIndex(g, k, starts[first[1]]!, starts);
      return key(a, b) === key(...pair) ? [round(g.apply(k, p))] : [];
    });
    const fitsApart = (a: PtV0, others: Site[]): boolean => others.every((b) => dist(a, b.pos) >= OBJECTIVE_RULES.apart);
    let furthest = -1;
    const reject = (gate: SearchGate, failure: string): null => {
      if (gate > furthest) { furthest = gate; reason = failure; }
      return null;
    };
    const test = (pos: PtV0, pair: Pair, floor: number): Site | null => {
      if (!fitsApart(pos, used)) return reject(SearchGate.CandidateSeparation, 'objective-separation');
      const hard = site.failure(role, pos, true);
      if (hard !== null) return reject(GEOMETRY_GATE[hard] ?? SearchGate.Edge, hard);
      const route = routeOf.get(key(...pair))!;
      const coverage = measureRouteCoverage(route, pos, OBJECTIVE_COVERAGE_BANDS[role]).coverage;
      if (coverage === null) return reject(SearchGate.NoRoute, 'no-ground-route');
      if (coverage < floor) return reject(SearchGate.Coverage, 'route-coverage');
      // the late pass stands on the finished ground, where a built armed pad is part of the ground the rules read
      return { pos, pair, floor, terrainFailure: site.failure(role, pos, false, late !== undefined), ...(late === undefined ? {} : { padded: true as const }) };
    };
    const visit = (picked: Site[]): void => {
      if (!fair(picked)) { reject(SearchGate.StartSpread, 'start-spread'); return; }
      const fail = role === 'cannon' ? cannonFailure(picked) : null;
      if (fail !== null) { reject(fail === 'walk-spread' ? SearchGate.WalkSpread : SearchGate.CannonFreeRoute, fail); return; }
      if (picked.every((s) => s.terrainFailure === null)) dry.push(picked);
      else wet ??= picked;
    };
    const imageSites = (pos: PtV0, pair: Pair, floor: number, apartFrom?: Site): Site[] => {
      const points = images(pos, pair);
      if (!points.length) reject(SearchGate.Symmetry, 'no-symmetry-image');
      return points.flatMap((p) => {
        if (apartFrom !== undefined && !fitsApart(p, [apartFrom])) {
          reject(SearchGate.CandidateSeparation, 'objective-separation');
          return [];
        }
        const s = test(p, pair, floor);
        return s === null ? [] : [s];
      });
    };
    const rejectOverlap = (): void => { reject(SearchGate.SetSeparation, 'objective-separation'); };
    const primaryMin = role === 'cannon' ? 120 : mirrorPair ? 104 : 90;
    const max = role === 'cannon' ? 374 : 134;
    function* pickPoints(pair: Pair, rescue: boolean): Generator<{ pos: PtV0; shift: number }> {
      const pairKey = key(...pair);
      const stations = stationsOf.get(pairKey);
      if (stations === undefined) { reject(SearchGate.NoRoute, 'no-ground-route'); return; }
      const onRoute = towers.filter((q) => key(...q.pair) === pairKey);
      const min = rescue ? TOWER_MIN_OFFSET : primaryMin;
      const limit = rescue ? primaryMin : max + 1;
      for (const [shift, station] of stations) {
        const { pos, nx, ny } = station;
        const across = onRoute.map((t) => (t.pos[0] - pos[0]) * nx + (t.pos[1] - pos[1]) * ny);
        const side = (across[0] ?? 0) > 0 ? -1 : 1;
        for (const sign of [side, -side]) {
          for (let o = min; o < limit; o = o === max ? max + 1 : Math.min(max, o + 4)) {
            // On a shared side, the cannon goes outward beyond every tower on that side.
            if (role === 'cannon' && across.some((a) => sign * a > 0 && o < sign * a + OBJECTIVE_RULES.apart)) {
              reject(SearchGate.CandidateSeparation, 'objective-separation');
              continue;
            }
            yield { pos: beside(station, sign * o), shift };
          }
        }
      }
    }
    const search = (floor: number, rescue: boolean): void => {
      if (mirrorPair) {
        // A map rotation can put the second tower on a different path. Reflect the station on this route instead.
        const stations = stationsOf.get(firstKey);
        for (const { pos, shift } of pickPoints(first, rescue)) {
          const seed = test(pos, first, floor);
          if (seed === null) continue;
          for (const slide of MIRROR_SHIFTS) {
            const station = stations?.get(-shift + slide);
            if (station === undefined) continue;
            for (const sign of [1, -1]) for (let o = 104; o <= 134; o += 6) {
              const p = beside(station, sign * o);
              if (!fitsApart(p, [seed])) { reject(SearchGate.CandidateSeparation, 'objective-separation'); continue; }
              const second = test(p, first, floor);
              if (second !== null) visit([seed, second]);
            }
          }
          if (dry.length >= 12) break;
        }
      } else if (alike) {
        for (const { pos } of pickPoints(first, rescue)) {
          const seed = test(pos, first, floor);
          if (seed === null) continue;
          const groups = slots.map((pair) => key(...pair) === firstKey ? [seed] : imageSites(pos, pair, floor));
          if (double) groups.push(imageSites(pos, first, floor, seed));
          combine(groups, visit, rejectOverlap);
          if (dry.length >= (role === 'cannon' ? 1 : 12)) break;
        }
      } else {
        const groups = slots.map((pair) => Array.from(pickPoints(pair, rescue), ({ pos }) => test(pos, pair, floor))
          .filter((s) => s !== null).sort((a, b) => Number(a.terrainFailure !== null) - Number(b.terrainFailure !== null)));
        if (double) groups.push(groups[0]!);
        combine(groups, visit, rejectOverlap);
      }
    };
    const padEligible = (sites: Site[] | undefined): boolean => sites !== undefined &&
      sites.every(({ terrainFailure }) => terrainFailure === null || PAD_GROUND_FAILURES.has(terrainFailure));
    for (const floor of FLOORS[role]) {
      search(floor, false);
      if (dry.length) break;
    }
    // Do not displace a legal set or a set already eligible for pads. Keep rejection evidence from both passes.
    if (role === 'droneTower' && !dry.length && !padEligible(wet)) {
      const primaryWet = wet;
      wet = undefined;
      for (const floor of FLOORS[role]) {
        search(floor, true);
        if (dry.length) break;
      }
      if (!padEligible(wet)) wet = primaryWet ?? wet;
    }
    reason = wet?.find((p) => p.terrainFailure !== null)?.terrainFailure ?? reason;
    return { dry, ...(wet === undefined ? {} : { wet }), reason };
  }
  function combine(groups: Site[][], visit: (s: Site[]) => void, rejectOverlap: () => void): void {
    if (groups.some((s) => !s.length)) return;
    let nodes = 0;
    let found = 0;
    const go = (i: number, set: Site[]): void => {
      if (nodes++ >= 512 || found >= 12) return;
      if (i === groups.length) { found++; visit(set); return; }
      for (const s of groups[i]!) {
        if (fits(s, set)) go(i + 1, [...set, s]);
        else rejectOverlap();
        if (nodes >= 512 || found >= 12) break;
      }
    };
    const fits = (a: Site, set: Site[]): boolean => set.every((b) => dist(a.pos, b.pos) >= OBJECTIVE_RULES.apart);
    go(0, []);
  }

  const withPads = (plan: ArmedPlan): { plan: ArmedPlan; pads: ArmedPadPlan } => {
    const pads: ArmedPadPlan = {};
    let terrain: ReturnType<typeof createTerrain> | undefined;
    for (const role of ROLES) {
      const { sites } = plan[role];
      const marked = sites.filter((s) => s.terrainFailure !== null);
      if (!marked.length || !marked.every((s) => PAD_GROUND_FAILURES.has(s.terrainFailure!))) continue;
      const other = plan[role === 'cannon' ? 'droneTower' : 'cannon'].sites;
      if (sites.some((s) => other.some((q) => dist(s.pos, q.pos) < OBJECTIVE_RULES.apart))) continue;
      terrain ??= createTerrain(probe.map);
      pads[role] = marked.map(({ pos, pair }) => {
        const point = nearOnLine(pos, routeOf.get(key(...pair))!.points!).q;
        return { pos, radius: armedRadius(role, palette) + 60, height: terrain!.heightAt(...point) };
      });
    }
    return { plan, pads };
  };
  if (late !== undefined) {
    const keptOf = (role: MapArmedRoleV0): Site[] => [...(late.kept[role] ?? [])];
    const sameRoutes = (role: MapArmedRoleV0, slots: Pair[]): boolean => {
      const kept = late.kept[role];
      if (kept === undefined || kept.length === 0) return true;
      const a = new Set(kept.map((q) => key(...q.pair)));
      const b = new Set(slots.map((q) => key(...q)));
      return a.size === b.size && [...a].every((k) => b.has(k));
    };
    const empty = (reason: string): RolePlan => ({ sites: [], reason });
    let last = { droneTower: empty('no-qualifying-pair'), cannon: empty('no-qualifying-pair') };
    for (const mode of modes) {
      if (!sameRoutes('droneTower', mode.droneTower) || !sameRoutes('cannon', mode.cannon)) continue;
      const redoTower = late.roles.includes('droneTower');
      const towers = redoTower ? options('droneTower', mode.droneTower, [], keptOf('cannon')) : undefined;
      const tower = towers === undefined ? empty('kept') : { sites: towers.dry[0] ?? [], reason: towers.reason };
      const onRoute = redoTower ? tower.sites : keptOf('droneTower');
      const guns = late.roles.includes('cannon') ? options('cannon', mode.cannon, onRoute, onRoute) : undefined;
      const gun = guns === undefined ? empty('kept') : { sites: guns.dry[0] ?? [], reason: guns.reason };
      last = { droneTower: tower, cannon: gun };
      if ((!redoTower || tower.sites.length > 0) && (guns === undefined || gun.sites.length > 0)) break;
    }
    return { plan: last, pads: {} };
  }
  let best: ArmedPlan | undefined;
  let bestScore = -1;
  let bestComplete = false;
  // 1.12.0 ranks plans by the routes they cover (3 for a route with a dry site, 1 for one that needs earthwork), then by the role score of 1.10.0; the plan that covers every route ends the search
  const routeCount = new Set(pairs.map((p) => key(...p))).size;
  const routeScore = (sets: RolePlan[]): number => {
    const covered = new Map<string, number>();
    for (const r of sets) for (const s of r.sites) covered.set(key(...s.pair), Math.max(covered.get(key(...s.pair)) ?? 0, s.terrainFailure === null ? 3 : 1));
    return [...covered.values()].reduce((a, v) => a + v, 0);
  };
  const keep = (tower: RolePlan, gun: RolePlan, keepTower = true, cannonSlots = true): void => {
    const roles = [tower, gun].reduce((a, r) => a + (r.sites.length === 0 ? 0 : r.sites.some((s) => s.terrainFailure !== null) ? 1 : 3), 0);
    const score = v112 ? routeScore([keepTower ? tower : { ...tower, sites: [] }, gun]) * 10 + roles : roles;
    if (score > bestScore) { bestScore = score; bestComplete = v112 ? routeScore([keepTower ? tower : { ...tower, sites: [] }, gun]) === 3 * routeCount && (!cannonSlots || gun.sites.every((s) => s.terrainFailure === null) && gun.sites.length > 0) : score === 6; best = { droneTower: keepTower ? tower : { ...tower, sites: [] }, cannon: gun }; }
  };
  for (const mode of modes) {
    const towers = options('droneTower', mode.droneTower, [], []);
    for (const ts of [...towers.dry, ...(towers.wet === undefined ? [] : [towers.wet]), []]) {
      const guns = options('cannon', mode.cannon, ts, ts);
      if (ts.some((s) => s.terrainFailure !== null) && !guns.dry.length) {
        // Do not trade an existing dry cannon for earthwork. If the marked tower and that cannon cannot coexist, keep the cannon by itself.
        const withoutTower = options('cannon', mode.cannon, [], []);
        if (withoutTower.dry.length) {
          // Keep the original diagnostic, but never construct a pad for this unreserved tower.
          keep({ sites: ts, reason: towers.reason }, { sites: withoutTower.dry[0]!, reason: withoutTower.reason }, false, mode.cannon.length > 0);
          if (bestComplete) return withPads(best!);
          continue;
        }
      }
      keep({ sites: ts, reason: towers.reason }, { sites: guns.dry[0] ?? guns.wet ?? [], reason: guns.reason }, true, mode.cannon.length > 0);
      if (bestComplete) return withPads(best!);
    }
  }
  return withPads(best!);
}

function armedRadius(role: MapArmedRoleV0, palette: Ground['palette']): number {
  const geo = palette.objectiveRules?.geometry[role];
  return geo === undefined ? OBJECTIVE_RULES.radius[role] : footprintRadius(geo);
}

export function settleArmedPads(plan: ArmedPlan, pads: ArmedPadResult): ArmedPlan {
  const settled = { ...plan };
  for (const role of ROLES) {
    const result = pads[role];
    if (result === undefined) continue;
    // A rejected pad never became a reservation. Keep the original site's failure for the band fallback; the feature log explains the pad conflict.
    if (result === 'built') {
      settled[role] = { ...plan[role], sites: plan[role].sites.map((s) => s.terrainFailure === null ? s : { ...s, terrainFailure: null, padded: true }) };
    }
  }
  return settled;
}

export function armedReservations(plan: ArmedPlan, palette: Ground['palette']): ArmedReservation[] {
  return ROLES.flatMap((role) => {
    const radius = armedRadius(role, palette);
    const sites = plan[role].sites;
    return sites.some((s) => s.terrainFailure !== null) ? [] : sites.map(({ pos }) => ({ pos, radius }));
  });
}

/** The compiler's quantized terrain, water polygons and bridge decks. Props and town roads do not alter this probe. */
function armedPathProbe({ f, w, cliff }: Ground, height: Uint16Array): ReturnType<typeof createPathProbe> {
  const { sx, sy, border } = f;
  const heights = new Uint8Array(height.length);
  const cliffs = new Uint8Array(cliff.length);
  for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) {
    const src = j * sx + i;
    const dst = (sy - j - 1) * sx + i;
    heights[dst] = heightByte(height[src]!);
    cliffs[dst] = cliff[src]!;
  }
  const bridges = w.bridges ?? [];
  const source = fromMapPack({ map: {
    id: 'armed-sites', grid: { samplesX: sx, samplesY: sy, border }, boundaries: [[f.cellsX, f.cellsY]],
    players: [], teams: [], startPositions: [], waypoints: [], objects: [],
    waterAreas: w.water.map(({ height, points }) => ({ height, points: points.map(([x, y]) => [x, y, height]) })), bridges,
  }, heights, cliffs, roads: { bridges: [...new Set(bridges.map((b) => b.template))].map(defaultBridgeTemplate) } });
  const probe = createPathProbe(source);
  markDecks(probe, source.bridges ?? []);
  return probe;
}

/** Check planned sites against the finished terrain and the sites occupied by later stages. */
export function verifyArmedSites(plan: ArmedPlan, inp: Ground, height: Uint16Array, roads: MapSrcV0['roads']): VerifiedArmed {
  const { f, st, palette } = inp;
  const site = objectiveSiteRules(inp);
  const { starts } = st;
  const extent: PtV0 = [f.w, f.h];
  const segments = roads.flatMap(({ points }) => points.slice(1).map((to, i) => ({ from: points[i]!, to })));
  const out: VerifiedArmed = { cannon: { sites: [], reason: plan.cannon.reason }, droneTower: { sites: [], reason: plan.droneTower.reason } };
  if (!armedReservations(plan, palette).length) return out;
  const probe = armedPathProbe(inp, height);
  const routes = objectiveKeyRoutes(probe, starts, extent, clearance(probe));
  const routeOf = new Map(routes.map((r) => [routeKey(r), r]));
  for (const role of ROLES) {
    const sites = plan[role].sites;
    if (!sites.length || sites.some((s) => s.terrainFailure !== null)) continue;
    const band = OBJECTIVE_COVERAGE_BANDS[role];
    const verified: VerifiedArmed[typeof role]['sites'] = [];
    for (const p of sites) {
      const fail = site.failure(role, p.pos, false, p.padded);
      if (fail !== null || !probe.isClear(...p.pos)) { out[role].reason = fail ?? 'standing-room'; break; }
      const coverage = measureRouteCoverage(routeOf.get(key(...p.pair))!, p.pos, band).coverage;
      const floor = coverage !== null && coverage >= p.floor ? p.floor : FLOORS[role][1];
      if (coverage === null || coverage < floor) { out[role].reason = 'finished-route-coverage'; break; }
      verified.push({ ...p, coverage, floor, roadCoverage: measureRoadCoverage(segments, p.pos, band) });
    }
    if (verified.length !== sites.length) continue;
    if (role === 'cannon' && palette.objectiveRules?.range.cannon !== undefined) {
      const rule = palette.objectiveRules;
      const geo = rule.geometry.cannon;
      const reach = rule.range.cannon! + (geo === undefined ? OBJECTIVE_RULES.radius.cannon : footprintRadius(geo));
      const blockers = sites.map(({ pos }) => ({ pos, reach }));
      const clr = routeClearance(probe.grid.cols, probe.grid.rows, (c) => walkable(probe, c));
      if (keyRoutePairs(starts, extent).some(([i, j]) => !freeGroundRoute(probe, starts[i]!, starts[j]!, blockers, clr))) { out[role].reason = 'finished-cannon-free-route'; continue; }
      if (starts.length === 2 && sites.length === 1) {
        const cell = probe.cellOf(...sites[0]!.pos);
        const spread = distanceSpread(starts.map((s) => distanceField(probe, probe.cellOf(...s))[cell]!));
        if (spread === null || spread > OBJECTIVE_RULES.spreadBar + 1e-9) { out[role].reason = 'finished-walk-spread'; continue; }
      }
    }
    out[role].sites = verified;
  }
  return out;
}

/** Garrisons can renumber source UIDs, so attach diagnostics only after the object list is final. */
export function armedDiagnostics(objects: MapSrcV0['objects'], palette: Ground['palette'], plan: VerifiedArmed): MapGeneratedObjectiveRouteV0[] {
  return objects.flatMap((o): MapGeneratedObjectiveRouteV0[] => {
    const role = ROLES.find((r) => palette.objectives?.[r] === o.template);
    if (role === undefined) return [];
    const { sites, reason } = plan[role];
    const s = sites.find(({ pos }) => pos[0] === o.pos[0] && pos[1] === o.pos[1]);
    const common = { uid: o.uid, role };
    return [s === undefined ? { ...common, status: 'noRouteSite', reason }
      : { ...common, status: 'routeSite', from: s.pair[0] + 1, to: s.pair[1] + 1, floor: s.floor, coverage: s.coverage, roadCoverage: s.roadCoverage }];
  });
}
