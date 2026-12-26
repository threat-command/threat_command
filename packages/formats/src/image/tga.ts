import { ImageDecodeError } from './types';
import type { RgbaImage } from './types';

/**
 * Decode a Targa file to RGBA8 with row 0 at the top. Supports types 1/2/3 (uncompressed
 * colour-mapped, truecolour, grey) and 9/10/11 (the RLE forms) at 8/15/16/24/32 bits, and
 * honours both origin bits of the image descriptor (bit 5: top-down, bit 4: right-to-left).
 * 16-bit truecolour is A1R5G5B5. A 32-bit image keeps its stored alpha channel.
 */
export function decodeTga(bytes: Uint8Array): RgbaImage {
  if (bytes.length < 18) throw new ImageDecodeError(`tga: ${bytes.length} bytes is shorter than the header`);
  const idLength = bytes[0] as number;
  const colourMapType = bytes[1] as number;
  const imageType = bytes[2] as number;
  const cmFirst = (bytes[3] as number) | ((bytes[4] as number) << 8);
  const cmLength = (bytes[5] as number) | ((bytes[6] as number) << 8);
  const cmBits = bytes[7] as number;
  const width = (bytes[12] as number) | ((bytes[13] as number) << 8);
  const height = (bytes[14] as number) | ((bytes[15] as number) << 8);
  const bpp = bytes[16] as number;
  const descriptor = bytes[17] as number;

  const rle = imageType >= 9;
  const base = rle ? imageType - 8 : imageType;
  if (base !== 1 && base !== 2 && base !== 3) throw new ImageDecodeError(`tga: unsupported image type ${imageType}`);
  if (width === 0 || height === 0) throw new ImageDecodeError(`tga: bad size ${width}x${height}`);
  if (base === 1) {
    if (colourMapType !== 1 || bpp !== 8) throw new ImageDecodeError(`tga: colour-mapped images need an 8-bit index and a colour map`);
  } else if (base === 2 && bpp !== 15 && bpp !== 16 && bpp !== 24 && bpp !== 32) {
    throw new ImageDecodeError(`tga: unsupported truecolour depth ${bpp}`);
  } else if (base === 3 && bpp !== 8 && bpp !== 16) {
    throw new ImageDecodeError(`tga: unsupported grey depth ${bpp}`);
  }

  // 16-bit pixels carry a 1-bit alpha only when the descriptor declares alpha bits.
  const hasAlphaBits = (descriptor & 0x0f) > 0;
  let pos = 18 + idLength;
  // Colour map -> RGBA palette.
  let palette: Uint8Array | undefined;
  if (colourMapType === 1) {
    const entryBytes = (cmBits + 7) >> 3;
    const size = cmLength * entryBytes;
    if (pos + size > bytes.length) throw new ImageDecodeError('tga: colour map is cut off');
    palette = new Uint8Array((cmFirst + cmLength) * 4);
    for (let i = 0; i < cmLength; i++) {
      const o = pos + i * entryBytes;
      palette.set(readTruecolour(bytes, o, cmBits, hasAlphaBits), (cmFirst + i) * 4);
    }
    pos += size;
  }

  const pixelBytes = (bpp + 7) >> 3;
  const count = width * height;
  const topDown = (descriptor & 0x20) !== 0;
  const rightToLeft = (descriptor & 0x10) !== 0;
  const out = new Uint8Array(count * 4);

  const put = (index: number, rgba: ArrayLike<number>) => {
    const row = Math.floor(index / width);
    let col = index - row * width;
    if (rightToLeft) col = width - 1 - col;
    const y = topDown ? row : height - 1 - row;
    const d = (y * width + col) * 4;
    out[d] = rgba[0] as number;
    out[d + 1] = rgba[1] as number;
    out[d + 2] = rgba[2] as number;
    out[d + 3] = rgba[3] as number;
  };
  const decodePixel = (o: number): ArrayLike<number> => {
    if (base === 1) {
      const idx = bytes[o] as number;
      if (!palette || idx * 4 + 3 >= palette.length) throw new ImageDecodeError(`tga: palette index ${idx} out of range`);
      return palette.subarray(idx * 4, idx * 4 + 4);
    }
    if (base === 3) {
      const v = bytes[o] as number;
      return [v, v, v, bpp === 16 ? (bytes[o + 1] as number) : 255];
    }
    return readTruecolour(bytes, o, bpp, hasAlphaBits);
  };

  if (!rle) {
    if (pos + count * pixelBytes > bytes.length) throw new ImageDecodeError('tga: pixel data is cut off');
    for (let i = 0; i < count; i++) put(i, decodePixel(pos + i * pixelBytes));
  } else {
    let i = 0;
    while (i < count) {
      if (pos >= bytes.length) throw new ImageDecodeError('tga: RLE data is cut off');
      const header = bytes[pos++] as number;
      const n = (header & 0x7f) + 1;
      if (header & 0x80) {
        if (pos + pixelBytes > bytes.length) throw new ImageDecodeError('tga: RLE run is cut off');
        const px = decodePixel(pos);
        pos += pixelBytes;
        for (let k = 0; k < n && i < count; k++) put(i++, px);
      } else {
        if (pos + n * pixelBytes > bytes.length) throw new ImageDecodeError('tga: RLE raw packet is cut off');
        for (let k = 0; k < n && i < count; k++) {
          put(i++, decodePixel(pos));
          pos += pixelBytes;
        }
      }
    }
  }
  return { width, height, data: out };
}

/** One truecolour pixel (15/16-bit A1R5G5B5, 24-bit BGR, 32-bit BGRA) as RGBA. */
function readTruecolour(bytes: Uint8Array, o: number, bits: number, hasAlphaBits: boolean): number[] {
  if (bits === 24) return [bytes[o + 2] as number, bytes[o + 1] as number, bytes[o] as number, 255];
  if (bits === 32) return [bytes[o + 2] as number, bytes[o + 1] as number, bytes[o] as number, bytes[o + 3] as number];
  const v = (bytes[o] as number) | ((bytes[o + 1] as number) << 8);
  const r = (v >> 10) & 31;
  const g = (v >> 5) & 31;
  const b = v & 31;
  return [(r << 3) | (r >> 2), (g << 3) | (g >> 2), (b << 3) | (b >> 2), bits === 16 && hasAlphaBits && (v & 0x8000) === 0 ? 0 : 255];
}
