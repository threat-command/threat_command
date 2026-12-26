// Distance measures between objects and points (plan 5.6, EA `PartitionManager.cpp` distCalcProc_*).
// "Boundary" distances subtract the bounding circle (2D) or sphere (3D) radii and never go below zero.

import type { DistanceType, Geometry, Vec3 } from '../contracts';
import { boundingCircleRadius, boundingSphereRadius, zDeltaToCenter } from './geometry';

/**
 * Squared distance between point A (with optional geometry) and point B (with optional geometry).
 * A missing geometry counts as a point. 3D boundary distances measure between geometry centres.
 */
export function distanceSquared(a: Vec3, ga: Geometry | null, b: Vec3, gb: Geometry | null, type: DistanceType): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  switch (type) {
    case 'center2d':
      return dx * dx + dy * dy;
    case 'center3d': {
      const dz = b.z - a.z;
      return dx * dx + dy * dy + dz * dz;
    }
    case 'boundingCircle2d': {
      const actualSq = dx * dx + dy * dy;
      const rad = (ga === null ? 0 : boundingCircleRadius(ga)) + (gb === null ? 0 : boundingCircleRadius(gb));
      return shrink(actualSq, rad);
    }
    case 'boundingSphere3d': {
      const dz = b.z + (gb === null ? 0 : zDeltaToCenter(gb)) - (a.z + (ga === null ? 0 : zDeltaToCenter(ga)));
      const actualSq = dx * dx + dy * dy + dz * dz;
      const rad = (ga === null ? 0 : boundingSphereRadius(ga)) + (gb === null ? 0 : boundingSphereRadius(gb));
      return shrink(actualSq, rad);
    }
  }
}

function shrink(actualSq: number, totalRadius: number): number {
  if (!(totalRadius > 0)) return actualSq;
  const shrunk = Math.sqrt(actualSq) - totalRadius;
  return shrunk <= 0 ? 0 : shrunk * shrunk;
}

export function distance(a: Vec3, ga: Geometry | null, b: Vec3, gb: Geometry | null, type: DistanceType): number {
  return Math.sqrt(distanceSquared(a, ga, b, gb, type));
}
