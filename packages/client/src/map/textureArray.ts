// Terrain texture slots as one 2D texture array (Milestone 3 plan 6.5, "Texture slots").
//
// An array layer needs equal sizes, so every slot image is resized (bilinear) to the largest slot image, capped at
// `maxSize`. A slot with no image gets a magenta/black checker so a missing texture is obvious, never silent.
import { RawTexture2DArray, type Scene } from '@babylonjs/core';
import type { RgbaImage } from '@threat-command/formats';

export const DEFAULT_MAX_LAYER = 1024;

export interface PackedLayers {
  /** Layer edge in pixels. */
  size: number;
  layers: number;
  /** RGBA8, layer after layer, each size x size, row 0 = top (image up is the +v... see terrainMaterial). */
  data: Uint8Array;
  /** Slots that had no image and show the checker. */
  missing: number[];
}

/** Bilinear resize of an RGBA8 image; pixel centres are aligned, edges clamp. Same size returns a copy. */
export function resizeRgba(src: RgbaImage, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  if (src.width === width && src.height === height) { out.set(src.data.subarray(0, out.length)); return out; }
  const sx = src.width / width;
  const sy = src.height / height;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(Math.max((y + 0.5) * sy - 0.5, 0), src.height - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(y0 + 1, src.height - 1);
    const wy = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(Math.max((x + 0.5) * sx - 0.5, 0), src.width - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(x0 + 1, src.width - 1);
      const wx = fx - x0;
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = src.data[(y0 * src.width + x0) * 4 + c]! * (1 - wx) + src.data[(y0 * src.width + x1) * 4 + c]! * wx;
        const bottom = src.data[(y1 * src.width + x0) * 4 + c]! * (1 - wx) + src.data[(y1 * src.width + x1) * 4 + c]! * wx;
        out[o + c] = Math.round(top * (1 - wy) + bottom * wy);
      }
    }
  }
  return out;
}

/** Magenta/black checker, 8 squares across. */
export function checkerPixels(size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const cell = Math.max(1, Math.floor(size / 8));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const on = ((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 0;
      const o = (y * size + x) * 4;
      out[o] = on ? 255 : 0; out[o + 1] = 0; out[o + 2] = on ? 255 : 0; out[o + 3] = 255;
    }
  }
  return out;
}

export function packTextureLayers(slots: readonly (RgbaImage | null)[], maxSize: number = DEFAULT_MAX_LAYER): PackedLayers {
  let size = 0;
  for (const s of slots) if (s) size = Math.max(size, s.width, s.height);
  size = Math.min(size > 0 ? size : 64, maxSize);
  const layers = Math.max(1, slots.length);
  const data = new Uint8Array(size * size * 4 * layers);
  const missing: number[] = [];
  for (let i = 0; i < layers; i++) {
    const img = slots[i];
    const px = img ? resizeRgba(img, size, size) : checkerPixels(size);
    if (!img) missing.push(i);
    data.set(px, i * size * size * 4);
  }
  return { size, layers, data, missing: slots.length === 0 ? [] : missing };
}

/** Uploads the packed layers as a mip-mapped, repeating, anisotropic RGBA8 texture array. */
export function createTerrainTextureArray(scene: Scene, packed: PackedLayers): RawTexture2DArray {
  // Babylon format 5 = RGBA, sampling mode 3 = TRILINEAR (linear, mip linear)
  const tex = new RawTexture2DArray(packed.data, packed.size, packed.size, packed.layers, 5, scene, true, false, 3);
  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.anisotropicFilteringLevel = 8;
  return tex;
}
