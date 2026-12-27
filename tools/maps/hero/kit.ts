// The hero-map kit (docs/plans/maps-2050.md style, built for the ten hand-designed hero maps): small, reusable pieces a committed build script composes into a `gen.map-src/0` folder.
// A hero map is point-symmetric by construction: every field is evaluated at a point and at its 180-degree image (`sym`), so both players get the same ground.
// World coordinates: x east, y north, 10 units per pathfinding cell. Rasters are south-first in memory, as `MapSrcFolder` wants them.
//
//   terrain   ridges that block (a bluff with mouths), a river channel with banks, fords and an island, painted fields
//   dressing  tree masses, tree lines, bush rows, buildings along a street, cars, fences
//   map data  roads, bridges, water polygons from the carved ground, lanes for the AI, supply docks
//
// Everything is deterministic: a seeded generator, no clocks, no `Math.random`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MAP_DECOR_TEMPLATES, polygonSelfIntersects } from '../../../packages/packs/src';
import type { MapSrcAiPathV0, MapSrcBridgeV0, MapSrcDecalV0, MapSrcDecorV0, MapSrcLaneV0, MapSrcObjectV0, MapSrcRoadV0, MapSrcV0, MapSrcWaterV0 } from '../../../packages/packs/src';
import { contours } from '../../../packages/mapkit/src/generate/water';
import type { MapSrcFolder } from '../../../packages/mapkit/src';
import { PAD_MARGIN } from '../../../packages/mapkit/src/geometry';
import { START_AREA_SCALE } from '../../../packages/mapkit/src/generate/frame';
import { OBJECTIVE_RULES, OBJECTIVE_TEMPLATES, edgeShare } from '../../../packages/mapkit/src/analyze/objectives';
import type { MapObjectiveRoleV0 } from '../../../packages/packs/src';

export type ObjectiveRole = MapObjectiveRoleV0;

export type Pt = [number, number];
export const CELL = 10;
const HEIGHT_PER_UNIT = 256 / 0.625; // 16-bit source value per world unit

// ───────────────────────────────────────────────────────────── numbers
/** Rocks and boulders: the props that must stand on open, level ground (the RockCrusher landmark is a building, not a rock). */
export const isRock = (template: string): boolean => /\.(Boulder|Rock(?!Crusher)[A-Za-z]*)$/.test(template);
/** How far above the base height a rock may stand, and the steepest neighbour step under it. */
export const ROCK_RISE = 3;
export const ROCK_SLOPE = 1.5;

export function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const hyp = (dx: number, dy: number): number => Math.sqrt(dx * dx + dy * dy);
export const dist = (a: Pt, b: Pt): number => hyp(a[0] - b[0], a[1] - b[1]);
export const add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k];
export const lerpPt = (a: Pt, b: Pt, t: number): Pt => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
export const unit = (a: Pt, b: Pt): Pt => { const l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
export const rotAbout = (p: Pt, c: Pt, a: number): Pt => { const s = Math.sin(a); const co = Math.cos(a); const x = p[0] - c[0]; const y = p[1] - c[1]; return [c[0] + x * co - y * s, c[1] + x * s + y * co]; };
export const r1 = (v: number): number => Math.round(v * 10) / 10;
export const rp = (p: Pt): Pt => [r1(p[0]), r1(p[1])];

/** Value noise on a lattice (smooth, in [-1, 1]); a function of position only, so the two images of a feature can be evaluated separately. */
export function noise2(seed: number, x: number, y: number, scale: number): number {
  const hash = (i: number, j: number): number => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 2 - 1; };
  const gx = x / scale; const gy = y / scale;
  const i = Math.floor(gx); const j = Math.floor(gy);
  const fx = gx - i; const fy = gy - j;
  const u = fx * fx * (3 - 2 * fx); const v = fy * fy * (3 - 2 * fy);
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}

// ───────────────────────────────────────────────────────────── geometry
export function catmull(points: readonly Pt[], steps = 10): Pt[] {
  const pts = [points[0] as Pt, ...points, points[points.length - 1] as Pt];
  const out: Pt[] = [];
  for (let i = 1; i < pts.length - 2; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]] as [Pt, Pt, Pt, Pt];
    for (let s = 0; s < steps; s++) {
      const t = s / steps; const t2 = t * t; const t3 = t2 * t;
      const f = (k: 0 | 1): number => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([f(0), f(1)]);
    }
  }
  out.push(points[points.length - 1] as Pt);
  return out;
}

export function distSeg(p: Pt, a: Pt, b: Pt): number {
  const vx = b[0] - a[0]; const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : clamp(((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2, 0, 1);
  return hyp(p[0] - (a[0] + vx * t), p[1] - (a[1] + vy * t));
}
/** Distance to a polyline, and the arclength-free parameter of the nearest segment. */
export function distPoly(p: Pt, pts: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) { const d = distSeg(p, pts[i] as Pt, pts[i + 1] as Pt); if (d < best) best = d; }
  return best;
}
export const polyLength = (pts: readonly Pt[]): number => { let l = 0; for (let i = 0; i + 1 < pts.length; i++) l += dist(pts[i] as Pt, pts[i + 1] as Pt); return l; };
/** The point `s` along a polyline and the unit tangent there. */
export function alongPoly(pts: readonly Pt[], s: number): { p: Pt; t: Pt } {
  let left = s;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as Pt; const b = pts[i + 1] as Pt; const l = dist(a, b);
    if (left <= l || i + 2 === pts.length) { const t = l === 0 ? 0 : clamp(left / l, 0, 1); return { p: lerpPt(a, b, t), t: unit(a, b) }; }
    left -= l;
  }
  return { p: pts[0] as Pt, t: [1, 0] };
}
export function pointInPoly(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Pt; const b = poly[j] as Pt;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
/** Position in a rectangle's own frame: centre `c`, long axis angle `a`. */
export const toLocal = (p: Pt, c: Pt, a: number): Pt => { const s = Math.sin(a); const co = Math.cos(a); const x = p[0] - c[0]; const y = p[1] - c[1]; return [x * co + y * s, -x * s + y * co]; };
export const rectPts = (c: Pt, w: number, h: number, a: number): Pt[] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => rotAbout([c[0] + (x as number), c[1] + (y as number)], c, a));

/** Douglas-Peucker on a closed loop. */
function simplifyLoop(pts: readonly Pt[], eps: number): Pt[] {
  if (pts.length < 8) return [...pts];
  const dp = (seg: readonly Pt[]): Pt[] => {
    const keep = new Uint8Array(seg.length); keep[0] = 1; keep[seg.length - 1] = 1;
    const stack: [number, number][] = [[0, seg.length - 1]];
    while (stack.length > 0) {
      const [a, b] = stack.pop() as [number, number];
      let worst = 0; let wi = -1;
      for (let i = a + 1; i < b; i++) { const d = distSeg(seg[i] as Pt, seg[a] as Pt, seg[b] as Pt); if (d > worst) { worst = d; wi = i; } }
      if (worst > eps && wi > 0) { keep[wi] = 1; stack.push([a, wi], [wi, b]); }
    }
    return seg.filter((_, i) => keep[i] === 1);
  };
  let far = 1; let fd = -1;
  for (let i = 1; i < pts.length; i++) { const d = dist(pts[i] as Pt, pts[0] as Pt); if (d > fd) { fd = d; far = i; } }
  const a = dp(pts.slice(0, far + 1)); const b = dp([...pts.slice(far), pts[0] as Pt]);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

// ───────────────────────────────────────────────────────────── terrain pieces
/** A ridge of the bluff: the capsule union of polyline segments, `crest` half width of flat top, `face` the width of each steep side. Returns 0..1 height share and the footprint distance. */
export interface RidgeSpec { segments: { pts: Pt[]; height: number }[]; crest: number; face: number }

export function ridgeAt(spec: RidgeSpec, p: Pt): { h: number; d: number } {
  let h = 0; let dmin = Infinity;
  for (const s of spec.segments) {
    const d = distPoly(p, s.pts);
    if (d < dmin) dmin = d;
    // linear steep face with a small rounding at the shoulder and the toe
    const t = clamp((spec.crest + spec.face - d) / spec.face, 0, 1);
    const shape = t * t * (3 - 2 * t) * 0.35 + t * 0.65;
    h = Math.max(h, s.height * shape);
  }
  return { h, d: dmin };
}

// ───────────────────────────────────────────────────────────── the map under construction
export interface HeroSpec {
  id: string; title: string; author: string; description: string; palette: string; game: string; biome: string;
  /** Look only (docs/formats/map-src.md "Season"): left out for summer. */
  season?: 'autumn' | 'winter';
  /** Playable size in world units (a multiple of 10). */
  size: number; border: number; base: number; seed: number;
  textures: { type: string; tilesAcross: number }[];
}

export interface Circle { x: number; y: number; r: number }

// ───────────────────────────────────────────────────────────── the road rule (solar.io, 2026-12-05)
// No building or blocking structure may stand on a road: its footprint keeps `ROAD_MARGIN` clear of every road's half width and every bridge's deck. Only a vehicle (a car, a wreck) may sit on a road, and
// only where units can path round it (`roadsStayOpen` in the tests). All ten hero maps inherit this: `HeroMap.place` refuses a violating placement and `roadViolations` audits a finished map source.
export const ROAD_MARGIN = 4;
export const BRIDGE_HALF = 20;
export const roadHalf = (type: string): number => (type.endsWith('Asphalt') ? 18 : 15);
/** Half extents [along the object's angle, across it] of every blocking structure (docs/plans/map-props-art.md block tables: depth x frontage for the settlement set; the older civilian set is taken as the square of its longer half, because its orientation is not fixed). */
export const STRUCTURE_FOOT: Record<string, readonly [number, number]> = {
  TownHouse: [20, 16], SuburbRanch: [17, 29], SuburbHouse: [16, 24], RowShop: [19, 30], Farmhouse: [20, 22], Barn: [26, 20],
  CivCottage: [18, 18], CivHouse: [23, 23], CivShop: [28, 28], CivWarehouse: [35, 35], CivBlock: [22, 22], FenceSegment: [20, 1.5],
  // civic set (map-props-art 4.3): depth x frontage
  Supermarket: [26, 27], Hospital: [28, 21], PoliceStation: [16, 21], FireStation: [13, 18], PowerPlant: [46, 52], WaterTreatment: [19, 20], ParkGazebo: [11, 11], Playground: [11, 13],
  // the landmarks of maps 02 to 04 (map-props-art 4.4): depth x frontage
  Sawmill: [45, 33], GantryCrane: [29, 24], FireLookout: [12, 12], Lighthouse: [28, 28], FishingBoat: [20, 9],
  // landmarks of maps 05 to 07 (map-props-art 4.5): depth x frontage; the solar array's depth runs along its row, the haul truck's along its length
  Motel: [19.5, 51], RockCrusher: [47, 51.5], HaulTruck: [29.5, 17], SolarArray: [40, 10.5], MobileHome: [10.5, 26],
  // landmarks of maps 08 to 10 (map-props-art 4.6): depth x frontage; the locomotive and the freight wagon are vehicles on the track bed, so they are not here
  FactoryHall: [44, 34], TurbineHall: [37, 44], SkiLodge: [28, 33],
  // the second round of landmarks for maps 05 to 10 (map-props-art 4.7): depth x frontage; the conveyor's depth runs along the belt, the pylons' frontage along their cross arms, the
  // chairlift pylon's depth along its rope and the snowplough's along its length
  Billboard: [11, 20], Conveyor: [39.5, 8], SiteOffice: [11.7, 18], Substation: [55, 55], TankFarm: [45, 55], Smokestack: [16.4, 11], PowerPylon: [13, 20], ChairliftPylon: [20, 12], Snowplough: [20, 8],
};
/** The half extents [along, across] of a structure's footprint at its own `scale` (the sim scales the footprint with it, packages/sim/src/core/objects.ts `scaledGeometry`). */
export const footOf = (template: string, scale?: number): readonly [number, number] | undefined => {
  const f = STRUCTURE_FOOT[template.split('.').pop() as string];
  return f === undefined || scale === undefined ? f : [f[0] * scale, f[1] * scale];
};
/** Distance from `p` to the oriented box at `c` (half extents `foot`, turned by `angle`); 0 inside it. */
export function distBox(p: Pt, c: Pt, angle: number, foot: readonly [number, number]): number {
  const dx = p[0] - c[0]; const dy = p[1] - c[1]; const ca = Math.cos(angle); const sa = Math.sin(angle);
  const lx = dx * ca + dy * sa; const ly = -dx * sa + dy * ca;
  return Math.hypot(Math.max(Math.abs(lx) - foot[0], 0), Math.max(Math.abs(ly) - foot[1], 0));
}
export interface RoadLine { pts: readonly Pt[]; half: number; id: string }
export const roadLines = (roads: readonly MapSrcRoadV0[], bridges: readonly MapSrcBridgeV0[]): RoadLine[] => [
  ...roads.map((r) => ({ pts: r.points as readonly Pt[], half: roadHalf(r.type), id: r.uid })),
  ...bridges.map((b) => ({ pts: [b.from, b.to] as readonly Pt[], half: BRIDGE_HALF, id: b.uid })),
];
/** How far the box is from the nearest road's edge less the margin; negative means it stands on (or too near) the road. Returns the road id too. */
export function boxRoadGap(c: Pt, angle: number, foot: readonly [number, number], lines: readonly RoadLine[]): { gap: number; id: string } {
  let best = { gap: Infinity, id: '' };
  for (const l of lines) {
    for (let i = 0; i + 1 < l.pts.length; i++) {
      const a = l.pts[i] as Pt; const b = l.pts[i + 1] as Pt; const n = Math.max(1, Math.ceil(dist(a, b) / 3));
      for (let k = 0; k <= n; k++) { const q = lerpPt(a, b, k / n); const g = distBox(q, c, angle, foot) - l.half - ROAD_MARGIN; if (g < best.gap) best = { gap: g, id: l.id }; }
    }
  }
  return best;
}
/** Every structure in a map source whose footprint stands on a road or bridge. */
export function roadViolations(doc: Pick<MapSrcV0, 'objects' | 'roads' | 'bridges'>): { uid: string; template: string; road: string; gap: number }[] {
  const lines = roadLines(doc.roads, doc.bridges ?? []); const out: { uid: string; template: string; road: string; gap: number }[] = [];
  for (const o of doc.objects) {
    const foot = footOf(o.template, o.scale); if (foot === undefined) continue;
    const g = boxRoadGap(o.pos as Pt, o.angle, foot, lines);
    if (g.gap < 0) out.push({ uid: o.uid, template: o.template, road: g.id, gap: Math.round(g.gap * 10) / 10 });
  }
  return out;
}

/** The mouth set for a map's per-map entrance count (solar.io: "it would depend on the map"); the map lists the sets it has designed. */
export function mouthSet<T>(sets: Readonly<Record<number, readonly T[]>>, count: number, map: string): readonly T[] {
  const s = sets[count]; if (s === undefined) throw new Error(`${map}: no ${count}-mouth layout (designed: ${Object.keys(sets).join(', ')})`);
  return s;
}


/**
 * The prop templates that are pure scatter in the sim: a ruleset prop with kinds `inert` and `noCollide` and no `structure`, `vehicle`... kind. The sim spawns nothing for them (`SPAWN_KINDS`, packages/sim/src/setup/mapObjects.ts),
 * they never block a unit or a build (`noCollide`; the pathfinder and `placement.ts` skip `inert`), and nothing selects or targets them. Read from the u2050 ruleset so the list cannot drift from it.
 */
export const SCATTER_KINDS = ['inert', 'noCollide'] as const;
const scatterTemplates = (): ReadonlySet<string> => {
  const file = fileURLToPath(new URL('../../../content/packs/u2050-rules/rules/objects.json', import.meta.url));
  const entries = (JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; kinds: string[] }[] }).entries;
  const set = new Set<string>();
  for (const e of entries) if (e.id.includes('.prop.') && SCATTER_KINDS.every((k) => e.kinds.includes(k)) && MAP_DECOR_TEMPLATES.includes(e.id.split('.').pop() as string)) set.add(e.id);
  return set;
};
/** The decor entries `toFolder` made from scatter objects (uid `s<object uid>`); the authored scenery is every other entry. */
export const isMovedScatter = (d: Pick<MapSrcDecorV0, 'uid'>): boolean => d.uid.startsWith('s');
/** A map source's placed props as the object list was before the scatter moved to the decor list: its objects plus the moved scatter as objects (a test about where bushes, rocks and street lights stand reads this). */
export function placedProps(doc: Pick<MapSrcV0, 'objects' | 'decor'>): MapSrcObjectV0[] {
  const moved: MapSrcObjectV0[] = (doc.decor ?? []).filter(isMovedScatter).map((d) => ({ uid: d.uid, template: `u2050.prop.${d.template}`, pos: d.pos, z: 0, angle: d.angle, owner: 'neutral', name: null }));
  return [...doc.objects, ...moved];
}
let scatterCache: ReadonlySet<string> | undefined;
export const isScatterTemplate = (template: string): boolean => (scatterCache ??= scatterTemplates()).has(template);

export class HeroMap {
  readonly sx: number; readonly sy: number; readonly cells: number;
  readonly height: Float64Array; readonly paint: Uint8Array; readonly block: Uint8Array;
  readonly objects: MapSrcObjectV0[] = [];
  readonly roads: MapSrcRoadV0[] = [];
  readonly bridges: MapSrcBridgeV0[] = [];
  readonly water: MapSrcWaterV0[] = [];
  readonly lanes: MapSrcLaneV0[] = [];
  readonly paths: MapSrcAiPathV0[] = [];
  /** Ground decals (look only: craters, tracks, mud). Written to the map source only when there are some. */
  readonly decals: MapSrcDecalV0[] = [];
  /** Scenery pieces (render only: walls, hedges, benches, crates; never in the sim). Written to the map source only when there are some. See `DecorPlacer`. */
  readonly decor: MapSrcDecorV0[] = [];
  readonly players: { start: Pt; team: number | null }[] = [];
  private occ = new Map<string, Circle[]>();
  private blockers: { tag: string; fn: (p: Pt, r: number) => boolean }[] = [];
  private uidN = 0;
  private texIndex = new Map<string, number>();

  constructor(readonly spec: HeroSpec) {
    this.cells = spec.size / CELL;
    this.sx = this.cells + 1 + 2 * spec.border; this.sy = this.sx;
    this.height = new Float64Array(this.sx * this.sy).fill(spec.base);
    this.paint = new Uint8Array(this.sx * this.sy);
    this.block = new Uint8Array((this.sx - 1) * (this.sy - 1));
    spec.textures.forEach((t, i) => this.texIndex.set(t.type, i));
  }

  /** The 180-degree image of a point. */
  sym = (p: Pt): Pt => [this.spec.size - p[0], this.spec.size - p[1]];
  tex = (type: string): number => { const i = this.texIndex.get(type); if (i === undefined) throw new Error(`texture ${type} is not in the spec`); return i; };
  at = (i: number, j: number): Pt => [(i - this.spec.border) * CELL, (j - this.spec.border) * CELL];
  sampleOf = (x: number, y: number): number => (clamp(Math.round(y / CELL) + this.spec.border, 0, this.sy - 1)) * this.sx + clamp(Math.round(x / CELL) + this.spec.border, 0, this.sx - 1);

  /** Calls `fn` for every height sample with its world position. */
  forSamples(fn: (k: number, x: number, y: number) => void): void {
    for (let j = 0; j < this.sy; j++) for (let i = 0; i < this.sx; i++) fn(j * this.sx + i, (i - this.spec.border) * CELL, (j - this.spec.border) * CELL);
  }
  /** Calls `fn` for every cell with the world position of its centre. */
  forCells(fn: (k: number, x: number, y: number) => void): void {
    const cx = this.sx - 1;
    for (let j = 0; j < this.sy - 1; j++) for (let i = 0; i < cx; i++) fn(j * cx + i, (i - this.spec.border) * CELL + CELL / 2, (j - this.spec.border) * CELL + CELL / 2);
  }
  heightAt(x: number, y: number): number {
    const b = this.spec.border;
    const fx = clamp(x / CELL + b, 0, this.sx - 1.001); const fy = clamp(y / CELL + b, 0, this.sy - 1.001);
    const i = Math.floor(fx); const j = Math.floor(fy); const u = fx - i; const v = fy - j;
    const h = this.height; const s = this.sx;
    return mix(mix(h[j * s + i] as number, h[j * s + i + 1] as number, u), mix(h[(j + 1) * s + i] as number, h[(j + 1) * s + i + 1] as number, u), v);
  }

  /** The largest height step to a neighbour one cell away (world units of height per cell). */
  slopeAt(x: number, y: number): number {
    const h = this.heightAt(x, y);
    return Math.max(...([[CELL, 0], [-CELL, 0], [0, CELL], [0, -CELL]] as const).map(([dx, dy]) => Math.abs(this.heightAt(x + dx, y + dy) - h)));
  }

  // ── objects
  uid = (prefix: string): string => `${prefix}${String(++this.uidN).padStart(4, '0')}`;
  /** Registers a function that says whether a blocking prop of radius `r` may not stand at `p` (keep-clear zones: starts, lanes, mouths, roads). */
  keepClear(tag: string, fn: (p: Pt, r: number) => boolean): void { this.blockers.push({ tag, fn }); }
  private cellKey = (x: number, y: number): string => `${Math.floor(x / 60)},${Math.floor(y / 60)}`;
  private free(p: Pt, r: number, gap: number): boolean {
    const cx = Math.floor(p[0] / 60); const cy = Math.floor(p[1] / 60);
    for (let j = cy - 2; j <= cy + 2; j++) for (let i = cx - 2; i <= cx + 2; i++) for (const c of this.occ.get(`${i},${j}`) ?? []) if (hyp(c.x - p[0], c.y - p[1]) < c.r + r + gap) return false;
    return true;
  }
  /** Marks a disc as taken without placing anything (docks, the island, a road's edge). */
  reserve(p: Pt, r: number): void { const k = this.cellKey(p[0], p[1]); (this.occ.get(k) ?? this.occ.set(k, []).get(k) as Circle[]).push({ x: p[0], y: p[1], r }); }
  /** Why placements were refused, by template and reason (printed by the build script with HERO_DEBUG=1). */
  readonly refused = new Map<string, number>();
  private why(template: string, reason: string): void { const k = `${template.split('.').pop()} ${reason}`; this.refused.set(k, (this.refused.get(k) ?? 0) + 1); }
  /** Places an object when it lies on the map, clear of the keep-clear zones (blocking props only) and of what is already placed. Returns whether it was placed. */
  place(template: string, p: Pt, o: { angle?: number; r: number; /** clearance radius for the keep-clear tests (default `r`) */ rc?: number; skip?: string[]; blocking?: boolean; gap?: number; owner?: MapSrcObjectV0['owner']; solid?: boolean; /** a fixed uid (a traffic light's uid sets its phase) */ uid?: string; /** the prop's own uniform scale (the validator's range); `r` and `rc` are the caller's, already for the scaled size */ scale?: number }): boolean {
    const size = this.spec.size;
    if (p[0] < 6 || p[1] < 6 || p[0] > size - 6 || p[1] > size - 6) return false;
    const blocking = o.blocking ?? true;
    if (blocking) { const hit = this.blockers.find((b) => !(o.skip ?? []).includes(b.tag) && b.fn(p, o.rc ?? o.r)); if (hit !== undefined) { this.why(template, hit.tag); return false; } }
    if (o.solid !== false && !this.free(p, o.r, o.gap ?? 0)) { this.why(template, "overlap"); return false; }
    // the road rule: a building or fence never stands on a road or bridge, whatever the keep-clear skips say (roads and bridges must be registered before the structures are placed)
    const foot = footOf(template, o.scale);
    if (foot !== undefined && boxRoadGap(p, o.angle ?? 0, foot, roadLines(this.roads, this.bridges)).gap < 0.5) { this.why(template, 'on-road'); return false; }
    // never on a steep or wet sample: a prop on a ridge face or in the river is wrong
    const h = this.heightAt(p[0], p[1]);
    if (h < this.spec.base - 2.4) { this.why(template, "low"); return false; }
    // rocks sit on the open ground, never perched on a raised spot or a slope (solar.io, 2026-12-05: "Boulders shouldn't be on small raised areas")
    if (isRock(template) && (h > this.spec.base + ROCK_RISE || this.slopeAt(p[0], p[1]) > ROCK_SLOPE)) { this.why(template, 'raised'); return false; }
    this.objects.push({ uid: o.uid ?? this.uid('o'), template, pos: rp(p), z: 0, angle: Math.round((o.angle ?? 0) * 1000) / 1000, owner: o.owner ?? 'neutral', name: null, ...(o.scale === undefined ? {} : { scale: o.scale }) });
    if (o.solid !== false) this.reserve(p, o.r);
    return true;
  }

  // ── terrain painting
  /** Paints every sample of a polygon with a texture. */
  paintPoly(poly: readonly Pt[], type: string, edge?: (p: Pt) => boolean): void {
    const t = this.tex(type);
    let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
    for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    this.forSamples((k, x, y) => { if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && pointInPoly([x, y], poly) && (edge === undefined || edge([x, y]))) this.paint[k] = t; });
  }

  // ── water
  /** Traces the water polygons from the carved ground (the river is whatever lies below `level`), like the generator does, so the sim sees exactly what was carved. */
  traceWater(level: number, flow: { centerline: Pt[]; width: number } | null): void {
    // the whole grid, border included: a river that runs off the map keeps its water (and its carve) out to the last sample, so the edge of the playable square is not where the water stops
    const b = this.spec.border; const n = this.sx; const W = n + 2;
    const field = new Float64Array(W * W).fill(-1);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = level - (this.height[j * n + i] as number); field[(j + 1) * W + i + 1] = v > 0 ? v : v === 0 ? -1e-9 : v; }
    const size = this.spec.size; const lo = -b * CELL; const hi = size + b * CELL;
    const loops = contours(field, W, W).map((c) => c.map((p) => [clamp((p[0] - 1) * CELL + lo, lo, hi), clamp((p[1] - 1) * CELL + lo, lo, hi)] as Pt));
    loops.sort((a, c) => (a[0] as Pt)[0] - (c[0] as Pt)[0] || (a[0] as Pt)[1] - (c[0] as Pt)[1]);
    for (const loop of loops) {
      const pts: Pt[] = [];
      for (const p of loop) { const q = pts[pts.length - 1]; if (q === undefined || Math.abs(q[0] - p[0]) > 1e-6 || Math.abs(q[1] - p[1]) > 1e-6) pts.push(p); }
      if (pts.length >= 2 && (pts[0] as Pt)[0] === (pts[pts.length - 1] as Pt)[0] && (pts[0] as Pt)[1] === (pts[pts.length - 1] as Pt)[1]) pts.pop();
      if (pts.length < 3) continue;
      let area = 0; for (let i = 0; i < pts.length; i++) { const q = pts[i] as Pt; const r = pts[(i + 1) % pts.length] as Pt; area += q[0] * r[1] - r[0] * q[1]; }
      if (Math.abs(area) / 2 < 600) continue; // a puddle: the sim would see a sliver
      let poly: Pt[] = pts;
      for (const eps of [5, 2.5, 1]) { const cand = simplifyLoop(pts, eps).map(rp); if (cand.length >= 3 && !polygonSelfIntersects(cand)) { poly = cand; break; } }
      poly = poly.map(rp);
      if (polygonSelfIntersects(poly)) throw new Error('a water polygon crosses itself');
      const entry: MapSrcWaterV0 = { uid: `w${String(this.water.length + 1).padStart(2, '0')}`, kind: 'standing', height: level, points: poly };
      if (flow !== null) entry.flow = { centerline: flow.centerline.map(rp), width: flow.width, closed: false };
      this.water.push(entry);
    }
  }

  // ── output
  toFolder(meta: { sizeClass: MapSrcV0['meta']['sizeClass']; timeOfDay: MapSrcV0['meta']['timeOfDay'] }): MapSrcFolder {
    const s = this.spec;
    const height = new Uint16Array(this.sx * this.sy);
    for (let k = 0; k < height.length; k++) height[k] = clamp(Math.round((this.height[k] as number) * HEIGHT_PER_UNIT), 0, 65535);
    // purely decorative scatter (bushes, small rocks, street lights: no sim object, no collision) is not a map object: it is a render-only decor entry at the same place and heading
    const objects = this.objects.filter((o) => !isScatterTemplate(o.template));
    const moved: MapSrcDecorV0[] = this.objects.filter((o) => isScatterTemplate(o.template)).map((o) => ({ uid: `s${o.uid}`, template: o.template.split('.').pop() as string, pos: o.pos, angle: o.angle }));
    const decor = [...this.decor, ...moved];
    const doc: MapSrcV0 = {
      schema: 'gen.map-src/0',
      meta: { id: s.id, title: s.title, author: s.author, description: s.description, game: s.game, requires: { palette: s.palette, world: null }, sizeClass: meta.sizeClass, biome: s.biome, ...(s.season === undefined ? {} : { season: s.season }), timeOfDay: meta.timeOfDay, weather: 'normal', lineage: { generator: null, from: null } },
      grid: { samplesX: this.sx, samplesY: this.sy, border: s.border },
      textures: s.textures,
      players: this.players.map((p) => ({ start: rp(p.start), team: p.team })),
      objects, water: this.water, roads: this.roads, bridges: this.bridges,
      ai: { auto: true, paths: this.paths, areas: [], lanes: this.lanes },
      lighting: null,
      ...(this.decals.length > 0 ? { decals: this.decals } : {}),
      ...(decor.length > 0 ? { decor } : {}),
    };
    return { doc, height, paint: this.paint, passability: this.block };
  }
}

// ───────────────────────────────────────────────────────────── dressing helpers
export interface Tree { template: string; r: number }
export const TREES: Tree[] = [
  { template: 'u2050.prop.TreeOak', r: 6 }, { template: 'u2050.prop.TreeOak', r: 6 }, { template: 'u2050.prop.TreePine', r: 5 }, { template: 'u2050.prop.TreeBirch', r: 4 },
];
export const pickTree = (rng: () => number, mixIn?: Tree[]): Tree => { const l = mixIn ?? TREES; return l[Math.floor(rng() * l.length)] as Tree; };

/** A tree mass: jittered lattice over a polygon, density by spacing, thinned at the edge so it reads as a wood and not a block. */
export function treeMass(m: HeroMap, poly: readonly Pt[], rng: () => number, spacing = 26, mixIn?: Tree[]): number {
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  let n = 0;
  for (let y = y0; y <= y1; y += spacing) for (let x = x0 + (Math.floor((y - y0) / spacing) % 2) * spacing * 0.5; x <= x1; x += spacing) {
    const p: Pt = [x + (rng() - 0.5) * spacing * 0.7, y + (rng() - 0.5) * spacing * 0.7];
    if (!pointInPoly(p, poly)) continue;
    let edge = Infinity; for (let i = 0; i < poly.length; i++) edge = Math.min(edge, distSeg(p, poly[i] as Pt, poly[(i + 1) % poly.length] as Pt));
    if (edge < spacing && rng() > 0.35 + (edge / spacing) * 0.65) continue;
    const t = pickTree(rng, mixIn);
    if (m.place(t.template, p, { r: t.r, angle: rng() * 6.28, gap: 5 })) n++;
  }
  return n;
}

/** A line of trees or bushes along a polyline, `spacing` apart, with jitter; `skip` thins it into clumps. */
export function lineOf(m: HeroMap, pts: readonly Pt[], rng: () => number, o: { spacing: number; templates: Tree[]; blocking: boolean; jitter?: number; skip?: (p: Pt) => boolean; gap?: number }): number {
  const len = polyLength(pts); let n = 0;
  for (let s = 0; s <= len; s += o.spacing) {
    const { p } = alongPoly(pts, s);
    const q: Pt = [p[0] + (rng() - 0.5) * (o.jitter ?? 6), p[1] + (rng() - 0.5) * (o.jitter ?? 6)];
    if (o.skip?.(q)) continue;
    const t = o.templates[Math.floor(rng() * o.templates.length)] as Tree;
    if (m.place(t.template, q, { r: t.r, blocking: o.blocking, angle: rng() * 6.28, gap: o.gap ?? 0 })) n++;
  }
  return n;
}

// ───────────────────────────────────────────────────────────── scenery (decor)
// Render-only clutter: walls, hedges, fences, benches, crates, poles (docs/plans/map-props-art.md 8). They are not map objects, so the sim never sees them and they never block; the game draws them
// through the prop layer from `decor.json`. Every piece obeys the road rule of the buildings (its footprint keeps `ROAD_MARGIN` clear of every road and bridge), stays out of the zones the
// map registers with `clear`, and out of everything already standing. Pieces are placed in 180-degree pairs (`pair`) so a point-symmetric map stays so.

/** Half extents [along the piece's heading, across it] of each clutter template, from the kit's footprints (props.json). */
export const DECOR_FOOT: Readonly<Record<string, readonly [number, number]>> = {
  Barrel: [2.4, 2.4], Crate: [3.5, 2.0], Bench: [6, 2.1], PicnicTable: [6.5, 4.8], Planter: [4, 1.8], TrashBin: [1.9, 1.9], Hydrant: [1.3, 1.3], UtilityPole: [4.5, 3.2], UtilityBox: [2, 2],
  PropaneTank: [2.5, 2.5], TrashBags: [3, 3], Tyre: [3, 3], StoneWall: [12, 1.9], Hedge: [12, 2], PicketFence: [20, 1.5], Sandbags: [8, 2.1], RubbleHeap: [5, 5], ConcreteBarrier: [8, 2],
  Pallet: [4, 3], Mailbox: [1.5, 1.5],
  CliffRock: [16, 14], CliffSlab: [20, 16], Scree: [9, 7],
  // the forest filler: the trunk's footprint, not the crown (crowns overlap in a wood)
  TreePine: [2.6, 2.6], TreeBirch: [2.2, 2.2], BushLow: [3, 3], BushTall: [3.4, 3.4],
  // the desert shrub (Brightmesa's scrub): a bush's footprint, as the green ones
  BushDry: [3, 3],
};
/** How large each piece is drawn: the clutter is exaggerated so it reads from the play camera (a barrel at its true 4.8 units is a dot beside a 40 unit house); the walls keep their length so pieces meet end to end. */
export const DECOR_SCALE: Readonly<Record<string, number>> = {
  Barrel: 1.5, Crate: 1.5, Bench: 1.35, PicnicTable: 1.25, Planter: 1.4, TrashBin: 1.5, Hydrant: 1.5, UtilityPole: 1, UtilityBox: 1.5, PropaneTank: 1.5, TrashBags: 1.5, Tyre: 1.5, RubbleHeap: 1.4, Pallet: 1.5, Mailbox: 1.6,
};
/** The cliff rocks (props-decor.json): scans of real rock that stand on the bluffs. Unlike the clutter they may stand on a steep face and inside the bluff zone; every other zone still holds. */
export const isCliffRock = (template: string): boolean => /^(CliffRock|CliffSlab|Scree)$/.test(template);
/** The linear pieces: their length (a piece is centred on its position and runs along its heading; the next one starts one length on). */
export const DECOR_LEN: Readonly<Record<string, number>> = { StoneWall: 24, Hedge: 24, PicketFence: 40, Sandbags: 16, ConcreteBarrier: 16 };
/**
 * The ruleset's footprint of a capturable structure, half extents [along, across], read from `content/packs/u2050-rules` (`tools/content` fits it to the model), not typed. The war factory is
 * read this way: it was redrawn at 1.6 times its size (O4e) and a typed number would stand a map's road, decor and clear-ground checks on the old one.
 */
const rulesFoot = (template: string): readonly [number, number] => {
  const rules = JSON.parse(readFileSync(fileURLToPath(new URL('../../../content/packs/u2050-rules/rules/objects.json', import.meta.url)), 'utf8')) as { entries: { id: string; geometry: { majorRadius: number; minorRadius: number } }[] };
  const g = rules.entries.find((o) => o.id === template)?.geometry;
  if (g === undefined) throw new Error(`${template} is not in the 2050 ruleset`);
  return [g.majorRadius, g.minorRadius];
};
/** Half extents [along, across] of each structure's footprint, for the road rule: the cannon 40 x 40, drone tower 30 x 30 and solar tower 30 x 30 of the art brief, the war factory's from the rules. */
export const OBJECTIVE_FOOT: Readonly<Record<ObjectiveRole, readonly [number, number]>> = { cannon: [20, 20], droneTower: [15, 15], factory: rulesFoot(OBJECTIVE_TEMPLATES.factory), solar: [15, 15] };
/** The circle that keeps props, decor and the ground checks off a structure: the generator's clearance radius, and for the war factory the circle round its (larger) footprint's corners. */
const clearRadius = (role: ObjectiveRole): number => (role === 'factory' ? Math.max(OBJECTIVE_RULES.radius.factory, Math.ceil(Math.hypot(...OBJECTIVE_FOOT.factory))) : OBJECTIVE_RULES.radius[role]);
/** Circle radii of the map objects that are not buildings with a footprint (what a piece must keep clear of). */
const OBJECT_R: [RegExp, number][] = [
  [/Tree/, 5], [/Bush/, 4], [/Rock|Boulder/, 7], [/Car/, 12], [/Light|Lamp/, 3], [/Dock/, 50], [/Church/, 32], [/GasStation/, 30], [/WaterTower/, 15], [/GrainElevator/, 52], [/WindTurbine/, 9], [/Windmill/, 12],
  // the capturable structures (their clearance radius plus a yard, `placeObjectives`)
  [/MisfireCannon/, 44], [/DroneTower/, 39], [/WarFactory/, clearRadius('factory') + 14], [/SolarTower/, 39],
];

/** Options of one piece: its scale, the zones (by tag) it may stand in, and a steeper slope limit than the placer's. */
export interface PlaceOpts { scale?: number; ignore?: readonly string[]; maxSlope?: number }

export class DecorPlacer {
  private readonly zones: { tag: string; fn: (p: Pt, r: number) => boolean; rocksOk: boolean }[] = [];
  private readonly obst = new Map<string, Circle[]>();
  private readonly boxes: { c: Pt; a: number; foot: readonly [number, number]; r: number }[] = [];
  private readonly roadPts = new Map<string, { q: Pt; half: number }[]>();
  private readonly taken = new Map<string, Circle[]>();
  private n = 0;
  /** Why pieces were refused, by reason (HERO_DEBUG). */
  readonly refused = new Map<string, number>();
  private readonly size: number;

  /** Reads the map's objects, roads and bridges as they are now: build the decor after everything else is on the map. `minHeight`: the lowest ground a piece may stand on (keeps them off the river bed and its banks). */
  constructor(private readonly m: HeroMap, private readonly o: { minHeight: number; maxSlope?: number; /** the other images of a point under the map's rotation group, for `quad` (a four-fold map): the k-th is the point turned k quarter circles clockwise */ turn?: (p: Pt, k: number) => Pt; /** how many images `quad` places: 4 (default) for a four-fold map, 6 for a six-fold one (Brightmesa); the k-th image is turned k steps of 2 PI / fold */ fold?: number }) {
    this.size = m.spec.size;
    for (const ob of m.objects) {
      const foot = footOf(ob.template, ob.scale);
      const p = ob.pos as Pt;
      if (foot !== undefined) { this.boxes.push({ c: p, a: ob.angle, foot, r: hyp(foot[0], foot[1]) }); continue; }
      const name = ob.template.split('.').pop() as string;
      const r = OBJECT_R.find(([re]) => re.test(name))?.[1] ?? 8;
      this.add(this.obst, { x: p[0], y: p[1], r });
    }
    for (const l of roadLines(m.roads, m.bridges)) {
      for (let i = 0; i + 1 < l.pts.length; i++) {
        const a = l.pts[i] as Pt; const b = l.pts[i + 1] as Pt; const n = Math.max(1, Math.ceil(dist(a, b) / 3));
        for (let k = 0; k <= n; k++) { const q = lerpPt(a, b, k / n); const key = this.key(q[0], q[1]); (this.roadPts.get(key) ?? this.roadPts.set(key, []).get(key) as { q: Pt; half: number }[]).push({ q, half: l.half }); }
      }
    }
  }

  /** Takes back every piece (and the room it held) that `pred` names, for a landmark that is rescaled after the rest of the decor is laid; returns how many. */
  remove(pred: (d: MapSrcDecorV0) => boolean): number {
    const gone = this.m.decor.filter(pred);
    if (gone.length === 0) return 0;
    const drop = new Set(gone);
    for (const d of gone) for (const c of this.circles(d.template, d.pos as Pt, d.angle, d.scale ?? 1)) {
      const cell = this.taken.get(this.key(c.x, c.y));
      const at = cell?.findIndex((q) => q.x === c.x && q.y === c.y && q.r === c.r) ?? -1;
      if (cell !== undefined && at >= 0) cell.splice(at, 1);
    }
    const keep = this.m.decor.filter((d) => !drop.has(d));
    this.m.decor.length = 0;
    this.m.decor.push(...keep);
    return gone.length;
  }
  /** Re-reads one object's footprint after its `scale` was set (the decor that dresses it is then laid at the new size). */
  rescale(ob: MapSrcObjectV0): void {
    const foot = footOf(ob.template, ob.scale);
    const box = this.boxes.find((b) => b.c[0] === ob.pos[0] && b.c[1] === ob.pos[1]);
    if (foot !== undefined && box !== undefined) { box.foot = foot; box.r = hyp(foot[0], foot[1]); }
  }

  private key = (x: number, y: number): string => `${Math.floor(x / 48)},${Math.floor(y / 48)}`;
  private add(g: Map<string, Circle[]>, c: Circle): void { const k = this.key(c.x, c.y); (g.get(k) ?? g.set(k, []).get(k) as Circle[]).push(c); }
  private hits(g: Map<string, Circle[]>, c: Circle): boolean {
    const cx = Math.floor(c.x / 48); const cy = Math.floor(c.y / 48); const w = Math.ceil((c.r + 60) / 48);
    for (let j = cy - w; j <= cy + w; j++) for (let i = cx - w; i <= cx + w; i++) for (const o of g.get(`${i},${j}`) ?? []) if (hyp(o.x - c.x, o.y - c.y) < o.r + c.r) return true;
    return false;
  }
  private why(r: string): void { this.refused.set(r, (this.refused.get(r) ?? 0) + 1); }

  /** A zone no piece may stand in: `fn(p, r)` is true when a piece of radius `r` at `p` is in it. */
  clear(tag: string, fn: (p: Pt, r: number) => boolean, o: { rocksOk?: boolean } = {}): void { this.zones.push({ tag, fn, rocksOk: o.rocksOk === true }); }
  /** The gap from a piece's box to the nearest road or bridge edge, less the margin (the building rule: negative is on the road). The same samples as `boxRoadGap`, through a grid. */
  roadGap(c: Pt, angle: number, foot: readonly [number, number]): number {
    const reach = hyp(foot[0], foot[1]) + 18 + ROAD_MARGIN + 3;
    let best = Infinity;
    const x0 = Math.floor((c[0] - reach) / 48); const x1 = Math.floor((c[0] + reach) / 48); const y0 = Math.floor((c[1] - reach) / 48); const y1 = Math.floor((c[1] + reach) / 48);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) for (const s of this.roadPts.get(`${i},${j}`) ?? []) { const g = distBox(s.q, c, angle, foot) - s.half - ROAD_MARGIN; if (g < best) best = g; }
    return best;
  }
  /** The nearest road's centre point to `p` within `within`, its half width and the unit vector from the road towards `p`. */
  nearestRoad(p: Pt, within = 80): { q: Pt; half: number; out: Pt } | null {
    let best: { q: Pt; half: number; d: number } | null = null;
    const x0 = Math.floor((p[0] - within) / 48); const x1 = Math.floor((p[0] + within) / 48); const y0 = Math.floor((p[1] - within) / 48); const y1 = Math.floor((p[1] + within) / 48);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) for (const s of this.roadPts.get(`${i},${j}`) ?? []) { const d = dist(s.q, p); if (d < within && (best === null || d < best.d)) best = { q: s.q, half: s.half, d }; }
    return best === null ? null : { q: best.q, half: best.half, out: unit(best.q, p) };
  }

  /** The circles that stand for a piece when it is checked and recorded: one for a compact piece, one every 4 units along a linear one. */
  private circles(template: string, p: Pt, angle: number, scale: number): Circle[] {
    const foot = DECOR_FOOT[template] as readonly [number, number]; const len = DECOR_LEN[template];
    if (len === undefined) return [{ x: p[0], y: p[1], r: Math.max(foot[0], foot[1]) * 0.9 * scale }];
    const out: Circle[] = []; const ca = Math.cos(angle); const sa = Math.sin(angle);
    for (let t = -len / 2 + 2; t <= len / 2 - 1; t += 4) out.push({ x: p[0] + ca * t, y: p[1] + sa * t, r: foot[1] - 0.3 });
    return out;
  }
  /** Why a piece may not stand here, or null when it may. */
  private refusal(template: string, p: Pt, angle: number, scale: number, o: PlaceOpts = {}): string | null {
    const f0 = DECOR_FOOT[template]; if (f0 === undefined) throw new Error(`decor: unknown template ${template}`);
    const foot: readonly [number, number] = [f0[0] * scale, f0[1] * scale];
    if (p[0] < 12 || p[1] < 12 || p[0] > this.size - 12 || p[1] > this.size - 12) return 'edge';
    const rad = DECOR_LEN[template] === undefined ? hyp(foot[0], foot[1]) : foot[1] + 2; // a zone test is at the centre: a long piece counts by its width
    if (this.m.heightAt(p[0], p[1]) < this.o.minHeight) return 'wet';
    const cliff = isCliffRock(template);
    if (!cliff && this.m.slopeAt(p[0], p[1]) > (o.maxSlope ?? this.o.maxSlope ?? 1.9)) return 'steep';
    for (const z of this.zones) if (!(cliff && z.rocksOk) && !(o.ignore?.includes(z.tag) ?? false) && z.fn(p, rad)) return z.tag;
    const me = this.circles(template, p, angle, scale);
    for (const c of me) if (this.hits(this.obst, c) || this.hits(this.taken, c)) return 'overlap';
    const linear = DECOR_LEN[template] !== undefined;
    for (const b of this.boxes) {
      if (Math.abs(b.c[0] - p[0]) > b.r + rad + 2 || Math.abs(b.c[1] - p[1]) > b.r + rad + 2) continue;
      if (linear ? me.some((c) => distBox([c.x, c.y], b.c, b.a, b.foot) < c.r + 0.5) : distBox(p, b.c, b.a, b.foot) < rad * 0.8) return 'building';
    }
    if (this.roadGap(p, angle, foot) < 0.5) return 'road';
    return null;
  }
  private commit(template: string, p: Pt, angle: number, scale: number): void {
    const d: MapSrcDecorV0 = { uid: `c${String(++this.n).padStart(5, '0')}`, template, pos: p, angle: Math.round(angle * 1000) / 1000, scale };
    this.m.decor.push(d);
    for (const c of this.circles(template, p, angle, scale)) this.add(this.taken, c);
  }
  /** A deterministic scale for the next piece: the template's own size, varied by a tenth either way (a wall is never varied: pieces must meet). */
  private scaleFor(template: string, given: number | undefined): number {
    if (given !== undefined) return given;
    if (DECOR_LEN[template] !== undefined) return 1;
    const v = (Math.imul(this.n + 1, 2654435761) >>> 0) / 4294967296;
    return Math.round((DECOR_SCALE[template] ?? 1) * (0.9 + 0.2 * v) * 100) / 100;
  }
  /** One piece (rounded to a tenth). False, and nothing written, when it would stand on a road or bridge, in a zone, on wet or steep ground, in a building or on something already there. */
  place(template: string, p: Pt, angle: number, o: PlaceOpts = {}): boolean {
    const q = rp(p); const sc = this.scaleFor(template, o.scale);
    const why = this.refusal(template, q, angle, sc, o);
    if (why !== null) { this.why(`${template} ${why}`); return false; }
    this.commit(template, q, angle, sc);
    return true;
  }
  /** A piece and its 180-degree image (angle + PI): both or neither. */
  pair(template: string, p: Pt, angle: number, o: PlaceOpts = {}): boolean {
    const q = rp(p); const s = rp(this.m.sym(q)); const rad = hyp(...(DECOR_FOOT[template] as [number, number]));
    if (dist(q, s) < 2 * rad + 4) return false;
    const sc = this.scaleFor(template, o.scale);
    const why = this.refusal(template, q, angle, sc, o) ?? this.refusal(template, s, angle + Math.PI, sc, o);
    if (why !== null) { this.why(`${template} ${why}`); return false; }
    this.commit(template, q, angle, sc);
    this.commit(template, s, angle + Math.PI, sc);
    return true;
  }
  /** A piece and its images under the map's rotation: the three quarter turns by default (angle - k PI/2), the five sixth turns with `fold: 6` (angle - k PI/3). All or none. Needs `turn`. */
  quad(template: string, p: Pt, angle: number, o: PlaceOpts = {}): boolean {
    const turn = this.o.turn; if (turn === undefined) throw new Error('decor: quad needs the turn option');
    const fold = this.o.fold ?? 4; const step = (2 * Math.PI) / fold;
    const q = rp(p); const rad = hyp(...(DECOR_FOOT[template] as [number, number]));
    const imgs = Array.from({ length: fold }, (_, k) => (k === 0 ? q : rp(turn(q, k))));
    for (let k = 1; k < fold; k++) if (dist(q, imgs[k] as Pt) < 2 * rad + 4) return false;
    const sc = this.scaleFor(template, o.scale);
    for (let k = 0; k < fold; k++) { const why = this.refusal(template, imgs[k] as Pt, angle - k * step, sc, o); if (why !== null) { this.why(`${template} ${why}`); return false; } }
    for (let k = 0; k < fold; k++) this.commit(template, imgs[k] as Pt, angle - k * step, sc);
    return true;
  }
  /** Pairs of linear pieces end to end along a polyline (a shorter remainder at the end is dropped). `gapAt(s, p)` true leaves a gap (a path, a gate) at that distance along it. Returns the pieces placed. */
  line(template: string, pts: readonly Pt[], o: { gapAt?: (s: number, p: Pt) => boolean; lead?: number } = {}): number {
    const len = DECOR_LEN[template]; if (len === undefined) throw new Error(`decor: ${template} is not a linear piece`);
    const total = polyLength(pts); let n = 0;
    for (let s = o.lead ?? 0; s + len <= total + 0.5; s += len) {
      const a = alongPoly(pts, s); const b = alongPoly(pts, s + len); const c = lerpPt(a.p, b.p, 0.5);
      if (o.gapAt?.(s + len / 2, c)) continue;
      if (this.pair(template, c, Math.atan2(b.p[1] - a.p[1], b.p[0] - a.p[0]))) n += 2;
    }
    return n;
  }
}

// ───────────────────────────────────────────────────────────── objectives and garrisons (docs/plans/2050-objectives-build.md sections 3 and 4)
// The four neutral structures that infantry capture, and the civic props that become garrisonable variants. A hero script calls `placeObjectives` after its roads, docks, starts and lanes are
// on the map and BEFORE any prop or decor, so every footprint is registered first and the dressing keeps clear of it; it calls `garrisonCivic` after everything else, so the variant takes the
// prop's place without moving anything. Both work on the map's rotation group (`ObjectiveSymmetry`), so the two-player half turn and the four- and six-player quarter and sixth turns use them
// unchanged: a site is given once and placed at all of its images.

export { OBJECTIVE_RULES, OBJECTIVE_TEMPLATES };
/** The base pad of a hero map: the start's build-list radius (200, palette `starts`) plus the pad margin, at the 1.2.0+ start-area scale. The pocket rows of the core index use the same 390. */
export const HERO_PAD_RADIUS = (200 + PAD_MARGIN) * START_AREA_SCALE;
/** Room kept round a footprint for props and decor beyond `OBJECTIVE_RULES.radius`, so a tree never touches the base. */
const OBJECTIVE_YARD = 14;

/** The map's rotation group: `fold` images of a point (the point itself at k = 0, each next one turned a further 2 PI / fold clockwise). The half turn of a two-player map is `halfTurn(size)`. */
export interface ObjectiveSymmetry { fold: number; image: (p: Pt, k: number) => Pt }
export const halfTurn = (size: number): ObjectiveSymmetry => ({ fold: 2, image: (p, k) => (k % 2 === 0 ? p : [size - p[0], size - p[1]]) });

export interface ObjectiveField {
  sym: ObjectiveSymmetry;
  starts: readonly Pt[];
  /** Defaults to `HERO_PAD_RADIUS`. */
  padRadius?: number;
  /** The between-the-bases band as shares of the start ring (default `OBJECTIVE_RULES.band`, 0.35 to 0.60). A map whose middle is a lake sets a wider one and says so in its script. */
  band?: readonly [number, number];
  /** How far toward the playable edge a solar tower stands, as a share (default `OBJECTIVE_RULES.outskirts`, 0.75). A map whose walkable ground stops short of that says so in its script. */
  outskirts?: number;
}
export interface ObjectiveSite { role: ObjectiveRole; at: Pt; /** heading in radians (default 0); its images are turned with the group */ angle?: number }
export interface PlacedObjective { role: ObjectiveRole; pos: Pt; angle: number; uid: string }

const wetOrCliff = (m: HeroMap, p: Pt): boolean => {
  const cx = Math.floor(p[0] / CELL) + m.spec.border; const cy = Math.floor(p[1] / CELL) + m.spec.border;
  if (cx < 0 || cy < 0 || cx >= m.sx - 1 || cy >= m.sy - 1) return true;
  return m.block[cy * (m.sx - 1) + cx] === 1 || m.heightAt(p[0], p[1]) < m.spec.base - 2.4 || m.slopeAt(p[0], p[1]) > ROCK_SLOPE * 2;
};

/** Everything that is wrong with one structure at `pos` (empty: it stands). `placed` are the structures already standing; docks, roads, lanes and the ground are read from the map. */
export function objectiveProblems(m: HeroMap, field: ObjectiveField, placed: readonly { role: ObjectiveRole; pos: Pt }[], role: ObjectiveRole, pos: Pt, angle = 0): string[] {
  const out: string[] = [];
  const pad = field.padRadius ?? HERO_PAD_RADIUS;
  const R = OBJECTIVE_RULES; const r = clearRadius(role);
  const centre: Pt = [m.spec.size / 2, m.spec.size / 2];
  const ring = field.starts.reduce((s, p) => s + dist(p, centre), 0) / field.starts.length;
  if (pos[0] < 60 || pos[1] < 60 || pos[0] > m.spec.size - 60 || pos[1] > m.spec.size - 60) out.push('off the playable ground');
  // the ground under the footprint, and one cell beyond it (the path grid treats the cell beside a blocked one as blocked): the centre and eight points round the footprint
  const reach = r + CELL;
  // the war factory is a long box, not a disc: its corners, edge middles and a cell beyond them in the box's own axes (a disc over the long side would test ground the building never covers)
  const boxRound = (foot: readonly [number, number]): Pt[] => {
    const ca = Math.cos(angle); const sa = Math.sin(angle); const fa = foot[0] + CELL; const fc = foot[1] + CELL;
    return [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([u, v]): Pt => [pos[0] + (u as number) * fa * ca - (v as number) * fc * sa, pos[1] + (u as number) * fa * sa + (v as number) * fc * ca]);
  };
  const round: Pt[] = [pos, ...(role === 'factory' ? boxRound(OBJECTIVE_FOOT.factory) : Array.from({ length: 8 }, (_, i): Pt => [pos[0] + reach * Math.cos((i * Math.PI) / 4), pos[1] + reach * Math.sin((i * Math.PI) / 4)]))];
  const bad = round.filter((q) => wetOrCliff(m, q));
  if (bad.length > 0) out.push(`not clear ground at ${bad.map((q) => `(${q[0].toFixed(0)}, ${q[1].toFixed(0)})`).join(' ')}`);
  const nearestStart = Math.min(...field.starts.map((s) => dist(s, pos)));
  if (role === 'solar') {
    if (nearestStart < R.solarPads * pad) out.push(`solar ${nearestStart.toFixed(0)} from a start, needs ${R.solarPads * pad}`);
    const share = edgeShare(pos, m.spec.size, m.spec.size);
    const need = field.outskirts ?? R.outskirts;
    if (share < need) out.push(`solar only ${(share * 100).toFixed(0)}% of the way to the edge (needs ${need * 100}%)`);
  } else {
    if (nearestStart - pad < R.padMargin) out.push(`${(nearestStart - pad).toFixed(0)} outside a base pad, needs ${R.padMargin}`);
    if (role === 'cannon' && nearestStart - pad < R.cannonReach) out.push(`the cannon's reach (${R.cannonReach}) touches a base pad (${(nearestStart - pad).toFixed(0)} away)`);
    const dc = dist(pos, centre); const band = field.band ?? R.band;
    // the band holds for everything between the bases; the one cannon alone at the exact centre is the other case (a pair of cannons, when the centre cannot take one, is in the band)
    if (!(role === 'cannon' && dc < 1) && (dc < band[0] * ring - 1 || dc > band[1] * ring + 1)) out.push(`${dc.toFixed(0)} from the centre, the band is ${(band[0] * ring).toFixed(0)} to ${(band[1] * ring).toFixed(0)}`);
    for (const d of m.objects) if (d.template.endsWith('.SupplyDock') && dist(d.pos as Pt, pos) < R.supplyGap) out.push(`${dist(d.pos as Pt, pos).toFixed(0)} from the supply dock ${d.uid}, needs ${R.supplyGap}`);
  }
  for (const o of placed) if (dist(o.pos, pos) < R.apart) out.push(`${dist(o.pos, pos).toFixed(0)} from the ${o.role} at (${o.pos[0]}, ${o.pos[1]}), needs ${R.apart}`);
  // the road rule (solar.io, 2026-12-05): no blocking structure on a road or bridge
  const gap = boxRoadGap(pos, angle, OBJECTIVE_FOOT[role], roadLines(m.roads, m.bridges));
  if (gap.gap < 0.5) out.push(`on the road ${gap.id} (gap ${gap.gap.toFixed(1)})`);
  // the AI's lanes stay open: the footprint keeps its radius and a margin off every lane
  for (const l of m.lanes) if (distPoly(pos, l.points as Pt[]) < r + 20) { out.push(`on the ${l.role} lane`); break; }
  return out;
}

/**
 * Places each site at all of its images, owned by the neutral player, and registers every footprint (a `reserve` for the solid props and a `keepClear` zone for the blocking ones) so what is
 * laid afterwards keeps clear. Throws, naming every problem, when a structure breaks a rule of section 4: a hero map is authored, so a bad site fails the build and never ships quietly.
 */
export function placeObjectives(m: HeroMap, field: ObjectiveField, sites: readonly ObjectiveSite[]): PlacedObjective[] {
  const placed: PlacedObjective[] = [];
  const step = (2 * Math.PI) / field.sym.fold;
  for (const s of sites) {
    for (let k = 0; k < field.sym.fold; k++) {
      const pos = rp(field.sym.image(s.at, k)); const angle = Math.round(((s.angle ?? 0) - k * step) * 1000) / 1000;
      const bad = objectiveProblems(m, field, placed, s.role, pos, angle);
      if (bad.length > 0) throw new Error(`objective ${s.role} at (${pos[0]}, ${pos[1]}): ${bad.join('; ')}`);
      const uid = m.uid('x');
      m.objects.push({ uid, template: OBJECTIVE_TEMPLATES[s.role], pos, z: 0, angle, owner: 'neutral', name: null });
      if (s.role === 'factory') {
        // the war factory is a long box: five circles over it keep the solid props off the box without taking a disc round its corners
        const [fa, fc] = OBJECTIVE_FOOT.factory; const ca = Math.cos(angle); const sa = Math.sin(angle);
        for (const [u, v] of [[0, 0], [0.5, 0.4], [0.5, -0.4], [-0.5, 0.4], [-0.5, -0.4]] as const) m.reserve([pos[0] + u * fa * ca - v * fc * sa, pos[1] + u * fa * sa + v * fc * ca], Math.max(fa, fc) * 0.6 + OBJECTIVE_YARD);
      } else m.reserve(pos, clearRadius(s.role) + OBJECTIVE_YARD);
      placed.push({ role: s.role, pos, angle, uid });
    }
  }
  // how far a point is from a structure's footprint: a circle for the round ones, the box itself for the war factory
  const gapTo = (o: PlacedObjective, p: Pt): number => {
    if (o.role !== 'factory') return dist(p, o.pos) - clearRadius(o.role);
    const dx = p[0] - o.pos[0]; const dy = p[1] - o.pos[1]; const ca = Math.cos(o.angle); const sa = Math.sin(o.angle);
    return Math.hypot(Math.max(Math.abs(dx * ca + dy * sa) - OBJECTIVE_FOOT.factory[0], 0), Math.max(Math.abs(-dx * sa + dy * ca) - OBJECTIVE_FOOT.factory[1], 0));
  };
  m.keepClear('objective', (p, r) => placed.some((o) => gapTo(o, p) < OBJECTIVE_YARD + r));
  return placed;
}

/** Move armed structures after dressing so their former yards, props and garrison picks stay as authored. */
export function moveArmedObjectives(m: HeroMap, field: ObjectiveField, sites: readonly (ObjectiveSite & { role: 'cannon' | 'droneTower' })[]): void {
  const moves = new Map<MapSrcObjectV0, PlacedObjective>();
  for (const site of sites) {
    const objects = m.objects.filter((o) => o.template === OBJECTIVE_TEMPLATES[site.role]);
    if (objects.length !== field.sym.fold) throw new Error(`${site.role}: expected a single orbit to move`);
    objects.forEach((o, k) => moves.set(o, {
      uid: o.uid, role: site.role, pos: rp(field.sym.image(site.at, k)),
      angle: site.angle === undefined ? o.angle : Math.round((site.angle - k * 2 * Math.PI / field.sym.fold) * 1000) / 1000,
    }));
  }
  const placed = m.objects.flatMap((o) => {
    const move = moves.get(o);
    if (move !== undefined) return [move];
    const role = (Object.keys(OBJECTIVE_TEMPLATES) as ObjectiveRole[]).find((r) => OBJECTIVE_TEMPLATES[r] === o.template);
    return role === undefined ? [] : [{ uid: o.uid, role, pos: o.pos as Pt, angle: o.angle }];
  });
  const lines = roadLines(m.roads, m.bridges);
  const feet = new Map(sites.map(({ role }) => [role, rulesFoot(OBJECTIVE_TEMPLATES[role])]));
  for (const o of moves.values()) {
    const bad = objectiveProblems(m, field, placed.filter((p) => p.uid !== o.uid), o.role, o.pos, o.angle);
    const road = boxRoadGap(o.pos, o.angle, feet.get(o.role as 'cannon' | 'droneTower')!, lines);
    if (road.gap < 0.5) bad.push(`built footprint on the road ${road.id} (gap ${road.gap.toFixed(1)})`);
    if (bad.length > 0) throw new Error(`objective ${o.role} at (${o.pos.join(', ')}): ${bad.join('; ')}`);
  }
  for (const [o, move] of moves) { o.pos = move.pos; o.angle = move.angle; }
}

// ── garrisons
/** The civic props that have a garrison variant (tools/content/garrisons.json), in the order the picker prefers them: the big public buildings first, the houses last. */
export const GARRISON_PROPS: readonly string[] = (() => {
  const file = fileURLToPath(new URL('../../content/garrisons.json', import.meta.url));
  const listed = (JSON.parse(readFileSync(file, 'utf8')) as { props: string[] }).props;
  const first = ['PoliceStation', 'FireStation', 'Hospital', 'Church', 'Supermarket', 'CivBlock', 'CivWarehouse', 'RowShop', 'CivShop', 'Motel', 'SkiLodge', 'TownHouse', 'CivHouse', 'Farmhouse', 'Barn', 'CivCottage'];
  return [...first.filter((p) => listed.includes(p)), ...listed.filter((p) => !first.includes(p))];
})();
export const garrisonTemplate = (prop: string): string => `u2050.garrison.${prop}`;

export interface GarrisonField extends ObjectiveField {
  /** Garrison buildings per start (solar.io: 2); a map with too few fair candidates places fewer. */
  perStart: number;
  /** A garrison building stands at least this share of the start ring from every start (outside the pockets); default 0.5. */
  home?: number;
  /** And no farther than this share of the ring from the nearest start; default 1.1. */
  reach?: number;
  /** Chosen buildings, and their images, keep this far from each other; default 200. */
  apart?: number;
}
export interface GarrisonPick { uid: string; prop: string; pos: Pt; images: string[] }

/**
 * Chooses the civic props that become garrison buildings: whole symmetry orbits of one template (a prop and every image of it), outside the base pads, between `home` and `reach` of the
 * start ring so they sit in the contested ground (never a rescaled one: the map source takes a `scale` on a `.prop.` template only), preferring one of each template in `GARRISON_PROPS` order and the most evenly contested spot of a template. Deterministic. Returns the
 * picks; `swapGarrisons` applies them.
 */
export function chooseGarrisons(m: HeroMap, field: GarrisonField): GarrisonPick[] {
  const pad = field.padRadius ?? HERO_PAD_RADIUS;
  const centre: Pt = [m.spec.size / 2, m.spec.size / 2];
  const ring = field.starts.reduce((s, p) => s + dist(p, centre), 0) / field.starts.length;
  const home = (field.home ?? 0.5) * ring; const far = (field.reach ?? 1.1) * ring; const apart = field.apart ?? 200;
  const want = field.perStart * field.starts.length;
  const byTemplate = new Map<string, MapSrcObjectV0[]>();
  for (const o of m.objects) { const prop = o.template.startsWith('u2050.prop.') ? o.template.slice('u2050.prop.'.length) : ''; if (GARRISON_PROPS.includes(prop) && o.scale === undefined) (byTemplate.get(prop) ?? byTemplate.set(prop, []).get(prop) as MapSrcObjectV0[]).push(o); }
  interface Orbit { prop: string; first: MapSrcObjectV0; members: MapSrcObjectV0[]; score: number }
  const orbits: Orbit[] = [];
  for (const [prop, list] of byTemplate) {
    const seen = new Set<string>();
    for (const o of [...list].sort((a, b) => (a.uid < b.uid ? -1 : 1))) {
      if (seen.has(o.uid)) continue;
      const members: MapSrcObjectV0[] = [];
      for (let k = 0; k < field.sym.fold; k++) {
        const q = field.sym.image(o.pos as Pt, k);
        const hit = list.find((c) => !members.includes(c) && dist(c.pos as Pt, q) < 1.5);
        if (hit !== undefined) members.push(hit);
      }
      for (const c of members) seen.add(c.uid);
      if (members.length !== field.sym.fold) continue;
      const ds = members.map((c) => field.starts.map((s) => dist(s, c.pos as Pt)).sort((a, b) => a - b));
      if (ds.some((d) => (d[0] as number) < pad + 60 || (d[0] as number) < home || (d[0] as number) > far)) continue;
      // how evenly the ground is held: the nearest start against the next one (1 is dead centre between two bases)
      const ratio = Math.max(...ds.map((d) => (d.length > 1 ? (d[1] as number) / (d[0] as number) : 1)));
      orbits.push({ prop, first: o, members, score: ratio });
    }
  }
  const picks: Orbit[] = [];
  const spare = (c: Orbit): boolean => picks.every((p) => p.members.every((a) => c.members.every((b) => dist(a.pos as Pt, b.pos as Pt) >= apart)));
  const rounds = Math.ceil(want / field.sym.fold);
  // one orbit per template first (the most contested spot of it), then a second pass for what is left
  for (const pass of [0, 1]) {
    for (const prop of GARRISON_PROPS) {
      if (picks.length >= rounds) break;
      if (pass === 0 && picks.some((p) => p.prop === prop)) continue;
      const best = orbits.filter((c) => c.prop === prop && !picks.includes(c) && spare(c)).sort((a, b) => a.score - b.score || (a.first.uid < b.first.uid ? -1 : 1))[0];
      if (best !== undefined) picks.push(best);
    }
  }
  return picks.flatMap((p) => p.members.map((c) => ({ uid: c.uid, prop: p.prop, pos: c.pos as Pt, images: p.members.map((x) => x.uid) })));
}

/** Swaps each picked prop for its garrison variant (the same place, heading and scale). Returns how many were swapped. */
export function swapGarrisons(m: HeroMap, picks: readonly GarrisonPick[]): number {
  let n = 0;
  for (const p of picks) { const o = m.objects.find((x) => x.uid === p.uid); if (o === undefined) throw new Error(`garrison pick ${p.uid} is not on the map`); o.template = garrisonTemplate(p.prop); n++; }
  return n;
}
/** `chooseGarrisons` then `swapGarrisons`: call it after the map is finished. */
export function garrisonCivic(m: HeroMap, field: GarrisonField): GarrisonPick[] { const picks = chooseGarrisons(m, field); swapGarrisons(m, picks); return picks; }
