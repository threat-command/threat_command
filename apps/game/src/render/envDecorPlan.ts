// The ground decor of the 2050 environment look proof (docs/plans/environment-look.md E4, slice 5): grass tufts and small stones, scattered over the ground from what the map already holds
// (its paint, roads, water, props and start positions) and seeded from the map's id, so the same map always gets the same decor. Pure: the plan is a list of placements; the layer that draws
// them is envDecor.ts. Decor is never in the sim, never pickable, and never taller than a third of an infantryman (about 4 units).

export type DecorKind = 'tuft' | 'stone';

export interface DecorPlacement {
  kind: DecorKind;
  x: number;
  y: number;
  /** Radians about the vertical. */
  angle: number;
  /** 0.7 to 1.3 around the kind's nominal size. */
  scale: number;
  /** A tint multiplier in 0..1 per channel. */
  tint: readonly [number, number, number];
}

/** How likely a clump of each kind starts on each terrain type of the world pack (0 to 1). A type that is not listed gets none. */
export const DECOR_WEIGHTS: Readonly<Record<DecorKind, Readonly<Record<string, number>>>> = {
  tuft: {
    'u2050.terrain.Grass': 1, 'u2050.terrain.Meadow': 1, 'u2050.terrain.MossyGrass': 1, 'u2050.terrain.Loam': 0.45, 'u2050.terrain.Dirt': 0.12,
    'u2050.terrain.Clay': 0.08, 'u2050.terrain.Sand': 0.14, 'u2050.terrain.Gravel': 0.05,
  },
  stone: {
    'u2050.terrain.Rock': 1, 'u2050.terrain.Gravel': 0.9, 'u2050.terrain.Cliff': 0.3, 'u2050.terrain.Dirt': 0.5, 'u2050.terrain.Clay': 0.4,
    'u2050.terrain.Sand': 0.35, 'u2050.terrain.Loam': 0.3, 'u2050.terrain.Grass': 0.3, 'u2050.terrain.Meadow': 0.3, 'u2050.terrain.MossyGrass': 0.25,
  },
};

/** Nothing grows or lies within this of a start position (a base pad), of a road's middle line, or of a prop. */
export const CLEAR_START = 48;
export const CLEAR_ROAD = 22;
export const CLEAR_PROP = 5;
/** The steepest ground decor stands on, rise over run. */
export const MAX_SLOPE = 0.55;

export interface DecorWorld {
  width: number;
  height: number;
  /** The terrain type id under a point, or null off the map. */
  typeAt(x: number, y: number): string | null;
  heightAt(x: number, y: number): number;
  /** Whether a point is inside a water area. */
  inWater(x: number, y: number): boolean;
  roads: readonly { from: readonly [number, number]; to: readonly [number, number] }[];
  starts: readonly (readonly [number, number])[];
  props: readonly (readonly [number, number])[];
}

/** mulberry32 */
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

/** A 32-bit hash of a string (FNV-1a), for the seed of a map id. */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

function distToSegment(px: number, py: number, a: readonly [number, number], b: readonly [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

const TUFT_TINTS: readonly (readonly [number, number, number])[] = [[0.9, 1, 0.78], [1, 1, 0.85], [0.78, 0.92, 0.7], [1, 0.95, 0.72], [0.85, 0.95, 0.8]];
const STONE_TINTS: readonly (readonly [number, number, number])[] = [[0.62, 0.6, 0.56], [0.74, 0.7, 0.62], [0.5, 0.5, 0.5], [0.68, 0.64, 0.6]];

/**
 * The plan: up to `count` placements (72 percent tufts, in clumps of 3 to 8; the rest stones, in groups of 1 to 3), drawn from a seeded stream so a map always gets the same ones. A candidate is
 * refused on water, near a road, a start or a prop, on a steep slope, and by the terrain type's weight. Returns fewer than `count` only when the map has too little ground that allows decor.
 */
export function planDecor(world: DecorWorld, count: number, seed: number): DecorPlacement[] {
  const out: DecorPlacement[] = [];
  if (count <= 0) return out;
  const rng = rngOf(seed);
  // props in a coarse grid so a candidate checks a handful, not all of them
  const cell = 32;
  const gw = Math.ceil(world.width / cell) + 1;
  const grid = new Map<number, (readonly [number, number])[]>();
  for (const p of world.props) {
    const k = Math.floor(p[1] / cell) * gw + Math.floor(p[0] / cell);
    const list = grid.get(k);
    if (list === undefined) grid.set(k, [p]); else list.push(p);
  }
  const nearProp = (x: number, y: number): boolean => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
      const list = grid.get(j * gw + i);
      if (list !== undefined) for (const p of list) if (Math.hypot(p[0] - x, p[1] - y) < CLEAR_PROP) return true;
    }
    return false;
  };
  const allowed = (kind: DecorKind, x: number, y: number): boolean => {
    if (x < 4 || y < 4 || x > world.width - 4 || y > world.height - 4) return false;
    const type = world.typeAt(x, y);
    if (type === null) return false;
    const w = DECOR_WEIGHTS[kind][type] ?? 0;
    if (w <= 0 || rng() > w) return false;
    if (world.inWater(x, y)) return false;
    for (const s of world.starts) if (Math.hypot(s[0] - x, s[1] - y) < CLEAR_START) return false;
    for (const r of world.roads) if (distToSegment(x, y, r.from, r.to) < CLEAR_ROAD) return false;
    if (nearProp(x, y)) return false;
    const h = world.heightAt(x, y);
    const slope = Math.max(Math.abs(world.heightAt(x + 4, y) - h), Math.abs(world.heightAt(x, y + 4) - h)) / 4;
    return slope <= MAX_SLOPE;
  };
  let attempts = 0;
  const maxAttempts = count * 80 + 2000;
  while (out.length < count && attempts < maxAttempts) {
    attempts++;
    const kind: DecorKind = rng() < 0.72 ? 'tuft' : 'stone';
    const cx = rng() * world.width;
    const cy = rng() * world.height;
    if (!allowed(kind, cx, cy)) continue;
    const members = kind === 'tuft' ? 3 + Math.floor(rng() * 6) : 1 + Math.floor(rng() * 3);
    const spread = kind === 'tuft' ? 9 : 6;
    for (let m = 0; m < members && out.length < count; m++) {
      // a clump: the first at the centre, the rest a roughly gaussian distance away
      const r = m === 0 ? 0 : spread * Math.sqrt(-2 * Math.log(Math.max(1e-6, rng()))) * 0.5;
      const a = rng() * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (m > 0 && !allowed(kind, x, y)) continue;
      const tints = kind === 'tuft' ? TUFT_TINTS : STONE_TINTS;
      out.push({ kind, x, y, angle: rng() * Math.PI * 2, scale: 0.7 + 0.6 * rng(), tint: tints[Math.floor(rng() * tints.length) % tints.length] as readonly [number, number, number] });
    }
  }
  return out;
}

/** The point-in-polygon test of a water area (ray casting), `margin` units wider by testing the polygon's edge distance too. */
export function insidePolygon(points: readonly (readonly number[])[], x: number, y: number, margin = 0): boolean {
  let inside = false;
  const n = points.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = points[i]![0] as number, yi = points[i]![1] as number, xj = points[j]![0] as number, yj = points[j]![1] as number;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    if (margin > 0 && distToSegment(x, y, [xi, yi], [xj, yj]) < margin) return true;
  }
  return inside;
}
