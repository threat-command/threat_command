// A map preview's pixels (MK-9): each texture's colour, shaded by the slope of the ground under a light from the north-west, with water laid over. The colours come from the screens
// (the texture swatches' average colour, the theme's water). Pure, so Node tests check the shading and the water.
import { FLAT_WATER, seasonFlat } from '@threat-command/client/look/season';
import { seasonOf } from '@threat-command/packs';
import type { MapPreview } from '../api';

export type Rgb = readonly [number, number, number];

export interface PreviewColors {
  /** Colour per texture type id, 0..255 channels. */
  textures: Readonly<Record<string, Rgb>>;
  /** For a type with no colour, and for unpainted ground. */
  fallback: Rgb;
  water: Rgb;
}

/** The light's direction: from the north-west (up and to the left in the picture), 45 degrees above the horizon. */
const LIGHT = (() => { const v = [-1, -1, Math.SQRT2]; const l = Math.hypot(...v); return v.map((x) => x / l) as [number, number, number]; })();

/** Lambert shade of a pixel from its neighbours' heights: 1 on flat ground, more facing the light, less facing away. */
export function shadeAt(p: MapPreview, x: number, y: number): number {
  const at = (i: number, j: number): number => p.ground[Math.min(p.height - 1, Math.max(0, j)) * p.width + Math.min(p.width - 1, Math.max(0, i))] as number;
  // picture x is east, picture y is south; the height rises by dzdx per unit east and dzdy per unit south
  const dzdx = (at(x + 1, y) - at(x - 1, y)) / (2 * p.scale);
  const dzdy = (at(x, y + 1) - at(x, y - 1)) / (2 * p.scale);
  const n = [-dzdx, -dzdy, 1];
  const l = Math.hypot(n[0] as number, n[1] as number, 1);
  const dot = ((n[0] as number) * LIGHT[0] + (n[1] as number) * LIGHT[1] + LIGHT[2]) / l;
  const flat = LIGHT[2];
  return Math.min(1.45, Math.max(0.45, dot / flat));
}

/** Average of an RGBA buffer's opaque pixels (a texture swatch's colour). */
export function averageRgb(rgba: ArrayLike<number>): Rgb {
  let r = 0; let g = 0; let b = 0; let n = 0;
  for (let k = 0; k + 3 < rgba.length; k += 4) {
    if ((rgba[k + 3] as number) < 128) continue;
    r += rgba[k] as number; g += rgba[k + 1] as number; b += rgba[k + 2] as number; n++;
  }
  return n === 0 ? [128, 128, 128] : [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

export function previewPixels(p: MapPreview, c: PreviewColors): Uint8ClampedArray {
  const out = new Uint8ClampedArray(p.width * p.height * 4);
  const season = seasonOf(p.season);
  const water = season === 'summer' ? c.water : FLAT_WATER[season];
  const flat = p.textures.map((t) => seasonFlat(season, t, c.textures[t] ?? c.fallback));
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const k = y * p.width + x;
      const t = p.paint[k] as number;
      const base = (t === 255 ? undefined : flat[t]) ?? c.fallback;
      const s = shadeAt(p, x, y);
      let rgb: [number, number, number] = [base[0] * s, base[1] * s, base[2] * s];
      if (p.water[k] === 1) rgb = [rgb[0] * 0.3 + water[0] * 0.7, rgb[1] * 0.3 + water[1] * 0.7, rgb[2] * 0.3 + water[2] * 0.7];
      out[k * 4] = rgb[0]; out[k * 4 + 1] = rgb[1]; out[k * 4 + 2] = rgb[2]; out[k * 4 + 3] = 255;
    }
  }
  return out;
}
