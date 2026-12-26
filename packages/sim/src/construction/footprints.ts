// Structure footprints as pathfinder obstacles (plan 6.5, docs/components/construction.md). EA adds a structure to the pathfind
// map when it exists, under construction or complete (`DozerAIUpdate.cpp:1723`, `BuildAssistant::buildObjectNow`), so units path
// around a site from the moment it is placed. A dozer's `construct` registers its site at once; every other structure (scenario,
// map and skirmish objects, produced and spawned ones) is registered by the build assistant's sweep at the end of the tick it
// appeared in. The pathfinder frees the cells when the object is destroyed. Registration is not hashed: it follows from the
// objects, and the grid cells themselves are not part of the state hash.

import type { SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { passableByInfantry } from '../path/infantryPass';
import { isStructure, pathfinderOf } from './queries';
import { constructionState } from './state';

/** Puts the structure's footprint (or a fence's strip) into the grid once. No-op for other objects, bridges, and worlds without a pathfinder. */
export function registerFootprint(world: World, obj: SimObject): void {
  const done = constructionState(world).footprints;
  if (done.has(obj.id) || hasStatus(obj.status, 'destroyed')) return;
  const fence = isFence(obj);
  // a bridge is a pathfinder layer and its towers must not block the ground (EA `classifyObjectFootprint`: "it is important to not abuse bridge towers")
  if (!fence && (!isStructure(obj) || obj.template.isBridge || obj.template.kinds.includes('bridge') || obj.template.kinds.includes('bridgeTower'))) return;
  const pf = pathfinderOf(world);
  if (pf === null) return;
  done.add(obj.id);
  if (fence) pf.addFence(obj);
  else {
    pf.addObstacle(obj);
    // 2050's Tank Trap (`infantryPass`): its cells are rubble cells, so infantry walk through them and every other ground mover is stopped; no other object carries the component
    if (passableByInfantry(obj)) pf.rubbleObstacle(obj);
  }
}

/** A map fence (Milestone 6, EA `classifyObjectFootprint`): a `FenceWidth` above 0 on anything but a defensive wall, which is a structure like any other. */
export function isFence(obj: SimObject): boolean {
  const f = obj.template.fence;
  return f !== null && f.width > 0 && !obj.template.kinds.includes('defensiveWall');
}

/** Registers every structure that has not been registered yet (scheduler step 5b). */
export function registerNewFootprints(world: World): void {
  const done = constructionState(world).footprints;
  for (const o of world.objects()) if (!done.has(o.id)) registerFootprint(world, o);
}
