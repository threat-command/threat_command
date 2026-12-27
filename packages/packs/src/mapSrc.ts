// Map source documents of the 2050 maps plan (docs/plans/maps-2050.md sections 3 and 4). Types only; the validator is validateMapSrc.ts and the owner of the
// code that reads and writes them is @threat-command/mapkit. A source folder is `map.json` plus `height.png`, `paint.png` and `passability.png` (docs/formats/map-src.md).
import type { TimeOfDayV0 } from './maps';
import type { MapSrcDecalV0 } from './mapDecals';
import type { MapSrcDecorV0 } from './mapDecor';
import type { MapSeasonV0 } from './mapSeason';

export type PtV0 = [number, number];

export type MapOwnerV0 = 'neutral' | 'civilian' | `player${number}`;

export type MapArmedRoleV0 = 'cannon' | 'droneTower';
/** Snapshot of the generated map, keyed by source object UID. Pair indices are one-based, in ascending order. */
export type MapGeneratedObjectiveRouteV0 = { uid: string; role: MapArmedRoleV0 } & (
  | { status: 'routeSite'; from: number; to: number; floor: number; coverage: number; roadCoverage: number }
  | { status: 'noRouteSite'; reason: string }
);

export interface MapGeneratorLineageV0 {
  generator: string; version: string; settings: MapGenSettingsV0;
  /** 1.10.0: where the armed structures shipped, and why. Does not affect logicHash. */
  objectiveRoutes?: MapGeneratedObjectiveRouteV0[];
}

export interface MapSrcMetaV0 {
  id: string;                                // core: u2050.<slug>; player: user.<slug>-<6 hex>
  title: string; author: string; description: string;
  game: string;                              // the gen.game/0 id whose content it uses
  requires: { palette: string; world: string | null };
  sizeClass: 'S' | 'M' | 'L' | 'XL' | 'custom';
  biome: string;
  timeOfDay: TimeOfDayV0;
  weather: 'normal' | 'snowy';
  /** The season the map is drawn in (`MAP_SEASONS`); absent: summer. Look only: never in `logicHash`, in `lookHash` only when it is not summer. */
  season?: MapSeasonV0;
  lineage: { generator: MapGeneratorLineageV0 | null; from: { id: string; logicHash: string } | null };
}

export interface MapSrcObjectV0 {
  uid: string; template: string; pos: PtV0; z: number; angle: number; owner: MapOwnerV0; name: string | null;
  /** Authoring note for the analyser only (never compiled, never in `logicHash`): a supply site that is deliberately out of reach of ground units (an island, say). `supply-unreachable` is skipped for it, and only for it. */
  waterLocked?: boolean;
  /**
   * A uniform multiplier on the placed prop (MIN_OBJECT_SCALE to MAX_OBJECT_SCALE; absent: 1, drawn with the prop layer's own small variation). Props only (a template with `.prop.` in its id). It scales what is drawn AND the sim object's footprint
   * (radii and height) together, so a scaled building blocks what it looks like it blocks; a prop with no sim object (an inert scatter piece) is drawn only. Part of `logicHash`.
   */
  scale?: number;
}
/** The course of a river for the look (flow scrolling): the centre line in the direction of flow, the nominal wet width and whether it closes on itself. Not read by the sim. */
export interface MapSrcRiverFlowV0 { centerline: PtV0[]; width: number; closed: boolean }
export interface MapSrcWaterV0 { uid: string; kind: 'standing' | 'river'; height: number; points: PtV0[]; riverStart?: number; flow?: MapSrcRiverFlowV0 }
export interface MapSrcRoadV0 { uid: string; type: string; points: PtV0[]; tight: boolean }
/** `overpass`: the ground under the deck stays walkable (the analyser's deck test); absent means false. */
export interface MapSrcBridgeV0 { uid: string; template: string; from: PtV0; to: PtV0; name: string | null; overpass?: boolean }

/** One approach path of the AI: `label` is the role ('center' | 'flank' | 'backdoor'), `target` the 1-based start it leads to. */
export interface MapSrcAiPathV0 { label: string; target: number; points: PtV0[]; locked: boolean }
export interface MapSrcAiAreaV0 { name: string; points: PtV0[]; locked: boolean }
/** The generator's lane graph, kept so the AI data can be derived again on edited terrain: the control polyline of a role's route to start `target` (far end first). */
export interface MapSrcLaneV0 { role: string; target: number; points: PtV0[] }

export interface MapSrcV0 {
  schema: 'gen.map-src/0';
  meta: MapSrcMetaV0;
  grid: { samplesX: number; samplesY: number; border: number };
  textures: { type: string; tilesAcross: number }[];
  players: { start: PtV0; team: number | null }[];
  objects: MapSrcObjectV0[];
  water: MapSrcWaterV0[];
  roads: MapSrcRoadV0[];
  bridges: MapSrcBridgeV0[];
  ai: { auto: boolean; paths: MapSrcAiPathV0[]; areas: MapSrcAiAreaV0[]; lanes: MapSrcLaneV0[] };
  lighting: null;
  /** Authored ground decals (look only; absent or empty: none). See mapDecals.ts. */
  decals?: MapSrcDecalV0[];
  /** Authored scenery pieces (render only, never in logicHash; absent or empty: none). See mapDecor.ts. */
  decor?: MapSrcDecorV0[];
}

/** `gen.mapgen-settings/0`. Every field but `schema`, `generator` and `seed` has a default. */
export interface MapGenSettingsV0 {
  schema: 'gen.mapgen-settings/0';
  generator: string;                         // 'gen.mapgen/1'
  seed: number;                              // u32
  players?: number; teams?: number[][] | null;
  size?: 'S' | 'M' | 'L' | 'XL' | { cells: [number, number] };
  biome?: string;
  symmetry?: 'auto' | 'rotate' | 'mirror-x' | 'mirror-y' | 'mirror-diag' | 'mirror-xy' | 'none';
  relief?: number; plateaus?: number; cliffs?: number;
  water?: 'none' | 'lakes' | 'river' | 'mixed' | 'coast'; waterAmount?: number;
  roads?: 'none' | 'some' | 'many';
  resources?: 'low' | 'standard' | 'high';
  expansions?: number;
  tech?: 'none' | 'some' | 'many';
  density?: number;
  lanes?: number; baseExits?: number;
  /** Generator 1.3.0: the layout family (docs/plans/maps-2050.md 4.8); `auto` picks one from the seed and the player count. Earlier versions ignore it (they make the star). */
  layout?: 'auto' | 'star' | 'ring' | 'fronts' | 'valley' | 'corridors' | 'scatter';
  /** Generator 1.9.0: `standard` places the four capturable structures (the palette's `objectives`); `none` leaves them out. Earlier versions ignore it. Default `standard`. */
  objectives?: 'none' | 'standard';
  /** The season the map is drawn in, written to `meta.season` (absent or `summer`: not written). Look only: the same seed and settings make the same map in every season, whatever the version. */
  season?: MapSeasonV0;
}

/** A body shape as the ruleset holds it (`geometry` of a rules object): the half extents of a box, or the radius of a cylinder or sphere. */
export interface MapPaletteGeometryV0 { shape: 'sphere' | 'cylinder' | 'box'; majorRadius: number; minorRadius: number; height: number }

/** `gen.map-palette/0`: maps generator and editor roles to a game's ruleset ids (one file per game). */
export interface MapPaletteV0 {
  schema: 'gen.map-palette/0'; id: string;
  starts: { buildListRadius: number };
  supply: { main: string; expansion: string; value: number };
  tech: { role: string; template: string }[];
  /** Generator 1.9.0: the capturable structures (docs/plans/2050-objectives-build.md section 2): template ids by role. Absent: the generator places none. */
  objectives?: { cannon: string; droneTower: string; factory: string; solar: string };
  /**
   * Slice O6g (generator 1.9.0): the rules' view of those structures, which the map tools need and a palette of ids alone cannot carry: the largest `range` among the weapons each armed role
   * can use (world units, measured boundary to boundary as the sim measures it) and each role's body geometry. Read from the ruleset when the palette is written (a test keeps this file equal to
   * the committed rules); absent on a palette whose game has none, and then the analyser keeps the built-in clearance radii and does not check the cannon's route coverage.
   */
  objectiveRules?: {
    range: Partial<Record<MapObjectiveRoleV0, number>>;
    geometry: Partial<Record<MapObjectiveRoleV0, MapPaletteGeometryV0>>;
  };
  /** Generator 1.9.0 (docs/plans/2050-objectives-build.md section 3): a civic prop's template -> its garrisonable variant. The generator swaps some placed props for their variants. Absent: none. */
  garrisons?: Record<string, string>;
  props: Record<string, { class: string; templates: string[]; blocking: boolean; /** Clearance radius of the class's biggest template, world units (spacing and clearance from lanes); absent: 12. */ radius?: number; /** 0..1, trees only: the share of the usual tree count the generator places (a biome of sparse trees); absent: 1. */ share?: number }[]>;
  ai: { labels: { center: string; flank: string; backdoor: string } };
  biomes: string[];
}

/** `content/maps/biomes/*.json` (`gen.map-biome/0`): the terrain types a biome paints with. */
export interface MapBiomeV0 {
  schema: 'gen.map-biome/0'; id: string;
  ground: { type: string; tilesAcross: number }[];   // two ground types mixed by the moisture noise; a third, when given, is laid in rare patches over them
  worn: { type: string; tilesAcross: number };       // lane floors and base pads
  rock: { type: string; tilesAcross: number };       // steep ground and cliff rims
  baseLevel: number;                                  // world units
  shore?: { type: string; tilesAcross: number };     // the margin of water (absent: the second ground type)
  road?: string;                                      // the road type of this biome's roads (a `roads.json` id of the world pack)
  roadPaved?: string;                                 // generator 1.5.0: the type of streets in settlements and the connectors to them (absent: `road`)
  laneGradeMax?: number;                              // generator 1.7.0: the steepest grade (rise over run) a lane may have; the analyser's `lane-grade` bar (0.15 on the 2050 biome; absent: not checked)
}

/** `gen.map-report/0`: the analyser's findings. */
export interface MapFindingV0 { code: string; severity: 'error' | 'warning'; message: string; pos: PtV0 | null }
/** The corridor-disjoint routes between one start and a neighbouring start: how many, the narrowest point of each (cells wide) and each one's length (world units). */
export interface MapReportRouteV0 { to: number; count: number; narrowest: number[]; lengths: number[] }
export interface MapReportStartV0 {
  start: number;
  /** Path length to every other start, ascending. */
  enemyDistance: number[];
  /** Path distance to every supply site, ascending. */
  supplyDistances: number[];
  /** How many of the AI plans' build-list entries the sim's legality check places at this start (0 when the ruleset checks were skipped). */
  baseArea: number;
  routes: MapReportRouteV0[];
  /** Path distance to the nearest tech building, or null when the map has none. */
  techDistance: number | null;
  /** Number of supply sites within 1,200 path units. */
  supplyNear: number;
  /** Sites this start is nearest to by path (a site within three cells of a tie is split among the tied starts). */
  contested: number;
}
/** One of the four capturable structures (2050 objectives, docs/plans/2050-objectives-build.md section 2). */
export type MapObjectiveRoleV0 = 'cannon' | 'droneTower' | 'factory' | 'solar';
/** An armed structure's coverage of one neighbouring pair's shortest ground route, in world units. */
export interface MapReportRouteCoverageV0 {
  /** One-based start indices, always in ascending order. */
  from: number;
  to: number;
  /** Length inside the structure's attack band (0 for a miss), or null when disconnected. */
  coverage: number | null;
  /** Straight distance from the structure centre to the nearest point on the route, or null when disconnected. */
  distance: number | null;
}
/** The objectives section of the report, for a map with capturable structures or garrisonable buildings. */
export interface MapReportObjectivesV0 {
  /** Instances by role. */
  counts: Record<MapObjectiveRoleV0, number>;
  /** Per role, each start's distance to its nearest instance, in start order (null: the map has none of that role). */
  nearest: Record<MapObjectiveRoleV0, (number | null)[]>;
  /** Per role: (farthest - nearest) / nearest of the starts' nearest distances; null with no instance. */
  spread: Record<MapObjectiveRoleV0, number | null>;
  /** Per role: the least distance from an instance to the edge of any base pad (negative: inside a pad); null with no instance. */
  padGap: Record<MapObjectiveRoleV0, number | null>;
  /** The solar towers' least share of the way from the map centre to the playable edge (in their direction); null with no solar tower. */
  outskirts: number | null;
  /** Every instance, in object order; `angle` is the authored turn (radians about +z from +x) where the report has one (slice O6g: the footprint's box is turned by it). */
  instances: { role: MapObjectiveRoleV0; pos: PtV0; angle?: number; /** Present for armed structures in reports that measured the shortest routes. */ routeCoverage?: MapReportRouteCoverageV0[]; /** Present for armed structures: the length of the map's drawn roads (`map.roads`) inside the structure's firing zone, world units (a road drawn twice counts twice). */ roadCoverage?: number }[];
  /** Garrisonable buildings (the palette's `garrisons`): how many stand, each start's distance to its nearest, and the least distance from one to the edge of a base pad. Absent when the palette has none. */
  garrison?: { count: number; nearest: (number | null)[]; padGap: number | null; spread: number | null; /** How many stand nearest to each start (a building counts for the start it is nearest to and for every other start no farther by the rounding of positions: a building on the line between two starts counts for both). Absent in reports made before it was added. */ perStart?: number[] };
}
export interface MapReportV0 {
  schema: 'gen.map-report/0';
  logicHash: string;
  errors: MapFindingV0[]; warnings: MapFindingV0[];
  perStart: MapReportStartV0[];
  /** Share of cells whose passability differs from their image under the map's symmetry group, or null (no symmetry, or none recorded). */
  symmetryResidual: number | null;
  timings: Record<string, number>;
  /** Which generator attempt this map is (0 = the first) and how many were made; null for a map the generator did not make. */
  generator: { attempt: number; attempts: number } | null;
  /** 2050 objectives: where the capturable structures stand and how fair that is (absent on a map with none). */
  objectives?: MapReportObjectivesV0;
}

/** `gen.map-share/0`: the manifest of a `.tcmap`. */
export interface MapShareV0 { schema: 'gen.map-share/0'; id: string; title: string; author: string; logicHash: string; sourceHash: string; engineMin: string; requires: { palette: string; world: string | null } }
/** `gen.map-library/0`: a store's `maps/library.json`. */
export interface MapLibraryV0 { schema: 'gen.map-library/0'; maps: Record<string, { title: string; logicHash: string; sourceHash: string; updatedAt: string }> }
