// SPDX-License-Identifier: GPL-3.0-or-later
// Derived from EA's GeneralsMD W3DAssetManager.cpp and colorspace.h (Command & Conquer Generals Zero Hour source, Copyright 2025 Electronic Arts Inc., GPL-3.0-or-later with additional terms).
// Modified: ported to TypeScript. See LICENSE and NOTICE.
// EA's house-colour ("team colour") remap, as pure functions with no Babylon and no DOM.
// Spec: GeneralsMD W3DAssetManager.cpp (Recolor_Mesh 1195-1230, Recolor_Texture_One_Time 662-698, Remap_Palette 619-659,
// remapAlphaTexture32Bit 570-611, remapPalette32Bit 518-537, Recolor_Vertex_Material 980-1003), colorspace.h (RGB_To_HSV, HSV_To_RGB)
// and W3DModelDraw.cpp replaceIndicatorColor (3212: only when OkToChangeModelColor; black = "no colour").
//
// EA computes in 32-bit floats; every intermediate here goes through Math.fround so results match bit for bit.
// A colour is a 24-bit 0xRRGGBB number.
import { f32 } from './floatMath';

export type HouseColor = number;

/** W3DAssetManager.cpp:407-410 `houseColorScale`: the 16 brightness steps of the ZHCD palette row. */
export const HOUSE_COLOR_SCALE = [255, 239, 223, 211, 195, 174, 167, 151, 135, 123, 107, 91, 79, 63, 47, 35] as const;
export const TEAM_COLOR_PALETTE_SIZE = 16;

/** Recolouring happens only when the draw module has OkToChangeModelColor and the colour is not black (`Create_Render_Obj`: `(color & 0xFFFFFF) != 0`). */
export function shouldRecolor(okToChangeModelColor: boolean, color: HouseColor | null): boolean {
  return okToChangeModelColor && color !== null && (color & 0xffffff) !== 0;
}

/** '#rrggbb' to 0xRRGGBB; null for anything else. */
export function parseHouseColor(hex: string | null | undefined): HouseColor | null {
  if (!hex) return null;
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  return m ? parseInt(m[1] as string, 16) : null;
}
export function houseColorHex(color: HouseColor): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** Recolor_Vertex_Material: ambient and diffuse both become the colour (the authored values are ignored). Components 0..1. */
export function houseColorMaterialColor(color: HouseColor): [number, number, number] {
  return [((color >> 16) & 0xff) / 255, ((color >> 8) & 0xff) / 255, (color & 0xff) / 255];
}

/** colorspace.h RGB_To_HSV: rgb 0..1, returns h in [0,360) (or -1 when undefined), s and v in 0..1. */
export function rgbToHsv(r: number, g: number, b: number): [h: number, s: number, v: number] {
  const max = Math.max(Math.max(r, g), b);
  const min = Math.min(Math.min(r, g), b);
  const v = max;
  const delta = f32(max - min);
  const s = max !== 0 ? f32(delta / max) : 0;
  if (s === 0) return [-1, s, v];
  let h: number;
  if (r === max) h = f32(f32(g - b) / delta);
  else if (g === max) h = f32(2 + f32(f32(b - r) / delta));
  else h = f32(4 + f32(f32(r - g) / delta));
  h = f32(h * 60);
  if (h < 0) h = f32(h + 360);
  return [h, s, v];
}

/** colorspace.h HSV_To_RGB. */
export function hsvToRgb(hIn: number, s: number, v: number): [number, number, number] {
  if (s === 0) return [v, v, v];
  let h = hIn;
  if (h === 360) h = 0;
  h = f32(h / 60);
  const i = Math.floor(h);
  const fr = f32(h - i);
  const p = f32(v * f32(1 - s));
  const q = f32(v * f32(1 - f32(s * fr)));
  const t = f32(v * f32(1 - f32(s * f32(1 - fr))));
  switch (i) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q]; // case 5 (HSV_To_RGB has no default; h is always in [0, 360) here)
  }
}

/** REAL_TO_INT of a non-negative float: truncation. */
function toByte(x: number): number {
  const n = Math.trunc(f32(x * 255));
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

/**
 * ZHCA remap (remapAlphaTexture32Bit with DO_HUE_SHIFT). For every pixel with `255 - alpha > 0` the hue becomes the house colour's hue and the
 * saturation is multiplied by the house colour's saturation (value is kept); then alpha is forced to 255 for every pixel. A grey house colour has
 * hue -1 and saturation 0, so masked pixels become grey. Returns a new RGBA array; the input is untouched.
 */
export function recolorZhcaRgba(rgba: Uint8Array | Uint8ClampedArray, color: HouseColor): Uint8Array {
  const out = new Uint8Array(rgba.length);
  const house = rgbToHsv(f32(((color >> 16) & 0xff) / 255), f32(((color >> 8) & 0xff) / 255), f32((color & 0xff) / 255));
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const r = rgba[i] as number, g = rgba[i + 1] as number, b = rgba[i + 2] as number, a = rgba[i + 3] as number;
    if (255 - a > 0) {
      const hsv = rgbToHsv(f32(r / 255), f32(g / 255), f32(b / 255));
      const [nr, ng, nb] = hsvToRgb(house[0], f32(hsv[1] * house[1]), hsv[2]);
      out[i] = toByte(nr); out[i + 1] = toByte(ng); out[i + 2] = toByte(nb);
    } else {
      out[i] = r; out[i + 1] = g; out[i + 2] = b;
    }
    out[i + 3] = 255;
  }
  return out;
}

/** Mask edge: the mask value (0..1, filtered) at and above which a texel takes the full recolour, and the fraction below which none. */
export const MASK_FULL = 0.4;
/**
 * Weight of the recolour for a filtered mask value: smoothstep(0, MASK_FULL, mask). At a distance mip the mask holds the paint's coverage (a panel with
 * trim: 0.5) and the albedo holds the matching mix of paint and grey, so the saturation already carries the coverage; a linear mix of orange and the house
 * colour would turn it pink. The recolour therefore goes to full weight once the mask passes MASK_FULL, with only the edges blended.
 */
export function maskWeight(mask: number): number {
  const t = Math.min(Math.max(mask / MASK_FULL, 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * Mask recolour (Skin 2050 team paint, decision T in docs/plans/skin2050-model-gaps.md): the ZHCA hue shift weighted by a
 * per-pixel mask in 0..1, on 8-bit sRGB values. `mask` 1 gives exactly what `recolorZhcaRgba` gives for a pixel of alpha 0
 * (and so does any mask from MASK_FULL up); `mask` 0 returns the input. In between, each channel is the linear mix of the two
 * by `maskWeight(mask)`, rounded. The fragment shader in houseColorMask.ts does the same sum in the GPU; this is its reference.
 */
export function recolorMaskRgb(r: number, g: number, b: number, mask: number, color: HouseColor): [number, number, number] {
  const m = maskWeight(mask);
  if (!(m > 0)) return [r, g, b];
  const z = recolorZhcaRgba(Uint8Array.of(r, g, b, 0), color);
  const mix = (a: number, c: number): number => (m === 1 ? c : Math.round(a + (c - a) * m));
  return [mix(r, z[0] as number), mix(g, z[1] as number), mix(b, z[2] as number)];
}

/**
 * ZHCD remap (Remap_Palette with doPaletteOnly, remapPalette32Bit): only the first 16 pixels of the top row are replaced, by
 * `houseColorScale[i]/255 * colour`, truncated per channel, alpha 255. Everything else is untouched. Returns a new RGBA array.
 */
export function recolorZhcdPalette(rgba: Uint8Array | Uint8ClampedArray, width: number, color: HouseColor): Uint8Array {
  const out = Uint8Array.from(rgba);
  const vr = f32(f32(((color >> 16) & 0xff) / 255) / 255);
  const vg = f32(f32(((color >> 8) & 0xff) / 255) / 255);
  const vb = f32(f32((color & 0xff) / 255) / 255);
  const n = Math.min(TEAM_COLOR_PALETTE_SIZE, width);
  for (let p = 0; p < n; p++) {
    const scale = HOUSE_COLOR_SCALE[p] as number;
    out[p * 4] = toByte(f32(scale * vr));
    out[p * 4 + 1] = toByte(f32(scale * vg));
    out[p * 4 + 2] = toByte(f32(scale * vb));
    out[p * 4 + 3] = 255;
  }
  return out;
}

/** Which texture remap a texture name asks for: names starting `ZHC` (case-insensitive); the fourth letter picks the mode (`A` alpha hue shift, `D` palette). */
export type TextureRemap = 'zhca' | 'zhcd' | 'none';
export function textureRemapFor(textureName: string): TextureRemap | null {
  const stem = (textureName.split('/').pop() ?? textureName).replace(/\.[^.]*$/, '');
  if (stem.slice(0, 3).toUpperCase() !== 'ZHC') return null;
  const c = stem.charAt(3).toUpperCase();
  return c === 'A' ? 'zhca' : c === 'D' ? 'zhcd' : 'none'; // other fourth letters: EA copies the texture unchanged
}

/** Mesh rule (Recolor_Mesh): the part of the name after the first '.' (or the whole name) starts with HOUSECOLOR, case-insensitive. */
export function isHouseColorMesh(meshName: string): boolean {
  const dot = meshName.indexOf('.');
  const after = dot >= 0 ? meshName.slice(dot + 1) : meshName;
  return after.slice(0, 10).toUpperCase() === 'HOUSECOLOR';
}
