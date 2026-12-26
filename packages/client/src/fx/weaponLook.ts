// Owner: WP-A (Particles and FX). The weapon looks of the engine-generic FX set (2050 audit #2: every weapon drew the same yellow dash). Pure: no Babylon, so the shapes are tested on numbers.
//
// A tracer segment (`TracerDraw`, made by `fxList.ts`) carries a `look`; `expandTracer` turns it into the ribbons that draw that look, and `layerPixels` makes the small textures those ribbons use
// (the streak renderer uploads them). Everything is in sim space (x, y ground, z up); the renderer swaps to scene space.
//
//   bolt     a bullet: a thin streak that is brightest at its head, with a hot core                                     (rifle, machine gun, sniper, flak)
//   shell    a fat round with a glow around it                                                                          (cannon, artillery, bomb)
//   missile  a visible body with a glowing nose and an exhaust flare behind it (the smoke trail is a particle system)     (rocket, missile)
//   beam     a glowing beam, wide glow over a bright core, that thins and fades over its few ticks                      (laser)
//   flame    a stream from the nozzle that widens and cools from white-yellow through orange to red as it goes          (flamer)
//   pulse    expanding bands of distortion that thin as they spread                                                      (microwave, EMP)
import type { TracerDraw, TracerLook } from './types';

export type LookLayer = 'streak' | 'core' | 'glow' | 'body' | 'flame' | 'pulse';
export interface LookRibbonPoint { x: number; y: number; z: number; w: number; r: number; g: number; b: number; a: number }
export interface LookRibbon {
  layer: LookLayer;
  /** `additive` ribbons are added to the picture (their colour is already scaled by their alpha); `alpha` ribbons cover it. */
  blend: 'additive' | 'alpha';
  pts: LookRibbonPoint[];
}

/** The layers and their blend. */
export const LAYER_BLEND: Readonly<Record<LookLayer, LookRibbon['blend']>> = { streak: 'additive', core: 'additive', glow: 'additive', body: 'alpha', flame: 'additive', pulse: 'additive' };
export const LOOKS: readonly TracerLook[] = ['bolt', 'shell', 'missile', 'beam', 'flame', 'pulse'];

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [1, 1, 1];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** An additive ribbon point: the colour is scaled by the alpha, because an additive blend has no alpha of its own. */
function addPt(x: number, y: number, z: number, w: number, c: Rgb, a: number): LookRibbonPoint {
  const k = clamp01(a);
  return { x, y, z, w, r: c[0] * k, g: c[1] * k, b: c[2] * k, a: 1 };
}

/** The ribbons of a flame at `f` (0 at the nozzle, 1 at the tip): white-yellow, orange, then a dark red. */
export function flameColor(f: number): Rgb {
  const t = clamp01(f);
  return t < 0.35 ? mix([1, 0.96, 0.75], [1, 0.6, 0.16], t / 0.35) : mix([1, 0.6, 0.16], [0.66, 0.2, 0.08], (t - 0.35) / 0.65);
}
/** The width of a flame at `f`: a narrow nozzle that opens out to about 2.6 times the nominal width. */
export const flameWidth = (width: number, f: number): number => width * (0.4 + 2.2 * clamp01(f));

/** A beam holds full strength for this share of its life, then falls away to nothing over the rest (a pulse every 0.3 s then reads as one steady beam). */
export const BEAM_HOLD = 0.4;
/** The strength of a beam `life` (0 just fired, 1 gone) through its life: 1 while it holds, then a quadratic fall. */
export const beamFade = (life: number): number => (life <= BEAM_HOLD ? 1 : 1 - Math.pow((clamp01(life) - BEAM_HOLD) / (1 - BEAM_HOLD), 2));
/** Length and width of the hot spot at each end of a beam, in nominal widths. */
export const BEAM_CAP_LENGTH = 2.2;
export const BEAM_CAP_WIDTH = 3.6;

/** Length of the exhaust flare behind a missile body, in nominal widths. */
export const MISSILE_FLARE = 4.5;

/** The ribbons that draw one tracer segment. */
export function expandTracer(t: TracerDraw): LookRibbon[] {
  const color: Rgb = [t.r, t.g, t.b];
  const p0 = { x: t.x0, y: t.y0, z: t.z0 };
  const p1 = { x: t.x1, y: t.y1, z: t.z1 };
  const two = (layer: LookLayer, w0: number, w1: number, c0: Rgb, c1: Rgb, a0: number, a1: number): LookRibbon => ({
    layer, blend: LAYER_BLEND[layer],
    pts: LAYER_BLEND[layer] === 'additive'
      ? [addPt(p0.x, p0.y, p0.z, w0, c0, a0), addPt(p1.x, p1.y, p1.z, w1, c1, a1)]
      : [{ x: p0.x, y: p0.y, z: p0.z, w: w0, r: c0[0], g: c0[1], b: c0[2], a: a0 }, { x: p1.x, y: p1.y, z: p1.z, w: w1, r: c1[0], g: c1[1], b: c1[2], a: a1 }],
  });
  switch (t.look) {
    case 'bolt': {
      const hot = mix(color, WHITE, 0.7);
      return [two('streak', t.width * 1.3, t.width * 1.3, color, color, t.a, t.a), two('core', t.width * 0.45, t.width * 0.45, hot, hot, t.a, t.a)];
    }
    case 'shell': {
      const hot = mix(color, WHITE, 0.55);
      return [two('glow', t.width * 2.6, t.width * 2.6, color, color, 0.5 * t.a, 0.5 * t.a), two('streak', t.width, t.width, color, color, t.a, t.a), two('core', t.width * 0.5, t.width * 0.5, hot, hot, t.a, t.a)];
    }
    case 'missile': {
      const out: LookRibbon[] = [two('glow', t.width * 2.4, t.width * 2.4, color, color, 0.3 * t.a, 0.3 * t.a), two('body', t.width, t.width, color, color, t.a, t.a)];
      // the exhaust flare hangs behind the TAIL of the missile only: the first segment of a flight that is drawn as several
      if (t.f0 === 0) {
        const dx = p1.x - p0.x; const dy = p1.y - p0.y; const dz = p1.z - p0.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        const flare = t.width * MISSILE_FLARE;
        const tx = p0.x - (dx / len) * flare; const ty = p0.y - (dy / len) * flare; const tz = p0.z - (dz / len) * flare;
        const hot: Rgb = [1, 0.72, 0.3];
        out.push({ layer: 'streak', blend: 'additive', pts: [addPt(tx, ty, tz, t.width * 0.3, hot, t.a), addPt(p0.x, p0.y, p0.z, t.width * 1.15, hot, t.a)] });
      }
      return out;
    }
    case 'beam': {
      const fade = beamFade(t.life);
      const taper = 1 - 0.25 * t.life;
      const bright = mix(color, WHITE, 0.35);
      const out: LookRibbon[] = [two('glow', t.width * 2.4 * taper, t.width * 2.4 * taper, color, color, 0.7 * fade, 0.7 * fade), two('core', t.width * taper, t.width * taper, bright, bright, fade, fade)];
      // a hot spot where the beam leaves the muzzle and where it lands: a short fat ribbon along the beam's own line at each end
      const dx = p1.x - p0.x; const dy = p1.y - p0.y; const dz = p1.z - p0.z;
      const len = Math.hypot(dx, dy, dz);
      if (len > 1e-6) {
        const cap = Math.min(len / 2, t.width * BEAM_CAP_LENGTH);
        const ux = (dx / len) * cap; const uy = (dy / len) * cap; const uz = (dz / len) * cap;
        const w = t.width * BEAM_CAP_WIDTH;
        const spot = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): LookRibbon => ({ layer: 'glow', blend: 'additive', pts: [addPt(ax, ay, az, w, bright, 0.9 * fade), addPt(bx, by, bz, w, bright, 0.9 * fade)] });
        out.push(spot(p0.x, p0.y, p0.z, p0.x + ux, p0.y + uy, p0.z + uz), spot(p1.x - ux, p1.y - uy, p1.z - uz, p1.x, p1.y, p1.z));
      }
      return out;
    }
    case 'flame': {
      const thin = 1 - 0.9 * t.life * t.life;
      const aOf = (f: number): number => Math.pow(1 - clamp01(f), 0.6) * thin;
      const w0 = flameWidth(t.width, t.f0); const w1 = flameWidth(t.width, t.f1);
      return [
        two('glow', w0 * 1.8, w1 * 1.8, flameColor(t.f0), flameColor(t.f1), 0.3 * aOf(t.f0), 0.3 * aOf(t.f1)),
        two('flame', w0, w1, flameColor(t.f0), flameColor(t.f1), aOf(t.f0), aOf(t.f1)),
      ];
    }
    case 'pulse': {
      const aOf = (f: number): number => (1 - clamp01(f)) * (1 - t.life) * 0.8;
      return [two('pulse', t.width * (0.5 + 3 * t.f0), t.width * (0.5 + 3 * t.f1), color, color, aOf(t.f0), aOf(t.f1))];
    }
  }
}

// ---- the textures ----------------------------------------------------------------------------------------------------------------------------------------------

/** Pixel size of each layer's texture: u runs along the ribbon (x), v across it (y). */
export const LAYER_SIZE: Readonly<Record<LookLayer, readonly [number, number]>> = { streak: [64, 16], core: [32, 8], glow: [32, 32], body: [64, 16], flame: [64, 32], pulse: [64, 32] };

const smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number): number => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Value noise in 0..1 at (u, v) in lattice units. */
function noise(u: number, v: number): number {
  const x0 = Math.floor(u); const y0 = Math.floor(v);
  const fx = smooth(0, 1, u - x0); const fy = smooth(0, 1, v - y0);
  const a = hash(x0, y0); const b = hash(x0 + 1, y0); const c = hash(x0, y0 + 1); const d = hash(x0 + 1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/**
 * The RGBA pixels of a layer's texture (row 0 is `v` = 0). Additive layers are greyscale intensity (the ribbon's colour tints it); `body` is a missile seen from the side with its own shading
 * and an alpha silhouette: a pointed nose at the head (u = 1), a straight body, swept fins at the tail.
 */
export function layerPixels(layer: LookLayer): Uint8Array {
  const [w, h] = LAYER_SIZE[layer];
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const v = (y + 0.5) / h;
      const across = Math.abs(v * 2 - 1); // 0 on the axis, 1 at the edge
      let r = 0; let g = 0; let b = 0; let a = 255;
      switch (layer) {
        case 'streak': { const i = Math.pow(u, 2.2) * Math.pow(1 - across, 1.4); r = g = b = i * 255; break; }
        case 'core': { const i = Math.pow(1 - across, 0.6) * Math.min(1, u * 8, (1 - u) * 8); r = g = b = i * 255; break; }
        case 'glow': { const i = Math.pow(1 - across, 2.2) * Math.min(1, u * 6, (1 - u) * 6); r = g = b = i * 190; break; }
        case 'flame': {
          const n = noise(u * 9, v * 5) * 0.6 + noise(u * 21 + 7, v * 11) * 0.4;
          const i = Math.pow(1 - across, 1.1) * (0.55 + 0.9 * n) * (1 - 0.3 * u);
          r = g = b = clamp01(i) * 255;
          break;
        }
        case 'pulse': { const band = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 3); const i = band * band * Math.pow(1 - across, 0.8); r = g = b = i * 255; break; }
        case 'body': {
          // half-width of the silhouette at u: swept fins over the first sixth, the body, then a nose that closes to a point
          const half = u < 0.16 ? 0.95 - 3.4 * u : u < 0.8 ? 0.4 : 0.4 * (1 - smooth(0.8, 1, u));
          const inside = 1 - smooth(half - 0.06, half + 0.02, across);
          const fin = u < 0.16 && across > 0.42 ? 0.55 : 1; // the fins are darker than the body
          const shade = (1 - 0.35 * across) * fin;
          r = g = b = shade * 235;
          a = inside * 255;
          break;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = Math.round(r); out[o + 1] = Math.round(g); out[o + 2] = Math.round(b); out[o + 3] = Math.round(a);
    }
  }
  return out;
}
