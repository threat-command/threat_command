// Bridge geometry (Milestone 3b; EA `Bridge` in TerrainLogic.cpp, `W3DBridge::getBridgeInfo` in W3DBridgeBuffer.cpp). Pure: no world, no pathfinder.
//
// A bridge is the rectangle between two map points: the corners are the points moved sideways by the model's y extent times its scale
// (`fromLeft`, `fromRight`, `toLeft`, `toRight`; "left" is the side the vector (-dy, dx) points to). The deck is the plane through
// fromLeft, fromRight and toLeft, so it slopes along the bridge and is level across it. A landmark bridge (an object with a `bridge` module) is the
// object's box geometry, flat at the object's height.

import type { Vec2, Vec3 } from '../contracts';
import { persistClasses } from '../persist/registry';

/** EA `PATHFIND_CELL_SIZE_F`. */
export const CELL = 10;
/** EA `BRIDGE_FLOAT_AMT`: a map-placed bridge floats this far above the terrain at its end points. */
export const BRIDGE_FLOAT_AMOUNT = 0.25;
/** EA `LAYER_Z_CLOSE_ENOUGH_F`: how close in z an object has to be to interact with a layer. */
export const LAYER_Z_CLOSE_ENOUGH = 10;

export interface Region2 { lo: Vec2; hi: Vec2 }

/** EA `BridgeInfo`: the four deck corners, the end centres and the width. */
export interface BridgeCorners {
  from: Vec3;
  to: Vec3;
  fromLeft: Vec3;
  fromRight: Vec3;
  toLeft: Vec3;
  toRight: Vec3;
  width: number;
}

const normalize2 = (x: number, y: number): Vec2 => {
  const len = Math.sqrt(x * x + y * y);
  return len === 0 ? { x: 0, y: 0 } : { x: x / len, y: y / len };
};
const lerpPoint = (a: Vec3, nx: number, ny: number, d: number): Vec3 => ({ x: a.x + nx * d, y: a.y + ny * d, z: a.z });

/**
 * `W3DBridge::getBridgeInfo`: the corners of a map-placed bridge from its end points (z already on the terrain plus `BRIDGE_FLOAT_AMOUNT`),
 * the model's y extent (`minY`, `maxY`) and `BridgeScale`.
 */
export function cornersFromEndpoints(from: Vec3, to: Vec3, minY: number, maxY: number, scale: number): BridgeCorners {
  const n = normalize2(-(to.y - from.y), to.x - from.x);
  return {
    from: { ...from },
    to: { ...to },
    fromLeft: lerpPoint(from, n.x, n.y, maxY * scale),
    fromRight: lerpPoint(from, n.x, n.y, minY * scale),
    toLeft: lerpPoint(to, n.x, n.y, maxY * scale),
    toRight: lerpPoint(to, n.x, n.y, minY * scale),
    width: (maxY - minY) * scale,
  };
}

/**
 * `Bridge::Bridge(Object*)`: the corners of a landmark bridge from the object's box (`majorRadius` along its heading, `minorRadius` across),
 * all at the object's z. `cos` and `sin` of the heading come from the caller (the deterministic trig).
 */
export function cornersFromBox(pos: Vec3, cos: number, sin: number, halfX: number, halfY: number): BridgeCorners {
  const fromLeft = { x: pos.x - halfX * cos - halfY * sin, y: pos.y + halfY * cos - halfX * sin, z: pos.z };
  const toLeft = { x: pos.x + halfX * cos - halfY * sin, y: pos.y + halfY * cos + halfX * sin, z: pos.z };
  const fromRight = { x: pos.x - halfX * cos + halfY * sin, y: pos.y - halfY * cos - halfX * sin, z: pos.z };
  const toRight = { x: pos.x + halfX * cos + halfY * sin, y: pos.y - halfY * cos + halfX * sin, z: pos.z };
  return {
    from: { x: (fromLeft.x + fromRight.x) / 2, y: (fromLeft.y + fromRight.y) / 2, z: (fromLeft.z + fromRight.z) / 2 },
    to: { x: (toLeft.x + toRight.x) / 2, y: (toLeft.y + toRight.y) / 2, z: (toLeft.z + toRight.z) / 2 },
    fromLeft, fromRight, toLeft, toRight,
    width: 2 * halfY,
  };
}

/**
 * EA `LineInRegion` (TerrainLogic.cpp:488): clips the segment to the region and reports whether the clipped ends are inside. Ported with its
 * quirks (the second end is clipped with the first end's slope, the x clip of the second end divides by a stale delta), because the layer's
 * entry, end and side cells are whatever this says they are.
 */
export function lineInRegion(p1: Vec2, p2: Vec2, clip: Region2): boolean {
  const LEFT = 1;
  const RIGHT = 2;
  const BOTTOM = 4;
  const TOP = 8;
  const clipLeft = clip.lo.x;
  const clipRight = clip.hi.x;
  const clipTop = clip.lo.y;
  const clipBottom = clip.hi.y;
  let x1 = p1.x;
  let y1 = p1.y;
  let x2 = p2.x;
  let y2 = p2.y;
  let code1 = 0;
  if (x1 < clipLeft) code1 = LEFT; else if (x1 > clipRight) code1 = RIGHT;
  if (y1 < clipTop) code1 |= TOP; else if (y1 > clipBottom) code1 |= BOTTOM;
  let code2 = 0;
  if (x2 < clipLeft) code2 = LEFT; else if (x2 > clipRight) code2 = RIGHT;
  if (y2 < clipTop) code2 |= TOP; else if (y2 > clipBottom) code2 |= BOTTOM;
  if ((code1 | code2) === 0) return true;
  if ((code1 & code2) !== 0) return false;
  let diff: number;
  if (code1 !== 0) {
    if ((code1 & TOP) !== 0) {
      diff = y2 - y1;
      if (diff === 0) return false;
      x1 += ((x2 - x1) * (clipTop - y1)) / diff;
      y1 = clipTop;
    } else if ((code1 & BOTTOM) !== 0) {
      diff = y2 - y1;
      if (diff === 0) return false;
      x1 += ((x2 - x1) * (clipBottom - y1)) / diff;
      y1 = clipBottom;
    }
    if (x1 > clipRight) {
      diff = x2 - x1;
      if (diff === 0) return false;
      y1 += ((y2 - y1) * (clipRight - x1)) / diff;
      x1 = clipRight;
    } else if (x1 < clipLeft) {
      diff = x2 - x1;
      if (diff === 0) return false;
      y1 += ((y2 - y1) * (clipLeft - x1)) / diff;
      x1 = clipLeft;
    }
  }
  if (code2 !== 0) {
    if ((code2 & TOP) !== 0) {
      diff = y2 - y1;
      if (diff === 0) return false;
      x2 += ((x2 - x1) * (clipTop - y2)) / diff;
      y2 = clipTop;
    } else if ((code2 & BOTTOM) !== 0) {
      diff = y2 - y1;
      if (diff === 0) return false;
      x2 += ((x2 - x1) * (clipBottom - y2)) / diff;
      y2 = clipBottom;
    }
    if (x2 > clipRight) {
      diff = x2 - x1;
      if (diff === 0) return false;
      y2 += ((y2 - y1) * (clipRight - x2)) / diff;
      x2 = clipRight;
    } else if (x2 < clipLeft) {
      diff = x2 - x1;
      if (diff === 0) return false;
      y2 += ((y2 - y1) * (clipLeft - x2)) / diff;
      x2 = clipLeft;
    }
  }
  return x1 >= clipLeft && x1 <= clipRight && y1 >= clipTop && y1 <= clipBottom && x2 >= clipLeft && x2 <= clipRight && y2 >= clipTop && y2 <= clipBottom;
}

/** Inclusive 2D point-in-triangle (WWMath `Point_In_Triangle_2D`, edges count as inside). */
function inTriangle(a: Vec3, b: Vec3, c: Vec3, px: number, py: number): boolean {
  const d1 = (px - b.x) * (a.y - b.y) - (a.x - b.x) * (py - b.y);
  const d2 = (px - c.x) * (b.y - c.y) - (b.x - c.x) * (py - c.y);
  const d3 = (px - a.x) * (c.y - a.y) - (c.x - a.x) * (py - a.y);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/** A bridge's corners with the tests the pathfinder and the physics ask of it (EA `Bridge`). */
export class BridgeGeometry {
  readonly corners: BridgeCorners;
  readonly bounds: Region2;

  constructor(corners: BridgeCorners) {
    this.corners = corners;
    const pts = [corners.fromLeft, corners.fromRight, corners.toLeft, corners.toRight];
    this.bounds = {
      lo: { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) },
      hi: { x: Math.max(...pts.map((p) => p.x)), y: Math.max(...pts.map((p) => p.y)) },
    };
  }

  /** `Bridge::isPointOnBridge`. */
  isPointOnBridge(x: number, y: number): boolean {
    const b = this.bounds;
    if (x < b.lo.x || x > b.hi.x || y < b.lo.y || y > b.hi.y) return false;
    const c = this.corners;
    return inTriangle(c.fromLeft, c.fromRight, c.toLeft, x, y) || inTriangle(c.fromRight, c.toLeft, c.toRight, x, y);
  }

  /** `Bridge::getBridgeHeight`: the deck plane's z at (x, y); the plane is level across the bridge and slopes along it. */
  heightAt(x: number, y: number): number {
    const c = this.corners;
    const dx = c.toLeft.x - c.fromLeft.x;
    const dy = c.toLeft.y - c.fromLeft.y;
    const dz = c.toLeft.z - c.fromLeft.z;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return c.fromLeft.z;
    const t = ((x - c.fromLeft.x) * dx + (y - c.fromLeft.y) * dy) / len2;
    return c.fromLeft.z + dz * t;
  }

  /** The deck plane's unit normal (EA `PlaneClass::N`, pointing up). */
  normal(): Vec3 {
    const c = this.corners;
    const dx = c.toLeft.x - c.fromLeft.x;
    const dy = c.toLeft.y - c.fromLeft.y;
    const dz = c.toLeft.z - c.fromLeft.z;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return { x: 0, y: 0, z: 1 };
    // z = z0 + dz * (p . d) / len2  =>  gradient (dz dx / len2, dz dy / len2); normal (-gx, -gy, 1) normalised
    const gx = (dz * dx) / len2;
    const gy = (dz * dy) / len2;
    const len = Math.sqrt(gx * gx + gy * gy + 1);
    return { x: -gx / len, y: -gy / len, z: 1 / len };
  }

  /** The unit vector across the bridge from the left side of the from end to its right side (EA `endVector`). */
  private acrossFrom(): Vec2 {
    const c = this.corners;
    return normalize2(c.fromRight.x - c.fromLeft.x, c.fromRight.y - c.fromLeft.y);
  }

  /** `Bridge::isCellOnEnd`: the cell is crossed by the segment one cell inside either end of the deck. */
  isCellOnEnd(cell: Region2): boolean {
    const c = this.corners;
    const e = this.acrossFrom();
    const ex = e.x * CELL;
    const ey = e.y * CELL;
    const fromLeft = { x: c.fromLeft.x + ex, y: c.fromLeft.y + ey };
    const fromRight = { x: c.fromRight.x - ex, y: c.fromRight.y - ey };
    const toLeft = { x: c.toLeft.x + ex, y: c.toLeft.y + ey };
    const toRight = { x: c.toRight.x - ex, y: c.toRight.y - ey };
    return lineInRegion(fromLeft, fromRight, cell) || lineInRegion(toLeft, toRight, cell);
  }

  /** `Bridge::isCellOnSide`: the cell is crossed by one of the four lines just outside the deck's long sides. */
  isCellOnSide(cell: Region2): boolean {
    const c = this.corners;
    const e = this.acrossFrom();
    const ex = e.x * CELL * 0.51;
    const ey = e.y * CELL * 0.51;
    let fromLeft = { x: c.fromLeft.x - ex, y: c.fromLeft.y - ey };
    let fromRight = { x: c.fromRight.x + ex, y: c.fromRight.y + ey };
    let toLeft = { x: c.toLeft.x - ex, y: c.toLeft.y - ey };
    let toRight = { x: c.toRight.x + ex, y: c.toRight.y + ey };
    if (lineInRegion(fromLeft, toLeft, cell)) return true;
    if (lineInRegion(fromRight, toRight, cell)) return true;
    fromLeft = { x: fromLeft.x - ex, y: fromLeft.y - ey };
    fromRight = { x: fromRight.x + ex, y: fromRight.y + ey };
    toLeft = { x: toLeft.x - ex, y: toLeft.y - ey };
    toRight = { x: toRight.x + ex, y: toRight.y + ey };
    if (lineInRegion(fromLeft, toLeft, cell)) return true;
    return lineInRegion(fromRight, toRight, cell);
  }

  /** `Bridge::isCellEntryPoint`: where a unit steps from the ground onto the deck: the segments half a cell outside each end, one cell in from the sides. */
  isCellEntryPoint(cell: Region2): boolean {
    const c = this.corners;
    const e = this.acrossFrom();
    const ex = e.x * CELL;
    const ey = e.y * CELL;
    const b = normalize2(c.to.x - c.from.x, c.to.y - c.from.y);
    const bx = b.x * (CELL / 2);
    const by = b.y * (CELL / 2);
    const fromLeft = { x: c.fromLeft.x - bx + ex, y: c.fromLeft.y - by + ey };
    const fromRight = { x: c.fromRight.x - bx - ex, y: c.fromRight.y - by - ey };
    const toLeft = { x: c.toLeft.x + bx + ex, y: c.toLeft.y + by + ey };
    const toRight = { x: c.toRight.x + bx - ex, y: c.toRight.y + by - ey };
    return lineInRegion(fromLeft, fromRight, cell) || lineInRegion(toLeft, toRight, cell);
  }

  /** `W3DBridgeBuffer` / `TerrainLogic::getBridgeAttackPoints`: the two points a weapon aims at to cut the bridge (half a width in from each end). */
  attackPoints(): [Vec3, Vec3] {
    const c = this.corners;
    const d = normalize3(c.to.x - c.from.x, c.to.y - c.from.y, c.to.z - c.from.z);
    const ax = c.fromRight.x - c.fromLeft.x;
    const ay = c.fromRight.y - c.fromLeft.y;
    const az = c.fromRight.z - c.fromLeft.z;
    const len = Math.sqrt(ax * ax + ay * ay + az * az) / 2;
    return [
      { x: c.from.x + d.x * len, y: c.from.y + d.y * len, z: c.from.z + d.z * len },
      { x: c.to.x - d.x * len, y: c.to.y - d.y * len, z: c.to.z - d.z * len },
    ];
  }
}

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.sqrt(x * x + y * y + z * z);
  return len === 0 ? { x: 0, y: 0, z: 0 } : { x: x / len, y: y / len, z: z / len };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(BridgeGeometry);
