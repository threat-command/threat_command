// The generator, `gen.mapgen/1` (docs/plans/maps-2050.md 4): `(settings, palette, biome) -> a map source folder`, a pure function of its inputs. Same version, seed and settings
// give the same `logicHash` in Node and in every browser: only IEEE basic arithmetic, `sqrt`, `dmath`, integer hashing and the engine's own xoshiro streams are used.
//
// The stages (4.3), each with its own stream so that changing one cannot reshuffle another:
//   1 frame (symmetry.ts)  2 starts  3 lane graph  4 heightfield (+ erosion)  5 water  6 passability  7 paint  8 roads  9 resources  10 tech  11 props  12 AI data + retries
// `generateChecked` runs the whole thing under the retry loop (retry.ts): each attempt is compiled and analysed (without the ruleset: the ruleset-dependent checks are the CLI's);
// the first attempt with no hard finding wins, except that a 1.9.0 map whose earliest pass leaves a structure type out tries up to `FURTHER_ATTEMPTS` (3) more and ships the fullest fair
// set (most types, then most structures, then the earliest). `generateMap` is its folder.

import type { MapBiomeV0, MapArmedRoleV0, MapGenSettingsV0, MapObjectiveRoleV0, MapPaletteV0, MapSeasonV0, MapSrcV0, PtV0 } from '@threat-command/packs';
import type { MapSrcFolder } from '../source/folder';
import { HEIGHT_UNIT, PASS_BLOCK, PASS_DERIVE, PASS_OPEN } from '../source/folder';
import { analyze, laneGradeBarOf } from '../analyze';
import type { MapAnalysis } from '../analyze';
import { cliffBits, compileCore } from '../compile';
import { GENERATOR_ID, GENERATOR_VERSION, GENERATOR_VERSIONS, MAX_ATTEMPTS_WILD, START_AREA_SCALE, V_ARMED_SITES, V_ROUTES, attemptsFor, frameOf, resolveSettings, sizeClassOf, versionAtLeast } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import { baseLevelFor, buildTerrain } from './height';
import { buildLanes } from './lanes';
import { generatedMapChecks } from './checks';
import { ObjectSink } from './objects';
import { biomeTextures, paintTerrain } from './paint';
import { placeProps } from './props';
import { placeProps12 } from './props12';
import { placeResources } from './resources';
import { runAttempts } from './retry';
import type { RetryOutcome } from './retry';
import { buildRoads, DEFAULT_ROAD_TYPE } from './roads';
import { planLandUse } from './landuse';
import type { LandUse } from './landuse';
import { buildNetwork, laneRoadLines } from './network';
import type { NetResult } from './network';
import { stageRng } from './rng';
import { padRadiusOf, placeStarts } from './starts';
import type { Starts } from './starts';
import { isDivided, placeStartsDivided, placeStartsScatter, planLayout } from './layouts';
import type { LayoutPlan } from './layouts';
import { groupOf, makeGroup, symmetrizeCells } from './symmetry';
import type { GroupName, SymGroup } from './symmetry';
import { DROP_ORDER, FURTHER_ATTEMPTS, GARRISON_RULES, ROLE_NAME, STRICT_ATTEMPTS, missingObjectives, mostAllowed, placeGarrisons, placeObjectives } from './objectives';
import type { LeftOut } from './objectives';
import { OBJECTIVE_RULES, OBJECTIVE_ROLES, garrisonInstances, measureObjectives, objectiveCounts, objectiveInstances } from '../analyze/objectives';
import { placeTech } from './tech';
import { armedDiagnostics, armedReservations, planArmedSites, settleArmedPads, verifyArmedSites } from './armedSites';
import type { ArmedPlan, VerifiedArmed } from './armedSites';
import { uncoveredRoutes } from '../analyze/objectiveRoutes';
import type { ArmedPadPlan } from './terrainPads';
import { buildWater } from './water';
import { generateV100 } from './v100/generate';

export interface GenerateInputs {
  settings: MapGenSettingsV0;
  palette: MapPaletteV0;
  biome: MapBiomeV0;
  /** `meta.id`, `title`, `author`; defaults are derived from the settings. */
  id?: string;
  title?: string;
  author?: string;
  /** The algorithm version to run (a lineage names it): default the current. */
  version?: string;
  /** Fewer attempts than the setting's (8, or 32 for Wild); 1 builds one attempt and does not check it. */
  maxAttempts?: number;
  /** A measurement and test switch: `'off'` places none of the capturable structures (the recipe's generation without them, to compare attempts with and without). Absent for every normal run. */
  structures?: 'off';
}

export interface GenerateResult {
  folder: MapSrcFolder;
  /** The analysis of the attempt used (without the ruleset), or null when the map was not checked. */
  report: MapAnalysis | null;
  attempt: number;
  attempts: number;
  passed: boolean;
  /** Errors of every attempt, in order. */
  history: number[];
  /** What the water stage made, for the report line. */
  features: string[];
  /** 1.5.0: the land-use plan of the attempt used, and what the road network made of it. */
  landuse?: { plan: LandUse; stats: NetResult['stats']; /** 1.6.0 measurements and tests: the blocks and farmsteads of each place's representative. */ places: NetResult['places'] };
  /** 1.9.0: which attempt shipped and what the further attempts came to, when the earliest passing attempt left a structure type out. Attempt numbers count from 0 (as `attempt` does). */
  structures?: StructuresReport;
  /** Distinct errors from the selected attempt's last reserved build, if it shipped a band fallback without reservations. Not part of the map or its analysis. */
  reservationRejectionCodes?: string[];
}

/** What the fullest-set search found: the earliest attempt that passed, the one shipped, and each attempt tried after the earliest (a type left out made them worth a try). */
export interface StructuresReport {
  earliest: { attempt: number; types: number; total: number };
  shipped: { attempt: number; types: number; total: number };
  tried: { attempt: number; passed: boolean; types: number; total: number }[];
}

/** The season a map is drawn in, as its document and its recorded settings carry it: nothing for summer, so a map without one is byte for byte the map it was before seasons. */
const seasonField = (s: MapGenSettingsV0['season']): { season?: MapSeasonV0 } => (s === undefined || s === 'summer' ? {} : { season: s });

/** The settings a map records: the resolved ones; from 1.3.0 with the layout that was chosen (earlier versions have no `layout`, so their records are as they were). */
function recorded(s: ResolvedSettings, plan: LayoutPlan | undefined, withObjectives: boolean): MapGenSettingsV0 {
  const { layout: _layout, objectives: _objectives, ...rest } = s;
  void _layout;
  void _objectives;
  return { ...rest, size: s.size, teams: s.teams, ...(plan === undefined ? {} : { layout: plan.layout }), ...(withObjectives ? { objectives: s.objectives } : {}) } as MapGenSettingsV0;
}

const clampH = (v: number): number => Math.min(65280, Math.max(0, Math.round(v / HEIGHT_UNIT)));

interface Built {
  folder: MapSrcFolder;
  features: string[];
  landuse?: NonNullable<GenerateResult['landuse']>;
  /** How many structures of each role the attempt placed, and the roles it left out on purpose, with why. */
  placed: Record<MapObjectiveRoleV0, number>;
  left: LeftOut[];
}

/** What an attempt came to once the retry loop was done with it: the build it would ship (the structures in full, with the garrison buildings equalised, a type left out, or none) and its analysis. */
interface Settled {
  used: Built;
  res: { folder: MapSrcFolder; report: MapAnalysis };
  reservationRejectionCodes?: string[];
}

/** The structure types an attempt placed, and how many structures it placed in all. */
const typesOf = (placed: Record<MapObjectiveRoleV0, number>): number => OBJECTIVE_ROLES.filter((r) => placed[r] > 0).length;
const totalOf = (placed: Record<MapObjectiveRoleV0, number>): number => OBJECTIVE_ROLES.reduce((a, r) => a + placed[r], 0);
/**
 * The fullest fair set rule (merge owner, 2026-12-13: "most types present first, then most structures in total, then the earliest attempt"): true when `a` is fuller than `b`. An equal set is
 * not fuller, so the earlier attempt keeps it. Exported for the test that pins the order; the generator is its only caller.
 */
export function fullerFairSet(a: Record<MapObjectiveRoleV0, number>, b: Record<MapObjectiveRoleV0, number>, uncovered?: { a: number; b: number }): boolean {
  // 1.12.0 (docs/plans/gen-routes-1.12.md lever 4c): the fewest routes with no armed structure comes first
  if (uncovered !== undefined && uncovered.a !== uncovered.b) return uncovered.a < uncovered.b;
  return typesOf(a) > typesOf(b) || (typesOf(a) === typesOf(b) && totalOf(a) > totalOf(b));
}

/**
 * The errors the structures can be the cause of: the structure and garrison checks, and the props and the object budget, which are laid out around the structures. Every other error comes from
 * a stage that runs before the structures (terrain, water, lanes, supplies, roads, the AI lanes) and is the same with or without them, so the retry loop does not build the map without the
 * structures to find out.
 */
const STRUCTURE_ERRORS = /^(objective|garrison|prop|budget)-/;

interface GroundPrefix {
  f: Frame;
  st: Starts;
  lg: ReturnType<typeof buildLanes>;
  t: ReturnType<typeof buildTerrain>;
  w: ReturnType<typeof buildWater>;
  height: Uint16Array;
  passability: Uint8Array;
}

/** The stages up to and including the road network. */
interface Prefix extends GroundPrefix {
  /** The first ground pass, reused by the band and structures-off fallbacks. */
  bareGround?: GroundPrefix;
  /** The objects of the stages so far (supplies and tech); a build copies them. */
  sink: ObjectSink;
  supplies: PtV0[];
  tech: PtV0[];
  roads: MapSrcV0['roads'];
  landuse: Built['landuse'];
  netRes: NetResult | undefined;
  usePlan: LandUse | undefined;
  /** The water stage's feature lines and the roads line: a build starts its own list from these. */
  features: string[];
  armed: ArmedPlan | undefined;
}

const ARMED_ROLES = ['cannon', 'droneTower'] as const;
/** The reasons a role's sites were dropped that the finished ground can change: a different station may stand where the first did not (the late route pass, 1.12.0). */
const LATE_REASONS: ReadonlySet<string> = new Set(['standing-room', 'supply-gap', 'finished-route-coverage', 'finished-cannon-free-route', 'finished-walk-spread', 'reservation-check', 'road-clearance', 'terrain', 'water', 'slope', 'route-coverage', 'cannon-free-route', 'walk-spread']);

const routeObjectivesOn = (inp: GenerateInputs, s: ResolvedSettings): boolean =>
  versionAtLeast(inp.version ?? GENERATOR_VERSION, V_ARMED_SITES) && inp.palette.id === 'u2050' && inp.palette.objectives !== undefined && s.objectives === 'standard';

/** 1.12.0: an armed structure on every neighbouring route (`V_ROUTES`). A recipe that asks for a river keeps the cannon-window start spread: the tower window moves Small starts enough to leave the river no room (docs/plans/gen-routes-1.12.md); the only gate of the version's changes besides the analyser's own reading of the lineage. */
const routesOn = (inp: GenerateInputs, s: ResolvedSettings): boolean => routeObjectivesOn(inp, s) && versionAtLeast(inp.version ?? GENERATOR_VERSION, V_ROUTES);

/**
 * One attempt: the stages in order, from attempt-keyed streams. `off` are the structure roles the retry loop leaves out (with the reason the report gives); `none` places no structure at all
 * (the structures-off recipe: the same attempt without them, which the retry loop falls back on and the tests compare against). `equalize` makes the garrison pass ship the same number for
 * every start (the later attempts do; the retry loop asks for it on an earlier one when that lets the structures stand).
 */
function buildAttempt(inp: GenerateInputs, s: ResolvedSettings, g: SymGroup, attempt: number, modern: boolean, plan?: LayoutPlan, off: readonly LeftOut[] = [], none = false, equalize = attempt >= STRICT_ATTEMPTS): Built {
  return finishAttempt(inp, s, g, attempt, modern, prepareAttempt(inp, s, g, attempt, modern, plan, none), plan, off, none, equalize);
}

/** The stages of an attempt before the structures (terrain, water, lanes, resources, tech, land use, roads); the stages that follow only read what this returns. */
function prepareAttempt(inp: GenerateInputs, s: ResolvedSettings, g: SymGroup, attempt: number, modern: boolean, plan?: LayoutPlan, skipRoutes = false): Prefix {
  const f = frameOf(s.size, modern);
  const { palette, biome } = inp;
  const startRng = stageRng(s.seed, 'starts', attempt);
  const scale = modern ? START_AREA_SCALE : 1;
  const st = plan !== undefined && isDivided(plan.layout) ? placeStartsDivided(plan, g, f, palette, startRng, s, scale)
    : plan?.layout === 'scatter' ? placeStartsScatter(f, palette, startRng, s, scale)
      : placeStarts(g, f, palette, startRng, s, scale, routeObjectivesOn(inp, s), routesOn(inp, s) && s.water !== 'river');
  const v17 = versionAtLeast(inp.version ?? GENERATOR_VERSION, '1.7.0');
  const v18 = versionAtLeast(inp.version ?? GENERATOR_VERSION, '1.8.0');
  const lg = buildLanes(g, f, st, stageRng(s.seed, 'lanes', attempt), s, plan);
  const base = baseLevelFor(biome.baseLevel, s);
  const buildGround = (pads?: ArmedPadPlan) => {
    const t = buildTerrain({ g, f, s, st, lg, seed: s.seed, attempt, base, rng: stageRng(s.seed, 'height', attempt), erosionRng: stageRng(s.seed, 'erosion', attempt), ...(v17 ? { graded: true } : {}), ...(v18 ? { organic: true } : {}) });
    const w = buildWater({ g, f, s, st, t, rng: stageRng(s.seed, 'water', attempt), uidStart: 1, ...(modern ? { modern: { lg } } : {}), ...(v18 ? { basins: true } : {}), ...(versionAtLeast(inp.version ?? GENERATOR_VERSION, '1.11.0') ? { shape: stageRng(s.seed, 'river', attempt) } : {}), ...(pads === undefined ? {} : { armedPads: pads }) });
    return { t, w, ...groundPassability(f, g, t) };
  };
  const bareGround = { f, st, lg, ...buildGround() };
  if (!routeObjectivesOn(inp, s) || skipRoutes) return useGround(inp, s, g, attempt, modern, bareGround);
  const { sx, sy } = f;
  const { height, passability } = bareGround;
  const { plan: reserved, pads } = planArmedSites({ g, palette, ...bareGround, cliff: cliffBits(height, passability, sx, sy), avoid: [], ...(routesOn(inp, s) ? { routes: true } : {}) }, height);
  if (Object.keys(pads).length === 0) return useGround(inp, s, g, attempt, modern, bareGround, reserved, bareGround);

  // Starts and lanes already belong to this attempt. Replay height, erosion and water from their original stream keys once, then carry the same sites forward.
  const ground = { f, st, lg, ...buildGround(pads) };
  const armed = settleArmedPads(reserved, ground.w.armedPads ?? {});
  return useGround(inp, s, g, attempt, modern, ground, armed, bareGround);
}

/** Resources and roads run only after the final ground pass; the fallback can reuse the untouched first pass. */
function useGround(inp: GenerateInputs, s: ResolvedSettings, g: SymGroup, attempt: number, modern: boolean, ground: GroundPrefix, armed?: ArmedPlan, bareGround?: GroundPrefix): Prefix {
  const { f, st, lg, t, w } = ground;
  const { palette, biome } = inp;
  const v17 = versionAtLeast(inp.version ?? GENERATOR_VERSION, '1.7.0');
  const net15 = versionAtLeast(inp.version ?? GENERATOR_VERSION, '1.5.0');
  const features = [...w.features];
  for (const [role, pad] of Object.entries(w.armedPads ?? {})) {
    if (pad !== 'built') features.push(`armed pad ${role}: ${pad.detail}`);
  }
  const reserve = armed === undefined ? [] : armedReservations(armed, palette);
  const sink = new ObjectSink(g);
  const supplies = placeResources(g, palette, st, lg, s, stageRng(s.seed, 'resources', attempt), sink, modern ? w.river ?? null : null, modern ? START_AREA_SCALE : 1, versionAtLeast(inp.version ?? GENERATOR_VERSION, '1.4.0'), v17, reserve);
  const tech = placeTech(g, palette, lg, s, sink, reserve, w.river ?? null);
  // 1.5.0: the land-use plan and the road network come before the props, which follow them
  let roads: MapSrcV0['roads'];
  let landuse: Built['landuse'];
  let netRes: NetResult | undefined;
  let usePlan: LandUse | undefined;
  if (net15) {
    const avoid = [...supplies, ...tech, ...reserve.map((r) => r.pos)];
    const armedAvoid = reserve.length === 0 ? {} : { armed: reserve };
    const bridges = w.bridges ?? [];
    const lane = laneRoadLines({ f, lg, s, w, st, avoid, bridges, ...armedAvoid });
    usePlan = planLandUse({ g, f, s, t, w, st, avoid, laneLines: lane.map((l) => l.pts), rng: stageRng(s.seed, 'landuse', attempt), seed: s.seed });
    const road = biome.road ?? DEFAULT_ROAD_TYPE;
    netRes = buildNetwork({ g, f, s, t, w, st, plan: usePlan, lane, avoid, bridges, types: { paved: biome.roadPaved ?? road, gravel: road }, rng: stageRng(s.seed, 'streets', attempt), ...armedAvoid });
    roads = netRes.roads;
    landuse = { plan: usePlan, stats: netRes.stats, places: netRes.places };
    const a = usePlan.area;
    features.push(`roads km=${(netRes.stats.lengthUnits / 4500).toFixed(1)} junctions=${netRes.stats.junctions} deadEnds=${netRes.stats.deadEnds} places town=${usePlan.images.filter((i) => usePlan?.reps[i.rep]?.kind === 'town').length} suburb=${usePlan.images.filter((i) => usePlan?.reps[i.rep]?.kind === 'suburb').length} core=${usePlan.images.filter((i) => usePlan?.reps[i.rep]?.kind === 'core').length} farm=${usePlan.images.filter((i) => usePlan?.reps[i.rep]?.kind === 'farm').length} forest=${usePlan.images.filter((i) => usePlan?.reps[i.rep]?.kind === 'forest').length} (${Math.round((100 * (a.town + a.suburb + a.core + a.farm + a.forest)) / (f.w * f.h))}% of the map)`);
  } else roads = buildRoads(f, lg, s, w, biome.road ?? DEFAULT_ROAD_TYPE);
  return { ...ground, ...(bareGround === undefined ? {} : { bareGround }), sink, supplies, tech, roads, landuse, netRes, usePlan, features, armed };
}

function groundPassability(f: Frame, g: SymGroup, t: ReturnType<typeof buildTerrain>) {
  const { sx, sy, border } = f;
  const height = new Uint16Array(sx * sy);
  for (let i = 0; i < height.length; i++) height[i] = clampH(t.h[i] as number);

  // stage 6, passability: massifs are walls; a lane core the slope rule would call a cliff is forced passable (a ramp); for a group that is not grid-exact the cliff class is made
  // symmetric by sampling the fundamental domain (the residual that remains is what the analyser reports)
  const cx = sx - 1;
  const cy = sy - 1;
  const passability = new Uint8Array(cx * cy).fill(PASS_DERIVE);
  for (let j = 0; j < cy; j++) {
    for (let i = 0; i < cx; i++) {
      const a = j * sx + i;
      const m = ((t.massif[a] as number) + (t.massif[a + 1] as number) + (t.massif[a + sx] as number) + (t.massif[a + sx + 1] as number)) / 4;
      if (m > 0.5) passability[j * cx + i] = PASS_BLOCK;
    }
  }
  const bits = cliffBits(height, passability, sx, sy);
  for (let j = 0; j < cy; j++) {
    for (let i = 0; i < cx; i++) {
      const k = j * cx + i;
      if (bits[j * sx + i] === 255 && passability[k] === PASS_DERIVE) {
        const a = j * sx + i;
        const lw = ((t.laneWeight[a] as number) + (t.laneWeight[a + 1] as number) + (t.laneWeight[a + sx] as number) + (t.laneWeight[a + sx + 1] as number)) / 4;
        if (lw > 0.97) passability[k] = PASS_OPEN;
      }
    }
  }
  if (!g.exact) {
    const px = cliffBits(height, passability, sx, sy);
    const compact = new Uint8Array(cx * cy);
    for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) compact[j * cx + i] = px[j * sx + i] as number;
    const sym = symmetrizeCells(g, { sx, sy, border }, compact);
    for (let k = 0; k < sym.length; k++) if (sym[k] !== compact[k]) passability[k] = sym[k] === 255 ? PASS_BLOCK : PASS_OPEN;
  }

  return { height, passability };
}

/** The stages of an attempt after the road network, on a copy of what `prepareAttempt` made: the structures, the props, the garrison buildings, the paint and the document. */
function finishAttempt(inp: GenerateInputs, s: ResolvedSettings, g: SymGroup, attempt: number, modern: boolean, pre: Prefix, plan: LayoutPlan | undefined, off: readonly LeftOut[], none: boolean, equalize: boolean, discardedArmed?: ArmedPlan): Built {
  const { f, st, lg, t, w, height, passability, supplies, roads, landuse, netRes, usePlan } = pre;
  const { palette } = inp;
  const { sx, sy } = f;
  const biome = inp.biome;
  const v18 = versionAtLeast(inp.version ?? GENERATOR_VERSION, '1.8.0');
  const v19 = versionAtLeast(inp.version ?? GENERATOR_VERSION, '1.9.0');
  const sink = new ObjectSink(g);
  for (const o of pre.sink.list) sink.list.push(structuredClone(o));
  const tech = [...pre.tech];
  const features = [...pre.features];
  // 1.9.0: the capturable structures are placed after the road network (they keep off the roads themselves, so the roads, the land use and the supply checks of an attempt are the ones the
  // attempt would have had without them) and before the props, which keep clear of their sites
  const placedRoles: Record<MapObjectiveRoleV0, number> = { cannon: 0, droneTower: 0, factory: 0, solar: 0 };
  let left: LeftOut[] = [];
  const v110 = routeObjectivesOn(inp, s) && !none;
  const siteGround = { g, f, palette, st, t, w, cliff: cliffBits(height, passability, sx, sy), avoid: [...supplies, ...tech], ...(netRes === undefined ? {} : { net: netRes }), ...(routesOn(inp, s) ? { routes: true } : {}) };
  const bandRole = (role: keyof ArmedPlan) => {
    const planned = discardedArmed?.[role];
    // Like armedReservations, only a nonempty set whose sites all passed the ground check was reserved.
    const reserved = planned !== undefined && planned.sites.length > 0 && planned.sites.every((s) => s.terrainFailure === null);
    return { sites: [], reason: reserved ? 'reservation-check' : planned?.reason ?? 'reservation-check' };
  };
  const verified: VerifiedArmed | undefined = !v110 ? undefined : pre.armed === undefined
    ? { cannon: bandRole('cannon'), droneTower: bandRole('droneTower') }
    : verifyArmedSites(pre.armed, siteGround, height, roads);
  // 1.12.0, the late route pass: a role the finished ground refused (or the reserved plan cost the attempt) is searched for again on the ground as it stands, before the band placer takes it
  const lateWanted = (planned: ArmedPlan[MapArmedRoleV0] | undefined): boolean => planned !== undefined && (planned.sites.length > 0 || LATE_REASONS.has(planned.reason));
  if (verified !== undefined && routesOn(inp, s)) {
    const planned = pre.armed ?? discardedArmed;
    const dropped = ARMED_ROLES.filter((r) => verified[r].sites.length === 0 && lateWanted(planned?.[r]));
    if (planned !== undefined && dropped.length > 0) {
      const redo = planArmedSites(siteGround, height, { roles: dropped, kept: { cannon: verified.cannon.sites, droneTower: verified.droneTower.sites } });
      const again = verifyArmedSites(redo.plan, siteGround, height, roads);
      const found = dropped.filter((r) => again[r].sites.length > 0);
      for (const r of found) verified[r] = again[r];
      features.push(`armed late pass: ${dropped.map((r) => `${r} ${found.includes(r) ? `${again[r].sites.length} placed` : `none (${redo.plan[r].reason})`}, was ${planned[r].reason}`).join('; ')}`);
    }
  }
  if (v19 && s.objectives === 'standard' && !none) {
    const placed = placeObjectives({ ...siteGround, sink, players: s.players, attempt, off, ...(verified === undefined ? {} : { armed: { cannon: verified.cannon.sites.map((p) => p.pos), droneTower: verified.droneTower.sites.map((p) => p.pos) } }) });
    tech.push(...placed.positions);
    features.push(placed.feature);
    for (const r of OBJECTIVE_ROLES) placedRoles[r] = placed.placed[r].length;
    left = placed.left;
  }
  const wearOf = (): { roadDist: (x: number, y: number) => number } | undefined => (v18 && netRes !== undefined ? { roadDist: (x, y) => (netRes as NetResult).index.distance([x, y], 40) } : undefined);
  const paint = paintTerrain(g, f, t, w, st.padRadius, s.seed, biome, wearOf());
  if (modern) {
    const ps = placeProps12({ g, f, palette, biome: s.biome, s, t, w, st, lg, river: w.river ?? null, bridges: w.bridges ?? [], avoid: [...supplies, ...tech], rng: stageRng(s.seed, 'props12', attempt), sink, seed: s.seed, ...(usePlan === undefined || netRes === undefined ? {} : { plan: usePlan, net: netRes }), ...(versionAtLeast(inp.version ?? GENERATOR_VERSION, '1.6.0') ? { settle: true } : {}), ...(v18 ? { landscape: true } : {}), ...(v19 ? { roadSlack: true } : {}) });
    features.push(`props trees=${ps.trees + ps.deadTrees} bushes=${ps.bushes} rocks=${ps.rocks} buildings=${ps.buildings} shops=${ps.shops} farmsteads=${ps.farmsteads} villages=${ps.villages} cars=${ps.cars + ps.wrecks} fences=${ps.fences}`);
  } else placeProps(g, f, palette, s.biome, s, t, w, st.padRadius, [...supplies, ...tech], stageRng(s.seed, 'props', attempt), sink);

  // 1.9.0: garrisonable buildings, 2 per start: civic props swapped for their variants and, where the props give too few, buildings of the pass's own (no random numbers; fewer when the ground
  // will not take them, and the feature line says why)
  if (v19 && s.objectives === 'standard' && palette.garrisons !== undefined) features.push(placeGarrisons({ g, f, palette, st, sink, equalize, ground: { t, w, cliff: cliffBits(height, passability, sx, sy), avoid: [...supplies, ...tech], biome: s.biome, ...(netRes === undefined ? {} : { net: netRes }), ...(usePlan === undefined ? {} : { plan: usePlan }) } }).feature);

  const id = inp.id ?? `gen.${sizeClassOf(s.size).toLowerCase()}-${s.players}p-${s.seed}`;
  const doc: MapSrcV0 = {
    schema: 'gen.map-src/0',
    meta: {
      id, title: inp.title ?? `Generated ${sizeClassOf(s.size)} ${s.players}p ${s.seed}`, author: inp.author ?? 'generator', description: `Generated by ${GENERATOR_ID} ${inp.version ?? GENERATOR_VERSION} from seed ${s.seed}.`,
      game: palette.id, requires: { palette: palette.id, world: null }, sizeClass: sizeClassOf(s.size), biome: s.biome, timeOfDay: 'afternoon', weather: 'normal', ...seasonField(inp.settings.season),
      lineage: { generator: { generator: GENERATOR_ID, version: inp.version ?? GENERATOR_VERSION, settings: { ...recorded(s, plan, v19), ...seasonField(inp.settings.season) }, ...(verified === undefined ? {} : { objectiveRoutes: armedDiagnostics(sink.list, palette, verified) }) }, from: null },
    },
    grid: { samplesX: f.sx, samplesY: f.sy, border: f.border },
    textures: biomeTextures(biome),
    players: st.starts.map((p, i) => ({ start: [p[0], p[1]] as PtV0, team: st.teams[i] ?? null })),
    objects: sink.list,
    water: w.water, roads, bridges: w.bridges ?? [],
    ai: { auto: true, paths: [], areas: [], lanes: lg.lanes },
    lighting: null,
  };
  return { folder: { doc, height, paint, passability }, features, placed: placedRoles, left, ...(landuse === undefined ? {} : { landuse }) };
}

/**
 * Compiles and analyses an attempt (no ruleset); fills in clear regions the starts cannot reach (a walled-off pocket becomes impassable) and analyses again. `strict` is true on the attempts
 * that ship equal numbers of garrison buildings only (the first two, `STRICT_ATTEMPTS`), where the analyser's unequal warning is an error; `left` are the structure roles the attempt left out
 * on purpose (each is a warning with its reason, not a missing role); `none` is an attempt with no structures at all (nothing is missing, nothing to be fair).
 */
function evaluate(folder: MapSrcFolder, palette: MapPaletteV0, biome: MapBiomeV0, strict = false, left: readonly LeftOut[] = [], none = false): { folder: MapSrcFolder; report: MapAnalysis } {
  const laneGradeMax = laneGradeBarOf(folder.doc, biome);
  const run = (fo: MapSrcFolder): MapAnalysis => {
    const c = compileCore(fo, { palette });
    const rep = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: '', textureCount: c.look.textures.length, roads: c.roads }, { palette, symmetry: symmetryOf(fo.doc), ...(laneGradeMax === undefined ? {} : { laneGradeMax }) });
    // 1.2.0's own promises (start-area size, no water in a start area, bridges on dry ground, props clear of lanes and sites) count as errors, so a layout that breaks one is retried
    for (const m of generatedMapChecks(fo, c, palette)) rep.errors.push({ code: m.slice(0, m.indexOf(':')), severity: 'error', message: m.slice(m.indexOf(':') + 2), pos: null });
    // 1.9.0: a structure role is there in a count of the design note or is left out on purpose (a warning with its reason), the cannon and the drone tower are never above the table, and no
    // role is much nearer one start than another: the first two a failed role is an error for, so the attempt is made again (or the roles are left out: `generateChecked`)
    const lin = fo.doc.meta.lineage.generator;
    if (lin !== null && versionAtLeast(lin.version, '1.9.0') && palette.objectives !== undefined && lin.settings.objectives !== 'none') {
      const routes = versionAtLeast(lin.version, V_ROUTES);
      const sym = symmetryOf(fo.doc);
      const side = (fo.doc.grid.samplesX - 1 - 2 * fo.doc.grid.border) * 10;
      const inst = objectiveInstances(fo.doc.objects.map((o) => ({ object: o.template, position: o.pos })), palette);
      const have = { cannon: 0, droneTower: 0, factory: 0, solar: 0 };
      for (const i of inst) have[i.role]++;
      if (!none) for (const m of missingObjectives(sym?.players ?? 2, sym?.group ?? 'none', have, left.map((l) => l.role), routes)) {
        rep.errors.push({ code: 'objective-missing', severity: 'error', message: `the map has ${m.have} ${m.role} structures, not ${m.want.join(' or ')}`, pos: null });
      }
      // the two armed roles never go above the table, except the cannon of a two player map (a mirrored pair where one cannot stand fairly): a guard, the placer never places more
      const table = objectiveCounts(sym?.players ?? 2, sym?.group ?? 'none');
      for (const r of ['cannon', 'droneTower'] as const) {
        // 1.12.0: the drone tower may go to one per route; the route planner gives it only the routes no cannon covers (generatorRoutes112.test.ts holds it to that)
        const most = mostAllowed(r, sym?.players ?? 2, table, routes);
        if (have[r] > most) rep.errors.push({ code: 'objective-over-table', severity: 'error', message: `the map has ${have[r]} ${r} structures, above the table's ${table[r]}${most > table[r] ? ` (a two player map may have ${most})` : ''}`, pos: null });
      }
      for (const l of left) rep.warnings.push({ code: 'objective-left-out', severity: 'warning', message: `the map has no ${ROLE_NAME[l.role]} structures: ${l.reason}`, pos: null });
      const sec = measureObjectives(inst, fo.doc.players.map((p) => p.start), 0, [side, side]);
      // the garrison pass places 2 per start where there are fair candidates; fewer is a warning that says so
      if (palette.garrisons !== undefined) {
        const have2 = garrisonInstances(fo.doc.objects.map((o) => ({ object: o.template, position: o.pos })), palette).length;
        const want2 = GARRISON_RULES.perStart * fo.doc.players.length;
        if (have2 < want2) rep.warnings.push({ code: 'garrison-short', severity: 'warning', message: `the map has ${have2} garrison buildings, not ${want2} (${GARRISON_RULES.perStart} per start): too few places outside the pads in the contested band, as whole symmetry orbits ${GARRISON_RULES.apart} apart, take a building`, pos: null });
      }
      // the strict attempts ship equal garrison counts: what the analyser reports as a warning is an error there, so the attempt is made again (later attempts may ship fewer garrison buildings)
      if (strict) {
        for (let i = rep.warnings.length - 1; i >= 0; i--) {
          const w = rep.warnings[i];
          if (w !== undefined && w.code === 'garrison-unequal') { rep.warnings.splice(i, 1); rep.errors.push({ ...w, severity: 'error' }); }
        }
      }
      if (!none) for (const r of OBJECTIVE_ROLES) {
        const sp = sec?.spread[r] ?? null;
        if (sp !== null && sp > OBJECTIVE_RULES.spreadBar + 1e-9) rep.errors.push({ code: 'objective-unfair', severity: 'error', message: `the nearest ${r} is ${(sp * 100).toFixed(1)}% farther for one start than another (bar ${OBJECTIVE_RULES.spreadBar * 100}%)`, pos: null });
      }
    }
    return rep;
  };
  let report = run(folder);
  if (report.walledCells.length > 0) {
    const { samplesX: sx, border } = folder.doc.grid;
    const passability = folder.passability.slice();
    const cx = sx - 1;
    for (const [x, y] of report.walledCells) passability[(Math.floor(y / 10) + border) * cx + Math.floor(x / 10) + border] = PASS_BLOCK;
    folder = { ...folder, passability };
    report = run(folder);
  }
  return { folder, report };
}

/** The (symmetry, players) a generated map records in its lineage: what the analyser measures the symmetry residual against. */
export function symmetryOf(doc: MapSrcV0): { symmetry: string; players: number; group?: GroupName } | null {
  const lin = doc.meta.lineage.generator;
  if (lin === null || lin.generator !== GENERATOR_ID) return null;
  const out: { symmetry: string; players: number; group?: GroupName } = { symmetry: lin.settings.symmetry ?? 'auto', players: lin.settings.players ?? 2 };
  // 1.3.0: the layout picks the group (two sides rotated by a half turn are not a 4-fold rotation), so ask it
  if (versionAtLeast(lin.version, '1.3.0')) {
    try { out.group = planLayout(resolveSettings(lin.settings, true, true, false)).group; } catch { /* a record the layout code cannot read keeps the symmetry it names */ }
  }
  return out;
}

export function generateChecked(inp: GenerateInputs): GenerateResult {
  const version = inp.version ?? GENERATOR_VERSION;
  if (!(GENERATOR_VERSIONS as readonly string[]).includes(version)) throw new Error(`gen.mapgen/1 has no version ${version} (it has ${GENERATOR_VERSIONS.join(', ')})`);
  if (version === '1.0.0') {
    const folder = generateV100(inp);
    return { folder, report: null, attempt: 0, attempts: 1, passed: true, history: [], features: [] };
  }
  const modern = versionAtLeast(version, '1.2.0');
  const layouts = versionAtLeast(version, '1.3.0');
  const s = resolveSettings(inp.settings, modern, layouts, versionAtLeast(version, '1.9.0'));
  if (!inp.palette.biomes.includes(s.biome)) throw new Error(`palette ${inp.palette.id} has no biome "${s.biome}" (it has ${inp.palette.biomes.join(', ')})`);
  if (inp.biome.id !== s.biome) throw new Error(`biome document ${inp.biome.id} is not the requested biome ${s.biome}`);
  const f = frameOf(s.size, modern);
  const plan = layouts ? planLayout(s, padRadiusOf(inp.palette, START_AREA_SCALE)) : undefined;
  const g = plan === undefined ? groupOf(s.symmetry, s.players, f.w, f.h) : makeGroup(plan.group, f.w, f.h);
  const max = inp.maxAttempts ?? (plan !== undefined && plan.group === 'none' ? MAX_ATTEMPTS_WILD : attemptsFor(s));
  if (max <= 1) {
    const b = buildAttempt(inp, s, g, 0, modern, plan, [], inp.structures === 'off');
    return { folder: b.folder, report: null, attempt: 0, attempts: 1, passed: true, history: [], features: b.features, ...(b.landuse === undefined ? {} : { landuse: b.landuse }) };
  }
  const featuresOf = new Map<number, string[]>();
  const landuseOf = new Map<number, Built['landuse']>();
  const forceNone = inp.structures === 'off';
  const structuresOn = versionAtLeast(version, '1.9.0') && s.objectives === 'standard' && inp.palette.objectives !== undefined && !forceNone;
  // the stages before the structures are the same for every build of an attempt (the structures in full, the garrison buildings equalised, a type left out, none at all): they are made once
  let prefix: { attempt: number; pre: Prefix; bare?: Prefix } | null = null;
  const routeVersion = routeObjectivesOn(inp, s);
  const buildWith = (a: number, off: readonly LeftOut[], none: boolean, equalize: boolean, withoutReservations = false): Built => {
    if (prefix === null || prefix.attempt !== a) prefix = { attempt: a, pre: prepareAttempt(inp, s, g, a, modern, plan, forceNone) };
    const bareGround = prefix.pre.bareGround;
    const pre = bareGround !== undefined && (none || withoutReservations)
      ? (prefix.bare ??= useGround(inp, s, g, a, modern, bareGround)) : prefix.pre;
    return finishAttempt(inp, s, g, a, modern, pre, plan, off, none, equalize, withoutReservations ? prefix.pre.armed : undefined);
  };
  const table = objectiveCounts(s.players, g.name);

  // 1.9.0: a structure never makes a map fail. An attempt with the structures that has errors is made again, in this order, until one passes, and the first build that passes is the attempt's:
  //   1. the same structures with the garrison buildings equalised (the same number for every start, none if need be), when a garrison check is what failed: the first two attempts ship
  //      equal numbers naturally and fail otherwise, and the garrison buildings give way before any structure type does;
  //   2. no structure at all, which is the attempt the recipe has without them, and only when an error could be the structures' (`STRUCTURE_ERRORS`): an attempt that fails for its ground
  //      fails either way and is not built twice; when it passes, the attempt's fallback is that map;
  //   3. a structure type left out at a time in `DROP_ORDER` (the drone tower, the cannon, the solar tower, the war factory last), keeping the first that passes.
  // So a recipe that passes without the structures passes with them on the same attempt or sooner.
  const settleAttempt = (a: number, first: Built): Settled => {
    const strict = a < STRICT_ATTEMPTS;
    const used: Built = first;
    const res = evaluate(first.folder, inp.palette, inp.biome, strict, first.left, forceNone);
    if (!structuresOn || res.report.errors.length === 0 || (!routeVersion && totalOf(first.placed) === 0)) return { used, res };
    const reserved = routeVersion && prefix?.pre.armed !== undefined && armedReservations(prefix.pre.armed, inp.palette).length > 0;
    if (!reserved && !res.report.errors.some((e) => STRUCTURE_ERRORS.test(e.code))) return { used, res };
    const why = (rep: MapAnalysis): string => `the map fails ${[...new Set(rep.errors.map((e) => e.code))].join(', ')} with the structures and passes without them`;
    let lastFail = res.report;
    // the garrison buildings give way before any structure type: an early attempt that fails a garrison check is made again with the same structures and the same number for every start
    if (strict && lastFail.errors.some((e) => e.code.startsWith('garrison-'))) {
      const eq = buildWith(a, [], false, true);
      const eqRes = evaluate(eq.folder, inp.palette, inp.biome, strict, eq.left, false);
      if (eqRes.report.errors.length === 0) {
        const kept = garrisonInstances(eq.folder.doc.objects.map((o) => ({ object: o.template, position: o.pos })), inp.palette).length;
        eq.features.push(`objectives garrison buildings gave way: the map fails ${[...new Set(lastFail.errors.map((e) => e.code))].join(', ')} with the structures and the garrison buildings, so the garrison buildings are the same number for every start (${kept} in all) and every structure type stays`);
        return { used: eq, res: eqRes };
      }
      lastFail = eqRes.report;
    }
    // the same attempt without any structure, the garrison buildings equalised too on an early attempt: the fallback that proves the structures are the cause
    const bare = buildWith(a, [], true, true);
    const bareLeft: LeftOut[] = OBJECTIVE_ROLES.map((role) => first.left.find((l) => l.role === role) ?? { role, reason: why(lastFail) });
    const bareRes = evaluate(bare.folder, inp.palette, inp.biome, strict, bareLeft, true);
    if (bareRes.report.errors.length > 0) return { used, res };
    bare.left = bareLeft;
    bare.features.push(`objectives cannon=0 drone=0 factory=0 solar=0 left-out=${bareLeft.map((l) => `${l.role} (${l.reason})`).join('; ')}`);
    // Keep the reserved failure (after equalizing, if tried), not any subsequent band or role-drop failure.
    const rejection = reserved ? { reservationRejectionCodes: [...new Set(lastFail.errors.map((e) => e.code))].sort() } : {};
    if (reserved) {
      const band = buildWith(a, [], false, true, true);
      const bandRes = evaluate(band.folder, inp.palette, inp.biome, strict, band.left, false);
      if (bandRes.report.errors.length === 0) return { used: band, res: bandRes, ...rejection };
    }
    let kept: Built = bare;
    let keptRes = bareRes;
    const off: LeftOut[] = [];
    let present = OBJECTIVE_ROLES.filter((r) => first.placed[r] > 0);
    for (;;) {
      const next = DROP_ORDER.find((r) => present.includes(r));
      if (next === undefined) break;
      off.push({ role: next, reason: why(lastFail) });
      const rest = present.filter((r) => r !== next);
      if (rest.length === 0) break;
      const b = buildWith(a, off, false, true, reserved);
      const r2 = evaluate(b.folder, inp.palette, inp.biome, strict, b.left, false);
      if (r2.report.errors.length === 0) { kept = b; keptRes = r2; break; }
      lastFail = r2.report;
      present = OBJECTIVE_ROLES.filter((r) => b.placed[r] > 0 && !off.some((o) => o.role === r));
    }
    return { used: kept, res: keptRes, ...(kept === bare ? {} : rejection) };
  };

  const passing = new Map<number, Settled>();
  let attemptNow = 0;
  let builtNow: Built | null = null;
  const out: RetryOutcome = runAttempts(max, {
    build: (a) => { attemptNow = a; const b = buildWith(a, [], forceNone, a >= STRICT_ATTEMPTS); builtNow = b; return b.folder; },
    evaluate: () => {
      const a = attemptNow;
      const st = settleAttempt(a, builtNow as Built);
      featuresOf.set(a, st.used.features);
      landuseOf.set(a, st.used.landuse);
      if (st.res.report.errors.length === 0) passing.set(a, st);
      return st.res;
    },
  });
  const reservationDiagnostics = (selected: Settled | undefined): Pick<GenerateResult, 'reservationRejectionCodes'> => {
    const codes = selected?.reservationRejectionCodes;
    return codes === undefined ? {} : { reservationRejectionCodes: codes };
  };
  const earliest = passing.get(out.attempt);
  /** 1.12.0: how many neighbouring routes an attempt's map leaves with no armed structure (0 on an earlier version, which does not rank on it). */
  const bareRoutes = (st: Settled): number => {
    if (!routeVersion || !versionAtLeast(version, V_ROUTES)) return 0;
    // a map with no armed structure at all has no coverage to measure: every route is bare
    const armed = (st.res.report.objectives?.instances ?? []).filter((i) => i.role === 'cannon' || i.role === 'droneTower').length;
    return armed === 0 ? (s.players === 2 ? 1 : s.players) : uncoveredRoutes(st.res.report.objectives).length;
  };
  const plain = (): GenerateResult => ({ folder: out.folder, report: { ...out.report, generator: { attempt: out.attempt, attempts: out.attempts } }, attempt: out.attempt, attempts: out.attempts, passed: out.passed, history: out.history, features: featuresOf.get(out.attempt) ?? [], ...(landuseOf.get(out.attempt) === undefined ? {} : { landuse: landuseOf.get(out.attempt) as NonNullable<Built['landuse']> }), ...reservationDiagnostics(earliest) });
  if (!structuresOn || !out.passed || earliest === undefined || (typesOf(earliest.used.placed) === OBJECTIVE_ROLES.length && bareRoutes(earliest) === 0)) return plain();

  // 1.9.0: the earliest attempt that passes leaves a structure type out: up to `FURTHER_ATTEMPTS` more attempts are tried, and the fullest fair set of those that pass is shipped (most
  // types present, then most structures in total, then the earliest attempt). The earliest stays the fallback, so no recipe fails, and none ships more than that many attempts after the
  // same recipe without the structures (the earliest passing attempt is never later than it: an attempt that passes without them passes with them too).
  const E = out.attempt;
  const history = [...out.history];
  const tried: StructuresReport['tried'] = [];
  let best = { attempt: E, st: earliest };
  const mostTotal = OBJECTIVE_ROLES.reduce((a, r) => a + mostAllowed(r, s.players, table), 0);
  for (let a = E + 1; a < max && a <= E + FURTHER_ATTEMPTS; a++) {
    if (typesOf(best.st.used.placed) === OBJECTIVE_ROLES.length && (versionAtLeast(version, V_ROUTES) ? bareRoutes(best.st) === 0 : totalOf(best.st.used.placed) >= mostTotal)) break;
    let st: Settled;
    try { st = settleAttempt(a, buildWith(a, [], false, a >= STRICT_ATTEMPTS)); } catch { history.push(Number.MAX_SAFE_INTEGER); tried.push({ attempt: a, passed: false, types: 0, total: 0 }); continue; }
    const errors = st.res.report.errors.length;
    history.push(errors);
    tried.push({ attempt: a, passed: errors === 0, types: typesOf(st.used.placed), total: totalOf(st.used.placed) });
    if (errors === 0 && fullerFairSet(st.used.placed, best.st.used.placed, versionAtLeast(version, V_ROUTES) ? { a: bareRoutes(st), b: bareRoutes(best.st) } : undefined)) {
      best = { attempt: a, st };
      featuresOf.set(a, st.used.features);
      landuseOf.set(a, st.used.landuse);
    }
  }
  const absent = (b: Built): MapObjectiveRoleV0[] => OBJECTIVE_ROLES.filter((r) => b.placed[r] === 0);
  const names = (roles: readonly MapObjectiveRoleV0[]): string => roles.map((r) => ROLE_NAME[r]).join(', ');
  const setOf = (b: Built): string => `${typesOf(b.placed)} of ${OBJECTIVE_ROLES.length} types, ${totalOf(b.placed)} structures`;
  const line = `structures: attempt ${best.attempt + 1} of ${history.length} shipped (${setOf(best.st.used)}${absent(best.st.used).length === 0 ? '' : `; left out: ${names(absent(best.st.used))}`}); the earliest attempt to pass, ${E + 1}, had ${setOf(earliest.used)}${absent(earliest.used).length === 0 ? '' : `, without ${names(absent(earliest.used))}`}; ${tried.length === 0 ? 'no attempt was left to try' : `tried ${tried.map((t) => `attempt ${t.attempt + 1} (${t.passed ? `${t.types} types, ${t.total} structures` : 'nothing fair passes'})`).join(', ')}`}`;
  const features = [...(featuresOf.get(best.attempt) ?? best.st.used.features), line];
  const landuse = landuseOf.get(best.attempt);
  return {
    folder: best.st.res.folder, report: { ...best.st.res.report, generator: { attempt: best.attempt, attempts: history.length } },
    attempt: best.attempt, attempts: history.length, passed: true, history, features, ...(landuse === undefined ? {} : { landuse }),
    ...reservationDiagnostics(best.st),
    structures: {
      earliest: { attempt: E, types: typesOf(earliest.used.placed), total: totalOf(earliest.used.placed) },
      shipped: { attempt: best.attempt, types: typesOf(best.st.used.placed), total: totalOf(best.st.used.placed) },
      tried,
    },
  };
}

export function generateMap(inp: GenerateInputs): MapSrcFolder {
  return generateChecked(inp).folder;
}
