// The part the three vertical maps share (docs/plans/maps-vertical.md): flat levels, ramp corridors, cliff bands and the paint and scenery that make height read fully zoomed out.
// Stairfell, Kestrel Vale and Razorback use it; the ten older hero maps do not, so `kit.ts` and their output are untouched.
//
//   height = the floor, plus the step of every plateau the point is inside (each with a steep face `FACE` wide round it); a ramp corridor then replaces it with a straight climb from foot to head
//   shut   = every cell whose corners differ by more than `SHUT`, outside the corridors: cliff faces and ramp side walls, so noise cannot open a hole
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { CELL, DecorPlacer, HeroMap, clamp, dist, distPoly, mix, noise2, rngOf, rp, unit } from './kit';
import type { Pt } from './kit';

/** The three ground levels, world units. */
export const FLOOR = 45;
export const MIDDLE = 88;
export const TOP = 130;
/** Width of a cliff face, and of the side wall of a ramp. */
export const FACE = 34;
const WALL = 32;
/** A cell whose corner heights differ by more than this is forced shut (a ramp climbs about 1.3 a cell). */
const SHUT = 6;
/** Half width of a main ramp and of a side ramp: the analyser reads them about 150 and 100 clear once the cliffs have grown a cell. */
export const MAIN_HALF = 95;
export const SIDE_HALF = 68;

/** A flat level: `sd` is the signed distance to its rim (negative inside), `step` how far it stands above what is round it. */
export interface Plateau { sd: (p: Pt) => number; step: number }
/** A straight climb from `foot` (height `lo`) to `top` (height `hi`), `half` wide each side of the axis. */
export interface Ramp { top: Pt; foot: Pt; hi: number; lo: number; half: number }

/** The point at `t` of a ramp's length from its top (0) to its foot (1); below 0 is on the plateau, above 1 out on the low ground. */
export const along = (r: Ramp, t: number): Pt => [mix(r.top[0], r.foot[0], t), mix(r.top[1], r.foot[1], t)];

/** A ramp's coordinates of a point: `t` from top to foot, `lat` the distance across the axis. */
function frame(r: Ramp, p: Pt): { t: number; lat: number; len: number } {
  const len = dist(r.top, r.foot); const u = unit(r.top, r.foot);
  const dx = p[0] - r.top[0]; const dy = p[1] - r.top[1];
  return { t: (dx * u[0] + dy * u[1]) / len, lat: Math.abs(dx * u[1] - dy * u[0]), len };
}

export class Relief {
  /** `extra`: ground the plateaus do not describe (a river bed), added last. */
  constructor(readonly plateaus: readonly Plateau[], readonly ramps: readonly Ramp[], readonly extra: (p: Pt, h: number) => number = (_p, h) => h) {}

  /** The ground without the ramps. */
  field(p: Pt): number {
    let h = FLOOR;
    for (const q of this.plateaus) h += q.step * clamp(0.5 - q.sd(p) / FACE, 0, 1);
    return h;
  }
  height(p: Pt): number {
    let h = this.field(p);
    for (const r of this.ramps) {
      const f = frame(r, p);
      if (f.t < 0 || f.t > 1 || f.lat >= r.half + WALL) continue;
      h = mix(h, mix(r.hi, r.lo, f.t), clamp((r.half + WALL - f.lat) / WALL, 0, 1));
    }
    return this.extra(p, h);
  }
  /** Whether a point lies on a ramp (`margin` widens and lengthens it). */
  onRamp(p: Pt, margin = 0): boolean {
    return this.ramps.some((r) => { const f = frame(r, p); const m = margin / f.len; return f.t >= -m && f.t <= 1 + m && f.lat <= r.half + margin; });
  }
  /** The distance to the nearest cliff rim. */
  rimGap(p: Pt): number { return Math.min(Infinity, ...this.plateaus.map((q) => Math.abs(q.sd(p)))); }

  /** Writes heights and shut cells, then copies each orbit's first sample to the others so the rasters are exactly symmetric. */
  apply(m: HeroMap, fold: 2 | 4, noise = 0.5): void {
    m.forSamples((k, x, y) => {
      const imgs = images([x, y], fold, m.spec.size);
      m.height[k] = this.height([x, y]) + noise * (imgs.reduce((s, q) => s + noise2(m.spec.seed, q[0], q[1], 190), 0) / fold);
    });
    canon(m.height, m.sx, fold);
    const cx = m.sx - 1;
    m.forCells((k, x, y) => {
      const i = k % cx; const j = (k - i) / cx;
      const hs = [0, 1, m.sx, m.sx + 1].map((o) => m.height[j * m.sx + i + o] as number);
      // the core of a ramp stays open; a cell half out of it is already side wall and is judged on its slope
      if (!this.ramps.some((r) => { const f = frame(r, [x, y]); return f.t >= 0 && f.t <= 1 && f.lat <= r.half - CELL; }) && Math.max(...hs) - Math.min(...hs) > SHUT) m.block[k] = 1;
    });
    canon(m.block, cx, fold);
  }
}

/** A point and its images under the map's half turn (2) or quarter turns (4, clockwise). */
export function images(p: Pt, fold: 2 | 4, size: number): Pt[] {
  if (fold === 2) return [p, [size - p[0], size - p[1]]];
  return [p, [p[1], size - p[0]], [size - p[0], size - p[1]], [size - p[1], p[0]]];
}

/** Makes an `n` x `n` raster exactly symmetric: every sample of an orbit takes the value of the lowest-indexed one. */
export function canon(a: Uint8Array | Float64Array, n: number, fold: 2 | 4): void {
  const c = n - 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = fold === 2 ? [[i, j], [c - i, c - j]] : [[i, j], [j, c - i], [c - i, c - j], [c - j, i]];
    const me = j * n + i;
    if (at.some(([x, y]) => (y as number) * n + (x as number) < me)) continue;
    for (const [x, y] of at) a[(y as number) * n + (x as number)] = a[me] as number;
  }
}

// ───────────────────────────────────────────────────────────── paint
/** One level's ground: its colour, a second of the same brightness in patches, and the pale worn strip along its rim (`null`: none). */
export interface LevelPaint { main: number; patch: number; rim: number | null }
export interface ReliefPaint { levels: readonly LevelPaint[]; cliff: number; ramp: number }

/** One ground colour per level (the level is read from the height), a dark band on every steep face, the rim strip and the ramp surface. */
export function paintRelief(m: HeroMap, relief: Relief, p: ReliefPaint, fold: 2 | 4): void {
  const heights = [FLOOR, MIDDLE, TOP];
  m.forSamples((k, x, y) => {
    const q: Pt = [x, y];
    const h = m.height[k] as number;
    const slope = m.slopeAt(x, y);
    let level = 0;
    for (let i = 1; i < p.levels.length; i++) if (Math.abs(h - (heights[i] as number)) < Math.abs(h - (heights[level] as number))) level = i;
    const l = p.levels[level] as LevelPaint;
    const n = images(q, fold, m.spec.size).reduce((s, w) => s + noise2(31, w[0], w[1], 170), 0) / fold;
    m.paint[k] = n > 0.34 ? l.patch : l.main;
    if (relief.onRamp(q) && h > FLOOR + 3 && h < TOP - 3 && slope < 4) m.paint[k] = p.ramp;
    else if (slope > 3.2 || (relief.rimGap(q) < FACE / 2 + 4 && !relief.onRamp(q))) m.paint[k] = p.cliff;
    else if (l.rim !== null && !relief.onRamp(q, 10) && relief.plateaus.some((w) => { const d = w.sd(q); return d < -FACE / 2 && d > -FACE / 2 - 30; })) m.paint[k] = l.rim;
  });
  canon(m.paint, m.sx, fold);
}

// ───────────────────────────────────────────────────────────── roads, lanes, scenery
/** A road through the given points, straight between them (a spline would swing a ramp road into the side wall), with its images. */
export function road(m: HeroMap, type: 'Asphalt' | 'Gravel', pts: readonly Pt[], fold: 2 | 4): void {
  const all = images(pts[0] as Pt, fold, m.spec.size).map((_, k) => pts.map((q) => rp(images(q, fold, m.spec.size)[k] as Pt)));
  const seen = new Set<string>();
  for (const line of all) {
    // a road that is its own image is drawn once
    const key = JSON.stringify(line); const back = JSON.stringify([...line].reverse());
    if (seen.has(key) || seen.has(back)) continue;
    seen.add(key);
    m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: `u2050.road.${type}`, points: line, tight: true });
  }
}

/** The way up or down a ramp for a road or a lane: a lead-in on the plateau, head, foot, a lead-out. */
export const climb = (r: Ramp, lead = 70): Pt[] => [along(r, -lead / dist(r.top, r.foot)), r.top, r.foot, along(r, 1 + lead / dist(r.top, r.foot))];
export const descend = climb;
export const ascend = (r: Ramp, lead = 70): Pt[] => climb(r, lead).reverse();

/**
 * Scenery along every cliff, never on a ramp or a lane: rock and scree at the foot of each face and each ramp wall (where the ground climbs steeply to one side), and scree along the rim of each face
 * turned from the camera. Pieces are placed with their images (`pair` or `quad`).
 */
export function cliffScenery(m: HeroMap, relief: Relief, dp: DecorPlacer, fold: 2 | 4, tries: number): void {
  const rng = rngOf(m.spec.seed + 5);
  const size = m.spec.size;
  for (let n = 0; n < tries; n++) {
    const q: Pt = [rng() * size, rng() * (size / 2)];
    if (fold === 4 && q[0] > size / 2) continue;
    const h = m.heightAt(q[0], q[1]);
    const up = Math.max(...[[24, 0], [-24, 0], [0, 24], [0, -24]].map(([dx, dy]) => m.heightAt(q[0] + (dx as number), q[1] + (dy as number)) - h));
    const roll = rng(); const angle = rng() * 6.28; const scale = Math.round((0.5 + rng() * 0.55) * 100) / 100;
    // a face that falls away to the north is turned from the camera: a broken line of rock on its rim shows the edge from above
    const hidden = h - m.heightAt(q[0], q[1] + 30) > 14 && m.slopeAt(q[0], q[1]) < 3;
    if ((up < 14 && !hidden) || m.slopeAt(q[0], q[1]) > 9 || relief.onRamp(q, 26)) continue;
    const template = hidden ? 'Scree' : roll < 0.45 ? 'CliffRock' : roll < 0.82 ? 'Scree' : 'CliffSlab';
    const sized = hidden ? Math.max(0.5, Math.round(scale * 90) / 100) : scale;
    if (fold === 2) dp.pair(template, q, angle, { scale: sized, maxSlope: 60 });
    else dp.quad(template, q, angle, { scale: sized, maxSlope: 60 });
  }
}

/** Clumps of render-only growth on flat ground well back from every cliff, so a wood never hides an edge. */
export function groundCover(m: HeroMap, relief: Relief, dp: DecorPlacer, fold: 2 | 4, o: { tries: number; templates: readonly string[]; seed: number; threshold: number; where?: (p: Pt) => boolean }): void {
  const rng = rngOf(o.seed);
  const size = m.spec.size;
  for (let n = 0; n < o.tries; n++) {
    const q: Pt = [rng() * size, rng() * (size / 2)];
    const roll = rng(); const angle = rng() * 6.28; const scale = Math.round((0.75 + rng() * 0.5) * 100) / 100;
    if (fold === 4 && q[0] > size / 2) continue;
    if (noise2(o.seed, q[0], q[1], 230) < o.threshold) continue;
    if (relief.rimGap(q) < 90 || relief.onRamp(q, 90) || o.where?.(q) === false) continue;
    const template = o.templates[Math.floor(roll * o.templates.length)] as string;
    if (fold === 2) dp.pair(template, q, angle, { scale });
    else dp.quad(template, q, angle, { scale });
  }
}

/** The zones no prop or decor may stand in on any of the three maps: the ramps and their mouths, the lanes, the roads. */
export function keepOpen(m: HeroMap, relief: Relief, starts: readonly Pt[], pad: number): void {
  const roads = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points as Pt[]);
  m.keepClear('pad', (p, r) => starts.some((s) => dist(p, s) < pad + r));
  m.keepClear('ramp', (p, r) => relief.onRamp(p, 70 + r));
  m.keepClear('cliff', (p, r) => relief.rimGap(p) < 40 + r);
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 45 + r));
  m.keepClear('road', (p, r) => roads.some((l) => distPoly(p, l) < 24 + r));
}

/** Writes the source folder. */
export function writeFolder(m: HeroMap, outDir: string): { objects: number; folder: string } {
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].map(([k, v]) => `${k} ${v}`).join('\n'), `\ndecor ${m.decor.length}`);
  return { objects: m.objects.length, folder: outDir };
}

/** The mouth of each ramp, for the dock and road checks: its middle, the bearing down it, the clear width and the unit vectors down and across it. */
export function gatesOf(ramps: readonly Ramp[]): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return ramps.map((r) => { const o = unit(r.top, r.foot); return { centre: along(r, 0.5), bearing: (Math.atan2(o[1], o[0]) * 180) / Math.PI, clear: 2 * r.half, out: o, across: [-o[1], o[0]] as Pt, reach: r.half + 20 }; });
}
