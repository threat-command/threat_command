// A computed path and the follow-the-path query (plan 7.4, 7.5; EA `Path`, `PathNode`, `Path::computePointOnPath`,
// `Path::computeFlightDistToGoal`).
//
// A path is the raw list of cell-centre nodes from the A* search plus the "optimized" chain: for each node the
// index of the next node of the smoothed path (or -1). Locomotion follows the optimized chain only.

import type { Vec3 } from '../contracts';
import { persistClasses } from '../persist/registry';

export const PATHFIND_CLOSE_ENOUGH = 1;

/** Line-of-sight test the follower uses to cut corners: passable from (x, y) to the world point on a pathfinding layer (0 = the ground). */
export type LinePassable = (fromX: number, fromY: number, toX: number, toY: number, layer: number) => boolean;

export interface PointOnPath {
  x: number;
  y: number;
  z: number;
  /** Along-path distance from the query position to the end of the path. */
  distAlongPath: number;
  /** The layer the follower should be on (EA `ClosestPointOnPathInfo::layer`): a bridge when the path near the query position is on it. */
  layer: number;
}

export class GamePath {
  readonly x: number[] = [];
  readonly y: number[] = [];
  readonly z: number[] = [];
  readonly canOptimize: boolean[] = [];
  /** Pathfinding layer of each node (EA `PathNode::m_layer`; 0 = ground, a bridge's layer on its deck). */
  readonly layer: number[] = [];
  /** Index of the next node of the smoothed path, -1 at its end. */
  readonly nextOpt: number[] = [];
  readonly optDirX: number[] = [];
  readonly optDirY: number[] = [];
  readonly optDist: number[] = [];
  blockedByAlly = false;
  /** Start of the previous flight-distance query (EA `m_cpopRecentStart`), -1 until used. */
  private flightStart = -1;

  get length(): number {
    return this.x.length;
  }

  append(x: number, y: number, z: number, canOptimize = true, layer = 0): void {
    this.x.push(x);
    this.y.push(y);
    this.z.push(z);
    this.canOptimize.push(canOptimize);
    this.layer.push(layer);
    this.nextOpt.push(-1);
    this.optDirX.push(0);
    this.optDirY.push(0);
    this.optDist.push(0);
  }

  /** Inserts a node at the front (EA `prependNode`). */
  prepend(x: number, y: number, z: number, canOptimize = true, layer = 0): void {
    this.x.unshift(x);
    this.y.unshift(y);
    this.z.unshift(z);
    this.canOptimize.unshift(canOptimize);
    this.layer.unshift(layer);
    this.nextOpt.unshift(-1);
    this.optDirX.unshift(0);
    this.optDirY.unshift(0);
    this.optDist.unshift(0);
  }

  /** Links node `from` to node `to` in the smoothed chain (EA `setNextOptimized`); `to` = -1 ends the chain. */
  setNextOptimized(from: number, to: number): void {
    this.nextOpt[from] = to;
    if (to < 0) {
      this.optDist[from] = 0;
      return;
    }
    let dx = (this.x[to] as number) - (this.x[from] as number);
    let dy = (this.y[to] as number) - (this.y[from] as number);
    let dist = Math.sqrt(dx * dx + dy * dy);
    if (dist === 0) dist = 0.01;
    dx /= dist;
    dy /= dist;
    this.optDirX[from] = dx;
    this.optDirY[from] = dy;
    this.optDist[from] = dist;
  }

  /** Smoothed node indices from the first node. */
  optimizedIndices(): number[] {
    const out: number[] = [];
    let i = 0;
    while (i >= 0 && out.length <= this.length) {
      out.push(i);
      i = this.nextOpt[i] as number;
    }
    return out;
  }

  nodes(indices: readonly number[]): Vec3[] {
    return indices.map((i) => ({ x: this.x[i] as number, y: this.y[i] as number, z: this.z[i] as number }));
  }

  /** The smoothed path as world nodes, start first. */
  smoothed(): Vec3[] {
    return this.nodes(this.optimizedIndices());
  }

  /** The raw A* path as world nodes. */
  raw(): Vec3[] {
    return this.nodes(this.x.map((_, i) => i));
  }

  /**
   * The closest point on the smoothed path to `pos`, led ahead along the direction of travel (EA
   * `computePointOnPath`): when the unit is on the path the goal is the next node; the farther it strays the
   * nearer the goal comes to its projection. `passable` is the corner-cutting line-of-sight test (pinched cells
   * allowed). `objLayer` is the layer the follower is on: from a bridge it never skips ahead past a node (EA `computePointOnPath`).
   */
  computePointOnPath(posX: number, posY: number, passable: LinePassable, objLayer = 0): PointOnPath {
    if (this.length === 0) return { x: 0, y: 0, z: 0, distAlongPath: 0, layer: 0 };
    let outLayer = this.layer[0] as number;
    const last = this.length - 1;
    let outX = this.x[last] as number;
    let outY = this.y[last] as number;
    let outZ = this.z[last] as number;

    let closeNode = -1;
    let closeDistSqr = 99999999.9;
    let totalPathLength = 0;
    let lengthAlongPathToPos = 0;

    let prev = 0;
    for (let node = this.nextOpt[prev] as number; node >= 0; node = this.nextOpt[node] as number) {
      const segDirX = this.optDirX[prev] as number;
      const segDirY = this.optDirY[prev] as number;
      const segLen = this.optDist[prev] as number;
      const px = this.x[prev] as number;
      const py = this.y[prev] as number;
      let along = segDirX * (posX - px) + segDirY * (posY - py);
      let pointX: number;
      let pointY: number;
      let pointZ: number;
      if (along < 0) {
        along = 0;
        pointX = px;
        pointY = py;
        pointZ = this.z[prev] as number;
      } else if (along > segLen) {
        if ((this.nextOpt[node] as number) < 0) {
          along = segLen;
          pointX = this.x[node] as number;
          pointY = this.y[node] as number;
          pointZ = this.z[node] as number;
        } else {
          totalPathLength += segLen;
          prev = node;
          continue;
        }
      } else {
        pointX = px + along * segDirX;
        pointY = py + along * segDirY;
        pointZ = 0;
      }
      const ox = posX - pointX;
      const oy = posY - pointY;
      const offsetSqr = ox * ox + oy * oy;
      if (offsetSqr < closeDistSqr) {
        closeDistSqr = offsetSqr;
        closeNode = prev;
        outX = pointX;
        outY = pointY;
        outZ = pointZ;
        lengthAlongPathToPos = totalPathLength + along;
      }
      totalPathLength += segLen;
      prev = node;
    }

    if (closeNode >= 0 && (this.nextOpt[closeNode] as number) >= 0) {
      const closeNext = this.nextOpt[closeNode] as number;
      if (closeNode > 0 && (this.layer[closeNode - 1] as number) > 0) outLayer = this.layer[closeNode] as number;
      if ((this.layer[closeNode] as number) > 0) outLayer = this.layer[closeNode] as number;
      if ((this.layer[closeNext] as number) > 0) outLayer = this.layer[closeNext] as number;
      const segDirX = this.optDirX[closeNode] as number;
      const segDirY = this.optDirY[closeNode] as number;
      const segLen = this.optDist[closeNode] as number;
      const nextX = this.x[closeNext] as number;
      const nextY = this.y[closeNext] as number;
      const cx = this.x[closeNode] as number;
      const cy = this.y[closeNode] as number;
      const toX = posX - cx;
      const toY = posY - cy;
      let along = segDirX * toX + segDirY * toY;
      if (along < 0) along = 0;
      const offsetSq = toX * toX + toY * toY - along * along;
      const offsetDist = offsetSq <= 0 ? 0 : Math.sqrt(offsetSq);
      const maxPathError = 3 * 10;
      let k = offsetDist * (1 / maxPathError);
      if (k > 1) k = 1;

      let gotPos = false;
      if (passable(posX, posY, nextX, nextY, outLayer)) {
        outX = nextX;
        outY = nextY;
        outZ = this.z[closeNext] as number;
        gotPos = true;
        let tryAhead = along > segLen * 0.5;
        if (!(this.canOptimize[closeNext] as boolean)) tryAhead = false;
        if (this.layer[closeNode] !== this.layer[closeNext]) tryAhead = false; // not past a change of layer
        if (objLayer !== 0) tryAhead = false;
        let veryClose = false;
        if (segLen - along < 1) {
          tryAhead = true;
          veryClose = true;
        }
        if (tryAhead) {
          const next = this.nextOpt[closeNext] as number;
          if (next >= 0) {
            const tryX = (nextX + (this.x[next] as number)) * 0.5;
            const tryY = (nextY + (this.y[next] as number)) * 0.5;
            if (veryClose || passable(posX, posY, tryX, tryY, this.layer[closeNext] as number)) {
              gotPos = true;
              outX = tryX;
              outY = tryY;
              outZ = this.z[closeNext] as number;
            }
          }
        }
      } else if (k > 0.5) {
        const tryDist = along + 0.5 * (segLen - along);
        outX = cx + tryDist * segDirX;
        outY = cy + tryDist * segDirY;
        outZ = this.z[closeNode] as number;
        if (passable(posX, posY, outX, outY, outLayer)) {
          k = 0.5;
          gotPos = true;
        }
      }

      along += (1 - k) * (segLen - along);

      if (!gotPos) {
        if (along > segLen) {
          along = segLen;
          outX = nextX;
          outY = nextY;
          outZ = this.z[closeNext] as number;
        } else {
          outX = cx + along * segDirX;
          outY = cy + along * segDirY;
          outZ = this.z[closeNode] as number;
          const dx = Math.abs(posX - outX);
          const dy = Math.abs(posY - outY);
          const after = this.nextOpt[closeNext] as number;
          if (dx < 1 && dy < 1 && after >= 0) {
            outX = this.x[after] as number;
            outY = this.y[after] as number;
            outZ = this.z[after] as number;
          }
        }
      }
    }

    let distAlongPath = totalPathLength - lengthAlongPathToPos;
    const lenDelta = Math.sqrt((outX - posX) * (outX - posX) + (outY - posY) * (outY - posY));
    if (lenDelta > distAlongPath && distAlongPath > PATHFIND_CLOSE_ENOUGH) distAlongPath = lenDelta;
    return { x: outX, y: outY, z: outZ, distAlongPath, layer: outLayer };
  }

  /**
   * Distance still to fly along a straight-line (aircraft) path and the node to aim at (EA
   * `computeFlightDistToGoal`). Returns 0 when past the goal.
   */
  computeFlightDistToGoal(posX: number, posY: number): { dist: number; goal: Vec3 } {
    if (this.length === 0) return { dist: 0, goal: { x: 0, y: 0, z: 0 } };
    let cur = this.flightStart >= 0 ? this.flightStart : 0;
    if (this.flightStart < 0) this.flightStart = cur;
    let next = this.nextOpt[cur] as number;
    let goal: Vec3 = { x: this.x[cur] as number, y: this.y[cur] as number, z: this.z[cur] as number };
    let distance = 0;
    let useNext = true;
    while (next >= 0) {
      if (useNext) goal = { x: this.x[next] as number, y: this.y[next] as number, z: this.z[next] as number };
      const endX = this.x[next] as number;
      const endY = this.y[next] as number;
      const toGoalX = endX - posX;
      const toGoalY = endY - posY;
      let pathX = endX - (this.x[cur] as number);
      let pathY = endY - (this.y[cur] as number);
      const len = Math.sqrt(pathX * pathX + pathY * pathY);
      if (len > 0) {
        pathX /= len;
        pathY /= len;
      }
      const dot = toGoalX * pathX + toGoalY * pathY;
      if (dot >= 0) {
        distance += dot;
        useNext = false;
      } else if (useNext) {
        this.flightStart = next;
      }
      cur = next;
      next = this.nextOpt[cur] as number;
    }
    return { dist: distance, goal };
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(GamePath);
