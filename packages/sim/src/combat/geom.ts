// Owner: WP-C. Geometry and distance helpers the combat code needs (plan 3.5; EA Geometry.cpp, PartitionManager.cpp).
// WP-A's `spatial/geometry.ts` owns the general versions; these are the few the weapon and damage rules use, kept
// local so combat tests do not depend on the partition. They must agree with A's: the integration pass checks that.

import type { Geometry, SimObject, Vec3, World } from '../contracts';

/** Radius of the circle around the footprint: box = sqrt(major^2 + minor^2), else the major radius. */
export function boundingCircleRadius(g: Geometry): number {
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

/** Radius of the sphere around the whole shape (EA `calcBoundingStuff`). */
export function boundingSphereRadius(g: Geometry): number {
  if (g.shape === 'sphere') return g.majorRadius;
  if (g.shape === 'cylinder') return Math.max(g.height * 0.5, g.majorRadius);
  const h = g.height * 0.5;
  return Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius + h * h);
}

/** Height of the geometry centre above the object's position (a sphere's position is its centre). */
export function zDeltaToCenter(g: Geometry): number {
  return g.shape === 'sphere' ? 0 : g.height * 0.5;
}

export function centerOf(obj: SimObject): Vec3 {
  return { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z + zDeltaToCenter(obj.geometry) };
}

/** 2D distance between bounding circles, never negative (EA `distCalcProc_BoundaryAndBoundary_2D`). */
export function circleDistance2d(a: SimObject, b: SimObject): number {
  const dx = b.pos.x - a.pos.x;
  const dy = b.pos.y - a.pos.y;
  const d = Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(a.geometry) - boundingCircleRadius(b.geometry);
  return d > 0 ? d : 0;
}

/** 2D distance from a bounding circle to a point. */
export function circleToPoint2d(a: SimObject, p: Vec3): number {
  const dx = p.x - a.pos.x;
  const dy = p.y - a.pos.y;
  const d = Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(a.geometry);
  return d > 0 ? d : 0;
}

/** 3D distance from a point to a victim's bounding sphere (centre = position + z delta), never negative. */
export function pointToSphere3d(p: Vec3, victim: SimObject): number {
  const dx = victim.pos.x - p.x;
  const dy = victim.pos.y - p.y;
  const dz = victim.pos.z + zDeltaToCenter(victim.geometry) - p.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - boundingSphereRadius(victim.geometry);
  return d > 0 ? d : 0;
}

/** Ground height from the terrain service, or `fallback` when the world has none. */
export function groundHeight(world: World, x: number, y: number, fallback: number): number {
  try {
    return world.services.terrain.heightAt(x, y);
  } catch {
    return fallback; // `world.services.terrain` throws when no terrain was passed to the world (contracts.ts Services)
  }
}

export function distance3d(a: Vec3, b: Vec3): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
