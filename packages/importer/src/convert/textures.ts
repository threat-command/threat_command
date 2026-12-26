import { decodeDds, decodeTga, encodePng } from '@threat-command/formats';
import type { Deflate, RgbaImage } from '@threat-command/formats';
import type { ConvertedTexture } from '../contracts';

/** Lowercase texture key: file name without directories or extension (`Art\Textures\AVLeopard.tga` -> `avleopard`). */
export function textureKey(name: string): string {
  return name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').toLowerCase();
}

function decodeImage(vfsPath: string, bytes: Uint8Array): RgbaImage {
  const isDds = bytes.length >= 4 && bytes[0] === 0x44 && bytes[1] === 0x44 && bytes[2] === 0x53 && bytes[3] === 0x20;
  if (isDds || vfsPath.toLowerCase().endsWith('.dds')) return decodeDds(bytes);
  return decodeTga(bytes);
}

/**
 * Decode a TGA or DDS (by content, then by extension) and re-encode it as PNG. `name` is the texture
 * name as written in the W3D; `vfsPath` is where the bytes came from. Throws `ImageDecodeError` when
 * the image cannot be decoded; the pipeline records that as a failed texture.
 */
export function convertTexture(name: string, vfsPath: string, bytes: Uint8Array, deflate?: Deflate): ConvertedTexture {
  const img = decodeImage(vfsPath, bytes);
  const key = textureKey(name);
  const png = encodePng(img, deflate ? { deflate } : undefined);
  return { key, asset: `textures/${key}.png`, png, width: img.width, height: img.height, source: vfsPath };
}
