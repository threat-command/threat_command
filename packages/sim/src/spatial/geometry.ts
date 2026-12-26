// Geometry radii (plan 3.5, EA `Geometry.cpp` calcBoundingStuff). Positions are the bottom centre of the geometry.

import type { Geometry } from '../contracts';

/** Radius of the 2D bounding circle: sphere and cylinder use the major radius; a box uses sqrt(major^2 + minor^2). */
export function boundingCircleRadius(g: Geometry): number {
  if (g.shape === 'box') return Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius);
  return g.majorRadius;
}

/** Radius of the 3D bounding sphere. A cylinder is at least as tall as it is wide; a box includes half its height. */
export function boundingSphereRadius(g: Geometry): number {
  switch (g.shape) {
    case 'sphere':
      return g.majorRadius;
    case 'cylinder': {
      const half = g.height * 0.5;
      return half < g.majorRadius ? g.majorRadius : half;
    }
    case 'box': {
      const half = g.height * 0.5;
      return Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius + half * half);
    }
  }
}

/** Height of the geometry's centre above its position (0 for a sphere, half the height otherwise). */
export function zDeltaToCenter(g: Geometry): number {
  return g.shape === 'sphere' ? 0 : g.height * 0.5;
}
