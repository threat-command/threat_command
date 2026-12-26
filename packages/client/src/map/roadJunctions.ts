// Owner: WP-B (Models in motion, shadows, special draws and road junctions). EA's road junction pass as a pure function (W3DRoadBuffer.cpp), docs/plans/milestone-look.md 5.6.
//
// The sequence is EA's `loadRoads`:
//   1. addMapObjects            segments of each pair of flagged map points, joined end to end into chains (checkLinkBefore / checkLinkAfter), duplicates dropped
//   2. updateCountsAndFlags     how many segments of the same type meet at each end
//   3. insertTeeIntersections   3 meeting ends: a Y (insertY) or a tee (insertTee: straight tee or slanted "H"); 4 meeting ends: the 4-way (insert4Way)
//   4. insertCurveSegments      two chained segments that bend by 0.9 steps of 30 degrees or more get arc pieces and trimmed ends (insertCurveSegmentAt), otherwise a miter
//   5. insertCrossTypeJoins     an open end flagged ROAD_JOIN gets an alpha join, turned to lie along a road of another type when one is under it (stacking adjusted)
//   6. preloadRoadsInVertexAndIndexBuffers  the `load*` functions: every piece becomes a quad of corners and is meshed by loadFloat4PtSection
// then the buffer of each road type lists its pieces by kind (SEGMENT, CURVE, TEE, FOUR_WAY, Y, H, H_FLIP, ALPHA_JOIN) and the types draw by stacking order.
//
// The geometry is ported; the rendering is not (roadLayer.ts floats the pieces on the terrain). Vectors are immutable here: EA copies `Vector2` by value, and assigning a fresh
// object everywhere keeps that behaviour without aliasing. Heights come from the caller (`maxCellHeight`, EA's `getMaxCellHeight`).
//
// Not ported: the per-view visibility culling of `visibilityChanged` (every piece is kept), the per-type vertex budget (`MaxRoadVertex`), the dynamic-light path (`loadLit4PtSection`,
// compiled out in EA) and the DX8 shader passes.
import type { MapRoadV3, RoadTypesV0 } from '@threat-command/packs';

/** `MAP_XY_FACTOR` and `MAP_HEIGHT_SCALE` of EA; the caller passes the same numbers. */
const MAP_XY = 10;
const DEFAULT_SCALE = 8; // DEFAULT_ROAD_SCALE
const MIN_ROAD_SEGMENT = 0.25;
const TEE_WIDTH_ADJUSTMENT = 1.03;
const CORNER_RADIUS = 1.5;
const TIGHT_CORNER_RADIUS = 0.5;
const MAX_SEG_VERTEX = 500;
const MAX_SEG_INDEX = 2000;
const MAX_ROWS = 100;

export type RoadPieceKind = 'straight' | 'curve' | 'tee' | 'fourWay' | 'y' | 'h' | 'hFlip' | 'alphaJoin';

/** EA's `TCorner` order: the order a type's buffer lists its pieces. */
const CORNER_ORDER: readonly RoadPieceKind[] = ['straight', 'curve', 'tee', 'fourWay', 'y', 'h', 'hFlip', 'alphaJoin'];

export interface RoadPiece {
  kind: RoadPieceKind;
  /** The road type id (`zh.TwoLane`). */
  type: string;
  /** x, y, z per vertex (sim units; z is the float height). */
  positions: number[];
  /** u, v per vertex in the type's atlas (DirectX v: 0 at the top). */
  uvs: number[];
  indices: number[];
  /** Alpha join only: the road type it lies along (a cross-type join), null for a plain fade-out cap. */
  joinedTo: string | null;
}

export interface RoadLayout {
  /** The pieces in draw order: types by stacking, then kinds in `CORNER_ORDER`, then input order. */
  pieces: RoadPiece[];
  /** Road type ids in draw order (types with at least one piece). */
  typeOrder: string[];
  /** Pieces per kind, for diagnostics and tests. */
  counts: Record<RoadPieceKind, number>;
  /** Segments that came out of the segment pass (before junctions), after duplicates were dropped. */
  segments: number;
}

export interface RoadLayoutOptions {
  /** `getMaxCellHeight(x, y)`: the highest corner of the terrain cell under the point (world units). Flat zero when absent. */
  maxCellHeight?: (x: number, y: number) => number;
  /** `MAP_HEIGHT_SCALE`: the float amount over the terrain is a eighth of it, the column merge tolerance 1.1 times it. */
  heightScale?: number;
  /** `MaxRoadSegments` of GameData.ini (4000 in stock). */
  maxSegments?: number;
}

// ---- vectors (immutable) ----

interface V2 { readonly x: number; readonly y: number }
const v2 = (x: number, y: number): V2 => ({ x, y });
const ZERO: V2 = v2(0, 0);
const add = (a: V2, b: V2): V2 => v2(a.x + b.x, a.y + b.y);
const sub = (a: V2, b: V2): V2 => v2(a.x - b.x, a.y - b.y);
const mul = (a: V2, k: number): V2 => v2(a.x * k, a.y * k);
const dot = (a: V2, b: V2): number => a.x * b.x + a.y * b.y;
const len = (a: V2): number => Math.hypot(a.x, a.y);
const eq = (a: V2, b: V2): boolean => a.x === b.x && a.y === b.y;
/** `Vector2::Normalize`: a zero vector stays zero. */
const norm = (a: V2): V2 => { const l2 = a.x * a.x + a.y * a.y; if (l2 === 0) return a; const o = 1 / Math.sqrt(l2); return v2(a.x * o, a.y * o); };
/** `Vector2::Rotate(theta)`: counter-clockwise. */
const rot = (a: V2, theta: number): V2 => { const s = Math.sin(theta); const c = Math.cos(theta); return v2(a.x * c + a.y * -s, a.x * s + a.y * c); };
/** `Vector3::Cross_Product_Z`. */
const crossZ = (a: V2, b: V2): number => a.x * b.y - a.y * b.x;
/** `xpSign`. */
const xpSign = (a: V2, b: V2): number => { const x = a.x * b.y - a.y * b.x; return x < 0 ? -1 : x > 0 ? 1 : 0; };

/** `LineSegClass`: a segment with a unit direction (zero when degenerate). */
interface Line { p0: V2; p1: V2; dir: V2; length: number }
const line = (p0: V2, p1: V2): Line => { const dp = sub(p1, p0); const length = len(dp); return { p0, p1, dir: length !== 0 ? mul(dp, 1 / length) : ZERO, length }; };
const closestOnSegment = (l: Line, pos: V2): V2 => {
  const d = dot(l.dir, sub(pos, l.p0));
  if (d <= 0) return l.p0;
  if (d >= l.length) return l.p1;
  return add(l.p0, mul(l.dir, d));
};
/**
 * `LineSegClass::Find_Intersection`: the point of `a` closest to the line of `b`, or null when the two are parallel. In 2D the "closest points of two lines" is the crossing; in
 * 3D EA lifts both to z = 0 so the cross products have only a z part. This is the point on `a`'s line, as the callers (`pInt1`) use it.
 */
function intersect(a: Line, b: Line): V2 | null {
  // cross1 = a.dir x b.dir (z only); cross2 = (b.p0 - a.p0) x b.dir (z only); top1 = cross2.cross1, bottom1 = cross1.cross1
  const c1 = crossZ(a.dir, b.dir);
  const c2 = crossZ(sub(b.p0, a.p0), b.dir);
  const c3 = crossZ(b.dir, a.dir);
  const c4 = crossZ(sub(a.p0, b.p0), a.dir);
  const bottom1 = c1 * c1;
  const bottom2 = c3 * c3;
  if (bottom1 === 0 || bottom2 === 0) return null;
  const length1 = (c2 * c1) / bottom1;
  return add(a.p0, mul(a.dir, length1));
}

/** How far from the joint a mitred corner may land, in half widths: past a 96 degree bend the two strips overlap instead of drawing a spike. */
const MITER_REACH = 1.5;
/**
 * The corner of a mitred join, or null when the crossing is no corner of this join. Not in EA: the pieces of one straight road line up to rounding, so their edges cross anywhere along the
 * road, and a corner out there drags the strip's edge and its heights with it (report 20261029-170836). An author's angled join keeps EA's corner, however far.
 */
const miterPoint = (a: Line, b: Line, joint: V2, halfWidth: number, angled: boolean): V2 | null => {
  const p = intersect(a, b);
  return p === null || (!angled && len(sub(p, joint)) > MITER_REACH * halfWidth) ? null : p;
};

// ---- segments ----

interface Pt { loc: V2; top: V2; bottom: V2; count: number; last: boolean; multi: boolean; isAngled: boolean; isJoin: boolean }
type Corner = 'segment' | 'curve' | 'tee' | 'fourWay' | 'y' | 'h' | 'hFlip' | 'alphaJoin';
interface Seg {
  pt1: Pt; pt2: Pt;
  curveRadius: number;
  type: Corner;
  scale: number;
  widthInTexture: number;
  /** 1-based index of the road type, EA's `m_uniqueID`; 0 for a type the pack does not list. */
  uniqueID: number;
  geometry: { positions: number[]; uvs: number[]; indices: number[] } | null;
}
const newPt = (): Pt => ({ loc: ZERO, top: ZERO, bottom: ZERO, count: 0, last: false, multi: false, isAngled: false, isJoin: false });
const clonePt = (p: Pt): Pt => ({ ...p });
const newSeg = (): Seg => ({ pt1: newPt(), pt2: newPt(), curveRadius: 0, type: 'segment', scale: 1, widthInTexture: 1, uniqueID: 0, geometry: null });
const cloneSeg = (s: Seg): Seg => ({ ...s, pt1: clonePt(s.pt1), pt2: clonePt(s.pt2), geometry: s.geometry });

const kindOfCorner = (c: Corner): RoadPieceKind => (c === 'segment' ? 'straight' : c);

class Builder {
  roads: Seg[] = [];
  /** `m_roadTypes[i].m_stackingOrder`, by 1-based unique id. */
  stacking = new Map<number, number>();
  /** Alpha joins and what they lie along, by index into `roads`. */
  joinedTo = new Map<Seg, number>();

  constructor(readonly typeIds: readonly string[], readonly maxSegments: number, readonly maxCellHeight: (x: number, y: number) => number, readonly heightScale: number) {}

  private full(): boolean {
    if (this.roads.length >= this.maxSegments) return true;
    return false;
  }

  // ---- 1. addMapObjects ----

  moveRoadSegTo(fromNdx: number, toNdx: number): void {
    const n = this.roads.length;
    if (fromNdx < 0 || fromNdx >= n || toNdx < 0 || toNdx >= n || fromNdx === toNdx) return;
    const cur = this.roads[fromNdx]!;
    if (fromNdx < toNdx) for (let i = fromNdx; i < toNdx; i++) this.roads[i] = this.roads[i + 1]!;
    else for (let i = fromNdx; i > toNdx; i--) this.roads[i] = this.roads[i - 1]!;
    this.roads[toNdx] = cur;
  }

  flip(s: Seg): void { const t = s.pt1; s.pt1 = s.pt2; s.pt2 = t; }

  checkLinkBefore(ndx: number): void {
    const r = this.roads;
    if (r[ndx]!.pt2.count !== 1) return;
    let loc2 = r[ndx]!.pt2.loc;
    let endOfCurSeg = ndx + 1;
    while (endOfCurSeg < r.length - 1) {
      if (!eq(r[endOfCurSeg]!.pt1.loc, r[endOfCurSeg + 1]!.pt2.loc)) break;
      endOfCurSeg++;
    }
    let checkNdx = endOfCurSeg + 1;
    while (checkNdx < r.length) {
      if (eq(r[checkNdx]!.pt1.loc, loc2)) {
        this.moveRoadSegTo(checkNdx, ndx);
        loc2 = r[ndx]!.pt2.loc;
        if (r[ndx]!.pt2.count !== 1) return;
        endOfCurSeg++;
      } else if (eq(r[checkNdx]!.pt2.loc, loc2)) {
        this.flip(r[checkNdx]!);
        this.moveRoadSegTo(checkNdx, ndx);
        loc2 = r[ndx]!.pt2.loc;
        if (r[ndx]!.pt2.count !== 1) return;
        endOfCurSeg++;
      } else {
        checkNdx++;
      }
      if (checkNdx <= endOfCurSeg) checkNdx = endOfCurSeg + 1;
    }
  }

  checkLinkAfter(ndxIn: number): void {
    let ndx = ndxIn;
    const r = this.roads;
    if (r[ndx]!.pt1.count !== 1) return;
    if (ndx >= r.length - 1) return;
    let loc1 = r[ndx]!.pt1.loc;
    let checkNdx = ndx + 1;
    while (checkNdx < r.length && ndx < r.length - 1) {
      if (eq(r[checkNdx]!.pt2.loc, loc1)) {
        ndx++;
        this.moveRoadSegTo(checkNdx, ndx);
        loc1 = r[ndx]!.pt1.loc;
        if (r[ndx]!.pt1.count !== 1) return;
      } else if (eq(r[checkNdx]!.pt1.loc, loc1)) {
        this.flip(r[checkNdx]!);
        ndx++;
        this.moveRoadSegTo(checkNdx, ndx);
        loc1 = r[ndx]!.pt1.loc;
        if (r[ndx]!.pt1.count !== 1) return;
      } else {
        checkNdx++;
      }
    }
  }

  updateCounts(pRoad: Seg): void {
    pRoad.pt1.last = true; pRoad.pt2.last = true; pRoad.pt1.multi = false; pRoad.pt2.multi = false; pRoad.pt1.count = 0; pRoad.pt2.count = 0;
    const loc1 = pRoad.pt1.loc;
    const loc2 = pRoad.pt2.loc;
    for (const s of this.roads) {
      if (s.uniqueID !== pRoad.uniqueID) continue;
      if (eq(s.pt1.loc, loc1)) { s.pt1.count++; pRoad.pt1.count++; }
      if (eq(s.pt1.loc, loc2)) { s.pt1.count++; pRoad.pt2.count++; }
      if (eq(s.pt2.loc, loc1)) { s.pt2.count++; pRoad.pt1.count++; }
      if (eq(s.pt2.loc, loc2)) { s.pt2.count++; pRoad.pt2.count++; }
      s.pt1.multi = s.pt1.count > 1;
      s.pt2.multi = s.pt2.count > 1;
    }
    pRoad.pt1.multi = pRoad.pt1.count > 1;
    pRoad.pt2.multi = pRoad.pt2.count > 1;
  }

  addMapObject(pRoad: Seg, updateTheCounts: boolean): void {
    const cur = cloneSeg(pRoad);
    const loc1 = cur.pt1.loc;
    const loc2 = cur.pt2.loc;
    let roadNormal = norm(v2(-(loc2.y - loc1.y), loc2.x - loc1.x));
    roadNormal = mul(roadNormal, (cur.scale * cur.widthInTexture) / 2);
    cur.pt1.top = add(loc1, roadNormal);
    cur.pt1.bottom = sub(loc1, roadNormal);
    cur.pt2.top = add(loc2, roadNormal);
    cur.pt2.bottom = sub(loc2, roadNormal);
    if (updateTheCounts) this.updateCounts(cur);
    if (this.full()) return;
    let flip = false;
    let addBefore = false;
    let addAfter = false;
    let bothMatch = false;
    let i = 0;
    for (; i < this.roads.length; i++) {
      const r = this.roads[i]!;
      bothMatch = false;
      if ((eq(r.pt1.loc, loc1) && eq(r.pt2.loc, loc2)) || (eq(r.pt1.loc, loc2) && eq(r.pt2.loc, loc1))) { bothMatch = true; break; }
      if (cur.pt1.count === 1) {
        if (eq(r.pt1.loc, loc1)) { flip = true; addAfter = true; }
        if (eq(r.pt2.loc, loc1)) { flip = false; addBefore = true; }
      }
      if (cur.pt2.count === 1) {
        if (eq(r.pt1.loc, loc2)) { flip = false; addAfter = true; }
        if (eq(r.pt2.loc, loc2)) { flip = true; addBefore = true; }
      }
      if (addBefore || addAfter) break;
    }
    if (bothMatch) return;
    let addIndex = i;
    if (addAfter) addIndex++;
    this.roads.splice(addIndex, 0, cur);
    if (flip) this.flip(cur);
    if (addBefore) this.checkLinkBefore(addIndex);
    else if (addAfter) this.checkLinkAfter(addIndex);
  }

  /** Pairs of points are consecutive entries of the input: point 1 then point 2 (`FLAG_ROAD_POINT1/2`). */
  addMapObjects(input: readonly InputRoad[]): void {
    for (const r of input) {
      if (this.roads.length >= this.maxSegments) break;
      const loc1 = v2(r.from[0], r.from[1]);
      let loc2 = v2(r.to[0], r.to[1]);
      if (loc1.x === loc2.x && loc1.y === loc2.y) loc2 = v2(loc2.x + 0.25, loc2.y);
      const cur = newSeg();
      cur.scale = r.scale;
      cur.widthInTexture = r.widthInTexture;
      cur.uniqueID = r.uniqueID;
      cur.pt1.loc = loc1; cur.pt1.isAngled = r.angled[0]; cur.pt1.isJoin = r.join[0];
      cur.pt2.loc = loc2; cur.pt2.isAngled = r.angled[1]; cur.pt2.isJoin = r.join[1];
      cur.type = 'segment';
      cur.curveRadius = r.tight ? TIGHT_CORNER_RADIUS : CORNER_RADIUS;
      this.addMapObject(cur, true);
    }
    const again = this.roads;
    this.roads = [];
    for (const s of again) this.addMapObject(cloneSeg(s), false);
  }

  // ---- 2. updateCountsAndFlags ----

  updateCountsAndFlags(): void {
    const r = this.roads;
    for (const s of r) { s.pt1.last = true; s.pt2.last = true; s.pt1.count = 0; s.pt2.count = 0; }
    for (let j = r.length - 1; j > 0; j--) {
      const loc1 = r[j]!.pt1.loc;
      const loc2 = r[j]!.pt2.loc;
      for (let i = 0; i < j; i++) {
        if (r[i]!.uniqueID !== r[j]!.uniqueID) continue;
        if (eq(r[i]!.pt1.loc, loc1)) { r[i]!.pt1.last = false; r[i]!.pt1.count++; r[j]!.pt1.count++; }
        if (eq(r[i]!.pt1.loc, loc2)) { r[i]!.pt1.last = false; r[i]!.pt1.count++; r[j]!.pt2.count++; }
        if (eq(r[i]!.pt2.loc, loc1)) { r[i]!.pt2.last = false; r[i]!.pt2.count++; r[j]!.pt1.count++; }
        if (eq(r[i]!.pt2.loc, loc2)) { r[i]!.pt2.last = false; r[i]!.pt2.count++; r[j]!.pt2.count++; }
      }
    }
  }

  // ---- 3. tees ----

  private addPiece(type: Corner, loc: V2, dirPoint: V2, from: Seg, widthInTexture: number, pt1Count: number): void {
    const s = newSeg();
    s.pt1.loc = loc; s.pt2.loc = dirPoint; s.pt1.last = true; s.pt2.last = true;
    s.scale = from.scale; s.widthInTexture = widthInTexture; s.pt1.count = pt1Count; s.type = type; s.uniqueID = from.uniqueID;
    this.roads.push(s);
  }

  insertTee(loc: V2, index1: number, scale: number): void {
    if (this.insertY(loc, index1, scale)) return;
    const g = this.gather3(loc, index1);
    if (g === null) return;
    const { pr, pc } = g;
    const v1 = norm(sub(pr[0]!.loc, loc));
    const v2_ = norm(sub(pr[1]!.loc, loc));
    const v3 = norm(sub(pr[2]!.loc, loc));
    const dot12 = dot(v1, v2_);
    const dot13 = dot(v1, v3);
    const dot32 = dot(v3, v2_);
    let do12 = false; let do13 = false; let do32 = false;
    if (dot12 < dot13) { if (dot12 < dot32) do12 = true; else do32 = true; } else if (dot13 < dot32) do13 = true; else do32 = true;
    let upVector = ZERO;
    let decider = ZERO;
    if (do12) { upVector = sub(v2_, v1); decider = v3; }
    if (do13) { upVector = sub(v3, v1); decider = v2_; }
    if (do32) { upVector = sub(v2_, v3); decider = v1; }
    upVector = norm(upVector);
    const widthInTexture = this.roads[index1]!.widthInTexture;
    const from = this.roads[index1]!;
    const d = Math.abs(dot(upVector, decider));
    const [pc1, pc2, pc3] = pc as [Pt, Pt, Pt];
    if (d > 0.5) {
      // the arm of the tee is slanted: a slant tee ("H")
      let angle = Math.PI / 2;
      let mirror = false;
      if (crossZ(upVector, decider) < 0) { angle = -angle; mirror = true; }
      upVector = mul(norm(upVector), 0.5 * scale);
      const teeVector = rot(upVector, angle);
      let flip = false;
      if (do12) { flip = xpSign(teeVector, v3) === 1; this.offsetH(pc1, pc2, pc3, loc, upVector, teeVector, flip, mirror, widthInTexture); }
      if (do13) { flip = xpSign(teeVector, v2_) === 1; this.offsetH(pc1, pc3, pc2, loc, upVector, teeVector, flip, mirror, widthInTexture); }
      if (do32) { flip = xpSign(teeVector, v1) === 1; this.offsetH(pc3, pc2, pc1, loc, upVector, teeVector, flip, mirror, widthInTexture); }
      for (const p of [pc1, pc2, pc3]) { p.last = true; p.count = 0; }
      if (this.full()) return;
      this.addPiece(flip ? 'hFlip' : 'h', loc, add(loc, teeVector), from, widthInTexture, -3);
    } else {
      let angle = Math.PI / 2;
      if (crossZ(upVector, decider) < 0) angle = -angle;
      upVector = mul(norm(upVector), 0.5 * scale);
      const teeVector = rot(upVector, angle);
      if (do12) this.offset3Way(pc1, pc2, pc3, loc, upVector, teeVector, widthInTexture);
      if (do13) this.offset3Way(pc1, pc3, pc2, loc, upVector, teeVector, widthInTexture);
      if (do32) this.offset3Way(pc3, pc2, pc1, loc, upVector, teeVector, widthInTexture);
      for (const p of [pc1, pc2, pc3]) { p.last = true; p.count = 0; }
      if (this.full()) return;
      this.addPiece('tee', loc, add(loc, teeVector), from, widthInTexture, -3);
    }
  }

  /** The three ends at a tee: index1's, then the first two later segments that touch `loc` (the 2nd is overwritten by a 3rd later one, as EA's `pr3` is only set when `pr2` is). */
  private gather3(loc: V2, index1: number): { pr: Pt[]; pc: Pt[] } | null {
    const r = this.roads;
    let pr1: Pt; let pc1: Pt;
    if (eq(r[index1]!.pt1.loc, loc)) { pr1 = r[index1]!.pt2; pc1 = r[index1]!.pt1; } else { pr1 = r[index1]!.pt1; pc1 = r[index1]!.pt2; }
    let pr2: Pt | null = null; let pc2: Pt | null = null; let pr3: Pt | null = null; let pc3: Pt | null = null;
    for (let i = index1 + 1; i < r.length; i++) {
      if (eq(r[i]!.pt1.loc, loc)) {
        r[i]!.pt1.count = -2;
        if (pr2 === null) { pr2 = r[i]!.pt2; pc2 = r[i]!.pt1; } else { pr3 = r[i]!.pt2; pc3 = r[i]!.pt1; }
      }
      if (eq(r[i]!.pt2.loc, loc)) {
        r[i]!.pt2.count = -2;
        if (pr2 === null) { pr2 = r[i]!.pt1; pc2 = r[i]!.pt2; } else { pr3 = r[i]!.pt1; pc3 = r[i]!.pt2; }
      }
    }
    if (pr2 === null || pr3 === null || pc2 === null || pc3 === null) return null;
    return { pr: [pr1, pr2, pr3], pc: [pc1, pc2, pc3] };
  }

  insertY(loc: V2, index1: number, scale: number): boolean {
    const g = this.gather3(loc, index1);
    if (g === null) return false;
    const { pr, pc } = g;
    const [pc1, pc2, pc3] = pc as [Pt, Pt, Pt];
    const v1 = norm(sub(pr[0]!.loc, loc));
    const v2_ = norm(sub(pr[1]!.loc, loc));
    const v3 = norm(sub(pr[2]!.loc, loc));
    let do12 = false; let do13 = false; let do32 = false;
    const dot12 = dot(v1, v2_);
    const dot13 = dot(v1, v3);
    const dot32 = dot(v3, v2_);
    let score12 = 2; let score13 = 2; let score32 = 2;
    const cos30 = 0.866;
    const cos45 = 0.707;
    if (dot12 < -cos30) return false;
    if (dot13 < -cos30) return false;
    if (dot32 < -cos30) return false;
    let s1 = 0;
    let s2 = xpSign(v1, v2_);
    let s3 = xpSign(v1, v3);
    if (s2 !== s3 && s2 + s3 === 0) {
      const v190 = v2(-v1.y, v1.x);
      if (xpSign(v190, v2_) === 1 && xpSign(v190, v3) === 1) { do32 = true; score32 = Math.abs(dot12 + cos45) + Math.abs(dot13 + cos45); }
    }
    s1 = xpSign(v3, v1);
    s2 = xpSign(v3, v2_);
    if (s2 !== s1 && s2 + s1 === 0) {
      const v390 = v2(-v3.y, v3.x);
      if (xpSign(v390, v2_) === 1 && xpSign(v390, v1) === 1) { do12 = true; score12 = Math.abs(dot13 + cos45) + Math.abs(dot32 + cos45); }
    }
    s1 = xpSign(v2_, v1);
    s3 = xpSign(v2_, v3);
    if (s3 !== s1 && s3 + s1 === 0) {
      const v290 = v2(-v2_.y, v2_.x);
      if (xpSign(v290, v3) === 1 && xpSign(v290, v1) === 1) { do13 = true; score13 = Math.abs(dot12 + cos45) + Math.abs(dot32 + cos45); }
    }
    if (score12 < score13) { do13 = false; if (score12 < score32) do32 = false; else do12 = false; } else { do12 = false; if (score13 < score32) do32 = false; else do13 = false; }
    let upVector: V2;
    if (do12) upVector = v3; else if (do13) upVector = v2_; else if (do32) upVector = v1; else return false;
    upVector = mul(norm(upVector), 0.5 * scale);
    const teeVector = rot(upVector, -(Math.PI / 2));
    const w = this.roads[index1]!.widthInTexture;
    if (do12) { if (xpSign(v3, v1) === -1) this.offsetY(pc1, pc2, pc3, loc, upVector, w); else this.offsetY(pc2, pc1, pc3, loc, upVector, w); }
    if (do13) { if (xpSign(v2_, v1) === -1) this.offsetY(pc1, pc3, pc2, loc, upVector, w); else this.offsetY(pc3, pc1, pc2, loc, upVector, w); }
    if (do32) { if (xpSign(v1, v3) === -1) this.offsetY(pc3, pc2, pc1, loc, upVector, w); else this.offsetY(pc2, pc3, pc1, loc, upVector, w); }
    for (const p of [pc1, pc2, pc3]) { p.last = true; p.count = 0; }
    if (this.roads.length >= this.maxSegments) return false;
    this.addPiece('y', loc, add(loc, teeVector), this.roads[index1]!, w, -3);
    return true;
  }

  offset3Way(pc1: Pt, pc2: Pt, pc3: Pt, loc: V2, upVectorIn: V2, teeVector: V2, widthInTexture: number): void {
    let upVector = upVectorIn;
    pc1.loc = sub(loc, upVector);
    pc2.loc = add(loc, upVector);
    pc3.loc = add(loc, teeVector);
    let xp = crossZ(upVector, teeVector);
    let rightTee = teeVector;
    if (xp < 0) rightTee = v2(-teeVector.x, -teeVector.y);
    rightTee = mul(rightTee, widthInTexture);
    xp = crossZ(upVector, sub(pc1.top, pc1.loc));
    if (xp > 0) { pc1.bottom = sub(pc1.loc, rightTee); pc1.top = add(pc1.loc, rightTee); } else { pc1.bottom = add(pc1.loc, rightTee); pc1.top = sub(pc1.loc, rightTee); }
    xp = crossZ(upVector, sub(pc2.top, pc2.loc));
    if (xp > 0) { pc2.bottom = sub(pc2.loc, rightTee); pc2.top = add(pc2.loc, rightTee); } else { pc2.bottom = add(pc2.loc, rightTee); pc2.top = sub(pc2.loc, rightTee); }
    upVector = mul(upVector, widthInTexture);
    xp = crossZ(rightTee, sub(pc3.top, pc3.loc));
    if (xp < 0) { pc3.bottom = sub(pc3.loc, upVector); pc3.top = add(pc3.loc, upVector); } else { pc3.bottom = add(pc3.loc, upVector); pc3.top = sub(pc3.loc, upVector); }
  }

  offsetH(pc1: Pt, pc2: Pt, pc3: Pt, loc: V2, upVector: V2, teeVector: V2, flip: boolean, mirror: boolean, widthInTexture: number): void {
    if (flip !== mirror) { pc1.loc = sub(loc, mul(upVector, 2.05)); pc2.loc = add(loc, mul(upVector, 0.46)); } else { pc1.loc = sub(loc, mul(upVector, 0.46)); pc2.loc = add(loc, mul(upVector, 2.05)); }
    let xp = crossZ(upVector, teeVector);
    let rightTee = teeVector;
    if (xp < 0) rightTee = v2(-teeVector.x, -teeVector.y);
    rightTee = mul(rightTee, widthInTexture);
    xp = crossZ(upVector, sub(pc1.top, pc1.loc));
    if (xp > 0) { pc1.bottom = sub(pc1.loc, rightTee); pc1.top = add(pc1.loc, rightTee); } else { pc1.bottom = add(pc1.loc, rightTee); pc1.top = sub(pc1.loc, rightTee); }
    xp = crossZ(upVector, sub(pc2.top, pc2.loc));
    if (xp > 0) { pc2.bottom = sub(pc2.loc, rightTee); pc2.top = add(pc2.loc, rightTee); } else { pc2.bottom = add(pc2.loc, rightTee); pc2.top = sub(pc2.loc, rightTee); }
    const arm = rot(teeVector, flip ? Math.PI / 4 : -Math.PI / 4);
    const armNormal = mul(v2(-arm.y, arm.x), widthInTexture);
    pc3.loc = add(pc3.loc, mul(arm, 2.1));
    const sign = xpSign(arm, sub(pc3.top, loc));
    if (sign === 1) { pc3.top = add(pc3.loc, armNormal); pc3.bottom = sub(pc3.loc, armNormal); } else { pc3.top = sub(pc3.loc, armNormal); pc3.bottom = add(pc3.loc, armNormal); }
  }

  offsetY(pc1: Pt, pc2: Pt, pc3: Pt, loc: V2, upVector: V2, widthInTexture: number): void {
    pc3.loc = add(pc3.loc, mul(upVector, 0.55));
    pc3.top = add(pc3.top, mul(upVector, 0.55));
    pc3.bottom = add(pc3.bottom, mul(upVector, 0.55));
    let arm = rot(upVector, (3 * Math.PI) / 4);
    let armNormal = mul(v2(-arm.y, arm.x), widthInTexture);
    pc2.loc = add(pc2.loc, mul(arm, 1.1));
    let sign = xpSign(arm, sub(pc2.top, loc));
    if (sign === 1) { pc2.top = add(pc2.loc, armNormal); pc2.bottom = sub(pc2.loc, armNormal); } else { pc2.top = sub(pc2.loc, armNormal); pc2.bottom = add(pc2.loc, armNormal); }
    arm = rot(upVector, (-3 * Math.PI) / 4);
    armNormal = mul(v2(-arm.y, arm.x), widthInTexture);
    pc1.loc = add(pc1.loc, mul(arm, 1.1));
    sign = xpSign(arm, sub(pc1.top, loc));
    if (sign === 1) { pc1.top = add(pc1.loc, armNormal); pc1.bottom = sub(pc1.loc, armNormal); } else { pc1.top = sub(pc1.loc, armNormal); pc1.bottom = add(pc1.loc, armNormal); }
  }

  offset4Way(pc1: Pt, pc2: Pt, pc3: Pt, pr3: Pt, pc4: Pt, loc: V2, alignVectorIn: V2, widthInTexture: number): void {
    let alignVector = alignVectorIn;
    pc1.loc = sub(loc, alignVector);
    pc2.loc = add(loc, alignVector);
    const vv3 = sub(pr3.loc, loc);
    let angle = Math.PI / 2;
    if (crossZ(alignVector, vv3) < 0) angle = -angle;
    const teeVector = rot(alignVector, angle);
    pc3.loc = add(loc, teeVector);
    pc4.loc = sub(loc, teeVector);
    const realTee = mul(rot(alignVector, Math.PI / 2), widthInTexture);
    let xp = crossZ(alignVector, sub(pc1.top, pc1.loc));
    if (xp > 0) { pc1.bottom = sub(pc1.loc, realTee); pc1.top = add(pc1.loc, realTee); } else { pc1.bottom = add(pc1.loc, realTee); pc1.top = sub(pc1.loc, realTee); }
    xp = crossZ(alignVector, sub(pc2.top, pc2.loc));
    if (xp > 0) { pc2.bottom = sub(pc2.loc, realTee); pc2.top = add(pc2.loc, realTee); } else { pc2.bottom = add(pc2.loc, realTee); pc2.top = sub(pc2.loc, realTee); }
    alignVector = mul(alignVector, widthInTexture);
    xp = crossZ(realTee, sub(pc3.top, pc3.loc));
    if (xp < 0) { pc3.bottom = sub(pc3.loc, alignVector); pc3.top = add(pc3.loc, alignVector); } else { pc3.bottom = add(pc3.loc, alignVector); pc3.top = sub(pc3.loc, alignVector); }
    xp = crossZ(realTee, sub(pc4.top, pc4.loc));
    if (xp < 0) { pc4.bottom = sub(pc4.loc, alignVector); pc4.top = add(pc4.loc, alignVector); } else { pc4.bottom = add(pc4.loc, alignVector); pc4.top = sub(pc4.loc, alignVector); }
    for (const p of [pc1, pc2, pc3, pc4]) { p.last = true; p.count = 0; }
  }

  insert4Way(loc: V2, index1: number, scale: number): void {
    const r = this.roads;
    const pr: Pt[] = [];
    const pc: Pt[] = [];
    if (eq(r[index1]!.pt1.loc, loc)) { pr.push(r[index1]!.pt2); pc.push(r[index1]!.pt1); } else { pr.push(r[index1]!.pt1); pc.push(r[index1]!.pt2); }
    for (let i = index1 + 1; i < r.length; i++) {
      if (eq(r[i]!.pt1.loc, loc)) {
        r[i]!.pt1.count = -2;
        if (pr.length < 3) { pr.push(r[i]!.pt2); pc.push(r[i]!.pt1); } else { pr[3] = r[i]!.pt2; pc[3] = r[i]!.pt1; }
      }
      if (eq(r[i]!.pt2.loc, loc)) {
        r[i]!.pt2.count = -2;
        if (pr.length < 3) { pr.push(r[i]!.pt1); pc.push(r[i]!.pt2); } else { pr[3] = r[i]!.pt1; pc[3] = r[i]!.pt2; }
      }
    }
    if (pr.length < 4) return;
    const [pr1, pr2, pr3, pr4] = pr as [Pt, Pt, Pt, Pt];
    const [pc1, pc2, pc3, pc4] = pc as [Pt, Pt, Pt, Pt];
    const vs = [pr1, pr2, pr3, pr4].map((p) => norm(sub(p.loc, loc))) as [V2, V2, V2, V2];
    const [v1, v2_, v3, v4] = vs;
    const dots: [number, number][] = [[12, dot(v1, v2_)], [13, dot(v1, v3)], [14, dot(v1, v4)], [23, dot(v2_, v3)], [24, dot(v2_, v4)], [34, dot(v3, v4)]];
    let curPair = 12;
    let curDot = dots[0]![1];
    for (const [p, d] of dots.slice(1)) if (d < curDot) { curPair = p; curDot = d; }
    let alignVector: V2 = ZERO;
    switch (curPair) {
      case 12: alignVector = sub(v2_, v1); break;
      case 13: alignVector = sub(v3, v1); break;
      case 14: alignVector = sub(v4, v1); break;
      case 23: alignVector = sub(v3, v2_); break;
      case 24: alignVector = sub(v4, v2_); break;
      default: alignVector = sub(v4, v3); break;
    }
    alignVector = mul(norm(alignVector), 0.5 * scale);
    const w = this.roads[index1]!.widthInTexture;
    switch (curPair) {
      case 12: this.offset4Way(pc1, pc2, pc3, pr3, pc4, loc, alignVector, w); break;
      case 13: this.offset4Way(pc1, pc3, pc2, pr2, pc4, loc, alignVector, w); break;
      case 14: this.offset4Way(pc1, pc4, pc3, pr3, pc2, loc, alignVector, w); break;
      case 23: this.offset4Way(pc2, pc3, pc1, pr1, pc4, loc, alignVector, w); break;
      case 24: this.offset4Way(pc2, pc4, pc1, pr1, pc3, loc, alignVector, w); break;
      default: this.offset4Way(pc3, pc4, pc1, pr1, pc2, loc, alignVector, w); break;
    }
    if (alignVector.x < 0) alignVector = v2(-alignVector.x, -alignVector.y);
    if (this.full()) return;
    this.addPiece('fourWay', loc, add(loc, alignVector), this.roads[index1]!, TEE_WIDTH_ADJUSTMENT, -4);
  }

  insertTeeIntersections(): void {
    const n = this.roads.length;
    for (let i = 0; i < n; i++) {
      const s = this.roads[i]!;
      if (s.type !== 'segment') continue;
      if (s.pt1.count === 2) this.insertTee(s.pt1.loc, i, s.scale);
      if (s.pt2.count === 2) this.insertTee(s.pt2.loc, i, s.scale);
      if (s.pt1.count === 3) this.insert4Way(s.pt1.loc, i, s.scale);
      if (s.pt2.count === 3) this.insert4Way(s.pt2.loc, i, s.scale);
    }
  }

  // ---- 4. curves ----

  rotateAbout(pt: V2, center: V2, angle: number): V2 {
    const orgOffset = sub(pt, center);
    const offset = rot(orgOffset, angle);
    return add(pt, sub(offset, orgOffset));
  }

  miter(ndx1: number, ndx2: number): void {
    const r = this.roads;
    const joint = r[ndx1]!.pt1.loc;
    const halfWidth = len(sub(r[ndx1]!.pt2.top, r[ndx1]!.pt2.bottom)) / 2;
    const angled = r[ndx1]!.pt1.isAngled;
    let l1 = line(r[ndx1]!.pt1.top, r[ndx1]!.pt2.top);
    let l2 = line(r[ndx2]!.pt1.top, r[ndx2]!.pt2.top);
    let p = miterPoint(l1, l2, joint, halfWidth, angled);
    if (p !== null) { r[ndx2]!.pt2.top = p; r[ndx1]!.pt1.top = p; }
    l1 = line(r[ndx1]!.pt1.bottom, r[ndx1]!.pt2.bottom);
    l2 = line(r[ndx2]!.pt1.bottom, r[ndx2]!.pt2.bottom);
    p = miterPoint(l1, l2, joint, halfWidth, angled);
    if (p !== null) { r[ndx2]!.pt2.bottom = p; r[ndx1]!.pt1.bottom = p; }
  }

  private pushCurve(loc1: V2, loc2: V2, from: Seg): void {
    const s = newSeg();
    s.pt1.loc = loc1; s.pt2.loc = loc2; s.pt1.last = true; s.pt2.last = true;
    s.scale = from.scale; s.widthInTexture = from.widthInTexture; s.type = 'curve'; s.curveRadius = from.curveRadius; s.uniqueID = from.uniqueID;
    this.roads.push(s);
  }

  insertCurveSegmentAt(ndx1: number, ndx2: number): void {
    const DOT_LIMIT = 0.5;
    const r = this.roads;
    const a = r[ndx1]!;
    const b = r[ndx2]!;
    const radius = a.curveRadius * a.scale;
    const originalPt = a.pt1.loc;
    let line1 = line(a.pt1.loc, a.pt2.loc);
    let line2 = line(b.pt1.loc, b.pt2.loc);
    if (a.uniqueID !== b.uniqueID) return;
    const curSin = dot(line1.dir, line2.dir);
    const xp = crossZ(line1.dir, line2.dir);
    // pr1..pr4 are references to the four locations; a setter per slot keeps EA's pointer writes
    let pr1: { get(): V2; set(v: V2): void }; let pr2: typeof pr1; let pr3: typeof pr1; let pr4: typeof pr1;
    const slot = (pt: Pt) => ({ get: () => pt.loc, set: (v: V2) => { pt.loc = v; } });
    if (xp > 0) { pr1 = slot(a.pt1); pr2 = slot(a.pt2); pr3 = slot(b.pt1); pr4 = slot(b.pt2); } else {
      pr4 = slot(a.pt1); pr3 = slot(a.pt2); pr2 = slot(b.pt1); pr1 = slot(b.pt2);
      line1 = line(pr1.get(), pr2.get());
      line2 = line(pr3.get(), pr4.get());
    }
    const angle0 = Math.acos(Math.max(-1, Math.min(1, curSin)));
    const count = angle0 / (Math.PI / 6);
    if (count < 0.9 || a.pt1.isAngled) { this.miter(ndx1, ndx2); return; }
    const offset1 = rot(mul(line1.dir, radius), -Math.PI / 2);
    const offset2 = rot(mul(line2.dir, radius), -Math.PI / 2);
    const off1 = line(add(pr1.get(), offset1), add(pr2.get(), offset1));
    const off2 = line(add(pr3.get(), offset2), add(pr4.get(), offset2));
    const pi = intersect(off1, off2);
    if (pi === null) return;
    b.pt2.last = true;
    const cross1 = line(pi, sub(pi, offset2));
    const cross2 = line(pi, sub(pi, offset1));
    const pInt1 = intersect(cross1, line2) ?? pi; // "Find_Intersection" leaves its outputs untouched when parallel; the callers' values are then the previous ones
    const pInt3 = intersect(cross2, line1) ?? pi;
    let theDot = dot(line2.dir, sub(pInt1, pr3.get()));
    if (theDot < DOT_LIMIT) { pr1.set(originalPt); pr4.set(originalPt); this.miter(ndx1, ndx2); return; }
    theDot = dot(line1.dir, sub(pr2.get(), pInt3));
    if (theDot < DOT_LIMIT) { pr1.set(originalPt); pr4.set(originalPt); this.miter(ndx1, ndx2); return; }
    pr4.set(pInt1);
    const step = -Math.PI / 6;
    let pt2 = pr4.get();
    let pt1 = pr3.get();
    let direction = sub(pt1, pt2);
    let centerOfCurve = norm(v2(-direction.y, direction.x));
    centerOfCurve = add(mul(centerOfCurve, a.curveRadius * a.scale), pt2);
    pt2 = this.rotateAbout(pt2, centerOfCurve, step);
    direction = rot(direction, step);
    pt1 = add(pt2, direction);
    if (this.full()) return;
    this.pushCurve(pt2, pt1, a);
    if (count > 2) {
      for (let i = 2; i < count; i++) {
        direction = rot(direction, step);
        pt2 = this.rotateAbout(pt2, centerOfCurve, step);
        pt1 = add(pt2, direction);
        if (this.full()) return;
        this.pushCurve(pt2, pt1, a);
      }
    }
    pr1.set(pInt3);
    a.pt1.last = true;
    if (count > 1) {
      pt2 = pr1.get();
      pt1 = sub(add(pr1.get(), pr1.get()), pr2.get());
      direction = sub(pt1, pt2);
      pt1 = add(pt2, direction);
      if (this.full()) return;
      this.pushCurve(pt2, pt1, a);
    }
    // recalculate top and bottom
    let roadVector = sub(a.pt2.loc, a.pt1.loc);
    let roadNormal = mul(norm(v2(-roadVector.y, roadVector.x)), (a.scale * a.widthInTexture) / 2);
    a.pt1.top = add(a.pt1.loc, roadNormal);
    a.pt1.bottom = sub(a.pt1.loc, roadNormal);
    roadVector = sub(b.pt2.loc, b.pt1.loc);
    roadNormal = mul(norm(v2(-roadVector.y, roadVector.x)), (b.scale * b.widthInTexture) / 2);
    b.pt2.top = add(b.pt2.loc, roadNormal);
    b.pt2.bottom = sub(b.pt2.loc, roadNormal);
  }

  insertCurveSegments(): void {
    const r = this.roads;
    const n = r.length;
    let segmentStartIndex = -1;
    for (let i = 0; i < n; i++) {
      if (i < n - 1 && eq(r[i]!.pt1.loc, r[i + 1]!.pt2.loc)) {
        if (r[i + 1]!.pt2.count === 1 && r[i]!.pt1.count === 1) {
          this.insertCurveSegmentAt(i, i + 1);
          if (segmentStartIndex < 0) segmentStartIndex = i;
        }
      } else if (segmentStartIndex >= 0) {
        if (eq(r[i]!.pt1.loc, r[segmentStartIndex]!.pt2.loc)) {
          if (r[segmentStartIndex]!.pt2.count === 1 && r[i]!.pt1.count === 1) this.insertCurveSegmentAt(i, segmentStartIndex);
        }
        segmentStartIndex = -1;
      }
    }
  }

  // ---- 5. cross-type joins ----

  findCrossTypeJoinVector(loc: V2, joinVector: V2, uniqueID: number): { id: number; vector: V2 } {
    const r = this.roads;
    for (let i = 0; i < r.length; i++) {
      const s = r[i]!;
      if (s.uniqueID === uniqueID) continue;
      if (s.type !== 'segment') continue;
      const loc1 = s.pt1.loc;
      const loc2 = s.pt2.loc;
      const loX = Math.min(loc1.x, loc2.x) - s.scale / 2;
      const loY = Math.min(loc1.y, loc2.y) - s.scale / 2;
      const hiX = Math.max(loc1.x, loc2.x) + s.scale / 2;
      const hiY = Math.max(loc1.y, loc2.y) + s.scale / 2;
      if (loc.x >= loX && loc.y >= loY && loc.x <= hiX && loc.y <= hiY) {
        const onLine = closestOnSegment(line(loc1, loc2), loc);
        const dist = len(sub(onLine, loc));
        if (dist < s.scale * 0.55) {
          let roadVec = sub(loc2, loc1);
          roadVec = xpSign(roadVec, joinVector) === 1 ? rot(roadVec, Math.PI / 2) : rot(roadVec, -Math.PI / 2);
          return { id: s.uniqueID, vector: roadVec };
        }
      }
    }
    return { id: 0, vector: joinVector };
  }

  adjustStacking(topId: number, bottomId: number): void {
    if (!this.typeIdsKnown(topId) || !this.typeIdsKnown(bottomId)) return;
    const top = this.stacking.get(topId) ?? 0;
    const bottom = this.stacking.get(bottomId) ?? 0;
    if (top > bottom) return;
    const newStacking = bottom;
    for (const [id, st] of this.stacking) if (st > newStacking) this.stacking.set(id, st + 1);
    this.stacking.set(topId, newStacking + 1);
  }

  private typeIdsKnown(id: number): boolean { return id >= 1 && id <= this.typeIds.length; }

  insertCrossTypeJoins(): void {
    const n = this.roads.length;
    for (let i = 0; i < n; i++) {
      const s = this.roads[i]!;
      let loc1: V2; let loc2: V2; let isPt1 = false;
      if (s.pt2.count === 0 && s.pt2.isJoin) { loc1 = s.pt2.loc; loc2 = s.pt1.loc; } else if (s.pt1.count === 0 && s.pt1.isJoin) { loc1 = s.pt1.loc; loc2 = s.pt2.loc; isPt1 = true; } else continue;
      const roadVector = norm(sub(loc2, loc1));
      const found = this.findCrossTypeJoinVector(loc1, roadVector, s.uniqueID);
      let joinVector = found.vector;
      const otherID = found.id;
      if (!otherID) joinVector = mul(joinVector, 100);
      const roadNormal = v2(-roadVector.y, roadVector.x);
      const joinNormal = v2(-joinVector.y, joinVector.x);
      const halfWidth = (s.scale * s.widthInTexture) / 2;
      let p1 = add(loc1, mul(roadNormal, halfWidth));
      let p2 = add(loc2, mul(roadNormal, halfWidth));
      let roadLine = line(p1, p2);
      const joinLine = line(loc1, add(joinNormal, loc1));
      let top = s.pt1.top;
      const topHit = intersect(joinLine, roadLine);
      if (topHit !== null) { if (isPt1) { s.pt1.top = topHit; top = s.pt1.top; } else { s.pt2.bottom = topHit; top = s.pt2.bottom; } }
      p1 = sub(loc1, mul(roadNormal, halfWidth));
      p2 = sub(loc2, mul(roadNormal, halfWidth));
      roadLine = line(p1, p2);
      let bottom = s.pt1.bottom;
      const bottomHit = intersect(joinLine, roadLine);
      if (bottomHit !== null) { if (isPt1) { s.pt1.bottom = bottomHit; bottom = s.pt1.bottom; } else { s.pt2.top = bottomHit; bottom = s.pt2.top; } }
      bottom = sub(bottom, top);
      const scaleAdjustment = len(bottom) / (s.scale * s.widthInTexture);
      if (otherID) this.adjustStacking(s.uniqueID, otherID);
      if (this.full()) return;
      const j = newSeg();
      j.pt1.loc = loc1; j.pt2.loc = add(loc1, joinVector); j.pt1.last = true; j.pt2.last = true;
      j.scale = s.scale; j.widthInTexture = s.scale * scaleAdjustment; j.pt1.count = 0; j.type = 'alphaJoin'; j.uniqueID = s.uniqueID;
      this.roads.push(j);
      if (otherID) this.joinedTo.set(j, otherID);
    }
  }

  // ---- 6. meshing: loadFloat4PtSection and the load* corner functions ----

  /** `loadFloat4PtSection`: the quad of `corners` (bl, br, tl, tr) meshed in columns every `MAP_XY_FACTOR`, two vertices per kept column. */
  loadFloat4PtSection(pRoad: Seg, loc: V2, roadNormalIn: V2, roadVectorIn: V2, corners: { bl: V2; br: V2; tl: V2; tr: V2 }, uOffset: number, vOffset: number, uScale: number, vScale: number): void {
    const FLOAT_AMOUNT = this.heightScale / 8;
    const MAX_ERROR = this.heightScale * 1.1;
    const positions: number[] = [];
    const uvs: number[] = [];
    const ib: number[] = [];
    let numV = 0;
    const roadLen = len(roadVectorIn);
    const halfHeight = len(roadNormalIn);
    const roadNormal = norm(roadNormalIn);
    const roadVector = norm(roadVectorIn);
    let uCount = Math.trunc(roadLen / MAP_XY) + 1;
    if (uCount < 2) uCount = 2;
    let vCount = Math.trunc((2 * halfHeight) / MAP_XY) + 1;
    if (vCount < 2) vCount = 2;
    if (vCount > MAX_ROWS) vCount = MAX_ROWS;
    interface Col { collapsed: boolean; deleted: boolean; vtx: { x: number; y: number; z: number }[]; vertexIndex: number[]; uIndex: number }
    const origin = corners.bl;
    const uVector1 = sub(corners.br, corners.bl);
    let uVector2 = sub(corners.tr, corners.tl);
    const vVector1 = sub(corners.tl, corners.bl);
    const vVector2 = sub(corners.tr, corners.br);
    uVector2 = add(uVector2, sub(vVector1, vVector2));
    let prev: Col = { collapsed: false, deleted: true, vtx: [], vertexIndex: [], uIndex: 0 };
    let cur: Col = { collapsed: false, deleted: true, vtx: [], vertexIndex: [], uIndex: 0 };
    let next: Col = cur;
    for (let i = 0; i <= uCount; i++) {
      const iFactor = i / (uCount - 1);
      const iBar = 1 - iFactor;
      if (i < uCount) {
        next = { collapsed: false, deleted: false, vtx: [], vertexIndex: new Array<number>(vCount).fill(-1), uIndex: i };
        let minHeight = Infinity;
        let maxHeight = -Infinity;
        for (let j = 0; j < vCount; j++) {
          const jFactor = j / (vCount - 1);
          const jBar = 1 - jFactor;
          const px = origin.x + uVector1.x * jBar * iFactor + uVector2.x * jFactor * iFactor + vVector1.x * iBar * jFactor + vVector2.x * iFactor * jFactor;
          const py = origin.y + uVector1.y * jBar * iFactor + uVector2.y * jFactor * iFactor + vVector1.y * iBar * jFactor + vVector2.y * iFactor * jFactor;
          const z = this.maxCellHeight(px, py);
          if (z < minHeight) minHeight = z;
          if (z > maxHeight) maxHeight = z;
          next.vtx.push({ x: px, y: py, z });
        }
        void minHeight;
        // `if (true) { collapsed }`: a column is two vertices (first and last row) at the column's highest cell corner
        next.collapsed = true;
        next.vtx[0]!.z = maxHeight;
        next.vtx[1] = { ...next.vtx[vCount - 1]!, z: maxHeight };
        if (i < 2) {
          cur = next;
        } else if (prev.collapsed && cur.collapsed && next.collapsed) {
          let okToDelete = false;
          let theZ = prev.vtx[0]!.z * (cur.uIndex - prev.uIndex) + next.vtx[0]!.z * (next.uIndex - cur.uIndex);
          theZ /= next.uIndex - prev.uIndex;
          if (theZ >= cur.vtx[0]!.z && theZ < cur.vtx[0]!.z + MAX_ERROR) {
            theZ = prev.vtx[1]!.z * (cur.uIndex - prev.uIndex) + next.vtx[1]!.z * (next.uIndex - cur.uIndex);
            theZ /= next.uIndex - prev.uIndex;
            if (theZ >= cur.vtx[1]!.z && theZ < cur.vtx[1]!.z + MAX_ERROR) okToDelete = true;
          }
          if (okToDelete) cur.deleted = true;
        }
      }
      if (!cur.deleted && i !== 1) {
        for (let j = 0; j < vCount; j++) {
          if (numV >= MAX_SEG_INDEX) break;
          const c = cur.vtx[j]!;
          const cv = v2(c.x - loc.x, c.y - loc.y);
          const V = dot(roadNormal, cv);
          const U = dot(roadVector, cv);
          uvs.push(uOffset + U / (uScale * 4), vOffset - V / (vScale * 4));
          positions.push(c.x, c.y, c.z + FLOAT_AMOUNT);
          cur.vertexIndex[j] = numV;
          numV++;
          if (j === 1 && cur.collapsed) break;
        }
        if (numV >= MAX_SEG_INDEX) break;
        if (i > 1) {
          let j = 0;
          let k = 0;
          while (j < vCount - 1 && k < vCount - 1) {
            if (ib.length >= MAX_SEG_INDEX) break;
            if (k === 0 || !prev.collapsed) ib.push(prev.vertexIndex[j + 1]!, prev.vertexIndex[j]!, cur.vertexIndex[k]!);
            if (j === 0 || !cur.collapsed) {
              let offset = 1;
              if (cur.collapsed && !prev.collapsed) offset = vCount - 1;
              ib.push(prev.vertexIndex[j + offset]!, cur.vertexIndex[k]!, cur.vertexIndex[k + 1]!);
            }
            if (prev.collapsed && cur.collapsed) break;
            if (!prev.collapsed) j++;
            if (!cur.collapsed) k++;
          }
          prev = cur;
        } else if (i === 0) {
          prev = cur;
        }
        if (ib.length >= MAX_SEG_INDEX) break;
      }
      cur = next;
    }
    // SetVertexBuffer / SetIndexBuffer: a piece over the caps has no geometry at all
    const ok = numV >= 1 && numV <= MAX_SEG_VERTEX && ib.length >= 1 && ib.length <= MAX_SEG_INDEX;
    pRoad.geometry = ok ? { positions, uvs, indices: ib } : { positions: [], uvs: [], indices: [] };
  }

  private unitBasis(loc1: V2, loc2: V2): { roadVector: V2; roadNormal: V2 } {
    let roadVector = v2(loc2.x - loc1.x, loc2.y - loc1.y);
    let roadNormal = v2(-roadVector.y, roadVector.x);
    if (Math.abs(roadVector.x) < MIN_ROAD_SEGMENT && Math.abs(roadVector.y) < MIN_ROAD_SEGMENT) { roadVector = v2(1, 0); roadNormal = v2(0, 1); } else { roadVector = norm(roadVector); roadNormal = norm(roadNormal); }
    return { roadVector, roadNormal };
  }

  loadFloatSection(pRoad: Seg, loc: V2, roadVectorIn: V2, halfHeightIn: number, left: number, right: number, uOffset: number, vOffset: number, scale: number): void {
    let roadNormal = v2(-roadVectorIn.y, roadVectorIn.x);
    let roadVector = mul(norm(roadVectorIn), right);
    roadNormal = norm(roadNormal);
    const halfHeight = Math.abs(halfHeightIn);
    roadNormal = mul(roadNormal, halfHeight);
    const roadLeft = mul(norm(roadVector), left);
    roadVector = add(roadVector, roadLeft);
    const leftCenter = sub(loc, roadLeft);
    const bl = sub(leftCenter, roadNormal);
    const br = add(bl, roadVector);
    const tr = add(br, mul(roadNormal, 2));
    const tl = add(bl, mul(roadNormal, 2));
    this.loadFloat4PtSection(pRoad, loc, roadNormal, roadVector, { bl, br, tl, tr }, uOffset, vOffset, scale, scale);
  }

  loadTee(pRoad: Seg, loc1: V2, loc2: V2, is4Way: boolean, scale: number): void {
    let uOffset = 425 / 512;
    let vOffset = 255 / 512;
    if (is4Way) { uOffset = 425 / 512; vOffset = 425 / 512; }
    const teeFactor = (scale * TEE_WIDTH_ADJUSTMENT) / 2;
    const left = (pRoad.widthInTexture * scale) / 2;
    this.loadFloatSection(pRoad, loc1, sub(loc2, loc1), teeFactor, left, teeFactor, uOffset, vOffset, scale);
  }

  loadAlphaJoin(pRoad: Seg, loc1: V2, loc2: V2, scale: number): void {
    const b = this.unitBasis(loc1, loc2);
    const uOffset = 106 / 512;
    const vOffset = 425 / 512;
    const uScale = pRoad.widthInTexture;
    const roadVector = mul(b.roadVector, (scale * 48) / 128);
    const roadNormal = mul(b.roadNormal, uScale * (1 + 8 / 128));
    const tl = sub(add(loc1, mul(roadNormal, 0.5)), mul(roadVector, 0.65));
    const bl = sub(tl, roadNormal);
    const br = add(bl, roadVector);
    const tr = add(tl, roadVector);
    this.loadFloat4PtSection(pRoad, loc1, roadNormal, roadVector, { bl, br, tl, tr }, uOffset, vOffset, scale, uScale);
  }

  loadY(pRoad: Seg, loc1: V2, loc2: V2, scale: number): void {
    const b = this.unitBasis(loc1, loc2);
    const uOffset = 255 / 512;
    const vOffset = 226 / 512;
    let roadVector = mul(b.roadVector, scale);
    const roadNormal = mul(b.roadNormal, scale);
    roadVector = mul(roadVector, 1.59);
    const tl = sub(add(loc1, mul(roadNormal, 0.29)), mul(roadVector, 0.5));
    const bl = sub(tl, mul(roadNormal, 1.08));
    const br = add(bl, roadVector);
    const tr = add(tl, roadVector);
    this.loadFloat4PtSection(pRoad, loc1, roadNormal, roadVector, { bl, br, tl, tr }, uOffset, vOffset, scale, scale);
  }

  loadH(pRoad: Seg, loc1: V2, loc2: V2, flip: boolean, scale: number): void {
    const b = this.unitBasis(loc1, loc2);
    const uOffset = 202 / 512;
    const vOffset = 364 / 512;
    const roadVector = mul(b.roadVector, scale);
    let roadNormal = mul(b.roadNormal, scale);
    roadNormal = mul(roadNormal, 1.35);
    const bl = flip ? sub(sub(loc1, mul(roadNormal, 0.2)), mul(roadVector, pRoad.widthInTexture / 2)) : sub(sub(loc1, mul(roadNormal, 0.8)), mul(roadVector, pRoad.widthInTexture / 2));
    let width = mul(roadVector, pRoad.widthInTexture / 2);
    width = add(width, mul(roadVector, 1.2));
    const br = add(bl, width);
    const tr = add(br, roadNormal);
    const tl = add(bl, roadNormal);
    if (flip) roadNormal = v2(-roadNormal.x, -roadNormal.y);
    this.loadFloat4PtSection(pRoad, loc1, roadNormal, roadVector, { bl, br, tl, tr }, uOffset, vOffset, scale, scale);
  }

  loadCurve(pRoad: Seg, loc1: V2, loc2: V2, scale: number): void {
    const tight = pRoad.curveRadius === TIGHT_CORNER_RADIUS;
    const uOffset = 4 / 512;
    const vOffset = tight ? 425 / 512 : 255 / 512;
    let roadVector = v2(loc2.x - loc1.x, loc2.y - loc1.y);
    let roadNormal = v2(-roadVector.y, roadVector.x);
    const roadLen = scale;
    const curveHeight = (pRoad.widthInTexture * scale) / 2;
    roadVector = mul(norm(roadVector), roadLen);
    roadNormal = mul(norm(roadNormal), Math.abs(curveHeight));
    let bl = sub(loc1, roadNormal);
    let br: V2; let tr: V2; let tl: V2;
    if (tight) {
      br = add(bl, mul(roadVector, 0.5));
      tr = add(br, mul(roadNormal, 2));
      tl = add(bl, mul(roadNormal, 2));
      br = add(br, mul(roadVector, 0.1));
      br = add(br, mul(roadNormal, 0.2));
      bl = sub(bl, mul(roadNormal, 0.1));
      bl = sub(bl, mul(roadVector, 0.02));
      tl = sub(tl, mul(roadVector, 0.02));
      tr = sub(tr, mul(roadVector, 0.4));
      tr = add(tr, mul(roadNormal, 0.2));
    } else {
      br = add(bl, roadVector);
      tr = add(br, mul(roadNormal, 2));
      tl = add(bl, mul(roadNormal, 2));
      br = add(br, mul(roadVector, 0.1));
      br = add(br, mul(roadNormal, 0.4));
      bl = sub(bl, mul(roadNormal, 0.2));
      bl = sub(bl, mul(roadVector, 0.02));
      tl = sub(tl, mul(roadVector, 0.02));
      tr = sub(tr, mul(roadVector, 0.4));
      tr = add(tr, mul(roadNormal, 0.4));
    }
    this.loadFloat4PtSection(pRoad, loc1, roadNormal, roadVector, { bl, br, tl, tr }, uOffset, vOffset, scale, scale);
  }

  preloadRoadSegment(pRoad: Seg): void {
    const roadVector = sub(pRoad.pt2.loc, pRoad.pt1.loc);
    let roadNormal = v2(-roadVector.y, roadVector.x);
    const roadHeight = (pRoad.widthInTexture * pRoad.scale) / 2;
    roadNormal = mul(norm(roadNormal), roadHeight);
    this.loadFloat4PtSection(pRoad, pRoad.pt1.loc, roadNormal, roadVector, { bl: pRoad.pt1.bottom, tl: pRoad.pt1.top, br: pRoad.pt2.bottom, tr: pRoad.pt2.top }, 0, 85 / 512, pRoad.scale, pRoad.scale);
  }

  preload(): void {
    const r = this.roads;
    for (const s of r) if (s.type === 'segment') this.preloadRoadSegment(s);
    for (const s of r) if (s.type === 'curve') this.loadCurve(s, s.pt1.loc, s.pt2.loc, s.scale);
    for (const s of r) if (s.type === 'y') this.loadY(s, s.pt1.loc, s.pt2.loc, s.scale);
    for (const s of r) if (s.type === 'h' || s.type === 'hFlip') this.loadH(s, s.pt1.loc, s.pt2.loc, s.type === 'hFlip', s.scale);
    for (const s of r) if (s.type === 'tee' || s.type === 'fourWay') this.loadTee(s, s.pt1.loc, s.pt2.loc, s.type === 'fourWay', s.scale);
    for (const s of r) if (s.type === 'alphaJoin') this.loadAlphaJoin(s, s.pt1.loc, s.pt2.loc, s.scale);
  }
}

interface InputRoad {
  from: readonly [number, number]; to: readonly [number, number];
  angled: readonly [boolean, boolean]; join: readonly [boolean, boolean]; tight: boolean;
  scale: number; widthInTexture: number; uniqueID: number;
}

/**
 * The pieces of a map's roads. `segments` are the map's road segments in file order (the pairs of flagged points) and `types` the road types in INI order (their index is EA's
 * unique id, and the initial stacking order is that order).
 */
export function layoutRoads(segments: readonly MapRoadV3[], types: RoadTypesV0, opts: RoadLayoutOptions = {}): RoadLayout {
  const typeIds = types.roads.map((t) => t.id);
  const byId = new Map(types.roads.map((t, i) => [t.id, { t, uniqueID: i + 1 }]));
  const b = new Builder(typeIds, opts.maxSegments ?? 4000, opts.maxCellHeight ?? (() => 0), opts.heightScale ?? 0.625);
  typeIds.forEach((_, i) => b.stacking.set(i + 1, 0));
  const input: InputRoad[] = [];
  for (const r of segments) {
    const found = byId.get(r.type);
    input.push({
      from: r.from, to: r.to, angled: r.angled, join: r.join, tight: r.tight,
      scale: found?.t.width ?? DEFAULT_SCALE, widthInTexture: found?.t.widthInTexture ?? 1, uniqueID: found?.uniqueID ?? 0,
    });
  }
  b.addMapObjects(input);
  const segmentCount = b.roads.length;
  b.updateCountsAndFlags();
  b.insertTeeIntersections();
  b.insertCurveSegments();
  b.insertCrossTypeJoins();
  b.preload();

  const counts = Object.fromEntries(CORNER_ORDER.map((k) => [k, 0])) as Record<RoadPieceKind, number>;
  const idOf = (uid: number): string | null => (uid >= 1 && uid <= typeIds.length ? (typeIds[uid - 1] as string) : null);
  const pieces: RoadPiece[] = [];
  // a type's buffer lists its pieces by kind, then in array order; types draw by stacking, then in INI order
  const typeOrderIdx = typeIds.map((_, i) => i + 1).sort((x, y) => (b.stacking.get(x) ?? 0) - (b.stacking.get(y) ?? 0) || x - y);
  const typeOrder: string[] = [];
  for (const uid of typeOrderIdx) {
    const id = idOf(uid) as string;
    let any = false;
    for (const kind of CORNER_ORDER) {
      for (const s of b.roads) {
        if (s.uniqueID !== uid || kindOfCorner(s.type) !== kind) continue;
        const g = s.geometry;
        if (g === null || g.indices.length === 0) continue;
        const other = b.joinedTo.get(s);
        pieces.push({ kind, type: id, positions: g.positions, uvs: g.uvs, indices: g.indices, joinedTo: other === undefined ? null : idOf(other) });
        counts[kind]++;
        any = true;
      }
    }
    if (any) typeOrder.push(id);
  }
  return { pieces, typeOrder, counts, segments: segmentCount };
}

/** A piece list merged into one mesh per road type (positions xyz, uvs, indices), in draw order. */
export function meshesByType(layout: RoadLayout): { type: string; positions: number[]; uvs: number[]; indices: number[] }[] {
  const out = new Map<string, { type: string; positions: number[]; uvs: number[]; indices: number[] }>();
  for (const type of layout.typeOrder) out.set(type, { type, positions: [], uvs: [], indices: [] });
  for (const p of layout.pieces) {
    const m = out.get(p.type)!;
    const base = m.positions.length / 3;
    for (const v of p.positions) m.positions.push(v);
    for (const v of p.uvs) m.uvs.push(v);
    for (const i of p.indices) m.indices.push(i + base);
  }
  return [...out.values()];
}

// The old stub's name, kept so a caller of the first slice keeps working.
export const roadPieces = layoutRoads;
