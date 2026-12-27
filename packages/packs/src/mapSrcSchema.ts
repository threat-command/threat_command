// JSON Schema files and validators of the map tools' documents (docs/plans/maps-2050.md 3 and 4): `gen.map-src/0`, `gen.mapgen-settings/0`, `gen.map-palette/0`, `gen.map-biome/0`,
// `gen.map-report/0`, `gen.map-share/0` and `gen.map-library/0`. As for the map pack documents (validateMaps.ts), each is described once as a table in mapSchema.ts' vocabulary; the
// same table checks a document and renders the file in ../schemas, and tests/mapSrcSchema.test.ts keeps the files equal to the rendering.
//
// `validateMapSrc` (validateMapSrc.ts) is the full validator of a source document (it also checks references and geometry); `validateMapSrcShape` here is the shape alone, the
// part a JSON Schema can say.

import { arr, bool, check, int, lit, nstr, nullable, num, obj, oneOf, render, str, tuple, any } from './mapSchema';
import type { T } from './mapSchema';
import type { MapBiomeV0, MapGenSettingsV0, MapLibraryV0, MapPaletteV0, MapReportV0, MapShareV0, MapSrcV0 } from './mapSrc';
import { TIMES_OF_DAY, MAP_WEATHERS } from './validateMaps';
import { MAX_MAP_DECALS, MAX_STRIP_POINTS } from './mapDecals';
import { MAX_MAP_DECOR } from './mapDecor';
import { MAP_SEASONS } from './mapSeason';
import type { ValidationIssue, ValidationResult } from './validate';

const pt = tuple(num, num);
const ne: T = { k: 'str', nonEmpty: true };
const withOptional = (props: Record<string, T>, optional: string[]): T => ({ k: 'obj', props, optional });
const rec = (of: T): T => ({ k: 'rec', of });

export const MAP_SRC_TYPE: T = withOptional({
  schema: lit('gen.map-src/0'),
  meta: withOptional({
    id: ne, title: str, author: str, description: str, game: str,
    requires: obj({ palette: str, world: nstr }),
    sizeClass: oneOf('S', 'M', 'L', 'XL', 'custom'), biome: str,
    timeOfDay: oneOf(...TIMES_OF_DAY), weather: oneOf(...MAP_WEATHERS), season: oneOf(...MAP_SEASONS),
    lineage: obj({ generator: nullable(withOptional({ generator: str, version: str, settings: any, objectiveRoutes: arr({ k: 'or', of: [
      obj({ uid: ne, role: oneOf('cannon', 'droneTower'), status: lit('routeSite'), from: int(1, 8), to: int(1, 8), floor: num, coverage: num, roadCoverage: num }),
      obj({ uid: ne, role: oneOf('cannon', 'droneTower'), status: lit('noRouteSite'), reason: ne }),
    ] }, 0, 16) }, ['objectiveRoutes'])), from: nullable(obj({ id: str, logicHash: str })) }),
  }, ['season']),
  grid: obj({ samplesX: int(2), samplesY: int(2), border: int(0) }),
  textures: arr(obj({ type: ne, tilesAcross: int(1) }), 1, 254),
  players: arr(obj({ start: pt, team: nullable(int(0)) }), 1, 8),
  objects: arr(withOptional({ uid: ne, template: ne, pos: pt, z: num, angle: num, owner: str, name: nstr, waterLocked: bool, scale: num }, ['waterLocked', 'scale'])),
  water: arr(withOptional({ uid: ne, kind: oneOf('standing', 'river'), height: num, points: arr(pt, 3), riverStart: int(0), flow: obj({ centerline: arr(pt, 2), width: num, closed: bool }) }, ['riverStart', 'flow'])),
  roads: arr(obj({ uid: ne, type: ne, points: arr(pt, 2), tight: bool })),
  bridges: arr(withOptional({ uid: ne, template: ne, from: pt, to: pt, name: nstr, overpass: bool }, ['overpass'])),
  ai: obj({
    auto: bool,
    paths: arr(obj({ label: str, target: int(1), points: arr(pt, 2), locked: bool })),
    areas: arr(obj({ name: ne, points: arr(pt, 3), locked: bool })),
    lanes: arr(obj({ role: str, target: int(1), points: arr(pt, 2) })),
  }),
  lighting: { k: 'null' },
  decals: arr({ k: 'or', of: [
    obj({ uid: ne, kind: ne, pos: pt, angle: num, size: pt, alpha: num }),
    obj({ uid: ne, kind: ne, points: arr(pt, 2, MAX_STRIP_POINTS), width: num, alpha: num }),
  ] }, 0, MAX_MAP_DECALS),
  decor: arr(withOptional({ uid: ne, template: ne, pos: pt, angle: num, scale: num }, ['scale']), 0, MAX_MAP_DECOR),
}, ['decals', 'decor']);

export const MAPGEN_SETTINGS_TYPE: T = withOptional({
  schema: lit('gen.mapgen-settings/0'), generator: ne, seed: int(0, 0xffffffff),
  players: int(2, 8), teams: nullable(arr(arr(int(1, 8)))),
  size: { k: 'or', of: [oneOf('S', 'M', 'L', 'XL'), obj({ cells: tuple(int(8), int(8)) })] },
  biome: str, symmetry: oneOf('auto', 'rotate', 'mirror-x', 'mirror-y', 'mirror-diag', 'mirror-xy', 'none'),
  relief: int(0, 100), plateaus: int(0, 3), cliffs: int(0, 100),
  water: oneOf('none', 'lakes', 'river', 'mixed', 'coast'), waterAmount: int(0, 100),
  roads: oneOf('none', 'some', 'many'), resources: oneOf('low', 'standard', 'high'),
  expansions: int(0, 4), tech: oneOf('none', 'some', 'many'), density: int(0, 100), lanes: int(2, 3), baseExits: int(1, 3),
  layout: oneOf('auto', 'star', 'ring', 'fronts', 'valley', 'corridors', 'scatter'), objectives: oneOf('none', 'standard'),
  season: oneOf(...MAP_SEASONS),
}, ['players', 'teams', 'size', 'biome', 'symmetry', 'relief', 'plateaus', 'cliffs', 'water', 'waterAmount', 'roads', 'resources', 'expansions', 'tech', 'density', 'lanes', 'baseExits', 'layout', 'objectives', 'season']);

export const MAP_PALETTE_TYPE: T = withOptional({
  schema: lit('gen.map-palette/0'), id: ne,
  starts: obj({ buildListRadius: num }),
  supply: obj({ main: ne, expansion: ne, value: num }),
  tech: arr(obj({ role: ne, template: ne })),
  objectives: obj({ cannon: ne, droneTower: ne, factory: ne, solar: ne }),
  // slice O6g: the rules' view of the structures (max weapon range and body geometry per role), optional so an older palette stays valid
  objectiveRules: obj({
    range: rec(num),
    geometry: rec(obj({ shape: oneOf('sphere', 'cylinder', 'box'), majorRadius: num, minorRadius: num, height: num })),
  }),
  garrisons: rec(ne),
  props: rec(arr(withOptional({ class: ne, templates: arr(ne, 1), blocking: bool, radius: num, share: num }, ['radius', 'share']))),
  ai: obj({ labels: obj({ center: ne, flank: ne, backdoor: ne }) }),
  biomes: arr(ne),
}, ['objectives', 'objectiveRules', 'garrisons']);

export const MAP_BIOME_TYPE: T = withOptional({
  schema: lit('gen.map-biome/0'), id: ne,
  ground: arr(obj({ type: ne, tilesAcross: int(1) }), 1),
  worn: obj({ type: ne, tilesAcross: int(1) }), rock: obj({ type: ne, tilesAcross: int(1) }),
  baseLevel: num, road: ne, roadPaved: ne, laneGradeMax: num, shore: obj({ type: ne, tilesAcross: int(1) }),
}, ['road', 'roadPaved', 'laneGradeMax', 'shore']);

const finding = obj({ code: ne, severity: oneOf('error', 'warning'), message: str, pos: nullable(pt) });
const objRoles = (t: T): T => obj({ cannon: t, droneTower: t, factory: t, solar: t });
export const MAP_REPORT_TYPE: T = withOptional({
  schema: lit('gen.map-report/0'), logicHash: str,
  errors: arr(finding), warnings: arr(finding),
  perStart: arr(obj({
    start: int(1), enemyDistance: arr(num), supplyDistances: arr(num), baseArea: int(0),
    routes: arr(obj({ to: int(1), count: int(0), narrowest: arr(num), lengths: arr(num) })),
    techDistance: nullable(num), supplyNear: int(0), contested: num,
  })),
  symmetryResidual: nullable(num),
  timings: rec(num),
  generator: nullable(obj({ attempt: int(0), attempts: int(1) })),
  objectives: withOptional({
    counts: objRoles(int(0)), nearest: objRoles(arr(nullable(num))), spread: objRoles(nullable(num)), padGap: objRoles(nullable(num)), outskirts: nullable(num),
    instances: arr(withOptional({
      role: oneOf('cannon', 'droneTower', 'factory', 'solar'), pos: pt, angle: num,
      routeCoverage: arr(obj({ from: int(1), to: int(1), coverage: nullable(num), distance: nullable(num) })),
      roadCoverage: num,
    }, ['angle', 'routeCoverage', 'roadCoverage'])),
    garrison: withOptional({ count: int(0), nearest: arr(nullable(num)), padGap: nullable(num), spread: nullable(num), perStart: arr(int(0)) }, ['perStart']),
  }, ['garrison']),
}, ['objectives']);

export const MAP_SHARE_TYPE: T = obj({
  schema: lit('gen.map-share/0'), id: ne, title: str, author: str, logicHash: ne, sourceHash: ne, engineMin: str,
  requires: obj({ palette: str, world: nstr }),
});

export const MAP_LIBRARY_TYPE: T = obj({
  schema: lit('gen.map-library/0'),
  maps: rec(obj({ title: str, logicHash: str, sourceHash: str, updatedAt: str })),
});

export const MAP_SRC_SCHEMA_FILES: Readonly<Record<string, { title: string; type: T }>> = {
  'map-src.schema.json': { title: 'gen.map-src/0: the source document of a map (map.json of a source folder)', type: MAP_SRC_TYPE },
  'mapgen-settings.schema.json': { title: 'gen.mapgen-settings/0: the settings of the map generator', type: MAPGEN_SETTINGS_TYPE },
  'map-palette.schema.json': { title: 'gen.map-palette/0: a game\'s roles for the map tools', type: MAP_PALETTE_TYPE },
  'map-biome.schema.json': { title: 'gen.map-biome/0: the terrain types a generator biome paints with', type: MAP_BIOME_TYPE },
  'map-report.schema.json': { title: 'gen.map-report/0: the analyser\'s findings for a map', type: MAP_REPORT_TYPE },
  'map-share.schema.json': { title: 'gen.map-share/0: the manifest of a .tcmap file', type: MAP_SHARE_TYPE },
  'map-library.schema.json': { title: 'gen.map-library/0: the index of a player\'s map library', type: MAP_LIBRARY_TYPE },
};

export function renderMapSrcSchema(file: string): string {
  const entry = MAP_SRC_SCHEMA_FILES[file];
  if (!entry) throw new Error(`no map-tools schema named ${file}`);
  return `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: entry.title, ...render(entry.type) }, null, 2)}\n`;
}

function run<V>(type: T, v: unknown, extra: (doc: V, out: ValidationIssue[]) => void = () => undefined): ValidationResult<V> {
  const errors: ValidationIssue[] = [];
  if (check(v, type, '$', errors)) extra(v as V, errors);
  return errors.length === 0 ? { ok: true, errors: [], value: v as V } : { ok: false, errors };
}

/** The shape of a `gen.map-src/0` document (what its JSON Schema says). Use `validateMapSrc` for a source about to be compiled. */
export const validateMapSrcShape = (v: unknown): ValidationResult<MapSrcV0> => run<MapSrcV0>(MAP_SRC_TYPE, v);
export const validateMapGenSettings = (v: unknown): ValidationResult<MapGenSettingsV0> => run<MapGenSettingsV0>(MAPGEN_SETTINGS_TYPE, v);
export const validateMapPalette = (v: unknown): ValidationResult<MapPaletteV0> => run<MapPaletteV0>(MAP_PALETTE_TYPE, v);
export const validateMapBiome = (v: unknown): ValidationResult<MapBiomeV0> => run<MapBiomeV0>(MAP_BIOME_TYPE, v);
export const validateMapReport = (v: unknown): ValidationResult<MapReportV0> => run<MapReportV0>(MAP_REPORT_TYPE, v);
export const validateMapShare = (v: unknown): ValidationResult<MapShareV0> => run<MapShareV0>(MAP_SHARE_TYPE, v, (d, out) => {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(d.id)) out.push({ path: '$.id', message: 'must match ^[a-z0-9][a-z0-9._-]*$' });
  if (!/^[0-9a-f]{64}$/.test(d.logicHash)) out.push({ path: '$.logicHash', message: 'not a SHA-256 hex digest' });
  if (!/^[0-9a-f]{64}$/.test(d.sourceHash)) out.push({ path: '$.sourceHash', message: 'not a SHA-256 hex digest' });
});
export const validateMapLibrary = (v: unknown): ValidationResult<MapLibraryV0> => run<MapLibraryV0>(MAP_LIBRARY_TYPE, v);
