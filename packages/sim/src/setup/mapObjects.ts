// Map objects (plan 6.13, decision M5-D6, docs/components/setup.md). EA's `GameLogic::startNewGame` creates every object of the
// map file; this engine creates a sim object only for the placements that take part in the game (structures, supply sources,
// units, boats) and leaves trees, bushes, props and ambient sound markers to the client as scenery.
//
// Pure: it reads the map and the ruleset and creates objects through `World.create` and `World.buildComplete` (the map and
// skirmish setup, production and the OCL runtime are the callers that take that second step, `World.create` does not).

import type { MapSource, ObjectId, PlayerIndex, TemplateDef, World } from '../contracts';
import { isFence, registerFootprint } from '../construction/footprints';
import type { WorldTerrain } from '../map/terrain';
import { atan2 } from '../math/dmath';

export interface MapObjectsReport {
  created: ObjectId[];
  /** Placements spawned, by the first matching kind of `SPAWN_KINDS`. */
  byKind: Readonly<Record<string, number>>;
  /** Placements left to the client (scenery), by the first kind of the template, or `unknown` when the template is not in the ruleset. */
  skipped: Readonly<Record<string, number>>;
}

/**
 * The kinds that make a placement a sim object, in the order a template is classified (a supply dock is both a `structure` and a
 * `supplySource`; it counts as the more specific one).
 */
export const SPAWN_KINDS = ['supplySource', 'structure', 'vehicle', 'infantry', 'aircraft', 'boat'] as const;

export interface SpawnMapObjectsOptions {
  /**
   * Player index by the owner name a placement carries (the name of the player of the object's team). A name that is not listed,
   * and a placement with no owner, is neutral (player 0): the map's civilian and neutral players are not players of the game.
   */
  owners?: ReadonlyMap<string, PlayerIndex>;
}

/**
 * The template that stands for a map-placed bridge (EA `TerrainLogic::addBridgeToLogic` creates a `GenericBridge` object for each): the one `gameData.hooks.bridgeTemplate` names, else the first
 * non-landmark bridge object that has a bridge module. None: the bridges are terrain only (no object, so nothing to hit and nothing to repair).
 */
function genericBridgeTemplate(world: World): TemplateDef | undefined {
  const hooked = world.content.gameData.hooks.bridgeTemplate;
  return (hooked === null ? undefined : world.content.template(hooked))
    ?? world.content.templates.find((t) => t.kinds.includes('bridge') && !t.kinds.includes('landmarkBridge') && t.components.some((c) => c.type === 'bridge'));
}

/**
 * Creates the stand-in object of each bridge the map places (before any placement, as EA loads the terrain's bridges first): at the deck's centre, facing from the `from` end to the
 * `to` end, carrying the point's `objectName`. The bridge module of the new object takes the terrain's bridge record through `BridgeSet.pendingObject`.
 */
export function spawnMapBridges(world: World, map: MapSource): ObjectId[] {
  let terrain: Partial<WorldTerrain>;
  try {
    terrain = world.services.terrain as Partial<WorldTerrain>;
  } catch {
    return [];
  }
  const set = terrain.bridges;
  const template = genericBridgeTemplate(world);
  if (set === undefined || template === undefined) return [];
  const out: ObjectId[] = [];
  set.bridges.forEach((b, i) => {
    if (b.objectId !== 0) return;
    const c = b.corners;
    const pos = { x: (c.fromLeft.x + c.toRight.x) / 2, y: (c.fromLeft.y + c.toRight.y) / 2, z: (c.fromLeft.z + c.toRight.z) / 2 };
    const name = map.bridges?.[i]?.name;
    set.pendingObject = b;
    const obj = world.create(template.id, 0, pos, atan2(c.toLeft.y - c.fromLeft.y, c.toLeft.x - c.fromLeft.x), name === undefined ? undefined : { name });
    set.pendingObject = null;
    b.objectId = obj.id;
    world.buildComplete(obj);
    out.push(obj.id);
  });
  return out;
}

/** Creates the sim objects of the map's placements, in file order, complete (`World.buildComplete`). */
export function spawnMapObjects(world: World, map: MapSource, opts: SpawnMapObjectsOptions = {}): MapObjectsReport {
  const created: ObjectId[] = [...spawnMapBridges(world, map)];
  const byKind: Record<string, number> = {};
  const skipped: Record<string, number> = {};
  const bump = (into: Record<string, number>, key: string): void => void (into[key] = (into[key] ?? 0) + 1);
  for (const p of map.placements) {
    const template = world.content.template(p.template);
    if (template === undefined) { bump(skipped, 'unknown'); continue; }
    // a fence (a template with a `FenceWidth` that is not a defensive wall) is an obstacle the pathfinder routes around (EA GameLogic.cpp:1864
    // keeps it as an object, AIPathfind.cpp:4131 classifies it); a defensive wall is a structure and takes the footprint route
    const fence = template.fence !== null && template.fence.width > 0 && !template.kinds.includes('defensiveWall');
    const kind = fence ? 'fence' : SPAWN_KINDS.find((k) => template.kinds.includes(k));
    if (kind === undefined) { bump(skipped, template.kinds[0] ?? '(none)'); continue; }
    const owner = (p.owner === null ? undefined : opts.owners?.get(p.owner)) ?? 0;
    const obj = world.create(p.template, owner, { x: p.pos.x, y: p.pos.y, z: p.pos.z }, p.yaw, { ...(p.name === undefined ? {} : { name: p.name }), ...(p.scale === undefined ? {} : { scale: p.scale }) });
    world.buildComplete(obj);
    if (isFence(obj)) registerFootprint(world, obj); // at once, so a unit ordered in the same tick plans around it
    created.push(obj.id);
    bump(byKind, kind);
  }
  return { created, byKind, skipped };
}
