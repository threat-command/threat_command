// The brush and the raster commands (docs/plans/maps-2050.md 5.2: height, texture and passability tools). Only IEEE basic arithmetic and `sqrt`, so the same command gives the same
// bytes in Node and in every browser (an agent's `map apply` and the editor agree).

import { HEIGHT_UNIT, NO_PAINT } from '../source/folder';
import type { Recorder } from './patch';
import { EditError } from './types';
import type { BrushArgs, Falloff, HeightMode, Pt, Shape } from './types';

export const CELL = 10;

/** Weight of the brush at an offset from its centre: 1 at the centre, 0 at and beyond the edge. */
export function brushWeight(shape: Shape, falloff: Falloff, dx: number, dy: number, size: number): number {
  const t = shape === 'square' ? Math.max(Math.abs(dx), Math.abs(dy)) / size : Math.sqrt(dx * dx + dy * dy) / size;
  if (!(t < 1)) return 0;
  const s = 1 - t;
  return falloff === 'smooth' ? s * s * (3 - 2 * s) : s;
}

/** True inside the brush shape (the hard edge the texture and passability brushes use). */
export function insideBrush(shape: Shape, dx: number, dy: number, size: number): boolean {
  return shape === 'square' ? Math.abs(dx) <= size && Math.abs(dy) <= size : dx * dx + dy * dy <= size * size;
}

export interface Win { i0: number; j0: number; i1: number; j1: number }

/** The samples a brush at `p` can touch, clipped to a grid of `w` x `h` samples (inclusive). */
export function windowOf(p: Pt, size: number, border: number, w: number, h: number, cell = false): Win {
  const half = cell ? 0.5 : 0;
  const ci = p[0] / CELL + border - half;
  const cj = p[1] / CELL + border - half;
  const r = size / CELL + 1;
  return { i0: Math.max(0, Math.floor(ci - r)), j0: Math.max(0, Math.floor(cj - r)), i1: Math.min(w - 1, Math.ceil(ci + r)), j1: Math.min(h - 1, Math.ceil(cj + r)) };
}

export const sampleX = (i: number, border: number): number => (i - border) * CELL;

function need(op: string, name: string, v: unknown, ok: boolean): void {
  if (!ok) throw new EditError(op, `${name} is not valid (${JSON.stringify(v)})`);
}

export function checkPoints(op: string, pts: unknown): asserts pts is Pt[] {
  need(op, 'points', pts, Array.isArray(pts) && pts.every((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])));
}

export function checkBrush(op: string, a: BrushArgs): void {
  need(op, 'size', a.size, typeof a.size === 'number' && Number.isFinite(a.size) && a.size > 0 && a.size <= 2000);
  need(op, 'shape', a.shape, a.shape === undefined || a.shape === 'circle' || a.shape === 'square');
  need(op, 'falloff', a.falloff, a.falloff === undefined || a.falloff === 'linear' || a.falloff === 'smooth');
  need(op, 'strength', a.strength, a.strength === undefined || (typeof a.strength === 'number' && Number.isFinite(a.strength) && a.strength >= 0));
}

// ── value noise for the noise tool (integer hash, basic arithmetic)

function hash(x: number, y: number, seed: number): number {
  let t = (Math.imul(x | 0, 0x1f1f1f1f) ^ Math.imul(y | 0, 0x2c1b3c6d) ^ (seed | 0)) | 0;
  t = Math.imul(t ^ (t >>> 16), 0x85ebca6b);
  t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35);
  t ^= t >>> 16;
  return ((t >>> 8) / 8388608) - 1;
}

/** Smooth value noise in [-1, 1] at sample coordinates, lattice spacing `scale` samples. */
export function noiseAt(i: number, j: number, seed: number, scale = 4): number {
  const u = i / scale;
  const v = j / scale;
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  const fx = u - ix;
  const fy = v - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, seed);
  const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed);
  const d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

// ── height

export function sampleHeightAt(rec: Pick<Recorder, 'folder'>, x: number, y: number): number {
  const g = rec.folder.doc.grid;
  const i = Math.min(g.samplesX - 1, Math.max(0, Math.round(x / CELL + g.border)));
  const j = Math.min(g.samplesY - 1, Math.max(0, Math.round(y / CELL + g.border)));
  return (rec.folder.height[j * g.samplesX + i] as number) * HEIGHT_UNIT;
}

export interface HeightBrushArgs extends BrushArgs { mode: HeightMode; target?: number; level?: number; seed?: number }

/** Applies the height brush at each point in turn (a stroke is those points, in order). */
export function heightBrush(rec: Recorder, a: HeightBrushArgs, points: readonly Pt[]): void {
  const op = 'height.brush';
  checkBrush(op, a);
  need(op, 'mode', a.mode, ['raise', 'lower', 'smooth', 'flatten', 'plateau', 'noise'].includes(a.mode));
  checkPoints(op, points);
  const g = rec.folder.doc.grid;
  const shape = a.shape ?? 'circle';
  const falloff = a.falloff ?? 'smooth';
  const sx = g.samplesX;
  const H = rec.folder.height;
  const strength = a.strength ?? (a.mode === 'raise' || a.mode === 'lower' ? 2 : a.mode === 'noise' ? 4 : 0.5);
  if (a.mode === 'flatten') need(op, 'target', a.target, typeof a.target === 'number' && Number.isFinite(a.target));
  const level = a.level ?? 20;
  if (a.mode === 'plateau') need(op, 'level', level, Number.isFinite(level) && level > 0);
  const seed = a.seed ?? 1;
  for (const p of points) {
    const w = windowOf(p, a.size, g.border, sx, g.samplesY);
    // smoothing reads the heights from before this application, so the result does not depend on the scan order
    let snap: Uint16Array | null = null;
    if (a.mode === 'smooth') snap = H.slice();
    for (let j = w.j0; j <= w.j1; j++) {
      for (let i = w.i0; i <= w.i1; i++) {
        const wt = brushWeight(shape, falloff, sampleX(i, g.border) - p[0], sampleX(j, g.border) - p[1], a.size);
        if (wt === 0) continue;
        const h = H[j * sx + i] as number;
        let next = h;
        switch (a.mode) {
          case 'raise': next = h + (strength * wt) / HEIGHT_UNIT; break;
          case 'lower': next = h - (strength * wt) / HEIGHT_UNIT; break;
          case 'noise': next = h + (noiseAt(i, j, seed) * strength * wt) / HEIGHT_UNIT; break;
          case 'flatten': next = h + ((a.target as number) / HEIGHT_UNIT - h) * Math.min(1, strength * wt); break;
          case 'plateau': {
            const snapped = (Math.round((h * HEIGHT_UNIT) / level) * level) / HEIGHT_UNIT;
            next = h + (snapped - h) * Math.min(1, strength * wt);
            break;
          }
          case 'smooth': {
            const s = snap as Uint16Array;
            let sum = 0;
            let n = 0;
            for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
              const ii = i + di;
              const jj = j + dj;
              if (ii < 0 || jj < 0 || ii >= sx || jj >= g.samplesY) continue;
              sum += s[jj * sx + ii] as number;
              n++;
            }
            next = h + (sum / n - h) * Math.min(1, strength * wt);
            break;
          }
        }
        rec.setHeight(i, j, next);
      }
    }
  }
}

export interface RampArgs { from: Pt; to: Pt; width: number }

/** A ramp: the ground between two points slopes from the height at the first to the height at the second, across `width` units. */
export function heightRamp(rec: Recorder, a: RampArgs): void {
  const op = 'height.ramp';
  checkPoints(op, [a.from, a.to]);
  need(op, 'width', a.width, Number.isFinite(a.width) && a.width > 0);
  const g = rec.folder.doc.grid;
  const hA = sampleHeightAt(rec, a.from[0], a.from[1]) / HEIGHT_UNIT;
  const hB = sampleHeightAt(rec, a.to[0], a.to[1]) / HEIGHT_UNIT;
  const dx = a.to[0] - a.from[0];
  const dy = a.to[1] - a.from[1];
  const len2 = dx * dx + dy * dy;
  need(op, 'from/to', [a.from, a.to], len2 > 0);
  const len = Math.sqrt(len2);
  const half = a.width / 2;
  const mid: Pt = [(a.from[0] + a.to[0]) / 2, (a.from[1] + a.to[1]) / 2];
  const w = windowOf(mid, len / 2 + half, g.border, g.samplesX, g.samplesY);
  const ux = dx / len;
  const uy = dy / len;
  for (let j = w.j0; j <= w.j1; j++) {
    for (let i = w.i0; i <= w.i1; i++) {
      const rx = sampleX(i, g.border) - a.from[0];
      const ry = sampleX(j, g.border) - a.from[1];
      const along = (rx * ux + ry * uy) / len;
      if (along < 0 || along > 1) continue;
      const across = Math.abs(-rx * uy + ry * ux);
      if (across > half) continue;
      const edge = Math.min(1, (half - across) / (half * 0.35 + 1e-9));
      const wt = edge * edge * (3 - 2 * edge);
      const h = rec.folder.height[j * g.samplesX + i] as number;
      rec.setHeight(i, j, h + (hA + (hB - hA) * along - h) * wt);
    }
  }
}

// ── paint

export interface PaintBrushArgs extends BrushArgs { texture: number }

export function paintBrush(rec: Recorder, a: PaintBrushArgs, points: readonly Pt[]): void {
  const op = 'paint.brush';
  checkBrush(op, a);
  checkPoints(op, points);
  need(op, 'texture', a.texture, Number.isInteger(a.texture) && a.texture >= 0 && a.texture < rec.doc.textures.length);
  const g = rec.doc.grid;
  const shape = a.shape ?? 'circle';
  for (const p of points) {
    const w = windowOf(p, a.size, g.border, g.samplesX, g.samplesY);
    for (let j = w.j0; j <= w.j1; j++) for (let i = w.i0; i <= w.i1; i++) {
      if (insideBrush(shape, sampleX(i, g.border) - p[0], sampleX(j, g.border) - p[1], a.size)) rec.setPaint(i, j, a.texture);
    }
  }
}

/** The steepest height step to a 4-neighbour of a sample, in world units. */
export function slopeAt(rec: Pick<Recorder, 'folder'>, i: number, j: number): number {
  const g = rec.folder.doc.grid;
  const H = rec.folder.height;
  const h = H[j * g.samplesX + i] as number;
  let s = 0;
  if (i > 0) s = Math.max(s, Math.abs(h - (H[j * g.samplesX + i - 1] as number)));
  if (i < g.samplesX - 1) s = Math.max(s, Math.abs(h - (H[j * g.samplesX + i + 1] as number)));
  if (j > 0) s = Math.max(s, Math.abs(h - (H[(j - 1) * g.samplesX + i] as number)));
  if (j < g.samplesY - 1) s = Math.max(s, Math.abs(h - (H[(j + 1) * g.samplesX + i] as number)));
  return s * HEIGHT_UNIT;
}

export function paintFill(rec: Recorder, a: { at: Pt; texture: number; by?: 'type' | 'slope'; slopeMin?: number; slopeMax?: number }): void {
  const op = 'paint.fill';
  checkPoints(op, [a.at]);
  need(op, 'texture', a.texture, Number.isInteger(a.texture) && a.texture >= 0 && a.texture < rec.doc.textures.length);
  const g = rec.doc.grid;
  const i0 = Math.round(a.at[0] / CELL + g.border);
  const j0 = Math.round(a.at[1] / CELL + g.border);
  need(op, 'at', a.at, i0 >= 0 && j0 >= 0 && i0 < g.samplesX && j0 < g.samplesY);
  const by = a.by ?? 'type';
  const lo = a.slopeMin ?? 0;
  const hi = a.slopeMax ?? Infinity;
  const startType = rec.folder.paint[j0 * g.samplesX + i0] as number;
  const match = (i: number, j: number): boolean => {
    if (by === 'type') return (rec.folder.paint[j * g.samplesX + i] as number) === startType;
    const s = slopeAt(rec, i, j);
    return s >= lo && s <= hi;
  };
  if (!match(i0, j0)) return;
  const seen = new Uint8Array(g.samplesX * g.samplesY);
  const stack = [j0 * g.samplesX + i0];
  seen[stack[0] as number] = 1;
  // the fill is decided on the paint as it was, so it is gathered first and written after
  const hit: number[] = [];
  while (stack.length > 0) {
    const k = stack.pop() as number;
    hit.push(k);
    const i = k % g.samplesX;
    const j = (k - i) / g.samplesX;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const ii = i + di;
      const jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= g.samplesX || jj >= g.samplesY) continue;
      const kk = jj * g.samplesX + ii;
      if (seen[kk] === 1 || !match(ii, jj)) continue;
      seen[kk] = 1;
      stack.push(kk);
    }
  }
  hit.sort((x, y) => x - y);
  for (const k of hit) rec.setPaint(k % g.samplesX, Math.floor(k / g.samplesX), a.texture);
}

export function paintReplace(rec: Recorder, a: { from: number; to: number; center?: Pt; radius?: number }): void {
  const op = 'paint.replace';
  const n = rec.doc.textures.length;
  need(op, 'from', a.from, Number.isInteger(a.from) && ((a.from >= 0 && a.from < n) || a.from === NO_PAINT));
  need(op, 'to', a.to, Number.isInteger(a.to) && a.to >= 0 && a.to < n);
  const g = rec.doc.grid;
  for (let j = 0; j < g.samplesY; j++) for (let i = 0; i < g.samplesX; i++) {
    if (rec.folder.paint[j * g.samplesX + i] !== a.from) continue;
    if (a.center !== undefined && a.radius !== undefined) {
      const dx = sampleX(i, g.border) - a.center[0];
      const dy = sampleX(j, g.border) - a.center[1];
      if (dx * dx + dy * dy > a.radius * a.radius) continue;
    }
    rec.setPaint(i, j, a.to);
  }
}

/** Re-runs simple biome rules over the map or a disc: steep ground is `rock`, the rest mixes the `ground` types by a moisture noise. */
export function paintAuto(rec: Recorder, a: { ground: number[]; rock: number; slope: number; seed?: number; center?: Pt; radius?: number }): void {
  const op = 'paint.auto';
  const n = rec.doc.textures.length;
  need(op, 'ground', a.ground, Array.isArray(a.ground) && a.ground.length > 0 && a.ground.every((t) => Number.isInteger(t) && t >= 0 && t < n));
  need(op, 'rock', a.rock, Number.isInteger(a.rock) && a.rock >= 0 && a.rock < n);
  need(op, 'slope', a.slope, Number.isFinite(a.slope) && a.slope > 0);
  const g = rec.doc.grid;
  const seed = a.seed ?? 1;
  for (let j = 0; j < g.samplesY; j++) for (let i = 0; i < g.samplesX; i++) {
    if (a.center !== undefined && a.radius !== undefined) {
      const dx = sampleX(i, g.border) - a.center[0];
      const dy = sampleX(j, g.border) - a.center[1];
      if (dx * dx + dy * dy > a.radius * a.radius) continue;
    }
    if (slopeAt(rec, i, j) >= a.slope) { rec.setPaint(i, j, a.rock); continue; }
    const moisture = (noiseAt(i, j, seed, 12) + 1) / 2;
    const k = Math.min(a.ground.length - 1, Math.floor(moisture * a.ground.length));
    rec.setPaint(i, j, a.ground[k] as number);
  }
}

// ── passability

export interface PassBrushArgs extends BrushArgs { value: 0 | 1 | 2; }

export function passBrush(rec: Recorder, a: PassBrushArgs, points: readonly Pt[]): void {
  const op = 'pass.brush';
  checkBrush(op, a);
  checkPoints(op, points);
  need(op, 'value', a.value, a.value === 0 || a.value === 1 || a.value === 2);
  const g = rec.doc.grid;
  const cx = g.samplesX - 1;
  const cy = g.samplesY - 1;
  const shape = a.shape ?? 'circle';
  for (const p of points) {
    const w = windowOf(p, a.size, g.border, cx, cy, true);
    for (let j = w.j0; j <= w.j1; j++) for (let i = w.i0; i <= w.i1; i++) {
      // a cell is hit when its centre is inside the brush
      if (insideBrush(shape, sampleX(i, g.border) + CELL / 2 - p[0], sampleX(j, g.border) + CELL / 2 - p[1], a.size)) rec.setPass(i, j, a.value);
    }
  }
}
