// Scenery under a new structure (plan 6.12 step 4, decision M5-D6): trees, bushes and props are client scenery, so when the sim clears
// a footprint for construction (event `clearedForConstruction`) the client hides the instances that stand in it. Pure geometry.

export interface Footprint {
  center: { x: number; y: number };
  /** Half extents along the footprint's own axes (the template geometry's major and minor radius). */
  halfX: number;
  halfY: number;
  /** Radians, counter-clockwise about +z (the sim's yaw). */
  yaw: number;
}

/** True when the point lies inside the (rotated) rectangle, `margin` world units beyond its edge. */
export function insideFootprint(f: Footprint, x: number, y: number, margin = 0): boolean {
  const dx = x - f.center.x;
  const dy = y - f.center.y;
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  // into the footprint's frame: rotate by -yaw
  const lx = dx * c + dy * s;
  const ly = -dx * s + dy * c;
  return Math.abs(lx) <= f.halfX + margin && Math.abs(ly) <= f.halfY + margin;
}

/** Indices of the instances (x, y pairs) inside the footprint. */
export function instancesInside(f: Footprint, xy: ArrayLike<number>, margin = 0): number[] {
  const out: number[] = [];
  for (let i = 0; i * 2 < xy.length; i++) if (insideFootprint(f, xy[i * 2] as number, xy[i * 2 + 1] as number, margin)) out.push(i);
  return out;
}

/** Collapses instance `index` of a 4 x 4 matrix buffer to nothing (all zero), which draws no pixels. */
export function hideInstance(matrices: Float32Array, index: number): void {
  matrices.fill(0, index * 16, index * 16 + 16);
}
