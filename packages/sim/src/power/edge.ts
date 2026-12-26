// The map-edge queries the special powers use to place an aircraft: EA `TerrainLogic::findClosestEdgePoint` and `findFarthestEdgePoint` (TerrainLogic.cpp:2060-2134), on the
// playable extent (`map.extent`, EA `getExtent`). Pure; the ground height comes from the terrain service (0 on a world built without one).

import type { Vec3, World } from '../contracts';
import { groundHeight } from '../ocl/runtime';

/** The point on the extent's boundary closest to `from` (ties go to the first of top, right, bottom, left, as EA's loop does); z is the ground height there. */
export function findClosestEdgePoint(world: World, from: { x: number; y: number }): Vec3 {
  const e = world.map.extent;
  const d = [Math.abs(from.y - e.lo.y), Math.abs(from.x - e.hi.x), Math.abs(from.y - e.hi.y), Math.abs(from.x - e.lo.x)];
  let best = 0;
  for (let i = 1; i < 4; i++) if ((d[i] as number) < (d[best] as number)) best = i;
  const out = { x: from.x, y: from.y, z: 0 };
  if (best === 0) out.y = e.lo.y;
  else if (best === 1) out.x = e.hi.x;
  else if (best === 2) out.y = e.hi.y;
  else out.x = e.lo.x;
  out.z = groundHeight(world, out.x, out.y);
  return out;
}

/** The corner of the extent farthest from `from` (EA picks the opposite half on each axis: the half of the map `from` is not in); z is the ground height there. */
export function findFarthestEdgePoint(world: World, from: { x: number; y: number }): Vec3 {
  const e = world.map.extent;
  const out = { x: from.x, y: from.y, z: 0 };
  // `mapExtent.width() / 2` is the half-width, compared with the absolute x (EA compares x with the width, not with the centre: a quirk kept as written)
  out.x = from.x < (e.hi.x - e.lo.x) / 2 ? e.hi.x : e.lo.x;
  out.y = from.y < (e.hi.y - e.lo.y) / 2 ? e.hi.y : e.lo.y;
  out.z = groundHeight(world, out.x, out.y);
  return out;
}

/** EA `TerrainLogic::getExtentIncludingBorder` containment without z (`Region3D::isInRegionNoZ`): inside or on the full extent. */
export function isInsideFullExtent(world: World, p: { x: number; y: number }): boolean {
  const e = world.map.fullExtent;
  return p.x >= e.lo.x && p.x <= e.hi.x && p.y >= e.lo.y && p.y <= e.hi.y;
}
