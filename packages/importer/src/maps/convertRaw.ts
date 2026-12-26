import { encodePngRaw } from '@threat-command/formats';
import type { CsfTable, Deflate, RawLight, RawMap } from '@threat-command/formats';
import { formatIssues, stableJson, upgradeMapV1, validateMap, validateMapLook } from '@threat-command/packs';
import type { LightV0, MapLookV0, MapV0, MapV1, MapV3, TimeOfDayV0, WaterSettingsV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { diagInfo, diagWarning } from '../diagnostics';
import { convertCells } from './cells';
import { convertAreas } from './areas';
import { cliffGrid, northFirst } from './cliffs';
import { civilianTest } from './civilian';
import { DictView } from './dict';
import { f32 } from './floats';
import { ZERO_HOUR_PACK_LAYOUT } from '../packLayout';
import { convertObjects } from './objects';
import type { ObjectLookup, RoadLookup } from './objects';
import { convertPlayers } from './players';
import type { FactionTable } from './players';
import { findTerrain } from './terrainTypes';
import type { TerrainDef } from './terrainTypes';
import type { MapIniOverride } from './water';

/*
 * One decoded map (`RawMap`) -> the files of its map pack entry (plan sections 4.3 and 6.3). Pure: everything it needs from
 * the game data comes in through `RawMapContext`, so tests drive it with hand-built `RawMap` values.
 */

export const MAPS_PACK_ID = ZERO_HOUR_PACK_LAYOUT.maps;
export const TIMES_OF_DAY: readonly TimeOfDayV0[] = ['morning', 'afternoon', 'evening', 'night'];

/** Folder name lowercased, anything outside [a-z0-9_-] (spaces included) as '-': 'Tournament Desert' -> 'tournament-desert'. */
export function slugOf(folder: string): string {
  return folder.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'map';
}
export const mapIdOf = (folder: string): string => `zh.${slugOf(folder)}`;

export interface RawMapContext {
  folder: string;
  text: CsfTable | null;
  terrainDefs: readonly TerrainDef[];
  objects: ObjectLookup;
  /** which names of the map's road and bridge points are templates of Roads.ini; absent: none (roads and bridges are counted as skipped) */
  roads?: RoadLookup;
  factions: FactionTable;
  /** the skin's `WaterTransparency` (the default a map's own settings override) */
  waterDefaults: WaterSettingsV0['transparency'];
  mapIni: MapIniOverride;
  /** pack path of a texture for a name in the map's own water settings; null when it cannot be resolved */
  waterTexture: (name: string) => string | null;
  /** pack path (in the skin) of the macro/light-map texture */
  macroTexture: string;
  deflate?: Deflate;
}

export interface RawConversion {
  id: string;
  slug: string;
  map: MapV3;
  look: MapLookV0;
  /** pack-qualified: 'zh-maps/maps/<slug>/map.json', ..., height.png, cells.png, cliffs.png */
  files: Map<string, Uint8Array>;
  objectIds: string[];
  /** `Terrain` definitions used by the map's texture slots, in slot order */
  usedTerrain: TerrainDef[];
  diagnostics: Diagnostic[];
  stats: {
    cells: ReturnType<typeof convertCells>['stats'];
    cliffCells: number;
    cliffsDerived: boolean;
    objects: number;
    waterAreas: number;
    areas: number;
    roads: number;
    bridges: number;
  };
}

const enc = new TextEncoder();
const light = (l: RawLight | undefined): LightV0 => ({
  ambient: (l?.ambient ?? [0, 0, 0]).map(f32) as LightV0['ambient'],
  diffuse: (l?.diffuse ?? [0, 0, 0]).map(f32) as LightV0['diffuse'],
  direction: (l?.lightPos ?? [0, 0, -1]).map(f32) as LightV0['direction'],
});

export function convertRawMap(raw: RawMap, ctx: RawMapContext): RawConversion {
  const slug = slugOf(ctx.folder);
  const id = `zh.${slug}`;
  const dir = `maps/${slug}`;
  const diagnostics: Diagnostic[] = [];
  const hm = raw.heightMap;
  const deflateOpt = ctx.deflate ? { deflate: ctx.deflate } : undefined;

  // ── terrain ──────────────────────────────────────────────────────────────
  const defOf = (className: string): TerrainDef | undefined => findTerrain(ctx.terrainDefs, className);
  const cells = convertCells(raw, (c) => defOf(c) !== undefined);
  diagnostics.push(...cells.diagnostics);
  const usedTerrain: TerrainDef[] = [];
  const textures: MapLookV0['textures'] = cells.textures.map((t) => {
    const def = defOf(t.name);
    if (def && !usedTerrain.includes(def)) usedTerrain.push(def);
    return { type: `zh.${def ? def.name : t.name}`, tilesAcross: Math.max(1, t.tilesAcross) };
  });

  const heightsPng = encodePngRaw({ width: hm.width, height: hm.height, channels: 1, bitDepth: 8, data: northFirst(hm.data, hm.width, hm.height) }, deflateOpt);
  const cellsPng = encodePngRaw({ width: cells.width, height: cells.height, channels: 4, bitDepth: 16, data: cells.pixels }, deflateOpt);
  const cliffs = cliffGrid(raw);
  const cliffsPng = encodePngRaw({ width: hm.width, height: hm.height, channels: 1, bitDepth: 8, data: northFirst(cliffs.mask, hm.width, hm.height) }, deflateOpt);
  if (cliffs.derived) diagnostics.push(diagInfo('cliffs-derived', `BlendTileData version ${raw.blendTiles.version} stores no cliff bits; they are derived from the heights as EA does`));

  // ── world dict, players, objects, water ─────────────────────────────────
  const world = new DictView(raw.worldInfo);
  const mapName = world.string('mapName');
  const label = mapName === undefined ? null : (ctx.text?.get(mapName) ?? null);
  if (mapName !== undefined && ctx.text && label === null) diagnostics.push(diagWarning('missing-label', `no string for ${mapName}`));
  const weather: MapV0['weather'] = world.int('weather') === 1 ? 'snowy' : 'normal';

  const pl = convertPlayers(raw, ctx.factions);
  diagnostics.push(...pl.diagnostics);
  const ob = convertObjects(raw, ctx.objects, pl.teamIndex, ctx.roads);
  diagnostics.push(...ob.diagnostics);

  const waterAreas: MapV0['waterAreas'] = raw.polygons.filter((p) => p.isWater).map((p) => ({
    name: p.name,
    kind: p.isRiver ? 'river' : 'standing',
    height: f32(p.points[0]?.[2] ?? 0), // EA's getWaterHeight: point 0's z
    riverStart: p.isRiver ? p.riverStart : null,
    points: p.points.map((q) => [f32(q[0]), f32(q[1]), f32(q[2])] as [number, number, number]),
  }));

  const areas = convertAreas(raw);
  diagnostics.push(...areas.diagnostics);
  const map1: MapV1 = {
    schema: 'gen.map/1',
    id,
    label,
    grid: { samplesX: hm.width, samplesY: hm.height, cellSize: 10, heightStep: 0.625, border: hm.border },
    heights: `${dir}/height.png`,
    cliffs: `${dir}/cliffs.png`,
    boundaries: hm.boundaries.map(([x, y]) => [x, y] as [number, number]),
    weather,
    players: pl.players,
    teams: pl.teams,
    startPositions: ob.startPositions,
    waypoints: ob.waypoints,
    objects: ob.objects,
    waterAreas,
    deferred: ob.deferred,
    unmapped: world.rest(new Set(['mapname', 'weather'])),
    areas: areas.areas,
  };
  // gen.map/2 (M6b-D2): the same document plus the name of the civilian player, found through the faction's side
  const map2 = upgradeMapV1(map1, civilianTest(ctx.factions));
  // gen.map/3 (Milestone 3b): the same document plus the road segments and bridges
  const map: MapV3 = { ...map2, schema: 'gen.map/3', roads: ob.roads, bridges: ob.bridges };

  // ── look ────────────────────────────────────────────────────────────────
  const lt = raw.lighting;
  const todIndex = lt.timeOfDay - 1;
  if (todIndex < 0 || todIndex > 3) diagnostics.push(diagWarning('bad-time-of-day', `time of day ${lt.timeOfDay} is not 1..4; morning is used`));
  const lighting = {} as MapLookV0['lighting'];
  TIMES_OF_DAY.forEach((name, i) => {
    lighting[name] = {
      terrain: [0, 1, 2].map((k) => light(lt.terrain[i]?.[k])),
      objects: [0, 1, 2].map((k) => light(lt.objects[i]?.[k])),
    };
  });
  const ov = ctx.mapIni;
  const overrideTexture = ov.textureName === null ? null : ctx.waterTexture(ov.textureName);
  const base: MapLookV0 = {
    schema: 'gen.map-look/0',
    id,
    cells: `${dir}/cells.png`,
    textures,
    cliffUvs: cells.cliffUvs,
    timeOfDay: TIMES_OF_DAY[todIndex >= 0 && todIndex <= 3 ? todIndex : 0]!,
    lighting,
    shadowColor: lt.shadowColor === null ? null : `#${(lt.shadowColor >>> 0).toString(16).padStart(8, '0')}`,
    water: {
      minOpacity: ov.minOpacity ?? ctx.waterDefaults.minOpacity,
      transparentDepth: ov.transparentDepth ?? ctx.waterDefaults.transparentDepth,
      color: ov.color,
      texture: overrideTexture,
      additive: ov.additive,
    },
    playerColors: pl.playerColors,
    macroTexture: ctx.macroTexture,
  };
  // a map.ini `Weather` block (snow or rain) makes the look a gen.map-look/1 document (Look milestone WP-C); the others stay /0 and read as weather null
  // (a v1 document satisfies MapLookV0 and `mapWeatherOf` reads the snow from it)
  const look: MapLookV0 = ov.weather === null ? base : ({ ...base, schema: 'gen.map-look/1', weather: ov.weather } as unknown as MapLookV0);
  const ignored = Object.entries(ov.ignored);
  if (ignored.length > 0) diagnostics.push(diagInfo('map-ini-not-imported', `map.ini blocks not imported: ${ignored.map(([k, n]) => `${k} x${n}`).join(', ')}`));

  for (const [name, doc, validate] of [['map.json', map, validateMap], ['look.json', look, validateMapLook]] as const) {
    const r = validate(doc);
    if (!r.ok) throw new Error(`${dir}/${name} is invalid:\n${formatIssues(r.errors)}`);
  }

  const files = new Map<string, Uint8Array>([
    [`${MAPS_PACK_ID}/${dir}/map.json`, enc.encode(stableJson(map))],
    [`${MAPS_PACK_ID}/${dir}/look.json`, enc.encode(stableJson(look))],
    [`${MAPS_PACK_ID}/${dir}/height.png`, heightsPng],
    [`${MAPS_PACK_ID}/${dir}/cells.png`, cellsPng],
    [`${MAPS_PACK_ID}/${dir}/cliffs.png`, cliffsPng],
  ]);
  return {
    id, slug, map, look, files, objectIds: ob.objectIds, usedTerrain, diagnostics,
    stats: { cells: cells.stats, cliffCells: cliffs.count, cliffsDerived: cliffs.derived, objects: ob.objects.length, waterAreas: waterAreas.length, areas: areas.areas.length, roads: ob.roads.length, bridges: ob.bridges.length },
  };
}

/** Playable extent for the index: the first boundary in cells x 10 world units (the whole grid minus borders when there is none). */
export function playableSize(grid: { samplesX: number; samplesY: number; border: number }, boundaries: readonly (readonly [number, number])[]): [number, number] {
  const b = boundaries[0];
  return b ? [b[0] * 10, b[1] * 10] : [(grid.samplesX - 1 - 2 * grid.border) * 10, (grid.samplesY - 1 - 2 * grid.border) * 10];
}

export const mapSize = (raw: RawMap): [number, number] => playableSize({ samplesX: raw.heightMap.width, samplesY: raw.heightMap.height, border: raw.heightMap.border }, raw.heightMap.boundaries);

/** The numbers `listMaps` derives from a decoded map. */
export function describeMap(raw: RawMap, text: CsfTable | null): { label: string | null; players: number; skirmish: boolean; size: [number, number] } {
  const names = new Set<string>();
  for (const o of raw.objects) {
    if (new DictView(o.dict).int('waypointID') === undefined) continue;
    const n = new DictView(o.dict).string('waypointName');
    if (n !== undefined) names.add(n.toLowerCase());
  }
  let players = 0;
  while (names.has(`player_${players + 1}_start`)) players++;
  const mapName = new DictView(raw.worldInfo).string('mapName');
  return { label: mapName === undefined ? null : (text?.get(mapName) ?? null), players, skirmish: players >= 2, size: mapSize(raw) };
}
