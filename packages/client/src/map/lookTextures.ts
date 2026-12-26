// Owner: WP-C (World look, UI importer, music and audio links). Skin PNGs to Babylon textures for the world look (cloud map, snow flake, water layers, sky box faces).
// The importer serves a texture as a PNG (`textures/<stem>.png`, `lookData.file`); the browser decodes it with `createImageBitmap` (no premultiplication, no colour conversion) and the
// pixels become a `RawTexture`, which is ready the moment the promise resolves (a `Texture` from a blob URL needs a loader extension and a load callback).
import { Constants, RawTexture } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import { lookData } from '../look/lookData';

export interface DecodedPng { width: number; height: number; data: Uint8ClampedArray }

export async function decodePngBytes(bytes: Uint8Array): Promise<DecodedPng> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bitmap.width, bitmap.height) : Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (ctx === null) throw new Error('no 2d context to decode a png');
  ctx.drawImage(bitmap, 0, 0);
  const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  bitmap.close();
  return { width: img.width, height: img.height, data: img.data };
}

export interface TextureOptions { wrap?: boolean; mipmaps?: boolean; invertY?: boolean }

export function rawTextureOf(scene: Scene, img: DecodedPng, opts: TextureOptions = {}): RawTexture {
  const mip = opts.mipmaps ?? true;
  const t = RawTexture.CreateRGBATexture(new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength), img.width, img.height, scene, mip, opts.invertY ?? false,
    mip ? Constants.TEXTURE_TRILINEAR_SAMPLINGMODE : Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
  const mode = opts.wrap === false ? Constants.TEXTURE_CLAMP_ADDRESSMODE : Constants.TEXTURE_WRAP_ADDRESSMODE;
  t.wrapU = mode;
  t.wrapV = mode;
  return t;
}

/** A skin texture by its pack path (`textures/tscloudmed.png`) as a texture, or null when the install lacks it or it cannot be decoded. */
export async function loadSkinTexture(scene: Scene, path: string | null, opts: TextureOptions = {}): Promise<RawTexture | null> {
  if (path === null) return null;
  const bytes = await lookData.file(path);
  if (bytes === null) return null;
  try { return rawTextureOf(scene, await decodePngBytes(bytes), opts); } catch { return null; }
}

const whites = new WeakMap<Scene, RawTexture>();

/**
 * A 1x1 white texture: the stand-in for a sampler a shader declares and no texture has been loaded for. One per scene, shared by every user and never disposed by them:
 * each map load used to make four of its own and nothing freed them, so a page that went from game to game kept four more textures for every game (docs/client/context-loss.md).
 */
export function whiteTexture(scene: Scene): RawTexture {
  const held = whites.get(scene);
  if (held !== undefined && held.getInternalTexture() !== null && scene.textures.includes(held)) return held;
  const t = RawTexture.CreateRGBATexture(new Uint8Array([255, 255, 255, 255]), 1, 1, scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE);
  whites.set(scene, t);
  return t;
}
