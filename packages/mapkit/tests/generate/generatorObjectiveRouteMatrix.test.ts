/// <reference types="vite/client" />
// Acceptance for generator 1.10.0. These are the 41 Step 0 recipes and seeds 1–8, not the old placement probe.
// Run alone: npx vitest run <this file> (about an hour; it is in tests/slow-tests.txt).
// TC_OBJECTIVE_ROUTE_REPORT=<path> also writes the per-seed evidence, including every firing zone, as JSONL.
import { writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { MapGenSettingsV0, MapObjectiveRoleV0, PtV0 } from '@threat-command/packs';
import { createPathProbe, fromMapPack, PATH_CELL_OBSTACLE, PATH_CELL_TYPE_MASK, spawnMapObjects } from '@threat-command/sim';
import { u2050Host } from '../../cli/u2050Host';
import {
  analyze, cannonReaches, compile, compileCore, footprintGap, freeGroundRoute, generateChecked, laneGradeBarOf,
  measureRoadCoverage, measureRouteCoverage, objectiveKeyRoutes, routeClearance, symmetryOf,
} from '../../src';
import type { MapSrcFolder, ObjectiveKeyRoute } from '../../src';
import { markDecks, walkable } from '../../src/analyze/fields';
import { makeGroup, orbitOf } from '../../src/generate/symmetry';
import type { GroupName } from '../../src/generate/symmetry';
import { biome2050, palette2050, settingsOf } from '../helpers';

const VERSION = '1.10.0';
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const SIZES = ['S', 'M', 'L', 'XL'] as const;
const SYMMETRY = {
  c2: 'rotate', c3: 'rotate', c4: 'rotate', c5: 'rotate', c6: 'rotate', c7: 'rotate', d4: 'rotate',
  mx: 'mirror-x', my: 'mirror-y', md: 'mirror-diag', mxy: 'mirror-xy',
} as const satisfies Partial<Record<GroupName, MapGenSettingsV0['symmetry']>>;
type Family = 'far-diagonal' | 'far-axis';
type Recipe = {
  id: string; players: number; size: (typeof SIZES)[number]; group: keyof typeof SYMMETRY;
  mode: 'window' | 'no-window' | 'legacy-cannon'; family?: Family;
};
const recipe = (players: number, size: Recipe['size'], group: Recipe['group'], mode: Recipe['mode'] = 'window', family?: Family): Recipe => ({
  id: `${players}${size}-${group}${family === undefined ? '' : `-${family}`}`, players, size, group, mode, ...(family === undefined ? {} : { family }),
});
const MATRIX: readonly Recipe[] = [
  ...SIZES.flatMap((size) => (['c2', 'mx', 'my', 'md', 'mxy'] as const).map((group) =>
    recipe(2, size, group, size === 'S' && group !== 'c2' && group !== 'md' ? 'no-window' : 'window'))),
  ...SIZES.map((size) => recipe(3, size, 'c3', size === 'S' ? 'no-window' : 'window')),
  ...SIZES.flatMap((size) => (['mxy', 'c4'] as const).map((group) => recipe(4, size, group, size === 'S' ? 'no-window' : 'window'))),
  recipe(5, 'L', 'c5', 'legacy-cannon'), recipe(5, 'XL', 'c5', 'legacy-cannon'),
  recipe(6, 'L', 'c6', 'no-window'), recipe(6, 'XL', 'c6'), recipe(7, 'XL', 'c7', 'legacy-cannon'),
  recipe(8, 'XL', 'd4', 'window', 'far-diagonal'), recipe(8, 'XL', 'd4', 'window', 'far-axis'),
  recipe(5, 'M', 'c5', 'legacy-cannon'), recipe(7, 'L', 'c7', 'legacy-cannon'),
];
const PUBLIC_D4: Recipe = { ...recipe(8, 'XL', 'd4'), id: '8XL-d4-public' };
// Archived target.base values from Step 0, in seed order. The public inputs cannot distinguish these two D4 orbits.
const D4_ANCHORS: Record<Family, readonly PtV0[]> = {
  'far-diagonal': [[4270, 2990], [4280, 3000], [4290, 3000], [4300, 2990], [4300, 3010], [4310, 2990], [4310, 3010], [4310, 3030]],
  'far-axis': [[4170, 3310], [4200, 3370], [4230, 3340], [4250, 3350], [4270, 3310], [4280, 3400], [4300, 3310], [4310, 3370]],
};
const settings = (r: Recipe, seed: number): MapGenSettingsV0 => settingsOf(seed, {
  players: r.players, size: r.size, symmetry: SYMMETRY[r.group], layout: seed % 2 === 1 ? 'star' : 'ring',
  biome: biome2050.id, objectives: 'standard',
});

async function generate(r: Recipe, seed: number): Promise<ReturnType<typeof generateChecked>> {
  const run = (): ReturnType<typeof generateChecked> => generateChecked({ settings: settings(r, seed), palette: palette2050, biome: biome2050, version: VERSION });
  if (r.family === undefined) return run();
  // Test-only input seam: replace only the D4 representative, not snapping, terrain, placement, retries, or diagnostics.
  // Lazy lookup also lets the independent controls run against the pre-1.10.0 baseline.
  const load = import.meta.glob<{ chooseSpreadStart: (...args: never[]) => PtV0 | null }>('../../src/generate/startSpread.ts')['../../src/generate/startSpread.ts'];
  if (load === undefined) throw new Error('1.10.0 startSpread replay seam is not available');
  const module = await load();
  const anchor = D4_ANCHORS[r.family][seed - 1]!;
  const spy = vi.spyOn(module, 'chooseSpreadStart').mockImplementation(() => [...anchor]);
  try {
    const result = run();
    expect(spy, 'the real start builder calls the D4 replay seam').toHaveBeenCalled();
    return result;
  } finally {
    spy.mockRestore();
  }
}

const ROLES = ['cannon', 'droneTower', 'factory', 'solar'] as const;
type ArmedRole = 'cannon' | 'droneTower';
type Counts = Record<MapObjectiveRoleV0, number>;
const ARMED = {
  cannon: { band: { inner: 120, outer: 480 }, floors: [600, 450], spacing: 1800, padGap: 530 },
  droneTower: { band: { inner: 0, outer: 180 }, floors: [240, 200], spacing: 1300, padGap: 250 },
};
const DIST_EPS = 1e-6;
const dist = (a: PtV0, b: PtV0): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const armedRole = (r: MapObjectiveRoleV0): r is ArmedRole => r === 'cannon' || r === 'droneTower';
const roleOf = new Map(ROLES.map((role) => [palette2050.objectives![role], role]));
const rules = palette2050.objectiveRules!;

/** The 1.9.0 count table, independent of the placer. Factory and solar may use smaller fair sets, or one per start. */
function due(r: Recipe): Counts {
  if (r.players === 2) {
    const paired = r.group === 'c2' ? 2 : 1;
    return { cannon: 1, droneTower: paired, factory: paired, solar: 2 };
  }
  const odd = r.players % 2 === 1;
  const n = odd ? r.players : r.players / 2;
  return { cannon: r.mode === 'legacy-cannon' ? 1 : n, droneTower: n, factory: n, solar: n };
}

type RouteSite = { uid: string; role: ArmedRole; status: 'routeSite'; from: number; to: number; floor: number; coverage: number; roadCoverage: number };
type BandSite = { uid: string; role: ArmedRole; status: 'noRouteSite'; reason: string };
type Diagnostic = RouteSite | BandSite;

/** The only adapter to the 1.10.0 lineage protocol. Numbers are claims, never the source of the replay measurement. */
function diagnosticsOf(folder: MapSrcFolder): Diagnostic[] {
  const lineage: { objectiveRoutes?: unknown } | null = folder.doc.meta.lineage.generator as { objectiveRoutes?: unknown } | null;
  if (!Array.isArray(lineage?.objectiveRoutes)) throw new Error('missing generator.objectiveRoutes array');
  const rows = lineage.objectiveRoutes as unknown[];
  return rows.map((raw, i) => {
    if (typeof raw !== 'object' || raw === null) throw new Error(`objectiveRoutes[${i}] is not an object`);
    const row = raw as Record<string, unknown>;
    const { uid, role, status } = row;
    if (typeof uid !== 'string' || uid.length === 0 || (role !== 'cannon' && role !== 'droneTower')) throw new Error(`objectiveRoutes[${i}] missing uid or armed role`);
    if (status === 'noRouteSite') {
      const { reason } = row;
      if (typeof reason !== 'string' || reason.trim().length === 0) throw new Error(`${role} ${uid} has no fallback rule`);
      return { uid, role, status, reason };
    }
    const { from, to, floor, coverage, roadCoverage } = row;
    if (status !== 'routeSite' || typeof from !== 'number' || typeof to !== 'number' || !Number.isInteger(from) || !Number.isInteger(to)
        || from < 1 || to <= from || typeof floor !== 'number' || typeof coverage !== 'number' || !Number.isFinite(coverage)
        || typeof roadCoverage !== 'number' || !Number.isFinite(roadCoverage)) throw new Error(`${role} ${uid} has an invalid routeSite row`);
    return { uid, role, status, from, to, floor, coverage, roadCoverage };
  });
}

/** The same assertion logic serves the matrix and the negative control. No placer call and no best-pair substitution. */
function coverageFaults(site: RouteSite, actual: number | null): string[] {
  const faults: string[] = [];
  const tag = `${site.role} ${site.uid} route ${site.from}-${site.to}`;
  if (!ARMED[site.role].floors.includes(site.floor)) faults.push(`${tag}: unapproved coverage floor ${site.floor}`);
  if (actual === null || !Number.isFinite(actual) || actual + DIST_EPS < site.floor) faults.push(`${tag}: coverage floor ${site.floor}, replay measured ${actual}`);
  if (actual !== null && Math.abs(actual - site.coverage) > DIST_EPS) faults.push(`${tag}: diagnostic coverage ${site.coverage}, replay measured ${actual}`);
  return faults;
}

const pairKey = ({ from, to }: Pick<ObjectiveKeyRoute, 'from' | 'to'>): string => `${from}-${to}`;
const setKey = (points: readonly PtV0[]): string => points.map((p) => p.join(',')).sort().join('|');
const countSpread = (xs: number[]): number => {
  const max = Math.max(...xs);
  return max > 0 ? (max - Math.min(...xs)) / max : 0;
};
const within = (points: readonly PtV0[], p: PtV0): boolean => points.some((q) => dist(p, q) <= 1.5);

type SiteEvidence = { uid: string; role: ArmedRole; roadCoverage: number; pos: PtV0 } & (
  { status: 'noRouteSite'; reason: string; rejectionCodes?: string[] } | { status: 'routeSite'; pair: string; floor: number; coverage: number | null } | { status: 'unreported' }
);
type Run = {
  id: string; seed: number; input: 'public' | 'forced-d4'; mode: Recipe['mode']; starts?: PtV0[]; attempt?: number;
  counts?: Counts; due?: Counts; sites: SiteEvidence[]; complete: boolean; faults: string[];
};

async function replay(r: Recipe, seed: number, generated?: ReturnType<typeof generateChecked>): Promise<Run> {
  const out: Run = { id: r.id, seed, input: r.family === undefined ? 'public' : 'forced-d4', mode: r.mode, sites: [], complete: false, faults: [] };
  const check = (ok: boolean, fault: string): void => { if (!ok) out.faults.push(fault); };
  try {
    const result = generated ?? await generate(r, seed);
    const { folder } = result;
    out.attempt = result.attempt;
    check(folder.doc.meta.lineage.generator?.version === VERSION, `expected generator ${VERSION}`);
    check(result.passed && result.report !== null, `generation failed: ${result.report?.errors.map((f) => f.code).join(', ')}`);
    for (const warning of result.report?.warnings ?? []) {
      if (warning.code === 'objective-left-out') out.faults.push(`${warning.code}: ${warning.message}`);
    }
    const compiled = compileCore(folder, { palette: palette2050 });
    const source = fromMapPack(compiled.mapInput());
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const [w, h] = compiled.map.boundaries[0]!.map((x) => x * 10) as PtV0;
    const starts: PtV0[] = compiled.map.startPositions.map(([x, y]) => [x, y]);
    out.starts = starts;
    const sym = symmetryOf(folder.doc);
    const group = makeGroup(r.group, w, h);
    check(sym?.group === r.group && starts.length === r.players, `expected ${r.players} starts in ${r.group}`);
    const startOrbit = orbitOf(group, starts[0]!, (p) => [Math.round(p[0]), Math.round(p[1])]);
    check(startOrbit.length === starts.length && startOrbit.every(({ p }) => within(starts, p)), 'starts no longer form one symmetry orbit');
    if (r.family !== undefined) {
      const anchor = D4_ANCHORS[r.family][seed - 1]!;
      const expectedStarts = orbitOf(group, anchor).map(({ p }) => p);
      check(setKey(starts) === setKey(expectedStarts), `${r.family}: realized starts differ from the archived D4 orbit`);
    }

    const routes = objectiveKeyRoutes(probe, starts, [w, h]);
    check(routes.length === (r.players === 2 ? 1 : r.players) && routes.every((q) => q.points !== null), 'missing or disconnected finished key routes');
    const routesByPair = new Map(routes.map((q) => [pairKey(q), q]));
    const separation = (q: ObjectiveKeyRoute): number => dist(starts[q.from - 1]!, starts[q.to - 1]!);
    const table = out.due = due(r);
    if (r.mode === 'window') check(routes.filter((q) => separation(q) >= 1800).length >= table.cannon, 'cannon start window has too few qualifying neighbour pairs');

    const objectives = folder.doc.objects.flatMap((o) => {
      const role = roleOf.get(o.template);
      return role === undefined ? [] : [{ ...o, role }];
    });
    const supply = folder.doc.objects.filter((o) => o.template === palette2050.supply.main || o.template === palette2050.supply.expansion);
    const counts = out.counts = { cannon: 0, droneTower: 0, factory: 0, solar: 0 };
    for (const role of ROLES) {
      const placed = objectives.filter((o) => o.role === role);
      const count = counts[role] = placed.length;
      const tag = `${role} count ${count}, due ${table[role]}`;
      check(armedRole(role) ? count === table[role] || (role === 'cannon' && r.players === 2 && count === 2)
        : (count >= 1 && count <= table[role]) || count === r.players, tag);
      if (count === 0) continue; // already a failure above; no empty distance spread
      check(placed.every((o) => o.owner === 'civilian'), `${role} not civilian`);
      const nearest = starts.map((s) => Math.min(...placed.map((o) => dist(s, o.pos))));
      const spread = (Math.max(...nearest) - Math.min(...nearest)) / Math.min(...nearest);
      check(spread <= 0.05 + 1e-9, `${role} straight distance spread ${spread}, bar 0.05`);
    }

    const bar = laneGradeBarOf(folder.doc, biome2050);
    const analysis = analyze({ ...compiled, textureCount: compiled.look.textures.length }, {
      palette: palette2050, symmetry: sym, ...(bar === undefined ? {} : { laneGradeMax: bar }),
    });
    // Includes the existing ground-distance check for a lone 2p cannon, the cannon-free route check and the supply fairness checks.
    for (const { code, message } of analysis.errors) out.faults.push(`${code}: ${message}`);
    const world = u2050Host().world(source);
    spawnMapObjects(world, source);
    const grid = world.services.pathfinder.debugGrid();
    const reaches = analysis.objectives === undefined ? [] : cannonReaches(analysis.objectives, rules);
    check(!analysis.skipped.includes('objective-route') && rules.range.cannon === 480 && reaches.length === counts.cannon, 'cannon-free route rules not active for every cannon');
    if (grid.cols !== probe.grid.cols || grid.rows !== probe.grid.rows) out.faults.push('live and terrain grids do not align');
    else if (reaches.length > 0) {
      const field = routeClearance(grid.cols, grid.rows, (c) => walkable(probe, c) && (grid.cells[c]! & PATH_CELL_TYPE_MASK) !== PATH_CELL_OBSTACLE);
      for (const route of routes) {
        check(freeGroundRoute(probe, starts[route.from - 1]!, starts[route.to - 1]!, reaches, field), `route ${pairKey(route)} has no cannon-free detour with live footprints`);
      }
    }
    check(analysis.perStart.length === r.players && supply.length >= 2 * r.players, 'supply analysis has incomplete inputs');
    for (const p of analysis.perStart) {
      check(p.supplyDistances.length === supply.length && p.supplyDistances.every((d) => Number.isFinite(d) && d > 0), `start ${p.start}: not every supply reachable`);
      const mains = supply.filter((o) => o.template === palette2050.supply.main && dist(o.pos, starts[p.start - 1]!) < 390);
      check(mains.length === 2, `start ${p.start} has ${mains.length} main supplies, standard requires 2`);
    }
    // All 41 cases have equivalent bases. Pin the existing 15% supply bar (and its 30-unit distance discretization allowance).
    for (let i = 0; i < supply.length; i++) {
      const ds = analysis.perStart.map((p) => p.supplyDistances[i] ?? NaN);
      const spread = Math.max(0, Math.max(...ds) - Math.min(...ds) - 30) / Math.min(...ds);
      check(spread <= 0.15, `supply rank ${i + 1}: distance spread ${spread}, bar 0.15`);
    }
    for (const key of ['supplyNear', 'contested'] as const) {
      const spread = countSpread(analysis.perStart.map((p) => p[key]));
      check(spread <= 0.15, `${key}: supply count spread ${spread}, bar 0.15`);
    }
    for (const template of [palette2050.supply.main, palette2050.supply.expansion]) {
      const positions = supply.filter((o) => o.template === template).map((o) => o.pos);
      check(positions.length > 0 && positions.every((p) => orbitOf(group, p).every((q) => within(positions, q.p))), `${template}: missing a symmetry image`);
    }

    const byUid = new Map<string, Diagnostic>();
    try {
      for (const site of diagnosticsOf(folder)) {
        check(!byUid.has(site.uid), `${site.uid} has duplicate diagnostics`);
        byUid.set(site.uid, site);
      }
    } catch (error) {
      out.faults.push(String(error));
    }
    const onRoute = { cannon: [] as { pair: string; pos: PtV0 }[], droneTower: [] as { pair: string; pos: PtV0 }[] };
    for (const placed of objectives) {
      const { uid, role, pos } = placed;
      if (!armedRole(role)) continue;
      const limits = ARMED[role];
      const roadCoverage = measureRoadCoverage(compiled.map.roads, pos, limits.band);
      const site = byUid.get(uid);
      byUid.delete(uid);
      const tag = `${role} ${uid}`;
      const physical = { uid, role, pos, roadCoverage };
      if (site?.role !== role) {
        out.faults.push(`${tag}: missing or mismatched diagnostic`);
        out.sites.push({ ...physical, status: 'unreported' });
        continue;
      }
      if (site.status === 'noRouteSite') {
        if (role === 'cannon' && r.mode === 'legacy-cannon') check(site.reason === 'band-only-player-count', `${tag}: odd-player legacy cannon reason ${site.reason}`);
        if (role === 'cannon' && r.mode === 'no-window') check(site.reason === 'no-qualifying-pair', `${tag}: no-window cannon reason ${site.reason}`);
        const rejectionCodes = site.reason === 'reservation-check' ? result.reservationRejectionCodes : undefined;
        out.sites.push({ ...physical, status: site.status, reason: site.reason, ...(rejectionCodes === undefined ? {} : { rejectionCodes }) });
        continue;
      }
      const pair = pairKey(site);
      const route = routesByPair.get(pair);
      const coverage = route === undefined ? null : measureRouteCoverage(route, pos, limits.band).coverage;
      out.sites.push({ ...physical, status: site.status, pair, floor: site.floor, coverage });
      out.faults.push(...coverageFaults(site, coverage));
      check(route !== undefined && separation(route) >= limits.spacing, `${tag}: nonqualifying pair ${pair}`);
      check(Math.abs(roadCoverage - site.roadCoverage) <= DIST_EPS, `${tag}: diagnostic drawn road ${site.roadCoverage}, replay measured ${roadCoverage}`);
      check(role !== 'cannon' || r.mode === 'window', `${tag}: cannon should use the legacy band`);
      if (role === 'cannon' && r.players === 2) check(counts.cannon === 1, `${tag}: 2p cannon pair is allowed only in legacy fallback`);
      const gapTo = (p: PtV0): number => footprintGap(rules.geometry[role], pos, placed.angle, p);
      check(starts.every((s) => gapTo(s) >= 390 + limits.padGap - DIST_EPS), `${tag}: pad clearance or cannon reach`);
      check(supply.every((s) => gapTo(s.pos) >= 150 - DIST_EPS), `${tag}: within 150 of a supply site`);
      check(objectives.every((o) => o.uid === uid || dist(o.pos, pos) >= 200 - DIST_EPS), `${tag}: within 200 of another objective`);
      onRoute[role].push({ pair, pos });
    }
    check(byUid.size === 0, `diagnostics for unshipped armed objects: ${[...byUid.keys()].join(', ')}`);
    for (const role of ['cannon', 'droneTower'] as const) {
      const sites = onRoute[role];
      const first = sites[0];
      if (first === undefined) continue;
      // Only the two towers sharing the sole rotating 2p route use the spread check instead of map images.
      const sameRotatingRoute = role === 'droneTower' && r.players === 2 && sym?.group === 'c2'
        && routes.length === 1 && sites.length === 2 && sites.every((s) => s.pair === pairKey(routes[0]!));
      if (!sameRotatingRoute) {
        const orbit = orbitOf(group, first.pos).map((q) => q.p);
        check(sites.every((s) => within(orbit, s.pos)), `${role}: route placements are not images of the same site`);
      }
      if (r.players > 2) check(new Set(sites.map((s) => s.pair)).size === sites.length, `${role}: multiple sites assigned to one pair`);
    }
    const everyDueSiteOnRoute = onRoute.cannon.length === table.cannon && onRoute.droneTower.length === table.droneTower;
    if (r.mode === 'window' && everyDueSiteOnRoute && r.players >= 4) {
      const parity = [routes.filter((_, i) => i % 2 === 0), routes.filter((_, i) => i % 2 === 1)];
      const canAlternate = parity.some((c, i) => c.every((q) => separation(q) >= 1800) && parity[1 - i]!.every((q) => separation(q) >= 1300));
      const expectedCannonPairs = onRoute.cannon.map((s) => s.pair).sort().join(',');
      const expectedTowerPairs = onRoute.droneTower.map((s) => s.pair).sort().join(',');
      const key = (qs: ObjectiveKeyRoute[]): string => qs.map(pairKey).sort().join(',');
      check(parity.some((c, i) => key(c) === expectedCannonPairs && key(parity[canAlternate ? 1 - i : i]!) === expectedTowerPairs),
        canAlternate ? 'tower and cannon pairs must alternate where both roles qualify' : 'tower and cannon must share the qualifying pairs');
    }
    out.complete = r.mode === 'window' && out.faults.length === 0 && everyDueSiteOnRoute;
  } catch (error) {
    out.faults.push(error instanceof Error ? error.message : String(error));
  }
  return out;
}

/**
 * Faults the shipped 1.10.0 bar accepts (solar.io, 2026-12-17): the measured result of the maps counted incomplete above, pinned per row and seed.
 * A row passes only on exactly these faults, in order; a new or changed fault, or a pinned one that goes away, fails it. Coverage-floor and
 * analysis faults are never listed here. Remove an entry when the generator stops producing it.
 */
const CANNON_LEFT_OUT = [
  "objective-left-out: the map has no cannon structures: no fair count of 1 or fewer stands on this ground, and the cannon may not go above the table's 1",
  'cannon count 0, due 1',
];
const KNOWN_FAULTS: Readonly<Record<string, Readonly<Record<number, readonly string[]>>>> = {
  '4S-c4': {
    3: ["objective-left-out: the map has no cannon structures: no fair count of 2 or fewer stands on this ground, and the cannon may not go above the table's 2", "objective-left-out: the map has no drone tower structures: no fair count of 2 or fewer stands on this ground, and the drone tower may not go above the table's 2", "objective-left-out: the map has no war factory structures: no fair set stands on this ground", "cannon count 0, due 2", "droneTower count 0, due 2", "factory count 0, due 2"],
    4: ["cannon count 1, due 2"],
    8: ["cannon count 1, due 2"],
  },
  '4S-mxy': {
    6: ["objective-left-out: the map has no cannon structures: no fair count of 2 or fewer stands on this ground, and the cannon may not go above the table's 2", "cannon count 0, due 2"],
  },
  '5L-c5': {
    1: CANNON_LEFT_OUT, 2: CANNON_LEFT_OUT, 3: CANNON_LEFT_OUT, 4: CANNON_LEFT_OUT, 5: CANNON_LEFT_OUT, 6: CANNON_LEFT_OUT, 7: CANNON_LEFT_OUT, 8: CANNON_LEFT_OUT,
  },
  '5M-c5': {
    1: CANNON_LEFT_OUT, 2: CANNON_LEFT_OUT, 3: CANNON_LEFT_OUT, 4: CANNON_LEFT_OUT, 5: CANNON_LEFT_OUT, 6: CANNON_LEFT_OUT, 7: CANNON_LEFT_OUT, 8: CANNON_LEFT_OUT,
  },
  '5XL-c5': {
    1: CANNON_LEFT_OUT, 2: CANNON_LEFT_OUT, 3: CANNON_LEFT_OUT, 4: CANNON_LEFT_OUT, 5: CANNON_LEFT_OUT, 6: CANNON_LEFT_OUT, 7: CANNON_LEFT_OUT, 8: CANNON_LEFT_OUT,
  },
  '7L-c7': {
    1: CANNON_LEFT_OUT, 2: CANNON_LEFT_OUT, 3: CANNON_LEFT_OUT, 4: CANNON_LEFT_OUT, 5: CANNON_LEFT_OUT, 6: CANNON_LEFT_OUT, 7: CANNON_LEFT_OUT, 8: CANNON_LEFT_OUT,
  },
  '7XL-c7': {
    1: CANNON_LEFT_OUT, 2: CANNON_LEFT_OUT, 3: CANNON_LEFT_OUT, 4: CANNON_LEFT_OUT, 5: CANNON_LEFT_OUT, 6: CANNON_LEFT_OUT, 7: CANNON_LEFT_OUT, 8: CANNON_LEFT_OUT,
  },
};
type FallbackCounts = { maps: number; cannon: number; droneTower: number };

/** Shipped bar (solar.io, 2026-12-17): generator 1.10.0 ships at its measured result; the 200/232 goal waits for the terrain redesign. */
const MIN_COMPLETE_MAPS = 155;
const MIN_RECIPES_AT_SEVEN = 8;

function summarize(r: Recipe, runs: readonly Run[]) {
  const sites = runs.flatMap((m) => m.sites);
  const fallbacks = sites.filter((s) => s.status === 'noRouteSite');
  const fallbackCounts: FallbackCounts = {
    maps: runs.filter((m) => m.sites.some((s) => s.status === 'noRouteSite')).length,
    cannon: fallbacks.filter((s) => s.role === 'cannon').length,
    droneTower: fallbacks.filter((s) => s.role === 'droneTower').length,
  };
  const reasons: Record<string, number> = {};
  for (const site of fallbacks) {
    const codes = site.rejectionCodes;
    const key = `${site.role}:${site.reason}${codes === undefined ? '' : ` (${codes.join(', ')})`}`;
    reasons[key] = (reasons[key] ?? 0) + 1;
  }
  const countDeviationsFromDue = Object.fromEntries(ROLES.map((role) => [role, runs.flatMap((m) => {
    if (m.counts === undefined || m.due === undefined) return [];
    const delta = m.counts[role] - m.due[role];
    return delta === 0 ? [] : [`${m.seed}:${delta > 0 ? '+' : ''}${delta}`];
  }).join(',') || '-']));
  const drawnRoad = Object.fromEntries((['cannon', 'droneTower'] as const).map((role) => {
    const values = sites.filter((s) => s.role === role).map((s) => s.roadCoverage);
    return [role, values.length === 0 ? null : { min: Math.min(...values), max: Math.max(...values), nonzero: values.filter((v) => v > 0).length, sites: values.length }];
  }));
  return { id: r.id, mode: r.mode, input: r.family === undefined ? 'public' : 'forced-d4', complete: runs.filter((m) => m.complete).length,
    maps: runs.length, faulted: runs.filter((m) => m.faults.length > 0).length, fallbackCounts, reasons, countDeviationsFromDue, drawnRoad };
}

describe('objective route matrix controls', () => {
  it('retains all 41 Step 0 recipes and 29 windows, each once per seed', () => {
    expect(new Set(MATRIX.map((r) => r.id)).size).toBe(41);
    expect(MATRIX.flatMap((r) => SEEDS.map((seed) => `${r.id}/${seed}`))).toHaveLength(328);
    expect(MATRIX.filter((r) => r.mode === 'window').flatMap(() => SEEDS)).toHaveLength(232);
    expect(MATRIX.filter((r) => r.mode === 'no-window')).toHaveLength(7);
    expect(MATRIX.filter((r) => r.mode === 'legacy-cannon')).toHaveLength(5);
  });

  it('rejects a falsely accepted tower or cannon moved away from the measured route', () => {
    const route: ObjectiveKeyRoute = { from: 1, to: 2, points: [[100, 500], [1300, 500]] };
    for (const role of ['droneTower', 'cannon'] as const) {
      const limits = ARMED[role];
      const good = measureRouteCoverage(route, [700, 500], limits.band).coverage;
      const bad = measureRouteCoverage(route, [700, 1000], limits.band).coverage;
      const site: RouteSite = { role, uid: 'control', status: 'routeSite', from: 1, to: 2, floor: limits.floors[0]!, coverage: good!, roadCoverage: 0 };
      expect(good).toBe(role === 'droneTower' ? 360 : 720);
      expect(coverageFaults(site, good)).toEqual([]);
      expect(bad).toBe(0);
      expect(coverageFaults(site, bad)).toContain(`${role} control route 1-2: coverage floor ${site.floor}, replay measured 0`);
      // Even a disabled production check that honestly stamps zero coverage as a success must fail the same floor assertion.
      expect(coverageFaults({ ...site, coverage: 0 }, bad)).toEqual([`${role} control route 1-2: coverage floor ${site.floor}, replay measured 0`]);
    }
  });

  it('reports only the selected reservation retry codes without changing the map', async () => {
    const r = MATRIX.find((row) => row.id === '2XL-mxy')!;
    const result = await generate(r, 7);
    expect(result).toMatchObject({ passed: true, attempt: 1, attempts: 2, history: [11, 0], report: { errors: [] } });
    const { logicHash, lookHash, sourceHash } = await compile(result.folder, { palette: palette2050 });
    expect({ logicHash, lookHash, sourceHash }).toEqual({
      logicHash: 'fd747a208a6f6c81242226b3854b23d8ff83dea11189d5ff0415db9e86a40035',
      lookHash: '8f8e6022ebc98dd692fa98abb02bcf26f7b7693939aaa2d8cbb71b9463323bd0',
      sourceHash: 'e61a36eab96ac707fcf41c3dbf0bcce1524358d09a2e66c17498a031aa706742',
    });
    expect(diagnosticsOf(result.folder)).toEqual([
      { uid: 'o0021', role: 'cannon', status: 'noRouteSite', reason: 'reservation-check' },
      { uid: 'o0022', role: 'droneTower', status: 'noRouteSite', reason: 'reservation-check' },
    ]);
    const run = await replay(r, 7, result);
    expect(run.sites).toEqual([
      expect.objectContaining({ role: 'cannon', reason: 'reservation-check', rejectionCodes: ['prop-on-lane'] }),
      expect.objectContaining({ role: 'droneTower', reason: 'reservation-check', rejectionCodes: ['prop-on-lane'] }),
    ]);
    expect(summarize(r, [run]).reasons).toEqual({
      'cannon:reservation-check (prop-on-lane)': 1, 'droneTower:reservation-check (prop-on-lane)': 1,
    });

    const other = MATRIX.find((row) => row.id === '2M-mxy')!;
    const unrelated = await replay(other, 2);
    expect(unrelated.attempt).toBe(3);
    expect(unrelated.sites.map((site) => site.status === 'noRouteSite' && site.reason)).toEqual(['supply-gap', 'supply-gap', 'supply-gap']);
    expect(unrelated.sites.every((site) => !('rejectionCodes' in site))).toBe(true);
    expect(summarize(other, [unrelated]).reasons).toEqual({ 'cannon:supply-gap': 2, 'droneTower:supply-gap': 1 });
  }, 300_000);

  it('fails the coverage gate when the old coverage-blind placement is claimed as a route site', () => {
    const r = MATRIX.find((row) => row.id === '2S-mx')!;
    const old = generateChecked({ settings: settings(r, 1), palette: palette2050, biome: biome2050, version: '1.9.0' });
    expect(old.passed).toBe(true);
    const compiled = compileCore(old.folder, { palette: palette2050 });
    const source = fromMapPack(compiled.mapInput());
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const routes = objectiveKeyRoutes(probe, compiled.map.startPositions, [2400, 2400]);
    const towers = old.folder.doc.objects.filter((o) => roleOf.get(o.template) === 'droneTower');
    expect(towers).toHaveLength(1);
    expect(routes).toHaveLength(1);
    const tower = towers[0]!;
    const route = routes[0]!;
    const coverage = measureRouteCoverage(route, tower.pos, ARMED.droneTower.band).coverage;
    expect(coverage).toBe(0);
    const site: RouteSite = { uid: tower.uid, role: 'droneTower', status: 'routeSite', from: route.from, to: route.to, floor: 200, coverage: 0, roadCoverage: 0 };
    expect(coverageFaults(site, coverage)).toEqual([`droneTower ${tower.uid} route 1-2: coverage floor 200, replay measured 0`]);
  }, 300_000);
});

describe('generator 1.10.0 objective route acceptance matrix', () => {
  const rows: Run[] = [];
  const recipes = [...MATRIX, PUBLIC_D4];
  const saveReport = (): void => {
    const report = process.env['TC_OBJECTIVE_ROUTE_REPORT'];
    if (report !== undefined) writeFileSync(report, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);
  };
  let reportSaved = false;
  afterAll(() => { if (!reportSaved) saveReport(); }); // also support -t for one recipe

  it.each(recipes)('$id: replays eight finished maps', async (r) => {
    const runs: Run[] = [];
    for (const seed of SEEDS) {
      const run = await replay(r, seed);
      rows.push(run);
      runs.push(run);
    }
    console.log(`objective-route-matrix ${JSON.stringify(summarize(r, runs))}`);
    const faults = runs.flatMap((m) => m.faults.map((f) => `seed ${m.seed}: ${f}`));
    const pinned = Object.entries(KNOWN_FAULTS[r.id] ?? {}).flatMap(([seed, list]) => list.map((f) => `seed ${seed}: ${f}`));
    expect(faults, `${faults.length} ${r.id} faults against ${pinned.length} pinned; full details in TC_OBJECTIVE_ROUTE_REPORT`).toEqual(pinned);
  }, 900_000);

  it('meets the shipped qualifying-map bar', () => {
    const summary = recipes.map((r) => summarize(r, rows.filter((m) => m.id === r.id)));
    const window = summary.filter((r) => r.id !== PUBLIC_D4.id && r.mode === 'window');
    const complete = window.reduce((n, r) => n + r.complete, 0);
    const atSeven = window.filter((r) => r.complete >= 7).length;
    console.log(`objective-route-matrix: ${complete}/232 qualifying; ${atSeven}/29 recipes at 7/8 or better; public D4 separately ${summary.at(-1)!.complete}/8`);
    saveReport();
    reportSaved = true;

    expect(summary.map((r) => r.maps), 'eight seeds for each of 41 recipes plus public D4').toEqual(recipes.map(() => 8));
    for (const seed of SEEDS) {
      const a = rows.find((m) => m.id === '8XL-d4-far-diagonal' && m.seed === seed)?.starts;
      const b = rows.find((m) => m.id === '8XL-d4-far-axis' && m.seed === seed)?.starts;
      if (a !== undefined && b !== undefined) expect(setKey(a), `D4 seed ${seed} must represent two different orbits`).not.toBe(setKey(b));
    }
    expect.soft(complete, 'maps with every due armed site on-route').toBeGreaterThanOrEqual(MIN_COMPLETE_MAPS);
    expect.soft(atSeven, 'qualifying recipes with at least 7 complete seeds').toBeGreaterThanOrEqual(MIN_RECIPES_AT_SEVEN);
  });
});
