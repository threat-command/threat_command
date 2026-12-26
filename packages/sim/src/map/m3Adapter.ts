// Adapter from an imported stock map (Milestone 3 `zh-maps` pack, docs/formats/maps.md) to `MapSource` (plan 8).
//
// Pure and synchronous: the caller reads and decodes the two images (the sim has no I/O and no PNG decoder) and
// hands over `map.json` plus the grey bytes of `height.png` and `cliffs.png`, both north-first as stored.
//
//  - samples: the pack grid includes a border; sample (i, j) is world ((i - border) * 10, (j - border) * 10), so
//    `fullExtent` starts at -10 * border and the playable `extent` is [0, boundaries[0] * 10] (else the grid minus
//    its borders);
//  - heights: byte * 0.625 (`heightStep`), image row 0 is the north edge;
//  - cliffs: the stored cell bit (255 = cliff, the importer already derived it for pre-version-7 maps);
//  - water: every water area as a polygon at its height (rivers use all their points);
//  - placements: objects with their ruleset id, `angle` as yaw, z = ground height + the stored offset, owner = the
//    name of the player of the object's team (null when it has none);
//  - waypoints: the map's own, plus `player1Start` ... from `startPositions` (the names the contract promises).
// No Zero Hour name is interpreted here: object ids arrive already mapped by the importer.

import type { MapArea, MapBridge, MapBridgeTemplate, MapPlacement, MapSource, MapWaypoint, WaterArea } from '../contracts';
import { createTerrain } from './terrain';

/**
 * The part of the pack's `map.json` (`MapV0` in @threat-command/packs) the adapter reads. Declared here, structurally, because
 * @threat-command/sim may import only the `@threat-command/packs/sim` subpath; a `MapV0` is assignable to it.
 */
export interface StockMapDoc {
  id: string;
  grid: { samplesX: number; samplesY: number; border: number };
  boundaries: readonly (readonly [number, number])[];
  players: readonly { name: string }[];
  teams: readonly { player: number }[];
  startPositions: readonly (readonly [number, number, number])[];
  /** Milestone 6: the pack's waypoint ids, path labels and links (by id); older documents carry them too (gen.map/0 has them), the adapter keeps them. */
  waypoints: readonly { id?: number; name: string; position: readonly [number, number, number]; labels?: readonly string[]; biDirectional?: boolean; links?: readonly number[] }[];
  objects: readonly { object: string; position: readonly [number, number, number]; angle: number; team: number | null; name?: string | null; scale?: number }[];
  waterAreas: readonly { height: number; points: readonly (readonly [number, number, number])[] }[];
  /** gen.map/1 polygon triggers; absent on a gen.map/0 document. */
  areas?: readonly { name: string; points: readonly (readonly [number, number])[]; water: boolean; river: boolean }[];
  /** gen.map/2: the name of the map's civilian player. */
  civilianPlayer?: string | null;
  /** gen.map/3: the bridges the map places between two points (templates are the pack's `roads.json`). */
  bridges?: readonly { template: string; from: readonly [number, number]; to: readonly [number, number]; name?: string | null; health?: number | null; overpass?: boolean }[];
}

/** The part of the maps pack's `roads.json` (`RoadTypesV0`) the sim reads: the facts of each bridge template that fix its deck. */
export interface RoadTypesInput {
  bridges: readonly {
    id: string; scale: number; minY: number | null; maxY: number | null;
    towers?: MapBridgeTemplate['towers']; scaffold?: string | null; scaffoldSupport?: string | null;
  }[];
}

export interface MapPackInput {
  map: StockMapDoc;
  /** `height.png` samples, one byte each, `samplesX * samplesY`, north row first. */
  heights: Uint8Array;
  /** `cliffs.png` samples, same layout; 255 marks a cliff cell. */
  cliffs: Uint8Array;
  /** `zh-maps/roads.json` when the pack has one; without it a gen.map/3 map's bridges cannot be sized and are left out. */
  roads?: RoadTypesInput;
}

const HEIGHT_STEP = 0.625;
const CELL = 10;

export function fromMapPack(pack: MapPackInput): MapSource {
  const { map, heights, cliffs } = pack;
  const sx = map.grid.samplesX;
  const sy = map.grid.samplesY;
  if (heights.length !== sx * sy) throw new Error(`height image has ${heights.length} samples, the map says ${sx} x ${sy}`);
  if (cliffs.length !== sx * sy) throw new Error(`cliff image has ${cliffs.length} samples, the map says ${sx} x ${sy}`);
  const border = map.grid.border;
  const lo = { x: -CELL * border, y: -CELL * border };
  const hi = { x: lo.x + CELL * (sx - 1), y: lo.y + CELL * (sy - 1) };
  const b = map.boundaries[0];
  const extentHi = b !== undefined ? { x: CELL * b[0], y: CELL * b[1] } : { x: hi.x - CELL * border, y: hi.y - CELL * border };

  const clampI = (i: number): number => (i < 0 ? 0 : i > sx - 1 ? sx - 1 : i);
  const clampJ = (j: number): number => (j < 0 ? 0 : j > sy - 1 ? sy - 1 : j);
  const at = (i: number, j: number): number => (sy - 1 - clampJ(j)) * sx + clampI(i);

  const water: WaterArea[] = map.waterAreas.map((a) => ({ polygon: a.points.map(([x, y]) => ({ x, y })), height: a.height }));
  const base: MapSource = {
    id: map.id,
    cellSize: 10,
    samples: { x: sx, y: sy },
    extent: { lo: { x: 0, y: 0 }, hi: extentHi },
    fullExtent: { lo, hi },
    height: (i, j) => (heights[at(i, j)] as number) * HEIGHT_STEP,
    cliff: (i, j) => cliffs[at(i, j)] === 255,
    water,
    placements: [],
    waypoints: [],
  };

  // Placements and waypoints need ground heights, so they are built over the map just made.
  const terrain = createTerrain(base);
  const ownerOf = (team: number | null): string | null => {
    if (team === null) return null;
    const t = map.teams[team];
    const p = t === undefined ? undefined : map.players[t.player];
    return p === undefined ? null : p.name;
  };
  const placements: MapPlacement[] = map.objects.map((o) => ({
    template: o.object,
    pos: { x: o.position[0], y: o.position[1], z: terrain.heightAt(o.position[0], o.position[1]) + o.position[2] },
    yaw: o.angle,
    owner: ownerOf(o.team),
    ...(o.name === undefined || o.name === null || o.name === '' ? {} : { name: o.name }),
    ...(o.scale === undefined ? {} : { scale: o.scale }),
  }));
  const nameOfId = new Map<number, string>();
  for (const w of map.waypoints) if (w.id !== undefined) nameOfId.set(w.id, w.name);
  const waypoints: MapWaypoint[] = map.waypoints.map((w) => ({
    name: w.name,
    pos: { x: w.position[0], y: w.position[1], z: w.position[2] },
    ...(w.labels === undefined || w.labels.length === 0 ? {} : { labels: [...w.labels] }),
    ...(w.links === undefined || w.links.length === 0 ? {} : { links: w.links.map((id) => nameOfId.get(id)).filter((n): n is string => n !== undefined) }),
    ...(w.biDirectional === true ? { biDirectional: true } : {}),
  }));
  const areas: MapArea[] = (map.areas ?? []).map((a) => ({ name: a.name, points: a.points.map(([x, y]) => ({ x, y })), water: a.water, river: a.river }));
  // gen.map/3 bridges: a template with no known model extent cannot be sized, so its bridges are left out
  const templates = new Map((pack.roads?.bridges ?? []).map((t) => [t.id, t] as const));
  const bridges: MapBridge[] = [];
  for (const b of map.bridges ?? []) {
    const t = templates.get(b.template);
    if (t === undefined || t.minY === null || t.maxY === null) continue;
    bridges.push({
      template: b.template,
      from: { x: b.from[0], y: b.from[1] },
      to: { x: b.to[0], y: b.to[1] },
      ...(b.name === undefined || b.name === null || b.name === '' ? {} : { name: b.name }),
      ...(b.health === undefined || b.health === null ? {} : { healthPercent: b.health }),
      ...(b.overpass === true ? { overpass: true } : {}),
      scale: t.scale,
      minY: t.minY,
      maxY: t.maxY,
    });
  }
  map.startPositions.forEach((p, n) => {
    const name = `player${n + 1}Start`;
    if (!waypoints.some((w) => w.name === name)) waypoints.push({ name, pos: { x: p[0], y: p[1], z: terrain.heightAt(p[0], p[1]) } });
  });
  const bridgeTemplates: Record<string, MapBridgeTemplate> = {};
  for (const t of pack.roads?.bridges ?? []) {
    if (t.towers === undefined) continue;
    bridgeTemplates[t.id] = { towers: t.towers, scaffold: t.scaffold ?? null, scaffoldSupport: t.scaffoldSupport ?? null };
  }
  return {
    ...base, placements, waypoints, areas,
    ...(map.civilianPlayer === undefined ? {} : { civilianPlayer: map.civilianPlayer }),
    ...(bridges.length === 0 ? {} : { bridges }),
    ...(Object.keys(bridgeTemplates).length === 0 ? {} : { bridgeTemplates }),
  };
}
