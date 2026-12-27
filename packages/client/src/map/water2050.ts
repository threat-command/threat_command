// The 2050 water look, pure parts (docs/client/water-2050.md). The Zero Hour game keeps EA's WaterView look (water.ts); the 2050 game draws its lakes and rivers with:
//
//   * a surface mesh of whole terrain cells: every cell inside (or within two cells of) a map water polygon that has ground below the water, so the water reaches the real shoreline and
//     never ends in a polygon's straight edge; one vertex per cell corner, shared, no overlapping triangles (EA's fan over a concave polygon draws some places twice);
//   * a flow vector per vertex (world units a second): along a river's centre line in the direction of flow (`maps/<slug>/rivers.json`, `gen.map-rivers/0`), fastest mid-stream and
//     faster in a narrow river; a slow wind drift on lakes and away from any river;
//   * one small tileable surface texture made here (ours, no outside source): ripple slopes in R and G, a foam pattern in B, the ripple height in A.
// Babylon side: water2050Material.ts (the shader) and WaterView (water.ts).
import { HEIGHT_STEP } from './lighting';
import { WATER_CELL } from './waterGeometry';
import type { SeasonId } from '../look/season';

/** A river's course as the map compiler writes it: the centre line in the direction of flow, the nominal wet width, and whether it closes on itself (the ring river). */
export interface RiverCourse {
  /** The source water body's uid (`waterAreas[].name`). */
  water: string;
  centerline: [number, number][];
  width: number;
  closed: boolean;
}

/** `gen.map-rivers/0` as read from a map pack; anything else (or a malformed file) gives no courses. */
export function parseRivers(doc: unknown): RiverCourse[] {
  if (doc === null || typeof doc !== 'object' || (doc as { schema?: unknown }).schema !== 'gen.map-rivers/0') return [];
  const rivers = (doc as { rivers?: unknown }).rivers;
  if (!Array.isArray(rivers)) return [];
  const out: RiverCourse[] = [];
  for (const r of rivers as unknown[]) {
    if (r === null || typeof r !== 'object') continue;
    const { water, centerline, width, closed } = r as Record<string, unknown>;
    if (typeof water !== 'string' || typeof width !== 'number' || !(width > 0) || !Array.isArray(centerline)) continue;
    const pts = (centerline as unknown[]).filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number').map((p) => [p[0], p[1]] as [number, number]);
    if (pts.length < 2) continue;
    out.push({ water, centerline: pts, width, closed: closed === true });
  }
  return out;
}

/** The look's numbers (temperate biome, the 2050 sun of light2050.ts). Colours are sRGB 0..1, written straight to the frame like the terrain's. */
export const WATER_2050 = {
  /** Cells around a map water polygon that are still drawn when their ground is below the water (the polygon is the shoreline simplified by up to 5 units). */
  maskGrowCells: 2,
  /** Lake and open-water drift: the direction the ripples travel (unit vector, world x east, y north) and its speed, world units a second. */
  wind: [0.8, 0.6] as const,
  windSpeed: 1.1,
  /** Mid-stream speed of a river `width` wide is `riverDischarge / width`, clamped: a narrow river runs faster. */
  riverDischarge: 900,
  riverSpeedMin: 4,
  riverSpeedMax: 12,
  /** Speed at the river's nominal bank, as a share of mid-stream; and how far past the bank the flow fades into the wind drift. */
  bankShare: 0.35,
  bankFade: 40,
  /** The surface texture: texels a side and the seed of its random spectrum. */
  textureSize: 512,
  textureSeed: 2050,
  /** Ripple layers: tile size in world units and slope strength. */
  waveTile: [96, 31] as const,
  waveStrength: [0.28, 0.14] as const,
  /** Body colour: shallow green-brown over the bank to deep blue-green (reached at `deepDepth`); the bed is seen through `clearDepth` units of water (transmittance exp(-d / clearDepth)). */
  shallow: [0.25, 0.29, 0.15] as const,
  deep: [0.06, 0.18, 0.17] as const,
  clearDepth: 2.6,
  deepDepth: 7,
  /** Running water carries silt: where the flow reaches `riverMurkSpeed` the deep colour is `riverDeep` (olive teal) and the bed shows through only `riverClearDepth`. */
  riverDeep: [0.1, 0.18, 0.13] as const,
  riverClearDepth: 1.8,
  riverMurkSpeed: 6,
  /** Brightness of the lit water body; and how much darker the wet bed under the first few tenths of water is than the dry bank (the wet line). */
  bodyLight: 1,
  wetBed: 0.22,
  /** Sky the water reflects: the engine-generic sky box gradient (tools/world/make-generic-look.ts skyGlb), zenith, 30 percent down, horizon haze. */
  skyZenith: [58 / 255, 108 / 255, 188 / 255] as const,
  skyMid: [112 / 255, 160 / 255, 214 / 255] as const,
  skyHorizon: [196 / 255, 216 / 255, 232 / 255] as const,
  /** The real sky is brighter than its picture on the box: the reflection is lifted by this, so ripples read in the shade too. */
  skyGain: 1.35,
  /** Reflectance straight down (Schlick F0 of water is 0.02; more, and a power of 4 rather than 5, so the sky shows in the ripples from the RTS camera's height). */
  f0: 0.05,
  /** Sun glint: a sharp sparkle and a broad sheen (Blinn-Phong exponents and strengths). */
  glintSharp: [1400, 0.75] as const,
  glintSheen: [80, 0.07] as const,
  /** Shore foam: depth of the band it lives in and its strength; foam texture tile. */
  foamDepth: 0.7,
  foamStrength: 0.55,
  foamTile: 23,
} as const;

/** The numbers of the water a season changes; `shore` is the season's own (water2050Material.ts SEASON_WATER): x and y the depth the ice or the leaves reach out to, z the ice's share on running water, w the light. */
type Numbers<T> = T extends readonly number[] ? { readonly [I in keyof T]: number } : number;
type WaterLook = { readonly [K in keyof typeof WATER_2050]: Numbers<(typeof WATER_2050)[K]> };
type WaterSeason = Partial<WaterLook> & { readonly shore: readonly [number, number, number, number] };
const WATER_SEASONS: Readonly<Record<Exclude<SeasonId, 'summer'>, WaterSeason>> = {
  // cold, clear and nearly black, so the ice and the snowy bank stand off it; little foam and a grey sky in it
  winter: {
    shallow: [0.17, 0.21, 0.21], deep: [0.04, 0.10, 0.135], riverDeep: [0.05, 0.115, 0.135], clearDepth: 2.2, waveStrength: [0.2, 0.1], foamStrength: 0.15,
    skyZenith: [0.38, 0.47, 0.60], skyMid: [0.55, 0.63, 0.72], skyHorizon: [0.78, 0.84, 0.91], skyGain: 1.05, shore: [1.8, 6.4, 0.85, 1.0],
  },
  // browner, with the leaves steeped in it
  autumn: {
    shallow: [0.28, 0.235, 0.115], deep: [0.075, 0.135, 0.115], riverDeep: [0.125, 0.145, 0.085], skyZenith: [0.30, 0.42, 0.62], skyMid: [0.58, 0.62, 0.66], skyHorizon: [0.90, 0.82, 0.70], skyGain: 1.15,
    shore: [1.5, 1.5, 1, 1.0],
  },
};
/** The water's numbers in a season: `WATER_2050` itself in summer. */
export const waterOf = (season: SeasonId): WaterLook & { readonly shore: readonly [number, number, number, number] } =>
  (season === 'summer' ? { ...WATER_2050, shore: [0, 0, 0, 0] } : { ...WATER_2050, ...WATER_SEASONS[season] });

/** Mid-stream speed (world units a second) of a river `width` wide. */
export function riverSpeed(width: number): number {
  const w = WATER_2050;
  return Math.min(w.riverSpeedMax, Math.max(w.riverSpeedMin, w.riverDischarge / Math.max(1, width)));
}

interface CourseGeom {
  pts: Float64Array;
  /** Unit tangent at each point: the mean of the two segments meeting there. */
  tan: Float64Array;
  segs: number;
  halfWidth: number;
  speed: number;
}

/** The flow vectors of a map: rivers along their centre lines, the wind drift elsewhere. */
export class FlowField {
  private readonly courses: CourseGeom[] = [];

  constructor(courses: readonly RiverCourse[]) {
    const seen = new Set<string>();
    for (const c of courses) {
      // the polygons of one river (its reaches between crossings, the two banks of the ring) carry the same course: one is enough
      const key = `${c.closed}|${c.width}|${c.centerline.map((p) => `${p[0]},${p[1]}`).join(';')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const raw = c.centerline;
      const pts: [number, number][] = [];
      for (const p of raw) { const q = pts[pts.length - 1]; if (q === undefined || q[0] !== p[0] || q[1] !== p[1]) pts.push(p); }
      if (c.closed && pts.length > 2) { const a = pts[0] as [number, number]; const b = pts[pts.length - 1] as [number, number]; if (a[0] === b[0] && a[1] === b[1]) pts.pop(); }
      const n = pts.length;
      if (n < 2) continue;
      const segs = c.closed ? n : n - 1;
      const flat = new Float64Array(n * 2);
      pts.forEach((p, i) => { flat[i * 2] = p[0]; flat[i * 2 + 1] = p[1]; });
      const segDir = new Float64Array(segs * 2);
      for (let s = 0; s < segs; s++) {
        const a = s; const b = (s + 1) % n;
        const dx = flat[b * 2]! - flat[a * 2]!; const dy = flat[b * 2 + 1]! - flat[a * 2 + 1]!;
        const l = Math.hypot(dx, dy) || 1;
        segDir[s * 2] = dx / l; segDir[s * 2 + 1] = dy / l;
      }
      const tan = new Float64Array(n * 2);
      for (let i = 0; i < n; i++) {
        const before = c.closed ? (i - 1 + segs) % segs : Math.max(0, i - 1);
        const after = c.closed ? i % segs : Math.min(segs - 1, i);
        let tx = segDir[before * 2]! + segDir[after * 2]!; let ty = segDir[before * 2 + 1]! + segDir[after * 2 + 1]!;
        const l = Math.hypot(tx, ty);
        if (l < 1e-9) { tx = segDir[after * 2]!; ty = segDir[after * 2 + 1]!; } else { tx /= l; ty /= l; }
        tan[i * 2] = tx; tan[i * 2 + 1] = ty;
      }
      this.courses.push({ pts: flat, tan, segs, halfWidth: c.width / 2, speed: riverSpeed(c.width) });
    }
  }

  get courseCount(): number { return this.courses.length; }

  /** The flow at (x, y), world units a second, written to `out` (also returned). */
  at(x: number, y: number, out: [number, number] = [0, 0]): [number, number] {
    const w = WATER_2050;
    let best = Infinity;
    let bx = 0; let by = 0; let bSpeed = 0; let bHalf = 0;
    for (const c of this.courses) {
      const n = c.pts.length / 2;
      for (let s = 0; s < c.segs; s++) {
        const a = s; const b = (s + 1) % n;
        const ax = c.pts[a * 2]!; const ay = c.pts[a * 2 + 1]!;
        const ex = c.pts[b * 2]! - ax; const ey = c.pts[b * 2 + 1]! - ay;
        const l2 = ex * ex + ey * ey;
        const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / l2)) : 0;
        const d = Math.hypot(x - (ax + ex * t), y - (ay + ey * t));
        if (d < best) {
          best = d;
          // the tangent turns smoothly along the segment, so the flow has no kink at the centre line's joints
          const tx = c.tan[a * 2]! * (1 - t) + c.tan[b * 2]! * t;
          const ty = c.tan[a * 2 + 1]! * (1 - t) + c.tan[b * 2 + 1]! * t;
          const l = Math.hypot(tx, ty) || 1;
          bx = tx / l; by = ty / l; bSpeed = c.speed; bHalf = c.halfWidth;
        }
      }
    }
    const windX = w.wind[0] * w.windSpeed;
    const windY = w.wind[1] * w.windSpeed;
    if (!Number.isFinite(best)) { out[0] = windX; out[1] = windY; return out; }
    const across = Math.min(1, best / Math.max(1e-6, bHalf));
    const speed = bSpeed * Math.max(w.bankShare, 1 - across * across);
    // past the bank the current fades into the drift over `bankFade` units
    const k = best <= bHalf ? 1 : 1 - smoothstep(bHalf, bHalf + w.bankFade, best);
    out[0] = bx * speed * k + windX * (1 - k);
    out[1] = by * speed * k + windY * (1 - k);
    return out;
  }
}

const smoothstep = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export interface Water2050MeshInput {
  /** The map's water areas (`waterAreas`): polygon and surface height. */
  areas: readonly { points: readonly (readonly number[])[]; height: number }[];
  /** `samplesX * samplesY` height bytes, south-first (row 0 is the map's south edge). */
  heights: Uint8Array;
  grid: { samplesX: number; samplesY: number; border: number };
  courses: readonly RiverCourse[];
}

export interface Water2050Mesh {
  positions: Float32Array;
  /** Flow per vertex, world units a second (x, y). */
  flow: Float32Array;
  indices: Uint32Array;
  /** Cells drawn. */
  cells: number;
}

/** Fills `mask` (cells, south-first) with the cells whose centre lies inside the polygon (even-odd). */
function rasterize(points: readonly (readonly number[])[], cellsX: number, cellsY: number, border: number, mask: Uint8Array): void {
  const n = points.length;
  if (n < 3) return;
  let minY = Infinity; let maxY = -Infinity;
  for (const p of points) { minY = Math.min(minY, p[1]!); maxY = Math.max(maxY, p[1]!); }
  const j0 = Math.max(0, Math.floor(minY / WATER_CELL + border - 0.5));
  const j1 = Math.min(cellsY - 1, Math.ceil(maxY / WATER_CELL + border - 0.5));
  const xs: number[] = [];
  for (let j = j0; j <= j1; j++) {
    const y = (j + 0.5 - border) * WATER_CELL;
    xs.length = 0;
    for (let i = 0; i < n; i++) {
      const a = points[i]!; const b = points[(i + 1) % n]!;
      const ay = a[1]!; const by = b[1]!;
      if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(a[0]! + ((y - ay) / (by - ay)) * (b[0]! - a[0]!));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k]! / WATER_CELL + border - 0.5));
      const i1 = Math.min(cellsX - 1, Math.floor(xs[k + 1]! / WATER_CELL + border - 0.5));
      for (let i = i0; i <= i1; i++) mask[j * cellsX + i] = 1;
    }
  }
}

/** Square dilation of a 0/1 cell mask by `r` cells (separable). */
function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return mask;
  const tmp = new Uint8Array(mask.length);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      let v = 0;
      for (let d = -r; d <= r && v === 0; d++) { const x = i + d; if (x >= 0 && x < w) v = mask[j * w + x]!; }
      tmp[j * w + i] = v;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      let v = 0;
      for (let d = -r; d <= r && v === 0; d++) { const y = j + d; if (y >= 0 && y < h) v = tmp[y * w + i]!; }
      out[j * w + i] = v;
    }
  }
  return out;
}

/**
 * The 2050 water surface: per water level, the cells inside the level's polygons (grown by `maskGrowCells`) with ground below the water at any corner, as one indexed mesh of shared
 * corner vertices at the water height, with the flow at each vertex. Areas at another height get their own vertices, so two levels never share an edge.
 */
export function buildWater2050Mesh(input: Water2050MeshInput): Water2050Mesh {
  const { samplesX, samplesY, border } = input.grid;
  const cellsX = samplesX - 1;
  const cellsY = samplesY - 1;
  const field = new FlowField(input.courses);
  const levels = new Map<number, (readonly (readonly number[])[])[]>();
  for (const a of input.areas) {
    if (a.points.length < 3) continue;
    const list = levels.get(a.height) ?? [];
    list.push(a.points);
    levels.set(a.height, list);
  }
  const positions: number[] = [];
  const flow: number[] = [];
  const indices: number[] = [];
  const claimed = new Uint8Array(cellsX * cellsY);
  const vertexOf = new Int32Array(samplesX * samplesY);
  const f: [number, number] = [0, 0];
  let cells = 0;
  for (const [height, polys] of [...levels.entries()].sort((p, q) => p[0] - q[0])) {
    let mask: Uint8Array = new Uint8Array(cellsX * cellsY);
    for (const poly of polys) {
      const one = new Uint8Array(cellsX * cellsY);
      rasterize(poly, cellsX, cellsY, border, one);
      for (let k = 0; k < one.length; k++) mask[k] = mask[k]! | one[k]!;
    }
    mask = dilate(mask, cellsX, cellsY, WATER_2050.maskGrowCells);
    vertexOf.fill(-1);
    const vertex = (i: number, j: number): number => {
      const s = j * samplesX + i;
      let v = vertexOf[s]!;
      if (v >= 0) return v;
      v = positions.length / 3;
      vertexOf[s] = v;
      const x = (i - border) * WATER_CELL;
      const y = (j - border) * WATER_CELL;
      positions.push(x, y, height);
      field.at(x, y, f);
      flow.push(f[0], f[1]);
      return v;
    };
    const ground = (i: number, j: number): number => input.heights[j * samplesX + i]! * HEIGHT_STEP;
    for (let j = 0; j < cellsY; j++) {
      for (let i = 0; i < cellsX; i++) {
        const c = j * cellsX + i;
        if (mask[c] === 0 || claimed[c] === 1) continue;
        if (Math.min(ground(i, j), ground(i + 1, j), ground(i + 1, j + 1), ground(i, j + 1)) >= height) continue;
        claimed[c] = 1;
        cells++;
        const a = vertex(i, j); const b = vertex(i + 1, j); const cc = vertex(i + 1, j + 1); const d = vertex(i, j + 1);
        indices.push(a, b, cc, a, cc, d);
      }
    }
  }
  return { positions: new Float32Array(positions), flow: new Float32Array(flow), indices: new Uint32Array(indices), cells };
}

// ---- the surface texture ----

/** In-place radix-2 FFT of one complex row (`n` a power of two); `inverse` uses e^{+i}. No 1/n scaling. */
function fft(re: Float64Array, im: Float64Array, off: number, stride: number, n: number, inverse: boolean, tr: Float64Array, ti: Float64Array): void {
  for (let i = 0; i < n; i++) { tr[i] = re[off + i * stride]!; ti[i] = im[off + i * stride]!; }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = tr[i]!; tr[i] = tr[j]!; tr[j] = t; t = ti[i]!; ti[i] = ti[j]!; ti[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang); const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1; let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = tr[i + k]!; const ai = ti[i + k]!;
        const br = tr[i + k + len / 2]! * cr - ti[i + k + len / 2]! * ci;
        const bi = tr[i + k + len / 2]! * ci + ti[i + k + len / 2]! * cr;
        tr[i + k] = ar + br; ti[i + k] = ai + bi;
        tr[i + k + len / 2] = ar - br; ti[i + k + len / 2] = ai - bi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
  for (let i = 0; i < n; i++) { re[off + i * stride] = tr[i]!; im[off + i * stride] = ti[i]!; }
}

function ifft2(re: Float64Array, im: Float64Array, n: number): void {
  const tr = new Float64Array(n); const ti = new Float64Array(n);
  for (let j = 0; j < n; j++) fft(re, im, j * n, 1, n, true, tr, ti);
  for (let i = 0; i < n; i++) fft(re, im, i, n, n, true, tr, ti);
}

/** A seeded uniform generator (mulberry32) and a standard normal from it (Box-Muller). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A random spectrum with |H(k)| ~ amp(k) and Hermitian symmetry (its inverse transform is real). `k` is in cycles per tile. */
function spectrum(n: number, rand: () => number, amp: (kx: number, ky: number) => number): { re: Float64Array; im: Float64Array } {
  const re = new Float64Array(n * n); const im = new Float64Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const kx = i < n / 2 ? i : i - n; const ky = j < n / 2 ? j : j - n;
      const a = amp(kx, ky);
      if (a === 0) continue;
      const u1 = Math.max(1e-12, rand()); const u2 = rand();
      const r = Math.sqrt(-2 * Math.log(u1));
      re[j * n + i] = a * r * Math.cos(2 * Math.PI * u2);
      im[j * n + i] = a * r * Math.sin(2 * Math.PI * u2);
    }
  }
  // H(k) <- (H(k) + conj(H(-k))) / 2
  const hr = new Float64Array(n * n); const hi = new Float64Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const m = ((n - j) % n) * n + ((n - i) % n);
      hr[j * n + i] = (re[j * n + i]! + re[m]!) / 2;
      hi[j * n + i] = (im[j * n + i]! - im[m]!) / 2;
    }
  }
  return { re: hr, im: hi };
}

let cachedTexels: { size: number; seed: number; data: Uint8Array } | null = null;

/**
 * The 2050 water surface texture, RGBA8, `size` x `size`, tileable (row 0 is v = 0, x along u): R and G the ripple slope dh/dx and dh/dy (0.5 is flat, +-1 at three standard deviations),
 * B a foam pattern (0..1), A the ripple height (0..1). Ripples: a random spectrum with a soft peak near 9 cycles a tile that falls off as k^-2 (equal slope in every octave) to about 100; foam: a broad band 4 to 26. Made from a seed, the
 * same bytes every time (cached).
 */
export function waterSurfaceTexels(size: number = WATER_2050.textureSize, seed: number = WATER_2050.textureSeed): Uint8Array {
  if (cachedTexels !== null && cachedTexels.size === size && cachedTexels.seed === seed) return cachedTexels.data;
  if (size < 8 || (size & (size - 1)) !== 0) throw new RangeError(`texture size ${size} is not a power of two`);
  const n = size;
  const rand = rng(seed);
  const ripple = spectrum(n, rand, (kx, ky) => {
    const k = Math.hypot(kx, ky);
    if (k < 3) return 0;
    // two narrow rings of wave numbers: wavelets of one size running every way interfere into the small cells of a wind-ruffled surface (a broad power law reads as marble)
    return (Math.exp(-(((k - 14) / 4.5) ** 2)) + 0.3 * Math.exp(-(((k - 34) / 9) ** 2))) / k;
  });
  const foam = spectrum(n, rand, (kx, ky) => {
    const k = Math.hypot(kx, ky);
    return k < 4 || k > 26 ? 0 : k ** -0.6;
  });
  // slopes: Dx = 2 pi i kx H / n, Dy likewise; pack Dx + i Dy so one inverse transform gives both (each is Hermitian, so each part is real)
  const sRe = new Float64Array(n * n); const sIm = new Float64Array(n * n);
  // height and foam: H + i F
  const hRe = new Float64Array(n * n); const hIm = new Float64Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const p = j * n + i;
      const kx = ((i < n / 2 ? i : i - n) * 2 * Math.PI) / n; const ky = ((j < n / 2 ? j : j - n) * 2 * Math.PI) / n;
      const hr = ripple.re[p]!; const hi = ripple.im[p]!;
      // i k H = -k hi + i k hr
      const dxr = -kx * hi; const dxi = kx * hr;
      const dyr = -ky * hi; const dyi = ky * hr;
      // Dx + i Dy
      sRe[p] = dxr - dyi; sIm[p] = dxi + dyr;
      hRe[p] = hr - foam.im[p]!; hIm[p] = hi + foam.re[p]!;
    }
  }
  ifft2(sRe, sIm, n);
  ifft2(hRe, hIm, n);
  const sigma = (a: Float64Array): number => { let s = 0; for (const v of a) s += v * v; return Math.sqrt(s / a.length) || 1; };
  const slopeSigma = Math.max(sigma(sRe), sigma(sIm));
  const hSigma = sigma(hRe); const fSigma = sigma(hIm);
  const enc = (v: number): number => Math.round(Math.min(255, Math.max(0, 127.5 + 127.5 * Math.min(1, Math.max(-1, v)))));
  const out = new Uint8Array(n * n * 4);
  for (let p = 0; p < n * n; p++) {
    out[p * 4] = enc(sRe[p]! / (3 * slopeSigma));
    out[p * 4 + 1] = enc(sIm[p]! / (3 * slopeSigma));
    out[p * 4 + 2] = enc(hIm[p]! / (2.5 * fSigma));
    out[p * 4 + 3] = enc(hRe[p]! / (3 * hSigma));
  }
  cachedTexels = { size, seed, data: out };
  return out;
}
