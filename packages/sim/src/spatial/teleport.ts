// Owner: 2050 (FI-6a-7, docs/components/blink-override.md). `teleportTo(world, obj, pos)`: places an object at a point at once, the one move that the Wraith's Blink, the Mender's Recall (6a-8) and
// the Recall power (FI-7) share. It does not judge the point: legality is `legalSpot`, which each power asks (through its target verdict) before it calls this.
//
// What it does: the object's position and height change, the partition re-buckets it, its path goal and physics are released, its order is cancelled (a stop: the team gives the next one) and
// `teleported` is emitted. What it keeps: health, owner, veterancy, upgrades, everything it carries. No random draw.
//
// `legalSpot` is the point itself, not a search around it: on the map, a ground cell a unit of the object's own shape can stand on (no cliff, no impassable cell, no water the shape cannot
// swim, no overlap with another object). It is `findPositionAround` with both radii 0 and a fixed start angle, so it draws nothing from the RNG.

import type { SimObject, Vec2, Vec3, World } from '../contracts';
import { groundHeight, placeObject } from '../ocl/runtime';
import { pathfinderOf } from '../construction/queries';
import { findPositionAround } from './findPosition';

/** The standing point at `at` for `obj`, or null when it is off the map or the point is not one the object could stand on. */
export function legalSpot(world: World, obj: SimObject, at: Vec2): Vec3 | null {
  const ext = world.map.fullExtent;
  if (at.x < ext.lo.x || at.x > ext.hi.x || at.y < ext.lo.y || at.y > ext.hi.y) return null;
  return findPositionAround(world, { x: at.x, y: at.y, z: groundHeight(world, at.x, at.y) }, { minRadius: 0, maxRadius: 0, startAngle: 0, ignore: obj.id, probe: obj.geometry });
}

/** Places `obj` at `pos` at once (see the header). The point is taken as given: ask `legalSpot` first. */
export function teleportTo(world: World, obj: SimObject, pos: Vec2): void {
  const from = { x: obj.pos.x, y: obj.pos.y };
  obj.slots.ai?.clearQueue?.();
  obj.slots.ai?.stop();
  obj.slots.locomotion?.clearGoal();
  pathfinderOf(world)?.releaseGoal(obj);
  obj.slots.physics?.scrub();
  placeObject(world, obj, pos.x, pos.y, obj.layer === 'ground' ? groundHeight(world, pos.x, pos.y) : obj.pos.z);
  world.emit({ type: 'teleported', id: obj.id, from, to: { x: pos.x, y: pos.y } });
}
