// The map analyser (docs/plans/maps-2050.md 4.5): is this map fair and can the skirmish AI play it. It asks the sim's own pieces and never a replica:
// the classification, zones and A* (with its 30,000-cell cap) through `createPathProbe`, the AI's build-list rotation (`buildListAngle`, `placeBuildList`) and the
// construction legality check (`isLegalToBuild`) over a real world made by the game's own parts (`AnalysisHost`). The distance metrics (supply, tech, contested share) run a Dijkstra
// field over the probe's classified grid with the pathfinder's 10 / 14 costs; the routes and chokepoints use the same grid through a clearance transform.
//
// Hard findings are errors; the soft ones warnings. A missing AI path is an ERROR here because at run time it is silent: `closestOnPath` finds nothing and the order is skipped,
// so the AI just plays weaker (docs/plans/maps-2050.md 2.2).

import { buildListAngle, createPathProbe, createTerrain, footprintCells, isLegalToBuild, placeBuildList, spawnMapObjects, SEARCH_CAP, fromMapPack, PATH_CELL_CLEAR } from '@threat-command/sim';
import type { MapSource, PathProbe, RoadTypesInput, SkirmishAiDef, Vec2, World } from '@threat-command/sim';
import type { MapFindingV0, MapPaletteV0, MapReportV0, MapV4, PtV0 } from '@threat-command/packs';
import { labelOf } from '../compile/ai';
import { deckIndexAt } from './fields';
import { groupOf, makeGroup } from '../generate/symmetry';
import type { GroupName } from '../generate/symmetry';
import { V_ARMED_SITES, V_ROUTES, startAreaScaleOf, versionAtLeast } from '../generate/frame';
import { PAD_MARGIN, pointInPolygon } from '../geometry';
import { INF, clearance, distanceField, markDecks, walkable } from './fields';
import { findRoutes, startRing } from './routes';
import { OBJECTIVE_COVERAGE_BANDS, measureRoadCoverage, measureRouteCoverage, objectiveKeyRoutes, uncoveredRoutes } from './objectiveRoutes';
import { steepestGrade } from './laneGrade';
import { garrisonInstances, measureObjectives, objectiveCounts, objectiveFindings, objectiveInstances } from './objectives';
import { padCells, pocketGridOf, pocketOfGrid } from './pocket';
import type { PocketOptions, StartPocket } from './pocket';

/**
 * The bars of a scattered map (docs/plans/maps-2050.md 4.8): its bases stand where they fall, so no two starts see the same map and the equal-by-construction bars cannot hold. What the
 * gate holds it to instead: every base reaches every other and every supply site, the nearest enemy is within 60% of the farthest, and the distance to each base's own nearest supply sites within 40% of the best; the AI's paths are checked as on every map.
 */
export const BARS_LOOSE = { distanceHard: 1.6, distanceSoft: 1.3, resourceHard: 0.4, resourceSoft: 0.2 } as const;

/** The bars of a symmetric map whose bases are not all equivalent (6 players on two sides, 8 on a double mirror): bases of different orbits see different surroundings, so they are held closer than a scattered map and looser than one orbit. */
export const BARS_ORBITS = { distanceHard: 1.15, distanceSoft: 1.08, resourceHard: 0.3, resourceSoft: 0.12 } as const;

/** Hard bars of the plan's table (4.5). */
export const BARS = {
  distanceHard: 1.10, distanceSoft: 1.05, resourceHard: 0.15, resourceSoft: 0.05, pathCellsSoft: 20000,
  objectsHard: 6000, objectsSoft: 4500, slotsHard: 32, slotsSoft: 12, walledRegion: 50, pathStretch: 1.4,
  techSoft: 0.10, chokeSoft: 0.10, symmetrySoft: 0.01, routeWidthHard: 4, supplyNear: 1200, tie: 30,
} as const;

/** What the analyser needs from the game: a world over a map, with the game's ruleset and engine parts, with no objects spawned. */
export interface AnalysisHost {
  world(map: MapSource): World;
}

export interface AnalyzeInput {
  map: MapV4;
  heights: Uint8Array;
  cliffs: Uint8Array;
  logicHash: string;
  /** Texture slot count of the look document. */
  textureCount?: number;
  /** The road and bridge templates of the compiled map (`CompiledMap.roads`): without them the map's bridges are not in the sim. */
  roads?: RoadTypesInput;
  /** Positions of supply sites the author marked `waterLocked` in the source (`CompiledMap.waterLocked`): a site there that no start can reach is not an error. */
  waterLocked?: readonly PtV0[];
}

export interface AnalyzeOptions {
  palette: MapPaletteV0;
  /** Without a host the checks that need the ruleset (content roles, build-list fit) are skipped and named in `skipped`. */
  host?: AnalysisHost;
  /** Templates the host's ruleset does not have but the game the map is played in does (the editor checks with the fixture ruleset, a 2050 map's scenery is the 2050 ruleset's): not reported as unknown. */
  definedElsewhere?: (template: string) => boolean;
  /** The base area's radius factor of the generator version that made the map (1.2.0: 1.5); 1 for any other map. */
  startAreaScale?: number;
  /** The symmetry the map was made with (a generated map records it in its lineage): the residual is measured against it. */
  symmetry?: { symmetry: string; players: number; group?: GroupName } | null;
  /** The steepest grade a lane may have (rise over run; the biome's `laneGradeMax`, 0.15 for the 2050 biome). Absent: the lanes' grade is not checked (a map's bar is data, so this is not a `skipped` item). */
  laneGradeMax?: number;
  /**
   * Measure each start's pocket (`./pocket.ts`). `farRadius` is the distance beyond which clear ground is the far side (per map: 1,100 for Calder Ford); `padRadius` defaults to the base
   * area's radius. With a host a second pass places the map's objects and each AI plan's build list first. Absent: not measured (the bars are applied only where a map's index row sets them).
   */
  pocket?: { farRadius: number; padRadius?: number };
}

export interface MapAnalysis extends Omit<MapReportV0, 'perStart'> {
  /** The report's per-start rows, with the start's pocket when `AnalyzeOptions.pocket` was given. */
  perStart: (MapReportV0['perStart'][number] & { pocket?: StartPocket })[];
  skipped: string[];
  /** Path length (world units) from each start to each other start, by start order. */
  startDistances: number[][];
  /** World centres of the clear cells in regions the starts cannot reach and that are bigger than `BARS.walledRegion` (the generator fills them in). */
  walledCells: PtV0[];
  /** The steepest grade along any AI lane path (rise over run), or null when the lanes were not measured. */
  laneGrade: number | null;
}

const dist = (a: Vec2, b: Vec2): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
const now = (): number => (globalThis as unknown as { performance?: { now(): number } }).performance?.now() ?? 0;
/** Relative spread of path lengths, less three cells of grid discretisation (a start on a cell corner and its rotation see their cells half a cell apart). */
const spread = (xs: readonly number[]): number => (xs.length < 2 || Math.min(...xs) <= 0 ? 0 : Math.max(0, Math.max(...xs) - Math.min(...xs) - 30) / Math.min(...xs));
/** Relative spread of counts or values: (max - min) / max. */
const vspread = (xs: readonly number[]): number => (xs.length < 2 || Math.max(...xs) <= 0 ? 0 : (Math.max(...xs) - Math.min(...xs)) / Math.max(...xs));

/** Analyses a compiled map. */
export function analyze(input: AnalyzeInput, opts: AnalyzeOptions): MapAnalysis {
  const t0 = now();
  const timings: Record<string, number> = {};
  const errors: MapFindingV0[] = [];
  const warnings: MapFindingV0[] = [];
  const skipped: string[] = [];
  const add = (sev: 'error' | 'warning', code: string, message: string, pos: PtV0 | null = null): void => void (sev === 'error' ? errors : warnings).push({ code, severity: sev, message, pos });
  const { map } = input;
  const { palette } = opts;
  const source = fromMapPack({ map, heights: input.heights, cliffs: input.cliffs, ...(input.roads === undefined ? {} : { roads: input.roads }) });
  const probe = createPathProbe(source);
  markDecks(probe, source.bridges ?? []);
  timings.probe = now() - t0;
  const starts: Vec2[] = map.startPositions.map((p) => ({ x: p[0], y: p[1] }));
  const n = starts.length;
  // a scattered map (generator 1.3.0) is held to the looser bars
  const loose = ((map.meta as { lineage?: { generator?: { settings?: { layout?: string } } | null } } | undefined)?.lineage?.generator?.settings?.layout) === 'scatter';
  const orbits = opts.symmetry?.group !== undefined && opts.symmetry.group !== 'none' ? n / makeGroup(opts.symmetry.group, 1, 1).order : 1;
  const bars = loose ? { ...BARS, ...BARS_LOOSE } : orbits > 1 ? { ...BARS, ...BARS_ORBITS } : BARS;
  const extent: [number, number] = [(map.boundaries[0] as [number, number])[0] * 10, (map.boundaries[0] as [number, number])[1] * 10];
  const padRadius = (palette.starts.buildListRadius + PAD_MARGIN) * (opts.startAreaScale ?? startAreaScaleOf((map.meta as { lineage?: { generator?: { version?: string } | null } } | undefined)?.lineage?.generator?.version ?? '0'));

  // ── starts
  if (n < 2) add('error', 'starts', `a skirmish map needs at least 2 start positions, this has ${n}`);
  starts.forEach((s, i) => {
    if (!probe.isClear(s.x, s.y)) add('error', 'start-blocked', `start ${i + 1} (${s.x}, ${s.y}) is not on clear ground`, [s.x, s.y]);
  });

  // ── supply sites by role
  const lockedAt = (p: Vec2): boolean => (input.waterLocked ?? []).some((q) => Math.abs(q[0] - p.x) < 0.01 && Math.abs(q[1] - p.y) < 0.01);
  const supplyIds = new Set([palette.supply.main, palette.supply.expansion]);
  const supplies = map.objects.filter((o) => supplyIds.has(o.object)).map((o) => ({ pos: { x: o.position[0], y: o.position[1] } as Vec2, template: o.object }));
  if (supplies.length === 0) add('error', 'no-supply', 'the map places no supply site of the palette');
  const techIds = new Set(palette.tech.map((t) => t.template));
  const techs = map.objects.filter((o) => techIds.has(o.object)).map((o) => ({ x: o.position[0], y: o.position[1] }) as Vec2);

  // ── connectivity (zones) and sim-pathable (real A* with its cap)
  const t1 = now();
  const startDistances: number[][] = starts.map(() => starts.map(() => 0));
  const astarLength: number[][] = starts.map(() => starts.map(() => 0));
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const sa = starts[a] as Vec2;
      const sb = starts[b] as Vec2;
      if (!probe.reachable(sa, sb)) { add('error', 'unreachable', `start ${a + 1} cannot reach start ${b + 1} on the ground`, [sa.x, sa.y]); continue; }
      const r = probe.search(sa, sb);
      if (r.status !== 'found') { add('error', 'not-pathable', `the pathfinder cannot find a path from start ${a + 1} to start ${b + 1} (${r.status}, ${r.cellsTouched} cells searched, cap ${SEARCH_CAP})`, [sa.x, sa.y]); continue; }
      if (r.cellsTouched > BARS.pathCellsSoft) add('warning', 'path-expensive', `the path between starts ${a + 1} and ${b + 1} needs ${r.cellsTouched} cells of the ${SEARCH_CAP} budget`, [sa.x, sa.y]);
      astarLength[a]![b] = r.length;
      astarLength[b]![a] = r.length;
    }
  }
  timings.pathing = now() - t1;

  // ── distances from every start to every supply and tech building: one Dijkstra field per start
  const t1b = now();
  const fields: Float64Array[] = starts.map((s) => (probe.isClear(s.x, s.y) ? distanceField(probe, probe.cellOf(s.x, s.y)) : new Float64Array(probe.grid.groundCount).fill(INF)));
  const at = (i: number, p: Vec2): number => (fields[i] as Float64Array)[probe.cellOf(p.x, p.y)] as number;
  // start-to-start lengths for the fairness bars come from the same isotropic fields (the A* above decides whether a path exists, not how fair it is)
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b && (astarLength[a] as number[])[b]! > 0) (startDistances[a] as number[])[b] = at(a, starts[b] as Vec2);
  timings.fields = now() - t1b;
  const perStart: MapReportV0['perStart'] = starts.map((s, i) => {
    const enemyDistance = startDistances[i]!.filter((_, j) => j !== i && startDistances[i]![j]! > 0).sort((a, b) => a - b);
    const supplyDistances: number[] = [];
    for (const u of supplies) {
      if (!probe.reachable(s, u.pos)) { if (lockedAt(u.pos)) continue; add('error', 'supply-unreachable', `start ${i + 1} cannot reach the supply site at (${u.pos.x}, ${u.pos.y})`, [u.pos.x, u.pos.y]); continue; }
      const d = at(i, u.pos);
      if (d >= INF) { add('error', 'supply-not-pathable', `no path from start ${i + 1} to the supply site at (${u.pos.x}, ${u.pos.y}) over clear ground`, [u.pos.x, u.pos.y]); continue; }
      supplyDistances.push(d);
    }
    supplyDistances.sort((a, b) => a - b);
    const techDistance = techs.length === 0 ? null : Math.min(...techs.map((t) => at(i, t)));
    return { start: i + 1, enemyDistance, supplyDistances, baseArea: 0, routes: [], techDistance: techDistance !== null && techDistance < INF ? techDistance : null, supplyNear: supplyDistances.filter((d) => d <= BARS.supplyNear).length, contested: 0 };
  });
  // the real A* confirms the nearest supply of each start (the cap would leave units stuck in game)
  starts.forEach((s, i) => {
    const near = supplies.map((u) => ({ u, d: at(i, u.pos) })).filter((x) => x.d < INF).sort((a, b) => a.d - b.d)[0];
    if (near === undefined) return;
    const r = probe.search(s, near.u.pos);
    if (r.status !== 'found') add('error', 'supply-not-pathable', `no path from start ${i + 1} to its nearest supply site at (${near.u.pos.x}, ${near.u.pos.y}) (${r.status})`, [near.u.pos.x, near.u.pos.y]);
  });

  // ── fairness
  const nearestEnemy = perStart.map((p) => (p.enemyDistance.length === 0 ? 0 : Math.min(...p.enemyDistance)));
  if (nearestEnemy.every((d) => d > 0)) {
    const ratio = Math.max(...nearestEnemy) / Math.min(...nearestEnemy);
    if (ratio > bars.distanceHard) add('error', 'enemy-distance', `start-to-enemy path length differs by ${(ratio * 100 - 100).toFixed(1)}% (limit ${(bars.distanceHard * 100 - 100).toFixed(0)}%)`);
    else if (ratio > bars.distanceSoft) add('warning', 'enemy-distance', `start-to-enemy path length differs by ${(ratio * 100 - 100).toFixed(1)}%`);
  }
  // bases of different orbits (and scattered bases) are compared on the sites near them (as many as each base has of its own: its mains and expansions): farther sites are other bases' mains
  const k = Math.min(loose || orbits > 1 ? Math.max(1, Math.floor(supplies.length / Math.max(1, n))) : Infinity, ...perStart.map((p) => p.supplyDistances.length));
  for (let i = 0; i < k; i++) {
    const s = spread(perStart.map((p) => p.supplyDistances[i] as number));
    if (s > bars.resourceHard) add('error', 'supply-distance', `the ${i + 1}. nearest supply site is ${(s * 100).toFixed(1)}% farther for one start than another (limit ${bars.resourceHard * 100}%)`);
    else if (s > bars.resourceSoft) add('warning', 'supply-distance', `the ${i + 1}. nearest supply site differs by ${(s * 100).toFixed(1)}%`);
  }
  // supply inside 1,200 path units, and each site's nearest start (a tie within three cells is split)
  // (a scattered map is not held to the share of sites within reach or nearest to each base: with bases at uneven distances those counts differ by where the neighbours stand; the nearest own sites above are)
  if (n >= 2 && supplies.length > 0 && !loose) {
    const near = vspread(perStart.map((p) => p.supplyNear));
    if (near > bars.resourceHard) add('error', 'supply-near', `the supply within ${BARS.supplyNear} path units differs by ${(near * 100).toFixed(1)}% between starts (limit ${bars.resourceHard * 100}%)`);
    else if (near > bars.resourceSoft) add('warning', 'supply-near', `the supply within ${BARS.supplyNear} path units differs by ${(near * 100).toFixed(1)}%`);
    for (const u of supplies) {
      const ds = starts.map((_, i) => at(i, u.pos));
      const best = Math.min(...ds);
      if (best >= INF) continue;
      // a site belongs to its nearest start; one almost as near to another start is shared, smoothly (a hard tie band would hand a site to one start and not its mirror image)
      const tol = Math.max(2 * BARS.tie, 0.08 * best);
      const w = ds.map((d) => Math.max(0, 1 - (d - best) / tol));
      const total = w.reduce((x, y) => x + y, 0);
      w.forEach((x, i) => { (perStart[i] as { contested: number }).contested += x / total; });
    }
    const sh = vspread(perStart.map((p) => p.contested));
    if (sh > bars.resourceHard) add('error', 'contested-share', `the supply sites nearest to each start differ by ${(sh * 100).toFixed(1)}% (limit ${bars.resourceHard * 100}%)`);
    else if (sh > bars.resourceSoft) add('warning', 'contested-share', `the supply sites nearest to each start differ by ${(sh * 100).toFixed(1)}%`);
  }
  if (techs.length > 0) {
    const ds = perStart.map((p) => p.techDistance).filter((d): d is number => d !== null);
    if (ds.length === n && spread(ds) > BARS.techSoft) add('warning', 'tech-distance', `the nearest tech building is ${(spread(ds) * 100).toFixed(1)}% farther for one start than another`);
  }

  // ── the capturable structures (2050 objectives): counts, nearest distances, outskirts, pad checks and existing cannon findings
  const objectiveRules = palette.objectiveRules;
  const objectives = measureObjectives(objectiveInstances(map.objects, palette), starts.map((s) => [s.x, s.y]), padRadius, extent, palette.garrisons === undefined ? undefined : garrisonInstances(map.objects, palette), objectiveRules);
  if (objectives !== null) {
    const generated = map.meta.generated === true;
    // 1.10.0 and later key the cannon route check on the playable-centre ring; 1.12.0 lets the drone tower go to one per route
    const version = (map.meta?.lineage as { generator?: { version?: string } } | undefined)?.generator?.version;
    for (const f of objectiveFindings(objectives, starts.map((s) => [s.x, s.y]), probe, objectiveCounts(opts.symmetry?.players ?? starts.length, opts.symmetry?.group ?? 'none', version !== undefined && versionAtLeast(version, V_ROUTES)), { probe, fields, ...(objectiveRules === undefined ? {} : { rules: objectiveRules }), generated, ...(version !== undefined && versionAtLeast(version, V_ARMED_SITES) ? { routeExtent: extent } : {}) })) (f.severity === 'error' ? errors : warnings).push(f);
  }
  if (palette.objectives !== undefined && objectiveRules === undefined) skipped.push('objective-route');

  // ── AI paths and areas, read from the COMPILED map (what the AI will see)
  const byId = new Map(map.waypoints.map((w) => [w.id, w] as const));
  const pathPoints = (label: string): Vec2[] | null => {
    const first = map.waypoints.filter((w) => w.labels.includes(label));
    if (first.length === 0) return null;
    // follow links from the waypoint no other labelled waypoint links to
    const linked = new Set(first.flatMap((w) => w.links));
    const head = first.find((w) => !linked.has(w.id)) ?? first[0]!;
    const out: Vec2[] = [];
    const seen = new Set<number>();
    for (let w: typeof head | undefined = head; w !== undefined && !seen.has(w.id); w = byId.get(w.links[0] ?? -1)) { seen.add(w.id); out.push({ x: w.position[0], y: w.position[1] }); }
    return out;
  };
  /** The bridge whose deck (the rectangle between its ends, a little beyond) holds the point, or -1. */
  const deckIndex = (p: Vec2): number => deckIndexAt(source.bridges ?? [], p, (q) => probe.isClear(q.x, q.y));
  const t2 = now();
  const roles = ['center', 'flank', 'backdoor'] as const;
  // lane grade: the steepest stretch of each AI path on the ground (bridge decks are left out), against the biome's bar
  const gradeBar = opts.laneGradeMax ?? null;
  const gradeTerrain = gradeBar === null ? null : createTerrain(source);
  let laneGrade: number | null = gradeBar === null ? null : 0;
  for (let t = 1; t <= n; t++) {
    const outer = map.areas.find((a) => a.name === `OuterPerimeter${t}`);
    const inner = map.areas.find((a) => a.name === `InnerPerimeter${t}`);
    const st = starts[t - 1] as Vec2;
    if (inner === undefined) add('error', 'ai-area-missing', `InnerPerimeter${t} is missing`, [st.x, st.y]);
    else if (!pointInPolygon(st, inner.points)) add('error', 'ai-area-start', `InnerPerimeter${t} does not contain start ${t}`, [st.x, st.y]);
    if (outer === undefined) add('error', 'ai-area-missing', `OuterPerimeter${t} is missing`, [st.x, st.y]);
    else if (!pointInPolygon(st, outer.points)) add('error', 'ai-area-start', `OuterPerimeter${t} does not contain start ${t}`, [st.x, st.y]);
    for (const role of roles) {
      const label = `${labelOf(palette, role)}${t}`;
      const pts = pathPoints(label);
      if (pts === null || pts.length < 2) { add('error', 'ai-path-missing', `the AI path ${label} is missing${pts === null ? '' : ' (fewer than 2 points)'}: the AI would silently skip every order that names it`, [st.x, st.y]); continue; }
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i] as Vec2;
        const b = pts[i + 1] as Vec2;
        // a waypoint on a bridge deck stands over water: the ground search cannot see it (the sim's moves take the deck layer). A segment with an end on a deck is judged by the
        // deck: both ends on the same deck, or the ground end reachable from the bank end of that bridge nearest to it
        const da = deckIndex(a);
        const db = deckIndex(b);
        if (da >= 0 || db >= 0) {
          if (da >= 0 && db >= 0) {
            if (da !== db) add('error', 'ai-path-unconnected', `${label}: point ${i + 1} (${a.x}, ${a.y}) to point ${i + 2} (${b.x}, ${b.y}) jumps from one bridge to another`, [a.x, a.y]);
          } else {
            const bi = da >= 0 ? da : db;
            const off = da >= 0 ? b : a;
            const br = (source.bridges ?? [])[bi] as NonNullable<typeof source.bridges>[number];
            const fromNear = dist(br.from, off) < dist(br.to, off);
            const end = fromNear ? br.from : br.to;
            const other = fromNear ? br.to : br.from;
            // the ground just beyond the end (the end itself is the bridge's own ramp, which the grid marks as a bridge piece)
            const bl = dist(end, other) || 1;
            const r2 = probe.search({ x: end.x + ((end.x - other.x) / bl) * 30, y: end.y + ((end.y - other.y) / bl) * 30 }, off);
            if (r2.status !== 'found') add('error', 'ai-path-unconnected', `${label}: point ${i + 1} (${a.x}, ${a.y}) to point ${i + 2} (${b.x}, ${b.y}) cannot leave the bridge (${r2.status})`, [a.x, a.y]);
          }
          continue;
        }
        const r = probe.search(a, b);
        if (r.status !== 'found') add('error', 'ai-path-unconnected', `${label}: point ${i + 1} (${a.x}, ${a.y}) to point ${i + 2} (${b.x}, ${b.y}) has no path (${r.status})`, [a.x, a.y]);
        else if (r.length > BARS.pathStretch * dist(a, b)) add('error', 'ai-path-detour', `${label}: points ${i + 1} and ${i + 2} are ${dist(a, b).toFixed(0)} apart but the path between them is ${r.length.toFixed(0)} long`, [a.x, a.y]);
      }
      if (gradeTerrain !== null && gradeBar !== null) {
        const sg = steepestGrade(pts, (x, y) => gradeTerrain.heightAt(x, y), (p) => deckIndex(p) >= 0);
        laneGrade = Math.max(laneGrade ?? 0, sg.grade);
        if (sg.grade > gradeBar && sg.at !== null) add('error', 'lane-grade', `${label} climbs ${(sg.grade * 100).toFixed(0)}% near (${sg.at.x.toFixed(0)}, ${sg.at.y.toFixed(0)}) (limit ${(gradeBar * 100).toFixed(0)}%)`, [sg.at.x, sg.at.y]);
      }
      const last = pts[pts.length - 1] as Vec2;
      if (outer !== undefined && !pointInPolygon(last, outer.points)) add('error', 'ai-path-end', `${label} does not end inside OuterPerimeter${t}`, [last.x, last.y]);
    }
  }
  if (!map.areas.some((a) => a.name === 'CombatZone')) add('error', 'ai-area-missing', 'CombatZone is missing');
  timings.ai = now() - t2;

  // ── routes and chokepoints between neighbouring starts
  const t2b = now();
  const clear = n >= 2 ? clearance(probe) : undefined;
  if (clear !== undefined) {
    const ring = startRing(map.startPositions, extent);
    const pairs = new Map<string, ReturnType<typeof findRoutes>>();
    const widthsFirst: number[] = [];
    ring.forEach((i, rk) => {
      const j = ring[(rk + 1) % n] as number;
      if (n === 2 && rk === 1) return;
      const key = `${Math.min(i, j)}-${Math.max(i, j)}`;
      if (pairs.has(key)) return;
      const routes = findRoutes(probe, clear, starts[i] as Vec2, starts[j] as Vec2, padRadius);
      pairs.set(key, routes);
      if (routes.length === 0) {
        if (probe.reachable(starts[i] as Vec2, starts[j] as Vec2)) add('error', 'route-narrow', `no corridor ${BARS.routeWidthHard} cells wide or more joins start ${i + 1} and start ${j + 1}`, [(starts[i] as Vec2).x, (starts[i] as Vec2).y]);
      } else {
        widthsFirst.push((routes[0] as { narrowest: number }).narrowest);
        if (routes.length < 2 && Math.min(extent[0], extent[1]) >= 2800) add('warning', 'routes-few', `only ${routes.length} route joins start ${i + 1} and start ${j + 1}`, [(starts[i] as Vec2).x, (starts[i] as Vec2).y]);
      }
    });
    for (let rk = 0; rk < n; rk++) {
      const i = ring[rk] as number;
      for (const j of new Set([ring[(rk + 1) % n] as number, ring[(rk + n - 1) % n] as number])) {
        if (j === i) continue;
        const routes = pairs.get(`${Math.min(i, j)}-${Math.max(i, j)}`) ?? [];
        (perStart[i] as { routes: unknown[] }).routes.push({ to: j + 1, count: routes.length, narrowest: routes.map((r) => r.narrowest), lengths: routes.map((r) => Math.round(r.length)) });
      }
    }
    if (widthsFirst.length >= 2) {
      const sp = (Math.max(...widthsFirst) - Math.min(...widthsFirst) - 1) / Math.min(...widthsFirst);
      if (sp > BARS.chokeSoft) add('warning', 'choke-spread', `the narrowest point of the main route differs by ${(sp * 100).toFixed(0)}% between neighbouring pairs of starts`);
    }
  }
  timings.routes = now() - t2b;

  if (objectives !== null && objectives.counts.cannon + objectives.counts.droneTower > 0) {
    const tCoverage = now();
    const routes = clear === undefined ? [] : objectiveKeyRoutes(probe, map.startPositions, extent, clear);
    for (const inst of objectives.instances) {
      if (inst.role !== 'cannon' && inst.role !== 'droneTower') continue;
      const band = OBJECTIVE_COVERAGE_BANDS[inst.role];
      inst.routeCoverage = routes.map((route) => measureRouteCoverage(route, inst.pos, band));
      inst.roadCoverage = measureRoadCoverage(map.roads, inst.pos, band);
    }
    timings.objectiveCoverage = now() - tCoverage;
    // 1.12.0 and later: an armed structure on every neighbouring route is the generator's aim; a route with none is reported, never an error (a structure never makes a map fail)
    const made = (map.meta?.lineage as { generator?: { version?: string } } | undefined)?.generator?.version;
    if (made !== undefined && versionAtLeast(made, V_ROUTES)) {
      const bare = uncoveredRoutes(objectives);
      if (bare.length > 0) warnings.push({ code: 'objective-route-uncovered', severity: 'warning', message: `no armed structure covers the route between ${bare.map((k) => `starts ${k.replace('-', ' and ')}`).join(', ')}`, pos: null });
    }
  }

  // ── walled-off land (OpenRA DenyWalledAreas): clear regions outside the start's zone
  const walledCells: PtV0[] = [];
  if (n > 0) {
    const g = probe.grid;
    const main = probe.zones.effectiveZone(1, probe.cellOf((starts[0] as Vec2).x, (starts[0] as Vec2).y));
    const counts = new Map<number, number[]>();
    for (let c = 0; c < g.groundCount; c++) {
      if (g.type[c] !== 0 || !g.inLogical(g.cxOf(c), g.cyOf(c))) continue;
      const z = probe.zones.effectiveZone(1, c);
      if (z !== main) { const l = counts.get(z); if (l === undefined) counts.set(z, [c]); else l.push(c); }
    }
    for (const [z, cells] of counts) {
      if (cells.length <= BARS.walledRegion) continue;
      add('warning', 'walled-off', `a region of ${cells.length} clear cells is not connected to the starts (zone ${z})`);
      for (const c of cells) { const p = probe.centerOf(c); walledCells.push([p.x, p.y]); }
    }
  }

  // ── symmetry residual: how many cells are not like their image under the group the map was made with
  let symmetryResidual: number | null = null;
  const sym = opts.symmetry ?? null;
  const t2c = now();
  if (sym !== null && sym.symmetry !== 'none' && sym.group !== 'none') {
    const g = sym.group !== undefined ? makeGroup(sym.group, extent[0], extent[1]) : groupOf(sym.symmetry, sym.players, extent[0], extent[1]);
    const grid = probe.grid;
    let total = 0;
    let diff = 0;
    for (let c = 0; c < grid.groundCount; c++) {
      const cx = grid.cxOf(c);
      const cy = grid.cyOf(c);
      if (!grid.inLogical(cx, cy)) continue;
      const p = probe.centerOf(c);
      const here = walkable(probe, c);
      for (let e = 1; e < g.order; e++) {
        const q = g.apply(e, [p.x, p.y]);
        const qx = grid.cellX(q[0]);
        const qy = grid.cellY(q[1]);
        if (!grid.contains(qx, qy) || !grid.inLogical(qx, qy)) continue;
        total++;
        if (walkable(probe, grid.index(qx, qy)) !== here) diff++;
      }
    }
    symmetryResidual = total === 0 ? 0 : diff / total;
    if (symmetryResidual > BARS.symmetrySoft) add('warning', 'symmetry-residual', `${(symmetryResidual * 100).toFixed(2)}% of the cells differ from their image under the ${sym.symmetry} symmetry of ${sym.players} players (limit ${BARS.symmetrySoft * 100}%)`);
  } else if (sym === null) skipped.push('symmetry');
  timings.symmetry = now() - t2c;

  // ── budget
  if (map.objects.length > BARS.objectsHard) add('error', 'budget-objects', `${map.objects.length} objects (limit ${BARS.objectsHard})`);
  else if (map.objects.length > BARS.objectsSoft) add('warning', 'budget-objects', `${map.objects.length} objects (soft limit ${BARS.objectsSoft})`);
  if (input.textureCount !== undefined) {
    if (input.textureCount > BARS.slotsHard) add('error', 'budget-textures', `${input.textureCount} texture slots (limit ${BARS.slotsHard})`);
    else if (input.textureCount > BARS.slotsSoft) add('warning', 'budget-textures', `${input.textureCount} texture slots (soft limit ${BARS.slotsSoft})`);
  }

  // ── the pockets: the terrain pass (cliffs, water, force-block; the sim's classification, no objects)
  const pocketOpts: PocketOptions | null = opts.pocket === undefined ? null : { padRadius: opts.pocket.padRadius ?? padRadius, farRadius: opts.pocket.farRadius };
  const pockets: StartPocket[] = [];
  const pads: Uint8Array[] = [];
  if (pocketOpts !== null) {
    const ground = pocketGridOf(probe, (c) => walkable(probe, c));
    starts.forEach((s) => {
      const pad = padCells(ground, s, pocketOpts.padRadius);
      pads.push(pad);
      pockets.push({ terrain: pocketOfGrid(ground, pad, s, pocketOpts) });
    });
  }

  // ── the ruleset's side: content roles and the AI's build-list fit
  if (opts.host === undefined) skipped.push('content', 'base-area');
  else {
    const t3 = now();
    const world = opts.host.world(source);
    const content = world.content;
    // the capturable structures are named by the palette and the ruleset defines them (slice O4 of docs/plans/2050-objectives-build.md): each must exist and be capturable (an object of one that does not exist is reported once, here)
    const objectiveIds = new Set<string>(Object.values(palette.objectives ?? {}));
    map.objects.forEach((o, i) => {
      if (content.template(o.object) === undefined && !objectiveIds.has(o.object) && opts.definedElsewhere?.(o.object) !== true) add('error', 'content-unknown', `objects[${i}] names "${o.object}", which is not in the ruleset`, [o.position[0], o.position[1]]);
    });
    for (const id of objectiveIds) {
      const t = content.template(id);
      if (t === undefined) add('error', 'objective-content', `the palette's objective template "${id}" is not in the ruleset`);
      else if (!t.kinds.includes('capturable')) add('error', 'content-role', `the palette's objective template "${id}" is not capturable (kinds: ${t.kinds.join(', ')})`);
    }
    for (const id of supplyIds) {
      const t = content.template(id);
      if (t === undefined) add('error', 'content-unknown', `the palette's supply template "${id}" is not in the ruleset`);
      else if (!t.kinds.includes('supplySource')) add('error', 'content-role', `the palette's supply template "${id}" is not a supply source (kinds: ${t.kinds.join(', ')})`);
    }
    for (const id of techIds) {
      const t = content.template(id);
      if (t === undefined) add('error', 'content-unknown', `the palette's tech template "${id}" is not in the ruleset`);
      else if (!t.kinds.includes('techBuilding')) add('error', 'content-role', `the palette's tech template "${id}" is not a tech building (kinds: ${t.kinds.join(', ')})`);
    }
    spawnMapObjects(world, source);
    // the objects the map places close the cells the world's grid shows beyond the probe's (the probe is terrain only)
    let worldBlock: Uint8Array | null = null;
    if (pocketOpts !== null) {
      const dbg = world.services.pathfinder.debugGrid();
      if (dbg.cols === probe.grid.cols && dbg.rows === probe.grid.rows) {
        worldBlock = new Uint8Array(dbg.cells.length);
        for (let c = 0; c < worldBlock.length; c++) if (((dbg.cells[c] as number) & 7) !== (probe.grid.type[c] as number)) worldBlock[c] = 1;
      } else skipped.push('pocket-objects');
    }
    const plans: SkirmishAiDef[] = [...content.skirmishAi.values()].filter((p) => p.general === undefined); // a general's plan has the faction's build list
    if (plans.length === 0) skipped.push('base-area');
    const rotate = world.gameData.ai.rotateBases;
    starts.forEach((s, i) => {
      for (const plan of plans) {
        const anchor = plan.buildList.find((b) => content.template(b.template)?.kinds.includes('commandCenter'));
        if (anchor === undefined) continue;
        const angle = buildListAngle(s, source.fullExtent, rotate);
        const placed = placeBuildList(plan.buildList.map((b) => b.pos), anchor.pos, s, angle);
        let ok = 0;
        plan.buildList.forEach((b, k) => {
          const pos = placed[k] as Vec2;
          // the command centre is the start building the game places itself; the AI checks the rest with these flags (aiplayer/base/index.ts)
          const code = isLegalToBuild(world, null, b.template, pos, (b.angleDeg * Math.PI) / 180 + angle, ['terrain', 'noOverlap']);
          if (code === 'ok' || b === anchor) ok++;
          else add('error', 'base-fit', `${plan.faction}: the build list's ${b.template} cannot be placed at start ${i + 1} (${pos.x.toFixed(0)}, ${pos.y.toFixed(0)}): ${code}`, [pos.x, pos.y]);
        });
        const ps = perStart[i];
        if (ps !== undefined) ps.baseArea = Math.max(ps.baseArea, ok);
        // the pass with objects: the map's own objects and this plan's build list placed; the worst plan (the smallest front) is the one reported
        const sp = pockets[i];
        if (pocketOpts !== null && worldBlock !== null && sp !== undefined) {
          const block = worldBlock.slice();
          plan.buildList.forEach((b, k) => {
            const t = content.template(b.template);
            const pos = placed[k] as Vec2;
            if (t === undefined) return;
            for (const cell of footprintCells(probe.grid, t.geometry, { x: pos.x, y: pos.y, z: 0 }, (b.angleDeg * Math.PI) / 180 + angle)) block[cell] = 1;
          });
          const r = pocketOfGrid(pocketGridOf(probe, (cc) => walkable(probe, cc), block), pads[i] as Uint8Array, s, pocketOpts);
          if (sp.objects === undefined || sp.objects === null || (r !== null && r.front < sp.objects.front)) sp.objects = r;
        }
      }
    });
    timings.ruleset = now() - t3;
  }
  timings.total = now() - t0;
  return { schema: 'gen.map-report/0', logicHash: input.logicHash, errors, warnings, perStart: perStart.map((p, i) => (pockets[i] === undefined ? p : { ...p, pocket: pockets[i] as StartPocket })), symmetryResidual, timings, generator: null, skipped, startDistances, walledCells, laneGrade, ...(objectives === null ? {} : { objectives }) };
}

export { laneGradeBarOf, steepestGrade, GRADE_STEP, GRADE_WINDOW } from './laneGrade';
export * from './objectives';
export * from './objectiveRoutes';
export type { PathProbe };
export * from './pocket';
