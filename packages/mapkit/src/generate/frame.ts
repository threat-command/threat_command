// Stage 1, the frame (docs/plans/maps-2050.md 4.3): the settings with their defaults and checks, the grid, and the playable square. The symmetry group is `symmetry.ts`.

import { MAP_SEASONS } from '@threat-command/packs';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { groupNameOf } from './symmetry';

export const GENERATOR_ID = 'gen.mapgen/1';
/** The current algorithm. A change that changes output is a new minor version; 1.0.0 (Gate S1) stays in `v100/` while a core map's lineage names it. */
export const GENERATOR_VERSION = '1.12.0';
export const GENERATOR_VERSIONS = ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0', '1.8.0', '1.9.0', '1.10.0', '1.11.0', '1.12.0'] as const;
/** The version that places an armed structure on key routes (1.10.0), and the one that puts one on every neighbouring route (1.12.0, docs/plans/gen-routes-1.12.md). Every 1.12.0 change is gated on `V_ROUTES`, one constant. */
export const V_ARMED_SITES = '1.10.0';
export const V_ROUTES = '1.12.0';

/**
 * 1.11.0 (docs/plans/2050-step6-maps-help-controls.md M2): a river from one bank of the map to the other (`planBankRiver`, `river.ts`) beside the closed ring, for the star and ring layouts
 * under a mirror group, a rotation of order 2 or no symmetry. Half the river maps (a coin from the new `river` stream) try it first; it is also the fallback when the ring has no room, so a
 * Small 2-player map can have a river. Its water carries `flow.closed: false`. Nothing else moves: a map with no river, a map whose ring is tried first and fits, and every earlier version keep
 * their output (goldens-1.10.0.json).
 */

/**
 * 1.12.0 (docs/plans/gen-routes-1.12.md, solar.io 2026-12-14: "the drone tower and cannon need to be right on key paths to be effective"): an armed structure on every route between neighbouring
 * bases. A route drone tower keeps a margin from the base pad that the rules derive (its reach against the build area), not the band placer's 250; the drone tower count may reach the number of
 * routes no cannon covers; bases are spread to the tower window where no cannon window exists; a structure the finished ground refuses is searched for again. Earlier versions keep their output byte for byte (goldens-1.10.0.json, goldens-1.11.0.json).
 */

/**
 * 1.9.0 (docs/plans/2050-objectives-build.md section 4, solar.io 2026-12-12: "a tower with a circular solar panel array on top ... in the outskirts of the maps"; "on a two person map there should be at
 * least one of each and a 4 player map there should be 2 of each"): the four capturable structures (a misfiring cannon, a drone tower, a war factory and a solar tower) of the palette's `objectives`,
 * placed by `objectives.ts` at stage 10 under the setting `objectives: none | standard` (default `standard`, so a seed made at 1.9.0 differs from the same seed at 1.8.0). The placement draws no random
 * numbers: it is a function of the starts, the lanes, the terrain and the symmetry group. Earlier versions keep their output byte for byte (goldens-1.8.0.json).
 */

/**
 * 1.8.0 (docs/plans/maps-quality.md S1, solar.io 2026-11-13: "The maps need to be much better ... We need more trees"): the same layouts dressed like a real map, with the existing art. Lane floors
 * and base pads are the biome's ground with scattered wear, not brown stripes and discs; a base pad's shelf has an organic outline that always holds the build-list circle, with a cliff
 * on part of its rim only; the trees double and stand as forests, tree lines along roads, hedgerows round farms and framing woods; lakes are basins traced from noise. Earlier versions
 * keep their output byte for byte (goldens-1.7.0.json).
 */

/**
 * 1.7.0 (docs/plans/2050-step6-maps-help-controls.md M1): lane ramps at a fixed grade under the analyser's `laneGrade` bar (the tier is lower than 30 units where the lanes are too short to
 * ramp it) and the supply-near balance of Wild maps. The river work (M2) is deferred to a later version. Earlier versions keep their output byte for byte.
 */

/**
 * 1.6.0 (docs/plans/maps-2050.md 4.11): the settlement buildings. A town, a suburb, a core and a farmstead get the right houses and shops (the art's TownHouse, SuburbRanch, SuburbHouse,
 * RowShop, Farmhouse and Barn) in lots packed along the streets by their real footprints, facing the street; farmsteads build (the house is clear of its lane) with a barn beside the house.
 * The roads and places of 1.5.0 are unchanged; earlier versions keep their output byte for byte.
 */

/**
 * 1.5.0 (docs/plans/maps-2050.md 4.10): roads learned from real US places (docs/research/road-patterns.md). A land-use plan (towns, suburbs, a small core, farmland, forest) shapes a road network
 * whose roads meet at T and 4-way junctions: street lattices in settlements, connectors, farm roads and forest tracks around the lane roads, which are straightened to segments with corners.
 * Buildings stand in the blocks. Earlier versions keep their output byte for byte.
 */

/**
 * 1.4.0 (docs/plans/maps-2050.md 4.9): each base's own supply stands behind it, on the side away from where its lanes and roads leave (solar.io, 2026-10-26: "most RTS games have the starter
 * supply areas in the back away from the enemy. Ours are upfront right on the roads our enemies are coming on"). Earlier versions put the two mains 40 degrees either side of the way to the
 * middle, and keep their output byte for byte.
 */

/**
 * 1.3.0 (docs/plans/maps-2050.md 4.8): layout families. The star of 1.2.0 (bases on a ring, every lane through a hub) is one of six; the others are a ring road with no hub, two fronts
 * facing across a divide, a meandering river valley, corridors between walls, and scattered bases on uneven roads. Older versions ignore `layout` and keep their output byte for byte.
 */
export type Layout = 'star' | 'ring' | 'fronts' | 'valley' | 'corridors' | 'scatter';
export const LAYOUTS: readonly Layout[] = ['star', 'ring', 'fronts', 'valley', 'corridors', 'scatter'];

/** 1.2.0 (docs/plans/maps-2050.md 4.7): bigger bases and size classes, rivers with bridges, lakes and rivers by default, real props. Older versions keep their output byte for byte. */
export const versionAtLeast = (v: string, min: string): boolean => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};
/** The base area of a 1.2.0 map is this many times the radius of the earlier pad (solar.io: "each of the starting areas needs to be 50% larger"; read as radius, see docs/decisions.md). */
export const START_AREA_SCALE = 1.5;
/** The start-area radius factor of a generator version. */
export const startAreaScaleOf = (version: string): number => (versionAtLeast(version, '1.2.0') ? START_AREA_SCALE : 1);
export const BORDER = 30;
export const CELL = 10;

/** Retries (docs/plans/maps-2050.md 4.3 stage 12): 8 for a symmetric map, 32 for Wild. They are counts, never wall-clock, so the result stays a pure function of the inputs. */
export const MAX_ATTEMPTS = 8;
export const MAX_ATTEMPTS_WILD = 32;

/** Playable cells per side of the size presets (MAP-Q1: 2,000 / 2,800 / 3,600 / 4,800 world units square). */
export const SIZE_CELLS = { S: 200, M: 280, L: 360, XL: 480 } as const;
/** 1.2.0: the bases are 1.5 times as wide, so the classes grow to keep room between them: 2,400 / 3,200 / 4,000 / 4,800 world units square. */
export const SIZE_CELLS_V12 = { S: 240, M: 320, L: 400, XL: 480 } as const;

export type ResolvedSettings = Required<Omit<MapGenSettingsV0, 'teams' | 'size' | 'layout' | 'season'>> & {
  teams: number[][] | null; size: keyof typeof SIZE_CELLS | { cells: [number, number] };
  /** 1.3.0: the layout family asked for (`auto` until `chooseLayout` picks one). Earlier versions: always `star`, and the settings they record do not name it. */
  layout: Layout | 'auto';
};

const pick = <T extends string>(v: T | undefined, d: T, all: readonly T[], what: string): T => {
  const r = v ?? d;
  if (!all.includes(r)) throw new Error(`${what} must be one of ${all.join(', ')} (got ${String(r)})`);
  return r;
};

/** Fills every default and refuses what cannot be built, naming the setting. `{ schema, generator, seed }` alone is valid. */
export function resolveSettings(s: MapGenSettingsV0, modern = false, layouts = false, objectives = false): ResolvedSettings {
  if (s.generator !== GENERATOR_ID) throw new Error(`unknown generator "${s.generator}" (this build has ${GENERATOR_ID})`);
  if (!Number.isInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff) throw new Error(`seed ${s.seed} is not a u32`);
  const r: ResolvedSettings = {
    schema: 'gen.mapgen-settings/0', generator: GENERATOR_ID, seed: s.seed,
    players: s.players ?? 2, teams: s.teams ?? null, size: s.size ?? 'S', biome: s.biome ?? 'generic.temperate', symmetry: s.symmetry ?? 'auto',
    relief: s.relief ?? 50, plateaus: s.plateaus ?? 1, cliffs: s.cliffs ?? 40,
    water: pick(s.water, modern ? 'mixed' : 'none', ['none', 'lakes', 'river', 'mixed', 'coast'], 'water'), waterAmount: s.waterAmount ?? 30,
    roads: pick(s.roads, modern ? 'some' : 'none', ['none', 'some', 'many'], 'roads'), resources: pick(s.resources, 'standard', ['low', 'standard', 'high'], 'resources'),
    expansions: s.expansions ?? 2, tech: pick(s.tech, 'none', ['none', 'some', 'many'], 'tech'), density: s.density ?? 50,
    lanes: s.lanes ?? 3, baseExits: s.baseExits ?? 2,
    layout: layouts ? pick(s.layout, 'auto', ['auto', ...LAYOUTS], 'layout') : 'star',
    objectives: objectives ? pick(s.objectives, 'standard', ['none', 'standard'], 'objectives') : 'none',
  };
  if (s.season !== undefined) pick(s.season, 'summer', MAP_SEASONS, 'season'); // look only: checked here, written to the map's meta by the generator, never a part of the resolved settings
  groupNameOf(r.symmetry, r.players); // throws on an impossible pair
  for (const k of ['relief', 'cliffs', 'density', 'waterAmount'] as const) if (!(r[k] >= 0 && r[k] <= 100)) throw new Error(`${k} must be 0..100`);
  if (!Number.isInteger(r.plateaus) || r.plateaus < 0 || r.plateaus > 3) throw new Error('plateaus must be an integer 0..3');
  if (!Number.isInteger(r.expansions) || r.expansions < 0 || r.expansions > 4) throw new Error('expansions must be an integer 0..4');
  if (!Number.isInteger(r.lanes) || r.lanes < 2 || r.lanes > 3) throw new Error('lanes must be 2 or 3 (a centre lane and a flank lane at least)');
  if (!Number.isInteger(r.baseExits) || r.baseExits < 1 || r.baseExits > 3) throw new Error('baseExits must be an integer 1..3');
  if (r.teams !== null) {
    const seen = new Set<number>();
    for (const t of r.teams) for (const p of t) {
      if (!Number.isInteger(p) || p < 1 || p > r.players || seen.has(p)) throw new Error(`teams must list each player 1..${r.players} once (got ${JSON.stringify(r.teams)})`);
      seen.add(p);
    }
    if (seen.size !== r.players) throw new Error(`teams must place all ${r.players} players (got ${JSON.stringify(r.teams)})`);
  }
  return r;
}

export const isWild = (s: Pick<ResolvedSettings, 'symmetry'>): boolean => s.symmetry === 'none';
export const attemptsFor = (s: Pick<ResolvedSettings, 'symmetry'>): number => (isWild(s) ? MAX_ATTEMPTS_WILD : MAX_ATTEMPTS);

export interface Frame {
  cellsX: number; cellsY: number;
  /** Playable world extent. */
  w: number; h: number;
  sx: number; sy: number; border: number;
}

export function frameOf(size: ResolvedSettings['size'], modern = false): Frame {
  const table = modern ? SIZE_CELLS_V12 : SIZE_CELLS;
  const [cellsX, cellsY] = typeof size === 'string' ? [table[size], table[size]] : size.cells;
  if (cellsX !== cellsY) throw new Error('gen.mapgen/1 builds square maps');
  if (!Number.isInteger(cellsX) || cellsX < 80 || cellsX > 640 || cellsX % 8 !== 0) throw new Error(`cells must be a multiple of 8 between 80 and 640 (got ${cellsX})`);
  return { cellsX, cellsY, w: cellsX * CELL, h: cellsY * CELL, sx: cellsX + 1 + 2 * BORDER, sy: cellsY + 1 + 2 * BORDER, border: BORDER };
}

export const sizeClassOf = (size: ResolvedSettings['size']): 'S' | 'M' | 'L' | 'XL' | 'custom' => (typeof size === 'string' ? size : 'custom');

/** World position of sample (i, j). */
export const sampleX = (f: Pick<Frame, 'border'>, i: number): number => (i - f.border) * CELL;
