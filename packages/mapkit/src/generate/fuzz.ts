// The fuzz sweep (docs/plans/maps-2050.md 4.6 criterion 2; OpenRA's `--fuzz-map-generator`): a deterministic sample of the settings space, every sampled map generated under the retry
// loop, compiled and analysed WITH the ruleset when a host is given, and counted as a pass when the analysis finds no hard error. The gate is "at least 95% pass (first try or after
// retries)"; every failure carries its seed and settings so it can be replayed with `npm run map -- generate`.

import type { MapBiomeV0, MapGenSettingsV0, MapPaletteV0 } from '@threat-command/packs';
import { analyze, laneGradeBarOf } from '../analyze';
import type { AnalysisHost } from '../analyze';
import { compile } from '../compile';
import { GENERATOR_ID } from './frame';
import { generatedMapChecks } from './checks';
import { uncoveredRoutes } from './routeObjectives';
import { generateChecked, symmetryOf } from './generate';
import { layoutsFor } from './layouts';
import { stageRng } from './rng';

/** The structural bar: at least this share of maps pass the analysis (first try or after retries). */
/** `uncovered` entry for a map that has no armed structure or no objectives analysis. */
export const NO_ARMED = 'no-armed-structure';
export const FUZZ_BAR = 0.95;
/**
 * The route bar (docs/plans/gen-routes-1.12.md D3): at least this share of maps have an armed structure on every neighbouring route. It is its own bar, set from a measured sweep (60 cases,
 * seed 7, u2050) and rounded down to 5%, so the structural bar stays clean. `--no-routes` turns it off.
 */
export const ROUTE_BAR = 0.65;

export interface FuzzCase { index: number; seed: number; settings: MapGenSettingsV0 }

export interface FuzzOutcome {
  index: number; seed: number; settings: MapGenSettingsV0;
  /** No hard error in the final analysis. */
  ok: boolean;
  /** Passed on attempt 0. */
  firstAttempt: boolean;
  attempt: number; attempts: number;
  errors: string[];
  warnings: number;
  residual: number | null;
  logicHash: string;
  ms: number;
  /** The layout the map was made with (1.3.0): the one asked for, or the one `auto` chose. */
  layout?: string;
  /** Neighbouring base pairs (`"1-2"`) whose route no armed structure covers (`routeObjectives.ts`). Always measured; it never makes a map fail the structural bar, the route bar (`ROUTE_BAR`) holds it. */
  uncovered?: string[];
  /** The generator refused the settings (an error message), which is a failure of the sweep's own sampling. */
  threw?: string;
}

export interface FuzzSummary {
  count: number; passed: number; firstAttempt: number; failed: FuzzOutcome[];
  byPlayers: Record<string, { count: number; passed: number }>;
  bySymmetry: Record<string, { count: number; passed: number }>;
  byLayout: Record<string, { count: number; passed: number }>;
  /** Maps whose every neighbouring route passes an armed structure, by player count (maps with no armed structures count as covered). */
  routeCovered: number;
  routeByPlayers: Record<string, { count: number; covered: number }>;
  /** `routeCovered / count`: the share of maps with an armed structure on every neighbouring route. */
  routeRate: number;
  rate: number;
  maxResidual: number;
  ms: number;
}

/** Players each size can hold with room for their bases of 1.2.0 (1.5 times the old radius; checked by tests/generate/features.test.ts against `placeStarts`). */
export const PLAYERS_BY_SIZE: Record<'S' | 'M' | 'L' | 'XL', number[]> = { S: [2, 3], M: [2, 3, 4, 5], L: [2, 3, 4, 5, 6, 7], XL: [2, 3, 4, 5, 6, 7, 8] };

/** The settings of fuzz case `index` of a sweep with base seed `base`: a pure function of both. */
export function fuzzSettings(index: number, base: number): MapGenSettingsV0 {
  const rng = stageRng(base >>> 0, 'fuzz', index);
  const pickOf = <T,>(xs: readonly T[]): T => xs[rng.int(0, xs.length - 1)] as T;
  const size = pickOf(['S', 'M', 'M', 'L', 'L', 'XL'] as const);
  const players = pickOf(PLAYERS_BY_SIZE[size]);
  const symOptions: string[] = ['auto', 'auto', 'auto', 'rotate'];
  // the diagonal mirror needs the room of a larger size to place two 1.5 times bases (a Small map refuses it by name)
  if (players === 2) symOptions.push('mirror-x', 'mirror-y', ...(size === 'S' ? [] : ['mirror-diag']), 'mirror-xy');
  if (players === 4) symOptions.push('mirror-xy');
  if (rng.int(0, 9) === 0) symOptions.push('none', 'none');
  const symmetry = pickOf(symOptions) as NonNullable<MapGenSettingsV0['symmetry']>;
  const settings: MapGenSettingsV0 = {
    schema: 'gen.mapgen-settings/0', generator: GENERATOR_ID, seed: rng.next32(),
    players, size, symmetry,
    relief: rng.int(0, 100), plateaus: rng.int(0, 3), cliffs: rng.int(0, 100),
    water: pickOf(['none', 'lakes', 'river', 'river', 'mixed', 'mixed', 'coast'] as const), waterAmount: rng.int(10, 70),
    roads: pickOf(['none', 'some', 'many'] as const), resources: pickOf(['low', 'standard', 'standard', 'high'] as const),
    expansions: rng.int(0, 4), density: rng.int(0, 100), lanes: pickOf([2, 3, 3] as const), baseExits: pickOf([1, 2, 3] as const),
  };
  if (players % 2 === 0 && rng.int(0, 2) === 0) {
    // two teams of consecutive numbers
    const half = players / 2;
    settings.teams = [Array.from({ length: half }, (_, i) => i + 1), Array.from({ length: half }, (_, i) => half + i + 1)];
  }
  // 1.3.0, drawn last so the settings above are the ones every earlier sweep had: a layout that suits the draw (or Any, which the seed resolves)
  const suited = layoutsFor(players, size, symmetry);
  settings.layout = pickOf(['auto', ...suited, ...suited]);
  return settings;
}

export async function fuzzCase(c: FuzzCase, palette: MapPaletteV0, biome: MapBiomeV0, host?: AnalysisHost): Promise<FuzzOutcome> {
  const t0 = Date.now();
  const base = { index: c.index, seed: c.seed, settings: c.settings };
  try {
    // the sweep's settings name no biome: a game's palette brings its own (`--palette u2050` sweeps the 2050 biome with its props)
    const r = generateChecked({ settings: { ...c.settings, biome: c.settings.biome ?? biome.id }, palette, biome });
    const comp = await compile(r.folder, { palette });
    const sym = symmetryOf(r.folder.doc);
    const rep = analyze({ map: comp.map, heights: comp.heights, cliffs: comp.cliffs, logicHash: comp.logicHash, textureCount: comp.look.textures.length, roads: comp.roads }, { palette, symmetry: sym, ...(laneGradeBarOf(r.folder.doc, biome) === undefined ? {} : { laneGradeMax: laneGradeBarOf(r.folder.doc, biome) as number }), ...(host === undefined ? {} : { host }) });
    // what 1.2.0 promises beyond the analyser's bars: start-area size, no water in a start area, bridges on dry ground, props clear of lanes, sites and starts
    const extra = generatedMapChecks(r.folder, comp, palette);
    // fail closed: a palette with objectives whose analysis is missing, or whose map has no armed structure at all, has every route bare
    const armed = (rep.objectives?.instances ?? []).some((i) => i.role === 'cannon' || i.role === 'droneTower');
    const uncovered = palette.objectives !== undefined && !armed ? [NO_ARMED] : uncoveredRoutes(rep.objectives);
    const errors = [...rep.errors.map((e) => `${e.code}: ${e.message}`), ...extra];
    const layout = (r.folder.doc.meta.lineage.generator?.settings as { layout?: string } | undefined)?.layout;
    return { ...base, ...(layout === undefined ? {} : { layout }), uncovered, ok: errors.length === 0, firstAttempt: r.attempt === 0 && errors.length === 0, attempt: r.attempt, attempts: r.attempts, errors, warnings: rep.warnings.length, residual: rep.symmetryResidual, logicHash: comp.logicHash, ms: Date.now() - t0 };
  } catch (e) {
    return { ...base, ok: false, firstAttempt: false, attempt: -1, attempts: 0, errors: [], warnings: 0, residual: null, logicHash: '', ms: Date.now() - t0, threw: e instanceof Error ? e.message : String(e) };
  }
}

/** A map is route-covered only when it was measured, did not throw and has no uncovered route; a missing measurement is never coverage. */
function routesCovered(o: FuzzOutcome): boolean {
  return o.uncovered !== undefined && o.uncovered.length === 0 && o.threw === undefined;
}

export function summarize(outcomes: readonly FuzzOutcome[], ms: number): FuzzSummary {
  const byPlayers: FuzzSummary['byPlayers'] = {};
  const bySymmetry: FuzzSummary['bySymmetry'] = {};
  const byLayout: FuzzSummary['byLayout'] = {};
  const bump = (m: FuzzSummary['byPlayers'], k: string, ok: boolean): void => { const e = m[k] ?? (m[k] = { count: 0, passed: 0 }); e.count++; if (ok) e.passed++; };
  let maxResidual = 0;
  const routeByPlayers: FuzzSummary['routeByPlayers'] = {};
  for (const o of outcomes) {
    bump(byPlayers, String(o.settings.players ?? 2), o.ok);
    bump(bySymmetry, o.settings.symmetry ?? 'auto', o.ok);
    bump(byLayout, o.layout ?? 'star', o.ok);
    const rp = routeByPlayers[String(o.settings.players ?? 2)] ?? (routeByPlayers[String(o.settings.players ?? 2)] = { count: 0, covered: 0 });
    rp.count++;
    if (routesCovered(o)) rp.covered++;
    if (o.residual !== null) maxResidual = Math.max(maxResidual, o.residual);
  }
  const passed = outcomes.filter((o) => o.ok).length;
  return { count: outcomes.length, passed, firstAttempt: outcomes.filter((o) => o.firstAttempt).length, failed: outcomes.filter((o) => !o.ok), byPlayers, bySymmetry, byLayout, routeCovered: outcomes.filter(routesCovered).length, routeByPlayers, routeRate: outcomes.length === 0 ? 0 : outcomes.filter(routesCovered).length / outcomes.length, rate: outcomes.length === 0 ? 0 : passed / outcomes.length, maxResidual, ms };
}

/** Runs cases `from .. from + count` of a sweep in this process. */
export async function fuzz(count: number, base: number, palette: MapPaletteV0, biome: MapBiomeV0, host?: AnalysisHost, from = 0, onResult?: (o: FuzzOutcome) => void): Promise<FuzzSummary> {
  const t0 = Date.now();
  const out: FuzzOutcome[] = [];
  for (let i = from; i < from + count; i++) {
    const settings = fuzzSettings(i, base);
    const o = await fuzzCase({ index: i, seed: settings.seed, settings }, palette, biome, host);
    out.push(o);
    onResult?.(o);
  }
  return summarize(out, Date.now() - t0);
}
