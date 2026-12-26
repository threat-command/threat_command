// The editor's ground overlays as per-sample colours (docs/plans/maps-2050.md 5.3 "layers and overlays"): passability, buildability and the fairness heat. Pure functions over the grids the
// model derives (cell classes, height bytes), so Node tests cover them; `OverlayLayer` draws the result over the terrain. RGBA floats, south-first, one per height sample.

import { CELL_CLIFF, CELL_FORCED_BLOCK, CELL_FORCED_OPEN, CELL_OPEN } from '@threat-command/mapkit';
import { DEFAULT_VIEW_STYLE, hexToRgb } from './viewStyle';
import type { EditorViewStyle } from './viewStyle';

export type OverlayMode = 'none' | 'passability' | 'buildability' | 'fairness';
export const OVERLAY_MODES: readonly OverlayMode[] = ['none', 'passability', 'buildability', 'fairness'];

export interface OverlayInput {
  samplesX: number;
  samplesY: number;
  border: number;
  /** One class per cell (`cellClasses`), south-first. */
  classes: Uint8Array;
  /** Runtime height bytes, south-first. */
  heights: Uint8Array;
  /** Start positions, world units. */
  starts: readonly (readonly [number, number])[];
}

type RGBA = readonly [number, number, number, number];
type RGB = readonly [number, number, number];
const NONE: RGBA = [0, 0, 0, 0];

/** The colours the overlays tint with (from the screens' theme, `EditorViewStyle`). */
export interface OverlayPalette {
  cliff: RGB; block: RGB; open: RGB; unbuildable: RGB;
  /** Start colours for the fairness heat, start 1 first. */
  starts: readonly RGB[];
  /** Overall strength, 0..1. */
  alpha: number;
}

const rgb = (hex: string, fallback: RGB): RGB => hexToRgb(hex) ?? fallback;

/** An overlay palette from a view style. */
export function overlayPalette(s: Readonly<EditorViewStyle>): OverlayPalette {
  return {
    cliff: rgb(s.passCliff, [0.91, 0.38, 0.3]), block: rgb(s.passBlock, [0.71, 0.3, 0.88]), open: rgb(s.passOpen, [0.3, 0.76, 0.48]), unbuildable: rgb(s.unbuildable, [0.91, 0.38, 0.3]),
    starts: s.players.map((p) => rgb(p, [0.8, 0.8, 0.8])), alpha: s.overlayAlpha,
  };
}

export const DEFAULT_OVERLAY_PALETTE: OverlayPalette = overlayPalette(DEFAULT_VIEW_STYLE);

/** Per cell class, the tint of the passability overlay. Painted overrides are a little stronger than derived cliffs, so an author sees their own strokes first. */
export function passColors(pal: OverlayPalette = DEFAULT_OVERLAY_PALETTE): Record<number, RGBA> {
  return {
    [CELL_OPEN]: NONE,
    [CELL_CLIFF]: [...pal.cliff, pal.alpha],
    [CELL_FORCED_BLOCK]: [...pal.block, Math.min(1, pal.alpha + 0.1)],
    [CELL_FORCED_OPEN]: [...pal.open, pal.alpha],
  };
}
export const PASS_COLORS: Record<number, RGBA> = passColors();
/** Which class wins where cells meet at a sample. */
const RANK: Record<number, number> = { [CELL_OPEN]: 0, [CELL_FORCED_OPEN]: 1, [CELL_CLIFF]: 2, [CELL_FORCED_BLOCK]: 3 };

/** Per sample, the strongest class among the (up to four) cells that share it. */
export function sampleClasses(classes: Uint8Array, samplesX: number, samplesY: number): Uint8Array {
  const cx = samplesX - 1;
  const cy = samplesY - 1;
  const out = new Uint8Array(samplesX * samplesY);
  for (let j = 0; j < samplesY; j++) {
    for (let i = 0; i < samplesX; i++) {
      let best = CELL_OPEN;
      for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]] as const) {
        const ci = i + di;
        const cj = j + dj;
        if (ci < 0 || cj < 0 || ci >= cx || cj >= cy) continue;
        const k = classes[cj * cx + ci] as number;
        if ((RANK[k] ?? 0) > (RANK[best] ?? 0)) best = k;
      }
      out[j * samplesX + i] = best;
    }
  }
  return out;
}

export function passabilityColors(o: OverlayInput, pal: OverlayPalette = DEFAULT_OVERLAY_PALETTE): Float32Array {
  const cls = sampleClasses(o.classes, o.samplesX, o.samplesY);
  const colors = passColors(pal);
  const out = new Float32Array(o.samplesX * o.samplesY * 4);
  for (let k = 0; k < cls.length; k++) out.set(colors[cls[k] as number] ?? NONE, k * 4);
  return out;
}

/** Cells a structure can stand on: open ground whose four corners differ by no more than `maxStep` height bytes (about the EA build slope). */
export function buildableCells(o: OverlayInput, maxStep = 4): Uint8Array {
  const cx = o.samplesX - 1;
  const cy = o.samplesY - 1;
  const out = new Uint8Array(cx * cy);
  for (let j = 0; j < cy; j++) {
    for (let i = 0; i < cx; i++) {
      if (o.classes[j * cx + i] !== CELL_OPEN) continue;
      const a = o.heights[j * o.samplesX + i] as number;
      const b = o.heights[j * o.samplesX + i + 1] as number;
      const c = o.heights[(j + 1) * o.samplesX + i] as number;
      const d = o.heights[(j + 1) * o.samplesX + i + 1] as number;
      if (Math.max(a, b, c, d) - Math.min(a, b, c, d) <= maxStep) out[j * cx + i] = 1;
    }
  }
  return out;
}

/** Ground a structure cannot stand on is tinted red; buildable ground is left clear. */
export function buildabilityColors(o: OverlayInput, pal: OverlayPalette = DEFAULT_OVERLAY_PALETTE): Float32Array {
  const ok = buildableCells(o);
  const cx = o.samplesX - 1;
  const cy = o.samplesY - 1;
  const out = new Float32Array(o.samplesX * o.samplesY * 4);
  for (let j = 0; j < o.samplesY; j++) {
    for (let i = 0; i < o.samplesX; i++) {
      let any = false;
      let all = true;
      for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]] as const) {
        const ci = i + di;
        const cj = j + dj;
        if (ci < 0 || cj < 0 || ci >= cx || cj >= cy) continue;
        any = true;
        if (ok[cj * cx + ci] !== 1) all = false;
      }
      if (any && !all) out.set([...pal.unbuildable, pal.alpha * 0.8], (j * o.samplesX + i) * 4);
    }
  }
  return out;
}

/** Hues of the starts (player 1, 2, ...) for the fairness heat: the default palette's player colours. */
export const START_HUES: readonly (readonly [number, number, number])[] = DEFAULT_OVERLAY_PALETTE.starts;

/** Each sample is tinted with the colour of the start nearest to it, fading with distance: where two tints meet is the fair line between them. */
export function fairnessColors(o: OverlayInput, fadeAt = 900, pal: OverlayPalette = DEFAULT_OVERLAY_PALETTE): Float32Array {
  const out = new Float32Array(o.samplesX * o.samplesY * 4);
  if (o.starts.length === 0) return out;
  for (let j = 0; j < o.samplesY; j++) {
    for (let i = 0; i < o.samplesX; i++) {
      const x = (i - o.border) * 10;
      const y = (j - o.border) * 10;
      let best = 0;
      let bestD = Infinity;
      o.starts.forEach((s, n) => { const d = Math.hypot(x - s[0], y - s[1]); if (d < bestD) { bestD = d; best = n; } });
      const hue = (pal.starts[best % Math.max(1, pal.starts.length)] ?? [0.8, 0.8, 0.8]) as RGB;
      // contour bands every 150 units make the distance readable
      const band = (Math.floor(bestD / 150) % 2 === 0 ? 0.62 : 0.45) * pal.alpha;
      const fade = Math.max(0.12, 1 - bestD / (fadeAt * 2));
      out.set([hue[0], hue[1], hue[2], band * fade], (j * o.samplesX + i) * 4);
    }
  }
  return out;
}

export function overlayColors(mode: OverlayMode, o: OverlayInput, pal: OverlayPalette = DEFAULT_OVERLAY_PALETTE): Float32Array | null {
  switch (mode) {
    case 'none': return null;
    case 'passability': return passabilityColors(o, pal);
    case 'buildability': return buildabilityColors(o, pal);
    case 'fairness': return fairnessColors(o, 900, pal);
  }
}
