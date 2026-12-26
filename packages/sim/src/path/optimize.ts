// Path smoothing (plan 7.4; EA `Path::optimize`).
//
// From each anchor node the farthest node is tried first (up to the first node that may not be optimised, or the
// last node), stepping back until the straight segment is passable for the mover. A run of raw nodes that is a
// straight horizontal, vertical or exact-diagonal line is accepted without the line-of-sight test (EA's
// "mightBePassable" shortcut); the integer deltas are reused between the four checks exactly as in the source,
// which is what makes some corridors reduce differently from a pure line-of-sight smoother.

import type { GamePath } from './path';

export interface OptimizeTests {
  /** Corner-cutting line test between two world points on a layer (pinched cells refuse). */
  passable(ax: number, ay: number, bx: number, by: number, layer: number): boolean;
  /** True when the node sits in a non-pinched cliff cell on the layer (climbers may always go there). */
  freeCliff(x: number, y: number, layer: number): boolean;
}

/** Fills `path.nextOpt` with the smoothed chain. */
export function optimizePath(path: GamePath, tests: OptimizeTests): void {
  const n = path.length;
  if (n === 0) return;
  const x = path.x;
  const y = path.y;
  const lay = path.layer;
  let anchor = 0;
  let firstNode = true;
  const firstLayer = lay[0] as number;
  while (anchor !== n - 1) {
    // EA looks across at most ALLOWED_STEPS nodes of a change between the ground and a bridge, so a segment never skips a whole ramp
    let layer = lay[anchor] as number;
    let curLayer = layer;
    let count = 0;
    const ALLOWED_STEPS = 3;
    let node = anchor + 1;
    while (node + 1 < n) {
      count++;
      if (curLayer === 0) {
        if (lay[node] !== curLayer) {
          layer = lay[node] as number;
          curLayer = layer;
          if (count > ALLOWED_STEPS) break;
        }
      } else if (lay[node + 1] !== curLayer) {
        if (count > ALLOWED_STEPS) break;
      }
      curLayer = lay[node] as number;
      if (!(path.canOptimize[node] as boolean)) break;
      node++;
    }
    if (firstNode) {
      layer = firstLayer;
      firstNode = false;
    }
    let optimized = false;
    for (; node !== anchor; node--) {
      const nx = x[node] as number;
      const ny = y[node] as number;
      const ax = x[anchor] as number;
      const ay = y[anchor] as number;
      let isPassable = tests.passable(ax, ay, nx, ny, layer);
      if (tests.freeCliff(nx, ny, layer)) isPassable = true;
      if (!isPassable) {
        let dx = Math.trunc(nx - ax);
        let dy = Math.trunc(ny - ay);
        let might = false;
        if (Math.abs(dx) === 10 && Math.abs(dy) === 10) isPassable = true;
        if (dx === 0) {
          might = true;
          for (let t = node - 1; t >= 0 && t !== anchor; t--) {
            dx = Math.trunc((x[t + 1] as number) - (x[t] as number));
            if (dx !== 0) might = false;
          }
        }
        if (dy === 0) {
          might = true;
          for (let t = node - 1; t >= 0 && t !== anchor; t--) {
            dy = Math.trunc((y[t + 1] as number) - (y[t] as number));
            if (dy !== 0) might = false;
          }
        }
        if (dx === dy) {
          might = true;
          for (let t = node - 1; t >= 0 && t !== anchor; t--) {
            dx = Math.trunc((x[t + 1] as number) - (x[t] as number));
            dy = Math.trunc((y[t + 1] as number) - (y[t] as number));
            if (dy !== dx) might = false;
          }
        }
        if (dx === -dy) {
          might = true;
          for (let t = node - 1; t >= 0 && t !== anchor; t--) {
            dx = Math.trunc((x[t + 1] as number) - (x[t] as number));
            dy = Math.trunc((y[t + 1] as number) - (y[t] as number));
            if (dy !== -dx) might = false;
          }
        }
        if (might) isPassable = true;
      }
      if (isPassable) {
        path.setNextOptimized(anchor, node);
        anchor = node;
        optimized = true;
        break;
      }
    }
    if (!optimized) {
      path.setNextOptimized(anchor, anchor + 1);
      anchor++;
    }
  }
}
