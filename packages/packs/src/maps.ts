// Map pack documents (Milestone 3 plan section 5.3). Types only; the cell codec is in cellCodec.ts.
import type { WeatherSnowV0 } from './environment';
import type { MapSeasonV0 } from './mapSeason';
export type TimeOfDayV0 = 'morning' | 'afternoon' | 'evening' | 'night';
export interface RgbV0 { r: number; g: number; b: number }                      // 0..1 floats (lights) — see each field
export interface MapIndexV0 { schema: 'gen.maps/0'; maps: MapIndexEntryV0[] }  // sorted by id
export interface MapIndexEntryV0 { id: string /* 'zh.tournament-desert' */; label: string | null; path: string /* 'maps/tournament-desert/map.json' */;
  official: boolean; skirmish: boolean; players: number; size: [number, number] /* playable world units x, y */ }

/** gen.maps/1 (docs/plans/maps-2050.md 3.5): gen.maps/0 plus what a map library card shows. The fields are null for a map that has none (a converted Zero Hour map). */
export interface MapIndexEntryV1 extends MapIndexEntryV0 {
  preview: string | null /* 'maps/<slug>/preview.png' */; logicHash: string | null; author: string | null; sizeClass: string | null; biome: string | null }
export interface MapIndexV1 { schema: 'gen.maps/1'; maps: MapIndexEntryV1[] }

/**
 * A polygon trigger of the map (gen.map/1, decision M6-D3): the skirmish perimeters (`InnerPerimeter<n>`, `OuterPerimeter<n>`),
 * `CombatZone`, water areas. World units, x and y; the polygon is closed implicitly. Water areas also appear in `waterAreas`.
 */
export interface MapAreaV1 { name: string; points: [number, number][]; water: boolean; river: boolean }

/** gen.map/1 = gen.map/0 plus `areas`. A document of either version satisfies `MapV0` (readers that ignore `areas` keep working); `mapAreasOf` reads them. */
export type MapV1 = Omit<MapV0, 'schema'> & { schema: 'gen.map/1'; areas: MapAreaV1[] };

/**
 * gen.map/2 (Milestone 6b, decision M6b-D2) = gen.map/1 plus `civilianPlayer`: the name of the player (an entry of `players`) that owns the map's civilian and neutral
 * objects, or null when the map has none. Neutral ownership was implicit in v1 (an object's owner not listed in the setup was neutral); v2 names it, so a reader
 * can tell the map's civilian player from a missing one. Object `name`s (`MapObjectV0.name`) are the lookup keys of scripts (`TEAM_ENTER_NAMED`, `NAMED_NOT_DESTROYED`);
 * EA keeps the FIRST object created under a name, so a duplicate name is legal and later ones are not reachable by name. A document of any version satisfies `MapV0`.
 */
export type MapV2 = Omit<MapV1, 'schema'> & { schema: 'gen.map/2'; civilianPlayer: string | null };

/**
 * gen.map/3 (Milestone 3b) = gen.map/2 plus the road segments and the bridges the map file stores as flagged object pairs (docs/formats/maps-v3.md). A road or a bridge names a
 * template of the maps pack's `roads.json` (`RoadTypesV0`, schema `gen.roads/0`). `deferred.roads` and `deferred.bridges` count what is still not imported (0 after the M3b import).
 * A document of any version satisfies `MapV0`; `upgradeMapV2` adds empty lists.
 */
export type MapV3 = Omit<MapV2, 'schema'> & { schema: 'gen.map/3'; roads: MapRoadV3[]; bridges: MapBridgeV3[] };
/** One road segment: a pair of flagged points of the map's object list, in file order. World units, x and y. */
export interface MapRoadV3 {
  type: string;                                      // 'zh.TwoLane', an entry of roads.json `roads`
  from: [number, number]; to: [number, number];
  /** per point (from, to): the corner is angled instead of curved (`ROAD_CORNER_ANGLED`) */
  angled: [boolean, boolean];
  /** per point: the end joins with an alpha blend instead of a cap (`ROAD_JOIN`) */
  join: [boolean, boolean];
  /** the curve at the segment's corners has the tight radius (`ROAD_CORNER_TIGHT` of the first point) */
  tight: boolean;
}
/** One bridge: a pair of flagged points. The ends are on the terrain; the deck is `BRIDGE_FLOAT_AMT` (0.25) above it. */
export interface MapBridgeV3 {
  template: string;                                  // 'zh.EuropeanBridgeWide', an entry of roads.json `bridges`
  from: [number, number]; to: [number, number];
  name: string | null;                               // the first point's `objectName`
  health: number | null;                             // the first point's `objectInitialHealth`, percent
  overpass?: boolean;                                // the ground under the deck stays walkable; absent means false
}
/** `zh-maps/roads.json`: the road and bridge templates the maps of the pack use (Roads.ini). */
export interface RoadTypesV0 {
  schema: 'gen.roads/0';
  roads: { id: string; texture: string | null /* skin path 'textures/<key>.png' */; width: number; widthInTexture: number }[];
  bridges: BridgeTemplateV0[];
}
/** A bridge template: the models of its four damage states, its size, its towers. */
export interface BridgeTemplateV0 {
  id: string;
  scale: number;
  radarColor: [number, number, number];
  /** skin model paths ('models/<key>.glb') per damage state; null when the template names none */
  models: { pristine: string | null; damaged: string | null; reallyDamaged: string | null; broken: string | null };
  /** y extent of the pristine model's left end in model units (EA `m_minY`, `m_maxY`): the deck is `(maxY - minY) * scale` wide; null when the model is missing */
  minY: number | null; maxY: number | null;
  /** object ids of the four tower objects, null for none */
  towers: { fromLeft: string | null; fromRight: string | null; toLeft: string | null; toRight: string | null };
  scaffold: string | null; scaffoldSupport: string | null;
  transitionEffectsHeight: number; numFxPerType: number;
}

/**
 * gen.map/4 (docs/plans/maps-2050.md 3.5) = gen.map/3 plus `meta`, the identity and lineage the map tools keep. Nothing in the sim reads `meta`. A document of any version satisfies `MapV0`.
 * `lineage` is the source document's lineage (`gen.map-src/0`); the three hashes are SHA-256 hex (docs/formats/map-src.md, "Identity").
 */
export type MapV4 = Omit<MapV3, 'schema'> & { schema: 'gen.map/4'; meta: MapMetaV4 };
export interface MapMetaV4 { title: string; author: string; description: string; sizeClass: string; biome: string; generated: boolean; lineage: unknown; logicHash: string | null; lookHash: string | null; sourceHash: string | null;
  /** The season the map is drawn in (gen.map-src/0 `meta.season`); absent: summer, the look every map had before seasons. Nothing in the sim reads it. */
  season?: MapSeasonV0 }

export interface MapV0 {
  schema: 'gen.map/0' | 'gen.map/1' | 'gen.map/2' | 'gen.map/3' | 'gen.map/4'; id: string; label: string | null;
  grid: { samplesX: number; samplesY: number; cellSize: 10; heightStep: 0.625; border: number /* cells */ };
  heights: string;                                   // pack path of height.png
  cliffs: string;                                    // pack path of cliffs.png: 8-bit grey, samplesX x samplesY, 255 = cliff cell, north-first (docs/formats/maps.md)
  boundaries: [number, number][];                    // playable extents in cells from the border corner
  weather: 'normal' | 'snowy';
  players: MapPlayerV0[];                            // file order; index 0 is the neutral player in stock
  teams: { name: string; player: number }[];
  startPositions: [number, number, number][];        // Player_1_Start… in order, world units
  waypoints: { id: number; name: string; position: [number, number, number]; labels: string[]; biDirectional: boolean; links: number[] }[];
  objects: MapObjectV0[];                            // placeable objects, file order
  waterAreas: { name: string; kind: 'standing' | 'river'; height: number; riverStart: number | null; points: [number, number, number][] }[];
  deferred: { roads: number; bridges: number; scorches: number; lights: number; unresolved: { name: string; count: number }[]; scriptsBytes: number };
  unmapped: { key: string; value: unknown }[];       // world dict entries not used natively
}
export interface MapPlayerV0 { name: string; faction: string | null /* ruleset faction id 'zh.FactionAmerica' */; human: boolean; color: string | null /* '#rrggbb' explicit only */ }
export interface MapObjectV0 {
  object: string;                                    // ruleset object id 'zh.TreeDogwood3'
  position: [number, number, number];                // x, y world; z = offset above ground (EA adds ground height at spawn)
  angle: number;                                     // radians, counter-clockwise about +z from +x
  team: number | null;                               // index into teams
  name: string | null; health: number | null /* percent */; snowModels: boolean | null /* objectWeather: 2 true (force snow), 1 false (force off), else null */; nightModels: boolean | null /* objectTime, same */; mirror: boolean;
  unmapped: { key: string; value: unknown }[];       // remaining dict entries, verbatim (sorted by key)
  /** Uniform multiplier of a prop placement (0.5 to 3; absent: 1). Scales the drawn prop and the sim object's footprint together. */
  scale?: number;
}

export interface LightV0 { ambient: [number, number, number]; diffuse: [number, number, number]; direction: [number, number, number] /* EA lightPos, world z-up */ }
export interface MapLookV0 {
  schema: 'gen.map-look/0'; id: string;
  cells: string;                                     // pack path of cells.png
  textures: { type: string /* terrain type id */; tilesAcross: number }[];   // slot = index (≤ 255)
  cliffUvs: { slot: number; uv: [number, number, number, number, number, number, number, number] }[];  // corners SW SE NE NW, class-image units, v down
  timeOfDay: TimeOfDayV0;
  lighting: Record<TimeOfDayV0, { terrain: LightV0[]; objects: LightV0[] }>;  // 3 each
  shadowColor: string | null;                        // '#aarrggbb'
  water: { minOpacity: number; transparentDepth: number; color: [number, number, number] | null; texture: string | null; additive: boolean | null };  // per-map overrides (null = skin default)
  playerColors: string[];                            // '#rrggbb' per MapV0.players index, resolved (explicit, else faction preferred, else white)
  macroTexture: string;                              // skin pack path
}

/**
 * gen.map-look/1 (Look milestone, plan 5.4): gen.map-look/0 plus `weather`, the snow of the map's own `map.ini` `Weather` block (`SnowEnabled` and its box, speed and size keys);
 * null when the map sets none. `upgradeMapLookV0` is "add `weather: null`" (a re-import by WP-C fills it). Owner of the importer side: WP-C.
 */
export interface MapLookV1 extends Omit<MapLookV0, 'schema'> { schema: 'gen.map-look/1'; weather: WeatherSnowV0 | null }

export interface TerrainTypesV0 { schema: 'gen.terrain-types/0'; types: { id: string; texture: string | null /* skin path */; tilesAcross: number; className: string; blendEdges: boolean; restrictConstruction: boolean }[] }
export interface WaterSettingsV0 { schema: 'gen.water/0';
  sets: Record<TimeOfDayV0, { skyTexture: string | null; waterTexture: string | null; diffuse: [number, number, number, number]; transparentDiffuse: [number, number, number, number];
    vertexColors: [number, number, number, number][]; scrollPerMs: [number, number]; skyTexelsPerUnit: number; repeatCount: number }>;
  transparency: { minOpacity: number; transparentDepth: number; standingColor: [number, number, number]; standingTexture: string | null; additive: boolean; radarColor: [number, number, number] } }
