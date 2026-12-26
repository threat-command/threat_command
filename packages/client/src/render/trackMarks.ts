// Owner: WP-B (Models in motion, shadows, special draws and road junctions). The tread-mark ring buffer of one unit: a port of `TerrainTracksRenderObjClass` (W3DTerrainTracks.cpp:164-420)
// and the fade of `TerrainTracksRenderObjClassSystem::update` / `flush` (:740-890). Up to `maxEdges` edges per unit, an edge every `length` units of travel, the oldest dropped when the buffer
// is full, each fading with age and the oldest `maxEdges - opaqueEdges` also fading with their place in the line.

/** The ground under a point: its height and unit normal (sim axes, z up). */
export interface GroundSample { z: number; nx: number; ny: number; nz: number }
export type GroundAt = (x: number, y: number) => GroundSample;

export interface TrackEdge {
  /** Left and right end points. */
  lx: number; ly: number; lz: number; rx: number; ry: number; rz: number;
  /** Texture rows: every other edge flips v, so the picture repeats along the line. */
  v: 0 | 1;
  timeMs: number;
  alpha: number;
}

/** EA `DEFAULT_TRACK_SPACING` (MAP_XY_FACTOR * 1.4) and `DEFAULT_TRACK_WIDTH`: the width of a mark is the tread spacing plus one tread. */
export const DEFAULT_TRACK_SPACING = 14;
export const DEFAULT_TRACK_WIDTH = 4;
/** The mark floats 0.2 cells over the terrain. */
export const TRACK_RAISE = 2;

export interface TrackLimits { maxEdges: number; opaqueEdges: number; fadeMs: number }

export class TrackMarks {
  /** The ring, oldest first (a plain array: the ring indices of EA only exist to avoid moving memory). */
  readonly edges: TrackEdge[] = [];
  private haveAnchor = false;
  private haveCap = true;
  private airborne = true;
  private anchorX = 0;
  private anchorY = 0;
  private totalAdded = 0;

  /** `width`: world units across the mark. `length`: distance between edges (EA passes 10). */
  constructor(readonly width: number, readonly length: number, private limits: TrackLimits) {}

  setLimits(l: TrackLimits): void {
    this.limits = l;
    while (this.edges.length > Math.max(0, l.maxEdges)) this.edges.shift();
  }

  /** Forget the line (a restart, as `clearTracks`). */
  clear(): void {
    this.edges.length = 0;
    this.haveAnchor = false;
    this.haveCap = true;
    this.totalAdded = 0;
  }

  private push(x: number, y: number, ground: GroundSample, dirX: number, dirY: number, nowMs: number, alpha: number): void {
    if (this.edges.length >= this.limits.maxEdges) this.edges.shift();
    // vX = dir x normal: the right-hand side of the heading
    const dl = Math.hypot(dirX, dirY) || 1;
    const dx = dirX / dl;
    const dy = dirY / dl;
    const vx = dy * ground.nz - 0 * ground.ny;
    const vy = 0 * ground.nx - dx * ground.nz;
    const vz = dx * ground.ny - dy * ground.nx;
    const h = this.width * 0.5;
    this.edges.push({
      lx: x - h * vx, ly: y - h * vy, lz: ground.z - h * vz + TRACK_RAISE,
      rx: x + h * vx, ry: y + h * vy, rz: ground.z + h * vz + TRACK_RAISE,
      v: (this.totalAdded & 1) === 0 ? 1 : 0, timeMs: nowMs, alpha,
    });
    this.totalAdded++;
    this.anchorX = x;
    this.anchorY = y;
  }

  /** `addEdgeToTrack`: the unit is at (x, y). The first call is only the anchor; later ones add an edge once the unit has travelled `length` from the last. */
  addEdge(x: number, y: number, ground: GroundAt, nowMs: number): boolean {
    if (this.limits.maxEdges <= 0) return false;
    if (!this.haveAnchor) {
      this.anchorX = x; this.anchorY = y;
      this.haveAnchor = true;
      this.airborne = true;
      this.haveCap = true; // a single segment is never drawn
      return false;
    }
    this.haveCap = false;
    const dx = x - this.anchorX;
    const dy = y - this.anchorY;
    if (dx * dx + dy * dy < this.length * this.length) return false;
    // a mark that restarts (after an interruption) or the first one starts transparent so it fades in
    const alpha = this.airborne || this.edges.length <= 1 ? 0 : 1;
    this.push(x, y, ground(x, y), dx, dy, nowMs, alpha);
    this.airborne = false;
    return true;
  }

  /** `addCapEdgeToTrack`: the unit left sight (or stealthed): cap the line with a transparent edge so it ends softly and a new anchor is made when it returns. */
  addCap(x: number, y: number, ground: GroundAt, nowMs: number): void {
    if (this.haveCap || this.limits.maxEdges <= 0) return;
    if (this.edges.length <= 1) { this.haveCap = true; this.haveAnchor = false; return; }
    const dx = x - this.anchorX;
    const dy = y - this.anchorY;
    if (dx * dx + dy * dy < this.length * this.length) {
      const last = this.edges[this.edges.length - 1];
      if (last !== undefined) last.alpha = 0;
      this.haveCap = true;
      this.haveAnchor = false;
      return;
    }
    this.push(x, y, ground(x, y), dx, dy, nowMs, 0);
    this.haveCap = true;
    this.haveAnchor = false;
  }

  /** `update`: each edge fades linearly with age; an edge fully faded is dropped from the old end. */
  update(nowMs: number): void {
    for (const e of this.edges) {
      const f = Math.max(0, 1 - (nowMs - e.timeMs) / Math.max(1, this.limits.fadeMs));
      if (e.alpha > 0) e.alpha = f;
    }
    while (this.edges.length > 0 && this.edges[0]!.alpha <= 0 && nowMs - this.edges[0]!.timeMs >= this.limits.fadeMs) this.edges.shift();
  }

  /** The opacity an edge is drawn with (`flush`): the edge's own fade times the fade by place in the line for the oldest edges. */
  opacityOf(i: number): number {
    const e = this.edges[i];
    if (e === undefined) return 0;
    const { maxEdges, opaqueEdges } = this.limits;
    let distanceFade = 1;
    const fromNewest = this.edges.length - 1 - i;
    if (fromNewest >= opaqueEdges) distanceFade = 1 - (this.edges.length - i - opaqueEdges) / Math.max(1, maxEdges - opaqueEdges);
    return Math.max(0, distanceFade) * e.alpha;
  }
}

/** Whether a unit leaves a new edge now, given how far it has moved since the last one (kept for the callers that only need the decision). */
export function shouldAddEdge(movedSinceLastEdge: number, edgeCount: number, maxEdges: number, length = 10): boolean {
  return maxEdges > 0 && movedSinceLastEdge >= length && edgeCount >= 0;
}
