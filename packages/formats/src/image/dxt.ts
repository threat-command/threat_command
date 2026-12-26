import type { RgbaImage } from './types';

export type DxtFormat = 'dxt1' | 'dxt3' | 'dxt5';

/** Bytes per 4x4 block. */
export function dxtBlockBytes(format: DxtFormat): number {
  return format === 'dxt1' ? 8 : 16;
}

/** Bytes of one mip level of a block-compressed image. */
export function dxtLevelBytes(format: DxtFormat, width: number, height: number): number {
  return Math.max(1, (width + 3) >> 2) * Math.max(1, (height + 3) >> 2) * dxtBlockBytes(format);
}

function expand5(v: number): number {
  return (v << 3) | (v >> 2);
}
function expand6(v: number): number {
  return (v << 2) | (v >> 4);
}

/**
 * Decode the 8-byte colour block at `src[o]` into `palette` (4 RGBA entries).
 * `allowThreeColour` is true for DXT1 only: with c0 <= c1 entry 3 becomes transparent black and
 * entry 2 the midpoint. DXT3/DXT5 colour blocks always use the four-colour mode.
 */
function colourPalette(src: Uint8Array, o: number, allowThreeColour: boolean, palette: Uint8Array): void {
  const c0 = (src[o] as number) | ((src[o + 1] as number) << 8);
  const c1 = (src[o + 2] as number) | ((src[o + 3] as number) << 8);
  const r0 = expand5(c0 >> 11);
  const g0 = expand6((c0 >> 5) & 63);
  const b0 = expand5(c0 & 31);
  const r1 = expand5(c1 >> 11);
  const g1 = expand6((c1 >> 5) & 63);
  const b1 = expand5(c1 & 31);
  palette.set([r0, g0, b0, 255, r1, g1, b1, 255], 0);
  if (!allowThreeColour || c0 > c1) {
    palette.set([Math.floor((2 * r0 + r1) / 3), Math.floor((2 * g0 + g1) / 3), Math.floor((2 * b0 + b1) / 3), 255], 8);
    palette.set([Math.floor((r0 + 2 * r1) / 3), Math.floor((g0 + 2 * g1) / 3), Math.floor((b0 + 2 * b1) / 3), 255], 12);
  } else {
    palette.set([(r0 + r1) >> 1, (g0 + g1) >> 1, (b0 + b1) >> 1, 255], 8);
    palette.set([0, 0, 0, 0], 12);
  }
}

/** 8-value or 6-value interpolated alpha table of a DXT5 alpha block. */
function alphaTable(a0: number, a1: number): number[] {
  if (a0 > a1) {
    const t = [a0, a1];
    for (let i = 1; i <= 6; i++) t.push(Math.floor(((7 - i) * a0 + i * a1) / 7));
    return t;
  }
  const t = [a0, a1];
  for (let i = 1; i <= 4; i++) t.push(Math.floor(((5 - i) * a0 + i * a1) / 5));
  t.push(0, 255);
  return t;
}

/**
 * Decode a DXT1/3/5 level to RGBA8, row 0 = top. Partial edge blocks (sizes that are not a multiple of 4)
 * are clipped. `data` must hold at least `dxtLevelBytes(format, width, height)` bytes.
 */
export function decodeDxt(format: DxtFormat, data: Uint8Array, width: number, height: number): RgbaImage {
  const blocksX = Math.max(1, (width + 3) >> 2);
  const blocksY = Math.max(1, (height + 3) >> 2);
  const need = blocksX * blocksY * dxtBlockBytes(format);
  if (data.length < need) throw new RangeError(`${format}: ${width}x${height} needs ${need} bytes, got ${data.length}`);
  const out = new Uint8Array(width * height * 4);
  const palette = new Uint8Array(16);
  const alpha = new Uint8Array(16);
  let o = 0;
  for (let by = 0; by < blocksY; by++) {
    for (let bx = 0; bx < blocksX; bx++) {
      let colourAt = o;
      if (format === 'dxt3') {
        // 16 explicit 4-bit alphas, low nibble first.
        for (let i = 0; i < 8; i++) {
          const b = data[o + i] as number;
          alpha[i * 2] = (b & 15) * 17;
          alpha[i * 2 + 1] = (b >> 4) * 17;
        }
        colourAt = o + 8;
      } else if (format === 'dxt5') {
        const table = alphaTable(data[o] as number, data[o + 1] as number);
        // 16 three-bit indices packed little-endian into 6 bytes.
        let bitsLo = 0;
        let bitsHi = 0;
        for (let i = 0; i < 3; i++) bitsLo |= (data[o + 2 + i] as number) << (8 * i);
        for (let i = 0; i < 3; i++) bitsHi |= (data[o + 5 + i] as number) << (8 * i);
        for (let i = 0; i < 8; i++) alpha[i] = table[(bitsLo >> (3 * i)) & 7] as number;
        for (let i = 0; i < 8; i++) alpha[8 + i] = table[(bitsHi >> (3 * i)) & 7] as number;
        colourAt = o + 8;
      }
      colourPalette(data, colourAt, format === 'dxt1', palette);
      const idx = (data[colourAt + 4] as number) | ((data[colourAt + 5] as number) << 8) | ((data[colourAt + 6] as number) << 16) | ((data[colourAt + 7] as number) << 24);
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) break;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) break;
          const i = py * 4 + px;
          const p = ((idx >>> (2 * i)) & 3) * 4;
          const d = (y * width + x) * 4;
          out[d] = palette[p] as number;
          out[d + 1] = palette[p + 1] as number;
          out[d + 2] = palette[p + 2] as number;
          out[d + 3] = format === 'dxt1' ? (palette[p + 3] as number) : (alpha[i] as number);
        }
      }
      o += dxtBlockBytes(format);
    }
  }
  return { width, height, data: out };
}
