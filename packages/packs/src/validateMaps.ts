// Validators for the map documents (docs/formats/maps.md). Each document type is described once, as a table in
// mapSchema.ts' vocabulary; the same table renders the JSON Schema files (MAP_SCHEMA_FILES) and tests/mapsSchema.test.ts
// keeps the files on disk equal to the rendering.
import { arr, bool, check, int, lit, nstr, nullable, num, obj, oneOf, path, render, str, tuple, vec, any } from './mapSchema';
import type { T } from './mapSchema';
import type { MapAreaV1, MapIndexV0, MapIndexV1, MapLookV0, MapLookV1, MapV0, MapV1, MapV2, MapV3, RoadTypesV0, TerrainTypesV0, WaterSettingsV0 } from './maps';
import { WEATHER_SNOW_TYPE, checkWeatherSnow } from './validateEnvironment';
import { MAP_SEASONS } from './mapSeason';
import type { ValidationIssue, ValidationResult } from './validate';

export const TIMES_OF_DAY = ['morning', 'afternoon', 'evening', 'night'] as const;
export const MAP_WEATHERS = ['normal', 'snowy'] as const;
export const WATER_AREA_KINDS = ['standing', 'river'] as const;

const withOptional = (props: Record<string, T>, optional: string[]): T => ({ k: 'obj', props, optional });
const tod = oneOf(...TIMES_OF_DAY);
const unmappedList = arr(obj({ key: str, value: any }));
const hexColor = str;
const light = obj({ ambient: vec(3), diffuse: vec(3), direction: vec(3) });
const todMap = (of: T): T => obj(Object.fromEntries(TIMES_OF_DAY.map((t) => [t, of])));

export const MAP_INDEX_TYPE: T = obj({
  schema: lit('gen.maps/0'),
  maps: arr(obj({
    id: { k: 'str', nonEmpty: true }, label: nstr, path, official: bool, skirmish: bool, players: int(0), size: tuple(num, num),
  })),
});

/** gen.maps/1: gen.maps/0 plus the preview, the identity and what a library card shows (docs/plans/maps-2050.md 3.5). */
export const MAP_INDEX_TYPE_V1: T = obj({
  schema: lit('gen.maps/1'),
  maps: arr(obj({
    id: { k: 'str', nonEmpty: true }, label: nstr, path, official: bool, skirmish: bool, players: int(0), size: tuple(num, num),
    preview: nullable(path), logicHash: nstr, author: nstr, sizeClass: nstr, biome: nstr,
  })),
});

/** The fields gen.map/0 and gen.map/1 share (everything but `schema` and `areas`). */
const MAP_PROPS: Record<string, T> = {
  id: { k: 'str', nonEmpty: true },
  label: nstr,
  grid: obj({ samplesX: int(2), samplesY: int(2), cellSize: lit(10), heightStep: lit(0.625), border: int(0) }),
  heights: path,
  cliffs: path,
  boundaries: arr(tuple(int(), int())),
  weather: oneOf(...MAP_WEATHERS),
  players: arr(obj({ name: str, faction: nstr, human: bool, color: nstr })),
  teams: arr(obj({ name: str, player: int(0) })),
  startPositions: arr(vec(3)),
  waypoints: arr(obj({ id: int(), name: str, position: vec(3), labels: arr(str), biDirectional: bool, links: arr(int()) })),
  objects: arr({
    k: 'obj',
    props: {
      object: { k: 'str', nonEmpty: true }, position: vec(3), angle: num, team: nullable(int(0)), name: nstr, health: nullable(num),
      snowModels: nullable(bool), nightModels: nullable(bool), mirror: bool, unmapped: unmappedList,
      /** A prop placement's own uniform scale (MIN_OBJECT_SCALE to MAX_OBJECT_SCALE); absent: 1. */
      scale: num,
    },
    optional: ['scale'],
  }),
  waterAreas: arr(obj({ name: str, kind: oneOf(...WATER_AREA_KINDS), height: num, riverStart: nullable(int(0)), points: arr(vec(3)) })),
  deferred: obj({
    roads: int(0), bridges: int(0), scorches: int(0), lights: int(0), unresolved: arr(obj({ name: str, count: int(0) })), scriptsBytes: int(0),
  }),
  unmapped: unmappedList,
};

export const MAP_TYPE: T = obj({ schema: lit('gen.map/0'), ...MAP_PROPS });

/** gen.map/1 (decision M6-D3): gen.map/0 plus the polygon triggers (`areas`). */
export const MAP_TYPE_V1: T = obj({
  schema: lit('gen.map/1'),
  ...MAP_PROPS,
  areas: arr(obj({ name: { k: 'str', nonEmpty: true }, points: arr(tuple(num, num)), water: bool, river: bool })),
});

/** gen.map/2 (decision M6b-D2): gen.map/1 plus the name of the map's civilian player. */
export const MAP_TYPE_V2: T = obj({
  schema: lit('gen.map/2'),
  ...MAP_PROPS,
  areas: arr(obj({ name: { k: 'str', nonEmpty: true }, points: arr(tuple(num, num)), water: bool, river: bool })),
  civilianPlayer: nstr,
});

/** gen.map/3 (Milestone 3b): gen.map/2 plus the road segments and the bridges. */
export const MAP_TYPE_V3: T = obj({
  schema: lit('gen.map/3'),
  ...MAP_PROPS,
  areas: arr(obj({ name: { k: 'str', nonEmpty: true }, points: arr(tuple(num, num)), water: bool, river: bool })),
  civilianPlayer: nstr,
  roads: arr(obj({ type: { k: 'str', nonEmpty: true }, from: vec(2), to: vec(2), angled: tuple(bool, bool), join: tuple(bool, bool), tight: bool })),
  bridges: arr(obj({ template: { k: 'str', nonEmpty: true }, from: vec(2), to: vec(2), name: nstr, health: nullable(num) })),
});

/** gen.map/4 (docs/plans/maps-2050.md 3.5): gen.map/3 plus `meta`. Nothing in the sim reads it; the map tools and the library do. */
export const MAP_TYPE_V4: T = obj({
  schema: lit('gen.map/4'),
  ...MAP_PROPS,
  areas: arr(obj({ name: { k: 'str', nonEmpty: true }, points: arr(tuple(num, num)), water: bool, river: bool })),
  civilianPlayer: nstr,
  roads: arr(obj({ type: { k: 'str', nonEmpty: true }, from: vec(2), to: vec(2), angled: tuple(bool, bool), join: tuple(bool, bool), tight: bool })),
  bridges: arr(obj({ template: { k: 'str', nonEmpty: true }, from: vec(2), to: vec(2), name: nstr, health: nullable(num) })),
  meta: withOptional({
    title: str, author: str, description: str, sizeClass: str, biome: str, generated: bool,
    lineage: any, logicHash: nstr, lookHash: nstr, sourceHash: nstr, season: oneOf(...MAP_SEASONS),
  }, ['season']),
});

const bridgeModels = obj({ pristine: nullable(path), damaged: nullable(path), reallyDamaged: nullable(path), broken: nullable(path) });
/** `zh-maps/roads.json` (gen.roads/0): the road and bridge templates of Roads.ini. */
export const ROAD_TYPES_TYPE: T = obj({
  schema: lit('gen.roads/0'),
  roads: arr(obj({ id: { k: 'str', nonEmpty: true }, texture: nullable(path), width: num, widthInTexture: num })),
  bridges: arr(obj({
    id: { k: 'str', nonEmpty: true }, scale: num, radarColor: vec(3), models: bridgeModels, minY: nullable(num), maxY: nullable(num),
    towers: obj({ fromLeft: nstr, fromRight: nstr, toLeft: nstr, toRight: nstr }), scaffold: nstr, scaffoldSupport: nstr,
    transitionEffectsHeight: num, numFxPerType: int(0),
  })),
});

/** The fields gen.map-look/0 and gen.map-look/1 share (everything but `schema` and `weather`). */
const MAP_LOOK_PROPS: Record<string, T> = {
  id: { k: 'str', nonEmpty: true },
  cells: path,
  textures: arr(obj({ type: { k: 'str', nonEmpty: true }, tilesAcross: int(1) }), 0, 255),
  cliffUvs: arr(obj({ slot: int(0, 254), uv: vec(8) })),
  timeOfDay: tod,
  lighting: todMap(obj({ terrain: arr(light, 3, 3), objects: arr(light, 3, 3) })),
  shadowColor: nstr,
  water: obj({ minOpacity: num, transparentDepth: num, color: nullable(vec(3)), texture: nullable(path), additive: nullable(bool) }),
  playerColors: arr(hexColor),
  macroTexture: path,
};

export const MAP_LOOK_TYPE: T = obj({ schema: lit('gen.map-look/0'), ...MAP_LOOK_PROPS });

/** gen.map-look/1 (Look milestone, plan 5.4): gen.map-look/0 plus `weather`, the snow block of the map's `map.ini` (null when it sets none). */
export const MAP_LOOK_TYPE_V1: T = obj({ schema: lit('gen.map-look/1'), ...MAP_LOOK_PROPS, weather: nullable(WEATHER_SNOW_TYPE) });

export const TERRAIN_TYPES_TYPE: T = obj({
  schema: lit('gen.terrain-types/0'),
  types: arr(obj({ id: { k: 'str', nonEmpty: true }, texture: nullable(path), tilesAcross: int(0), className: str, blendEdges: bool, restrictConstruction: bool })),
});

export const WATER_TYPE: T = obj({
  schema: lit('gen.water/0'),
  sets: todMap(obj({
    skyTexture: nullable(path), waterTexture: nullable(path), diffuse: vec(4), transparentDiffuse: vec(4), vertexColors: arr(vec(4), 4, 4),
    scrollPerMs: vec(2), skyTexelsPerUnit: num, repeatCount: num,
  })),
  transparency: obj({
    minOpacity: num, transparentDepth: num, standingColor: vec(3), standingTexture: nullable(path), additive: bool, radarColor: vec(3),
  }),
});

/** Schema file name to the type it renders; schemaSync keeps the files on disk equal to `renderMapSchema`. */
export const MAP_SCHEMA_FILES: Readonly<Record<string, { title: string; type: T }>> = {
  'maps.schema.json': { title: 'gen.maps/0: index of the maps in a maps pack', type: MAP_INDEX_TYPE },
  'maps-v1.schema.json': { title: 'gen.maps/1: index of the maps in a maps pack, with previews and identities', type: MAP_INDEX_TYPE_V1 },
  'map.schema.json': { title: 'gen.map/0: the logic of one map', type: MAP_TYPE },
  'map-v1.schema.json': { title: 'gen.map/1: the logic of one map, with polygon triggers', type: MAP_TYPE_V1 },
  'map-v2.schema.json': { title: 'gen.map/2: the logic of one map, with polygon triggers and the civilian player', type: MAP_TYPE_V2 },
  'map-v3.schema.json': { title: 'gen.map/3: the logic of one map, with polygon triggers, the civilian player, road segments and bridges', type: MAP_TYPE_V3 },
  'map-v4.schema.json': { title: 'gen.map/4: gen.map/3 plus the metadata block of the map tools', type: MAP_TYPE_V4 },
  'roads.schema.json': { title: 'gen.roads/0: road and bridge templates (maps pack)', type: ROAD_TYPES_TYPE },
  'map-look.schema.json': { title: 'gen.map-look/0: the appearance of one map', type: MAP_LOOK_TYPE },
  'map-look-v1.schema.json': { title: 'gen.map-look/1: the appearance of one map, with its snow', type: MAP_LOOK_TYPE_V1 },
  'terrain-types.schema.json': { title: 'gen.terrain-types/0: terrain texture types (skin pack)', type: TERRAIN_TYPES_TYPE },
  'water.schema.json': { title: 'gen.water/0: water settings (skin pack)', type: WATER_TYPE },
};

export function renderMapSchema(file: string): string {
  const entry = MAP_SCHEMA_FILES[file];
  if (!entry) throw new Error(`no map schema named ${file}`);
  return `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: entry.title, ...render(entry.type) }, null, 2)}\n`;
}

function run<V>(type: T, v: unknown, extra: (doc: any, out: ValidationIssue[]) => void): ValidationResult<V> {
  const errors: ValidationIssue[] = [];
  if (check(v, type, '$', errors)) extra(v, errors);
  return errors.length === 0 ? { ok: true, errors: [], value: v as V } : { ok: false, errors };
}

const HEX = /^#[0-9a-f]{6}$/;

/** An index, schema `gen.maps/0` or `gen.maps/1` (a /1 document also satisfies `MapIndexV0`; `upgradeMapIndexV0` makes the /1 of a /0). */
export function validateMapIndex(v: unknown): ValidationResult<MapIndexV0> {
  const isV1 = typeof v === 'object' && v !== null && (v as { schema?: unknown }).schema === 'gen.maps/1';
  return run<MapIndexV0>(isV1 ? MAP_INDEX_TYPE_V1 : MAP_INDEX_TYPE, v, (d: MapIndexV0, out) => {
    for (let i = 1; i < d.maps.length; i++) {
      if (d.maps[i]!.id <= d.maps[i - 1]!.id) out.push({ path: `$.maps[${i}].id`, message: `ids must be unique and sorted; "${d.maps[i]!.id}" follows "${d.maps[i - 1]!.id}"` });
    }
  });
}

/** gen.maps/0 -> gen.maps/1: the same entries with the new fields null (a converted Zero Hour map has no preview, author or identity). Pure. */
export function upgradeMapIndexV0(index: MapIndexV0): MapIndexV1 {
  return { schema: 'gen.maps/1', maps: index.maps.map((m) => ({ ...m, preview: null, logicHash: null, author: null, sizeClass: null, biome: null, ...(m as Partial<MapIndexV1['maps'][number]>) })) };
}

/** One `map.json`, schema `gen.map/0` .. `gen.map/4` (a later document also satisfies `MapV0`; `mapAreasOf` reads its areas). */
export function validateMap(v: unknown): ValidationResult<MapV0> {
  const schema = typeof v === 'object' && v !== null ? (v as { schema?: unknown }).schema : undefined;
  const isV4 = schema === 'gen.map/4';
  const isV3 = schema === 'gen.map/3' || isV4;
  const isV2 = schema === 'gen.map/2' || isV3;
  const isV1 = schema === 'gen.map/1' || isV2;
  return run<MapV0>(isV4 ? MAP_TYPE_V4 : isV3 ? MAP_TYPE_V3 : isV2 ? MAP_TYPE_V2 : isV1 ? MAP_TYPE_V1 : MAP_TYPE, v, (d: MapV0, out) => {
    if (isV3) {
      const m3 = d as unknown as MapV3;
      m3.roads.forEach((r, i) => { if (!isV4 && !r.type.startsWith('zh.')) out.push({ path: `$.roads[${i}].type`, message: 'expected a template id of roads.json' }); });
      m3.bridges.forEach((b, i) => {
        if (!isV4 && !b.template.startsWith('zh.')) out.push({ path: `$.bridges[${i}].template`, message: 'expected a template id of roads.json' });
        if (b.from[0] === b.to[0] && b.from[1] === b.to[1]) out.push({ path: `$.bridges[${i}].to`, message: 'a bridge needs two different end points' });
      });
    }
    if (isV2) {
      const civilian = (d as unknown as MapV2).civilianPlayer;
      if (civilian !== null && !d.players.some((p) => p.name === civilian)) out.push({ path: '$.civilianPlayer', message: `"${civilian}" is not a player of the map` });
    }
    if (isV1) {
      const areas = (d as unknown as MapV1).areas;
      const seen = new Set<string>();
      areas.forEach((a, i) => {
        if (seen.has(a.name)) out.push({ path: `$.areas[${i}].name`, message: `duplicate area "${a.name}"` });
        seen.add(a.name);
        if (a.points.length < 3) out.push({ path: `$.areas[${i}].points`, message: 'a polygon needs at least 3 points' });
        if (a.river && !a.water) out.push({ path: `$.areas[${i}].river`, message: 'a river is a water area' });
      });
    }
    d.teams.forEach((t, i) => { if (t.player >= d.players.length) out.push({ path: `$.teams[${i}].player`, message: `player ${t.player} does not exist (${d.players.length} players)` }); });
    d.objects.forEach((o, i) => { if (o.team !== null && o.team >= d.teams.length) out.push({ path: `$.objects[${i}].team`, message: `team ${o.team} does not exist (${d.teams.length} teams)` }); });
    d.players.forEach((p, i) => { if (p.color !== null && !HEX.test(p.color)) out.push({ path: `$.players[${i}].color`, message: 'expected #rrggbb' }); });
    d.waterAreas.forEach((w, i) => { if ((w.kind === 'river') !== (w.riverStart !== null)) out.push({ path: `$.waterAreas[${i}].riverStart`, message: 'set exactly for rivers' }); });
  });
}

/** One `look.json`, schema `gen.map-look/0` or `gen.map-look/1` (a v1 document also satisfies `MapLookV0`; `mapWeatherOf` reads its snow). */
export function validateMapLook(v: unknown): ValidationResult<MapLookV0> {
  const isV1 = typeof v === 'object' && v !== null && (v as { schema?: unknown }).schema === 'gen.map-look/1';
  return run<MapLookV0>(isV1 ? MAP_LOOK_TYPE_V1 : MAP_LOOK_TYPE, v, (d: MapLookV0, out) => {
    d.cliffUvs.forEach((c, i) => { if (c.slot >= d.textures.length) out.push({ path: `$.cliffUvs[${i}].slot`, message: `slot ${c.slot} is not a texture slot (${d.textures.length} slots)` }); });
    d.playerColors.forEach((c, i) => { if (!HEX.test(c)) out.push({ path: `$.playerColors[${i}]`, message: 'expected #rrggbb' }); });
    const weather = (d as unknown as Partial<MapLookV1>).weather;
    if (isV1 && weather) checkWeatherSnow('$.weather', weather, out);
  });
}

/** The snow of a map-look document: `weather` of a gen.map-look/1 file, none for a gen.map-look/0 file (the v0 -> v1 converter is "add `weather: null`"). */
export function mapWeatherOf(look: MapLookV0): MapLookV1['weather'] {
  return (look as unknown as Partial<MapLookV1>).weather ?? null;
}

/** gen.map-look/0 -> gen.map-look/1 without game data: the same document with `weather: null` (a re-import by WP-C fills it from `map.ini`). Pure. */
export function upgradeMapLookV0(look: MapLookV0): MapLookV1 {
  const w = mapWeatherOf(look);
  return { ...look, schema: 'gen.map-look/1', weather: w === null ? null : { ...w } };
}

/** `zh-maps/roads.json`: unique template ids; a bridge's models and towers are paths and ids the pack resolves. */
export function validateRoadTypes(v: unknown): ValidationResult<RoadTypesV0> {
  return run<RoadTypesV0>(ROAD_TYPES_TYPE, v, (d: RoadTypesV0, out) => {
    const seen = new Set<string>();
    d.roads.forEach((r, i) => { if (seen.has(r.id)) out.push({ path: `$.roads[${i}].id`, message: `duplicate road type "${r.id}"` }); seen.add(r.id); });
    const seenB = new Set<string>();
    d.bridges.forEach((b, i) => { if (seenB.has(b.id)) out.push({ path: `$.bridges[${i}].id`, message: `duplicate bridge template "${b.id}"` }); seenB.add(b.id); });
    d.bridges.forEach((b, i) => { if (b.scale <= 0) out.push({ path: `$.bridges[${i}].scale`, message: 'must be positive' }); });
  });
}

export function validateTerrainTypes(v: unknown): ValidationResult<TerrainTypesV0> {
  return run<TerrainTypesV0>(TERRAIN_TYPES_TYPE, v, (d: TerrainTypesV0, out) => {
    const seen = new Set<string>();
    d.types.forEach((t, i) => { if (seen.has(t.id)) out.push({ path: `$.types[${i}].id`, message: `duplicate terrain type "${t.id}"` }); seen.add(t.id); });
  });
}

export function validateWaterSettings(v: unknown): ValidationResult<WaterSettingsV0> {
  return run<WaterSettingsV0>(WATER_TYPE, v, () => undefined);
}

/** The polygon triggers of a map document: `areas` of a gen.map/1 file, none for a gen.map/0 file (the v0 -> v1 converter is "add an empty list"). */
export function mapAreasOf(map: MapV0): readonly MapAreaV1[] {
  return (map as Partial<MapV1>).areas ?? [];
}

/** gen.map/0 -> gen.map/1 without game data: the same document with `areas: []` (a re-import fills them). Pure. */
export function upgradeMapV0(map: MapV0): MapV1 {
  return { ...map, schema: 'gen.map/1', areas: [...mapAreasOf(map)].map((a) => ({ ...a })) };
}

/**
 * gen.map/1 -> gen.map/2 without game data (decision M6b-D2): the same document with `civilianPlayer`. A map file does not say which of its players is the
 * civilian one (that is a fact of the ruleset's factions, and the packs know no Zero Hour names), so the caller supplies the test: the importer passes the one
 * for its civilian faction. With no test, or when no player matches, `civilianPlayer` is null. The first match wins. Pure.
 */
export function upgradeMapV1(map: MapV0, isCivilian?: (player: MapV0['players'][number]) => boolean): MapV2 {
  const found = isCivilian === undefined ? undefined : map.players.find(isCivilian);
  return { ...map, schema: 'gen.map/2', areas: [...mapAreasOf(map)].map((a) => ({ ...a })), civilianPlayer: found === undefined ? null : found.name };
}

/** gen.map/2 -> gen.map/3 without game data: the same document with empty `roads` and `bridges` (a re-import fills them). Pure. */
export function upgradeMapV2(map: MapV0): MapV3 {
  const v2 = map as Partial<MapV2>;
  return { ...map, schema: 'gen.map/3', areas: [...mapAreasOf(map)].map((a) => ({ ...a })), civilianPlayer: v2.civilianPlayer ?? null, roads: [], bridges: [] };
}
