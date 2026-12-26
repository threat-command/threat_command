import type { RawMap } from '@threat-command/formats';
import type { MapBridgeV3, MapObjectV0, MapRoadV3, MapV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { diagInfo, diagWarning } from '../diagnostics';
import { DictView } from './dict';
import { f32 } from './floats';

/*
 * Placed objects, waypoints and the counts of what is deferred (plan sections 3.6 and 6.3). Follows
 * `GameLogic::startNewGame` (GameLogic.cpp ~1795): road and bridge points are the terrain code's, objects without a
 * template are not objects (waypoints, lights, scorch decals), bridge-like templates are placed by the bridge code.
 */

/** MapObject.h flags */
export const FLAG_DRAWS_IN_MIRROR = 0x01;
export const FLAG_ROAD_POINT1 = 0x02;
export const FLAG_ROAD_POINT2 = 0x04;
export const FLAG_ROAD_FLAGS = 0x06;
export const FLAG_ROAD_CORNER_ANGLED = 0x08;
export const FLAG_BRIDGE_POINT1 = 0x10;
export const FLAG_BRIDGE_POINT2 = 0x20;
export const FLAG_BRIDGE_FLAGS = 0x30;
export const FLAG_ROAD_CORNER_TIGHT = 0x40;
export const FLAG_ROAD_JOIN = 0x80;

export interface ObjectLookup {
  /** The object's name as the ruleset spells it, or null when the catalog has no such object. Case-insensitive. */
  canonical(name: string): string | null;
  /** KindOf tokens of an object returned by `canonical` (uppercase). */
  kindOf(canonicalName: string): readonly string[];
}

/** Which names of the map's road and bridge points are templates of Roads.ini (`TerrainRoads`); the answer is the template id or null. */
export interface RoadLookup {
  road(name: string): string | null;
  bridge(name: string): string | null;
}

export interface ObjectsResult {
  objects: MapObjectV0[];
  roads: MapRoadV3[];
  bridges: MapBridgeV3[];
  waypoints: MapV0['waypoints'];
  startPositions: MapV0['startPositions'];
  deferred: MapV0['deferred'];
  /** distinct ruleset ids placed, sorted */
  objectIds: string[];
  diagnostics: Diagnostic[];
}

/**
 * `objectTime` / `objectWeather` (Object.cpp:3603-3633): 1 clears the night/snow model condition, 2 sets it, anything else
 * (0, or absent) leaves what the map's time of day and weather give. So: false = forced off, true = forced on, null = default.
 */
const tri = (v: number | undefined): boolean | null => (v === 2 ? true : v === 1 ? false : null);

const CONSUMED = new Set(['objectname', 'originalowner', 'objectinitialhealth', 'objectweather', 'objecttime']);
const WAYPOINT_LABELS = ['waypointPathLabel1', 'waypointPathLabel2', 'waypointPathLabel3'];

export function convertObjects(raw: RawMap, lookup: ObjectLookup, teamIndex: ReadonlyMap<string, number>, roadLookup?: RoadLookup): ObjectsResult {
  const diagnostics: Diagnostic[] = [];
  const objects: MapObjectV0[] = [];
  const roadList: MapRoadV3[] = [];
  const bridgeList: MapBridgeV3[] = [];
  const waypoints: MapV0['waypoints'] = [];
  const ids = new Set<string>();
  const unresolved = new Map<string, number>();
  let roads = 0;
  let bridges = 0;
  let scorches = 0;
  let lights = 0;
  let bridgeLike = 0;

  for (let n = 0; n < raw.objects.length; n++) {
    const o = raw.objects[n]!;
    const d = new DictView(o.dict);
    if (d.int('waypointID') !== undefined) {
      waypoints.push({
        id: d.int('waypointID')!,
        name: d.string('waypointName') ?? '',
        position: [f32(o.x), f32(o.y), f32(o.z)],
        labels: WAYPOINT_LABELS.map((k) => d.string(k)).filter((s): s is string => s !== undefined && s !== ''),
        biDirectional: d.bool('waypointPathBiDirectional') ?? false,
        links: [],
      });
      continue;
    }
    if ((o.flags & FLAG_BRIDGE_FLAGS) !== 0) {
      // `W3DBridgeBuffer::loadBridges`: a first point is paired with the very next object in the list when that one is a second point; a lone point is ignored.
      if ((o.flags & FLAG_BRIDGE_POINT1) !== 0) {
        const o2 = raw.objects[n + 1];
        if (o2 === undefined || (o2.flags & FLAG_BRIDGE_POINT2) === 0) {
          diagnostics.push(diagWarning('bridge-point-unpaired', `bridge point ${o.name} at ${o.x}, ${o.y} has no second point; ignored`));
          bridges++;
          continue;
        }
        n++;
        const id = roadLookup?.bridge(o.name) ?? null;
        if (id === null) { bridges += 2; if (roadLookup !== undefined) unresolved.set(o.name, (unresolved.get(o.name) ?? 0) + 2); continue; }
        const health = d.int('objectInitialHealth');
        bridgeList.push({ template: id, from: [f32(o.x), f32(o.y)], to: [f32(o2.x), f32(o2.y)], name: d.string('objectName') ?? null, health: health === undefined ? null : health });
      }
      else bridges++; // a lone second point
      continue;
    }
    if ((o.flags & FLAG_ROAD_FLAGS) !== 0) {
      // `W3DRoadBuffer::addMapObjects`: a first point is paired with the next object when that one is a second point.
      if ((o.flags & FLAG_ROAD_POINT1) !== 0) {
        const o2 = raw.objects[n + 1];
        if (o2 === undefined || (o2.flags & FLAG_ROAD_POINT2) === 0) { roads++; continue; }
        n++;
        const id = roadLookup?.road(o.name) ?? null;
        if (id === null) { roads += 2; if (roadLookup !== undefined) unresolved.set(o.name, (unresolved.get(o.name) ?? 0) + 2); continue; }
        let tx = o2.x;
        if (o.x === o2.x && o.y === o2.y) tx += 0.25; // EA nudges a zero-length segment
        roadList.push({
          type: id, from: [f32(o.x), f32(o.y)], to: [f32(tx), f32(o2.y)],
          angled: [(o.flags & FLAG_ROAD_CORNER_ANGLED) !== 0, (o2.flags & FLAG_ROAD_CORNER_ANGLED) !== 0],
          join: [(o.flags & FLAG_ROAD_JOIN) !== 0, (o2.flags & FLAG_ROAD_JOIN) !== 0],
          tight: (o.flags & FLAG_ROAD_CORNER_TIGHT) !== 0,
        });
      }
      else roads++; // a lone second point
      continue;
    }
    if (d.has('lightHeightAboveTerrain') || o.name.toLowerCase().startsWith('*lights')) { lights++; continue; }
    if (d.has('scorchType') || o.name.toLowerCase() === 'scorch') { scorches++; continue; }

    const canonical = lookup.canonical(o.name);
    if (canonical === null) {
      unresolved.set(o.name, (unresolved.get(o.name) ?? 0) + 1);
      continue;
    }
    const kinds = lookup.kindOf(canonical);
    // A landmark bridge (`KINDOF_BRIDGE`) is an object like any other: its bridge module builds the pathfinder layer when it is created. A wall walkway is the wall code's.
    if (kinds.includes('WALK_ON_TOP_OF_WALL')) { bridgeLike++; continue; }

    const owner = d.string('originalOwner');
    const team = owner === undefined ? null : (teamIndex.get(owner.toLowerCase()) ?? null);
    const health = d.int('objectInitialHealth');
    const id = `zh.${canonical}`;
    ids.add(id);
    objects.push({
      object: id,
      position: [f32(o.x), f32(o.y), f32(o.z)],
      angle: f32(o.angle),
      team,
      name: d.string('objectName') ?? null,
      health: health === undefined ? null : health,
      snowModels: tri(d.int('objectWeather')),
      nightModels: tri(d.int('objectTime')),
      mirror: (o.flags & FLAG_DRAWS_IN_MIRROR) !== 0,
      unmapped: d.rest(CONSUMED),
    });
  }

  // Waypoint links are pairs of waypoint ids (WaypointsList).
  const byId = new Map(waypoints.map((w) => [w.id, w]));
  for (const [from, to] of raw.waypointLinks) {
    const w = byId.get(from);
    if (!w || !byId.has(to)) {
      diagnostics.push(diagWarning('waypoint-link-unknown', `waypoint link ${from} -> ${to} names a waypoint the map does not have`));
      continue;
    }
    w.links.push(to);
  }

  // Start positions: Player_1_Start, Player_2_Start, ... as long as they are consecutive (EA stops at the first gap).
  const startPositions: MapV0['startPositions'] = [];
  for (let i = 1; ; i++) {
    const w = waypoints.find((p) => p.name.toLowerCase() === `player_${i}_start`);
    if (!w) break;
    startPositions.push(w.position);
  }

  if (bridgeLike > 0) diagnostics.push(diagInfo('wall-walkways-skipped', `${bridgeLike} placed objects are wall walkways, which the wall code places; not imported yet`));
  if (raw.droppedObjects > 0) diagnostics.push(diagInfo('objects-out-of-range', `${raw.droppedObjects} objects are outside EA's height range and are dropped by the reader`));
  const unresolvedList = [...unresolved].map(([name, count]) => ({ name, count })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (unresolvedList.length > 0) diagnostics.push(diagWarning('unresolved-objects', `${unresolvedList.reduce((n, u) => n + u.count, 0)} placed objects name ${unresolvedList.length} templates the ruleset does not have`));

  return {
    objects,
    roads: roadList,
    bridges: bridgeList,
    waypoints,
    startPositions,
    deferred: { roads, bridges, scorches, lights, unresolved: unresolvedList, scriptsBytes: raw.scriptsBytes },
    objectIds: [...ids].sort(),
    diagnostics,
  };
}
