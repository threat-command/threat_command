import { encodePng } from '@threat-command/formats';

/** 8x8 magenta/black checker PNG, deterministic (stored zlib, RGB). */
export function missingTexturePng(): Uint8Array {
  const size = 8;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const magenta = ((x >> 1) + (y >> 1)) % 2 === 0;
      const o = (y * size + x) * 4;
      data[o] = magenta ? 255 : 0;
      data[o + 1] = 0;
      data[o + 2] = magenta ? 255 : 0;
      data[o + 3] = 255;
    }
  }
  return encodePng({ width: size, height: size, data });
}
