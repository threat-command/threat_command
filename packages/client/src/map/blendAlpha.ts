// Per-corner interpolation over one terrain cell (Milestone 3 plan 3.4, 6.5).
//
// EA draws a cell as four vertices (0 = (x,y), 1 = (x+1,y), 2 = (x+1,y+1), 3 = (x,y+1)) and two triangles. Without
// FLIP_TRIANGLES the split is the diagonal 0-2 (triangles 0,1,2 and 0,2,3); a flagged cell rotates its vertices so
// the split becomes 1-3 (triangles 1,2,3 and 1,3,0). The GPU then interpolates every vertex attribute linearly
// over the triangle that contains the pixel. The terrain shader mirrors these functions line for line, so this is the
// reference the node tests pin; "bilinear" interpolation would be a different surface.

/** Alpha (0 or 1) of corner `i` for a 4-bit corner mask (bit i = corner i has alpha 255). */
export function cornerAlpha(corners: number, i: number): number {
  return (corners >> i) & 1;
}

/**
 * Value at (s, t) inside a cell (s east, t north, both 0..1) of an attribute with corner values v0..v3, interpolated
 * over the triangle split chosen by `flip` (false: diagonal 0-2, true: diagonal 1-3).
 */
export function interpolateCell(s: number, t: number, flip: boolean, v0: number, v1: number, v2: number, v3: number): number {
  if (!flip) {
    // diagonal from (0,0) to (1,1): s >= t is the lower-right triangle 0,1,2
    if (s >= t) return v0 + s * (v1 - v0) + t * (v2 - v1);
    return v0 + s * (v2 - v3) + t * (v3 - v0);
  }
  // diagonal from (1,0) to (0,1): s + t >= 1 is the upper-right triangle 1,2,3
  if (s + t >= 1) return v1 * (1 - t) + v2 * (s + t - 1) + v3 * (1 - s);
  return v0 + s * (v1 - v0) + t * (v3 - v0);
}

/** Blend alpha (0..1) at (s, t) for a layer with the given corner mask and triangle split. */
export function blendAlpha(s: number, t: number, corners: number, flip: boolean): number {
  return interpolateCell(s, t, flip, cornerAlpha(corners, 0), cornerAlpha(corners, 1), cornerAlpha(corners, 2), cornerAlpha(corners, 3));
}
