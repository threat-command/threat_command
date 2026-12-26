// Small world queries the construction, dock and supply code share. Services other than the economy are optional in a
// world (`World.services.x` throws when absent), so every optional one is read through a guard here.

import type { SimObject, Terrain, World } from '../contracts';
import { hasStatus } from '../core/status';
import { CELL_SIZE } from '../path/grid';
import type { PathfinderImpl } from '../path/queue';

export function pathfinderOf(world: World): PathfinderImpl | null {
  try {
    return world.services.pathfinder as PathfinderImpl;
  } catch {
    return null;
  }
}

export function terrainOf(world: World): Terrain | null {
  try {
    return world.services.terrain;
  } catch {
    return null;
  }
}

/** Ground height at a point; 0 in a world without a terrain service (tests). */
export function groundHeight(world: World, x: number, y: number): number {
  return terrainOf(world)?.heightAt(x, y) ?? 0;
}

/**
 * Type of the pathfinding cell at a point (`PATH_CELL_*`), or null when the point is off the grid or the world has no
 * pathfinder. EA reads the same cell (`BuildAssistant.cpp:512`, `PartitionManager.cpp:3752`).
 */
export function cellTypeAt(world: World, x: number, y: number): number | null {
  const pf = pathfinderOf(world);
  if (pf === null) return null;
  const g = pf.grid;
  const cx = Math.floor((x - g.originX) / CELL_SIZE);
  const cy = Math.floor((y - g.originY) / CELL_SIZE);
  if (!g.contains(cx, cy)) return null;
  return g.type[g.index(cx, cy)] as number;
}

export const isStructure = (o: SimObject): boolean => o.template.kinds.includes('structure');

/** EA `KINDOF_IMMOBILE`; every structure counts (the stock rules mark them all, hand-built ones need not). */
export const isImmobileKind = (o: SimObject): boolean => o.template.kinds.includes('immobile') || o.template.kinds.includes('structure');

export const isDown = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');

/**
 * EA `BuildAssistant::isRemovableForConstruction`: shrubbery, cleared-by-build kinds, and anything dead. A 2050 wreck is what Zero Hour's rubble of a dead building is, so it is
 * removable too: building on a ruin clears it (and the scrap in it). Not a Scrap Rain pile (`inert`), which is built over and stays.
 */
export function isRemovableForConstruction(o: SimObject): boolean {
  const kinds = o.template.kinds;
  return kinds.includes('shrubbery') || kinds.includes('clearedByBuild') || (kinds.includes('wreck') && !kinds.includes('inert')) || isDown(o);
}

/** Ids in ascending order are the iteration order everywhere; this is the live, not-destroyed object list. */
export function liveObjects(world: World): SimObject[] {
  return world.objects().filter((o) => !hasStatus(o.status, 'destroyed'));
}
