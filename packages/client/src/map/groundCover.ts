// Owner: render. The ground-cover rules (solar.io 2026-12-05, "no ground reads bare"): which small things grow or lie on which painted ground, and where each one of a map goes. Pure and
// deterministic from position: the map is cut into chunks of `CHUNK` units and a chunk's cover is a function of the chunk's coordinates and the map's seed alone, so the same map draws the
// same cover whatever the camera did before (the layer that draws it is apps/game/src/render/groundCoverLayer.ts). Client only: nothing here enters the sim or a hash.
//
// The paint decides: grass types get tufts and wildflowers, loam and worn ground get sparse weeds, pebbles and twigs, gravel and sand get pebbles and a few weeds, a harvested field gets
// stubble, and cobble, paving, roads, water, cliffs, bare rock, crop rows and steep slopes get nothing.

import type { SeasonId } from '../look/season';

export type CoverKind = 'tuft' | 'dry' | 'flowerW' | 'flowerY' | 'flowerV' | 'weed' | 'stubble' | 'pebble' | 'twig';
export const COVER_KINDS: readonly CoverKind[] = ['tuft', 'dry', 'flowerW', 'flowerY', 'flowerV', 'weed', 'stubble', 'pebble', 'twig'];

/** Side of a chunk, sim units. */
export const CHUNK = 32;
/** The steepest ground cover grows on (rise over run); it thins out from `SLOPE_THIN` to this. */
export const MAX_SLOPE = 0.5;
export const SLOPE_THIN = 0.3;

const T = 'u2050.terrain.';
/**
 * Candidates per square unit of each kind on each painted type (before the patch modulation of `patchOf`). A type that is not listed, or a kind a type does not list, gets none: Road,
 * Water, Cliff, Rock, Paving, Cobble, CobbleOld, Path-free town ground and CropRows are deliberately absent.
 */
export const COVER_RULES: Readonly<Record<string, Readonly<Partial<Record<CoverKind, number>>>>> = {
  [`${T}Grass`]: { tuft: 0.07, flowerW: 0.0045, flowerY: 0.0035, flowerV: 0.0025, weed: 0.004, pebble: 0.0012 },
  [`${T}Meadow`]: { tuft: 0.075, flowerW: 0.008, flowerY: 0.006, flowerV: 0.005, weed: 0.005, pebble: 0.001 },
  [`${T}MossyGrass`]: { tuft: 0.065, flowerW: 0.002, flowerV: 0.003, weed: 0.009, pebble: 0.002, twig: 0.002 },
  [`${T}Loam`]: { tuft: 0.025, dry: 0.01, weed: 0.012, pebble: 0.004, twig: 0.004 },
  [`${T}Dirt`]: { dry: 0.004, weed: 0.005, pebble: 0.008, twig: 0.002 },
  [`${T}Clay`]: { dry: 0.004, weed: 0.005, pebble: 0.008, twig: 0.002 },
  [`${T}Path`]: { dry: 0.002, weed: 0.002, pebble: 0.006 },
  [`${T}Sand`]: { dry: 0.006, weed: 0.002, pebble: 0.006 },
  [`${T}Gravel`]: { dry: 0.003, weed: 0.004, pebble: 0.022 },
  [`${T}Stubble`]: { stubble: 0.075, weed: 0.002, pebble: 0.001 },
};

/**
 * What a season leaves of each kind (a share of what the paint gives it in summer): in winter the grass is under the snow and only a rare frosted straw stands out of it (specks on white
 * read as infantry from the top of the zoom range); in autumn the flowers are over. The colours turn in the layer that draws them. Summer is not in the table: every kind as the
 * paint gives it.
 */
export const SEASON_COVER: Readonly<Record<Exclude<SeasonId, 'summer'>, Readonly<Record<CoverKind, number>>>> = {
  autumn: { tuft: 0.9, dry: 1, flowerW: 0, flowerY: 0, flowerV: 0, weed: 1, stubble: 1, pebble: 1, twig: 1 },
  winter: { tuft: 0, dry: 0.25, flowerW: 0, flowerY: 0, flowerV: 0, weed: 0, stubble: 0.4, pebble: 0.12, twig: 0.25 },
};

/** The most any type asks of a kind: the candidate count of a chunk is this times its area, each candidate then accepted by its own type's share. */
const MAX_DENSITY: Readonly<Record<CoverKind, number>> = (() => {
  const m: Record<string, number> = {};
  for (const k of COVER_KINDS) m[k] = 0;
  for (const rule of Object.values(COVER_RULES)) for (const [k, d] of Object.entries(rule)) m[k] = Math.max(m[k] as number, d as number);
  return m as Record<CoverKind, number>;
})();

/** What the paint lets a kind do: its density per square unit on a type (0 when the type grows none of it). */
export function coverDensity(type: string | null, kind: CoverKind): number {
  return type === null ? 0 : COVER_RULES[type]?.[kind] ?? 0;
}

/** True where the paint gives any cover at all. */
export function hasCover(type: string | null): boolean {
  return type !== null && COVER_RULES[type] !== undefined;
}

// ---- deterministic hashing ----

/** A 32-bit integer hash of up to four integers, as a number in [0, 1). */
export function hash01(a: number, b: number, c: number, d = 0): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b) ^ Math.imul(c | 0, 0xc2b2ae35) ^ Math.imul(d | 0, 0x27d4eb2f);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1) at a point, one lattice cell per `scale` units. */
export function valueNoise(x: number, y: number, scale: number, seed: number): number {
  const gx = x / scale, gy = y / scale;
  const ix = Math.floor(gx), iy = Math.floor(gy);
  const fx = gx - ix, fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash01(ix, iy, seed), b = hash01(ix + 1, iy, seed), c = hash01(ix, iy + 1, seed), d = hash01(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** The patchiness of a kind at a point (0 to 1.4): tufts thicken and thin over tens of units, flowers sit in drifts, weeds in rough patches. */
export function patchOf(kind: CoverKind, x: number, y: number, seed: number): number {
  switch (kind) {
    case 'tuft': case 'dry': case 'stubble': return 0.35 + 1.05 * valueNoise(x, y, 46, seed + 1);
    case 'flowerW': case 'flowerY': case 'flowerV': {
      // a drift is a place where this colour's noise is high: the cube keeps the rest of the meadow almost bare of it
      const n = valueNoise(x, y, 38, seed + 11 + COVER_KINDS.indexOf(kind) * 7);
      return n * n * n * 3.2;
    }
    case 'weed': return 0.2 + 1.5 * valueNoise(x, y, 30, seed + 3) ** 2;
    default: return 0.4 + 1.0 * valueNoise(x, y, 24, seed + 5);
  }
}

// ---- what blocks cover ----

/** A road's middle line and how far from it cover keeps clear (half the road's width and a margin). */
export interface CoverRoad { from: readonly [number, number]; to: readonly [number, number]; clear: number }
/** A round keep-clear spot: a building or other prop. */
export interface CoverDisc { x: number; y: number; r: number }

const BIN = 64;

function segDist(px: number, py: number, a: readonly [number, number], b: readonly [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

/** The roads and discs of a map in a coarse grid, so a point asks a handful, not all of them. */
export class CoverBlockers {
  private readonly roadBins = new Map<number, CoverRoad[]>();
  private readonly discBins = new Map<number, CoverDisc[]>();
  private readonly stride: number;

  constructor(width: number, roads: readonly CoverRoad[], discs: readonly CoverDisc[]) {
    this.stride = Math.ceil(width / BIN) + 4;
    for (const r of roads) {
      const x0 = Math.min(r.from[0], r.to[0]) - r.clear, x1 = Math.max(r.from[0], r.to[0]) + r.clear;
      const y0 = Math.min(r.from[1], r.to[1]) - r.clear, y1 = Math.max(r.from[1], r.to[1]) + r.clear;
      for (let by = Math.floor(y0 / BIN); by <= Math.floor(y1 / BIN); by++) for (let bx = Math.floor(x0 / BIN); bx <= Math.floor(x1 / BIN); bx++) {
        // a long diagonal road would fill its whole box: keep only the bins its line really comes within `clear` of
        if (segDist((bx + 0.5) * BIN, (by + 0.5) * BIN, r.from, r.to) > r.clear + BIN * 0.71) continue;
        this.push(this.roadBins, bx, by, r);
      }
    }
    for (const d of discs) {
      for (let by = Math.floor((d.y - d.r) / BIN); by <= Math.floor((d.y + d.r) / BIN); by++) for (let bx = Math.floor((d.x - d.r) / BIN); bx <= Math.floor((d.x + d.r) / BIN); bx++) this.push(this.discBins, bx, by, d);
    }
  }

  private push<V>(m: Map<number, V[]>, bx: number, by: number, v: V): void {
    const k = (by + 2) * this.stride + (bx + 2);
    const l = m.get(k);
    if (l === undefined) m.set(k, [v]); else l.push(v);
  }

  /** Whether a road or a disc keeps the point clear. */
  blocked(x: number, y: number): boolean {
    const k = (Math.floor(y / BIN) + 2) * this.stride + (Math.floor(x / BIN) + 2);
    const roads = this.roadBins.get(k);
    if (roads !== undefined) for (const r of roads) if (segDist(x, y, r.from, r.to) < r.clear) return true;
    const discs = this.discBins.get(k);
    if (discs !== undefined) for (const d of discs) if (Math.hypot(x - d.x, y - d.y) < d.r) return true;
    return false;
  }
}

// ---- the plan of a chunk ----

export interface CoverWorld {
  width: number;
  height: number;
  /** The painted terrain type id under a point, or null off the map. */
  typeAt(x: number, y: number): string | null;
  heightAt(x: number, y: number): number;
  /** Roads, buildings, props, water, bridges: anything that keeps cover off the point. */
  blocked(x: number, y: number): boolean;
  /** The start positions (a base pad): cover thins there so the build area stays readable. */
  starts: readonly (readonly [number, number])[];
  /** The map's seed (from its id). */
  seed: number;
  /** The season the map is drawn in; absent: summer. */
  season?: SeasonId;
}

/** Floats per instance in a chunk's list. */
export const STRIDE = 10;
/** Where each field of an instance is: position (x, y, z), the rotation (cos, sin of the turn about the vertical), the scale, the fade rank in [0, 1), and the tint (r, g, b). */
export const F = { x: 0, y: 1, z: 2, c: 3, s: 4, scale: 5, u: 6, r: 7, g: 8, b: 9 } as const;

/** How the cover of a base pad is thinned, and how far from the start the thinning reaches. */
export const PAD_RADIUS = 70;
export const PAD_KEEP = 0.3;

const TINTS: Readonly<Record<CoverKind, readonly (readonly [number, number, number])[]>> = {
  tuft: [[0.92, 1, 0.8], [1, 1, 0.86], [0.8, 0.94, 0.72], [0.96, 0.92, 0.7], [0.74, 0.88, 0.66]],
  dry: [[1, 0.95, 0.8], [0.9, 0.85, 0.7], [0.82, 0.78, 0.66]],
  flowerW: [[1, 1, 1], [0.95, 0.97, 0.92]],
  flowerY: [[1, 1, 1], [0.94, 0.94, 0.9]],
  flowerV: [[1, 1, 1], [0.92, 0.9, 0.96]],
  weed: [[0.85, 0.95, 0.7], [0.75, 0.88, 0.62], [1, 0.95, 0.74], [0.68, 0.78, 0.56]],
  stubble: [[1, 0.96, 0.82], [0.9, 0.86, 0.72], [0.82, 0.8, 0.68]],
  pebble: [[0.66, 0.63, 0.58], [0.78, 0.74, 0.66], [0.55, 0.54, 0.52], [0.72, 0.66, 0.58]],
  twig: [[0.42, 0.33, 0.24], [0.36, 0.3, 0.24], [0.5, 0.4, 0.3]],
};
/** Size range of each kind (the multiplier on the mesh's own size). */
const SCALE: Readonly<Record<CoverKind, readonly [number, number]>> = {
  tuft: [0.7, 1.35], dry: [0.7, 1.2], flowerW: [0.8, 1.2], flowerY: [0.8, 1.2], flowerV: [0.8, 1.2], weed: [0.7, 1.3], stubble: [0.7, 1.15], pebble: [0.5, 1.5], twig: [0.7, 1.4],
};

export interface CoverChunk {
  /** The instance lists, one Float32Array of `STRIDE` floats per instance for each kind that has any. */
  kinds: Partial<Record<CoverKind, Float32Array>>;
  count: number;
}

/**
 * The cover of the chunk (cx, cy): for every kind, `MAX_DENSITY * area` candidates at hashed positions, each kept by the density its painted type gives the kind (against the kind's most
 * demanding type), the patch noise, the slope, a base pad's thinning and the blockers. Deterministic: the same (world, cx, cy) always gives the same bytes.
 */
export function planChunk(world: CoverWorld, cx: number, cy: number): CoverChunk {
  const out: CoverChunk = { kinds: {}, count: 0 };
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  if (x0 + CHUNK < 0 || y0 + CHUNK < 0 || x0 > world.width || y0 > world.height) return out;
  const area = CHUNK * CHUNK;
  COVER_KINDS.forEach((kind, ki) => {
    const max = MAX_DENSITY[kind];
    const left = world.season === undefined || world.season === 'summer' ? 1 : SEASON_COVER[world.season][kind];
    if (max <= 0 || left <= 0) return;
    const n = Math.ceil(max * area);
    const list: number[] = [];
    for (let i = 0; i < n; i++) {
      const salt = world.seed ^ (ki * 0x1f3d5b79);
      const x = x0 + hash01(cx, cy, i * 4, salt) * CHUNK;
      const y = y0 + hash01(cx, cy, i * 4 + 1, salt) * CHUNK;
      if (x < 4 || y < 4 || x > world.width - 4 || y > world.height - 4) continue;
      const type = world.typeAt(x, y);
      const d = coverDensity(type, kind);
      if (d <= 0) continue;
      let keep = (d / max) * patchOf(kind, x, y, world.seed) * left;
      for (const s of world.starts) if (Math.hypot(s[0] - x, s[1] - y) < PAD_RADIUS) { keep *= PAD_KEEP; break; }
      if (hash01(cx, cy, i * 4 + 2, salt) >= keep) continue;
      if (world.blocked(x, y)) continue;
      const z = world.heightAt(x, y);
      const slope = Math.max(Math.abs(world.heightAt(x + 4, y) - z), Math.abs(world.heightAt(x, y + 4) - z)) / 4;
      if (slope > MAX_SLOPE) continue;
      if (slope > SLOPE_THIN && hash01(cx, cy, i * 4 + 2, salt + 1) < (slope - SLOPE_THIN) / (MAX_SLOPE - SLOPE_THIN)) continue;
      const h = hash01(cx, cy, i * 4 + 3, salt);
      const angle = h * Math.PI * 2;
      const sr = SCALE[kind];
      const tints = TINTS[kind];
      const tint = tints[Math.floor(hash01(cx, cy, i * 4 + 3, salt + 2) * tints.length) % tints.length] as readonly [number, number, number];
      const shade = 0.88 + 0.24 * hash01(cx, cy, i * 4 + 3, salt + 3);
      list.push(x, y, z, Math.cos(angle), Math.sin(angle), sr[0] + (sr[1] - sr[0]) * hash01(cx, cy, i * 4 + 3, salt + 4), hash01(cx, cy, i * 4 + 3, salt + 5), Math.min(1, tint[0] * shade), Math.min(1, tint[1] * shade), Math.min(1, tint[2] * shade));
    }
    if (list.length > 0) { out.kinds[kind] = Float32Array.from(list); out.count += list.length / STRIDE; }
  });
  return out;
}

// ---- distance fade ----

/** How far from the camera each kind is drawn (units). A tuft is a couple of pixels at 400; a pebble is gone sooner. */
export const DRAW_DISTANCE: Readonly<Record<CoverKind, number>> = {
  tuft: 400, dry: 320, flowerW: 300, flowerY: 300, flowerV: 300, weed: 300, stubble: 360, pebble: 190, twig: 170,
};
/** The share of the draw distance within which every instance is drawn; past it the share kept falls to zero at the draw distance, and the survivors shrink. */
export const FULL_SHARE = 0.45;

/** Whether an instance with fade rank `u` at distance `d` is drawn, and at what size multiplier (0 when not). */
export function fadeAt(kind: CoverKind, d: number, u: number): number {
  const D = DRAW_DISTANCE[kind];
  if (d >= D) return 0;
  const near = D * FULL_SHARE;
  if (d <= near) return 1;
  const t = (d - near) / (D - near);
  if (u >= 1 - t) return 0;
  return 1 - 0.5 * t;
}
