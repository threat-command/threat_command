// Owner: render. GL internal formats as names and byte sizes, for the texture upload events of the flight recorder. An estimate for the log, not an allocation account: a driver may
// pad or repack. Unknown formats come out as hex with no size.

interface Plain { name: string; bpp: number }
interface Block { name: string; bw: number; bh: number; bytes: number }

const PLAIN: Record<number, Plain> = {
  0x1906: { name: 'ALPHA', bpp: 1 }, 0x1907: { name: 'RGB', bpp: 3 }, 0x1908: { name: 'RGBA', bpp: 4 }, 0x1909: { name: 'LUMINANCE', bpp: 1 }, 0x190a: { name: 'LUMINANCE_ALPHA', bpp: 2 },
  0x8051: { name: 'RGB8', bpp: 3 }, 0x8056: { name: 'RGBA4', bpp: 2 }, 0x8057: { name: 'RGB5_A1', bpp: 2 }, 0x8058: { name: 'RGBA8', bpp: 4 }, 0x8059: { name: 'RGB10_A2', bpp: 4 },
  0x8229: { name: 'R8', bpp: 1 }, 0x822b: { name: 'RG8', bpp: 2 }, 0x822d: { name: 'R16F', bpp: 2 }, 0x822e: { name: 'R32F', bpp: 4 }, 0x822f: { name: 'RG16F', bpp: 4 }, 0x8230: { name: 'RG32F', bpp: 8 },
  0x8232: { name: 'R8UI', bpp: 1 }, 0x8814: { name: 'RGBA32F', bpp: 16 }, 0x8815: { name: 'RGB32F', bpp: 12 }, 0x881a: { name: 'RGBA16F', bpp: 8 }, 0x881b: { name: 'RGB16F', bpp: 6 },
  0x8c3a: { name: 'R11F_G11F_B10F', bpp: 4 }, 0x8c41: { name: 'SRGB8', bpp: 3 }, 0x8c43: { name: 'SRGB8_ALPHA8', bpp: 4 }, 0x8d62: { name: 'RGB565', bpp: 2 }, 0x8d7c: { name: 'RGBA8UI', bpp: 4 },
  0x81a5: { name: 'DEPTH_COMPONENT16', bpp: 2 }, 0x81a6: { name: 'DEPTH_COMPONENT24', bpp: 4 }, 0x8cac: { name: 'DEPTH_COMPONENT32F', bpp: 4 }, 0x88f0: { name: 'DEPTH24_STENCIL8', bpp: 4 },
  0x8cad: { name: 'DEPTH32F_STENCIL8', bpp: 8 }, 0x84f9: { name: 'DEPTH_STENCIL', bpp: 4 }, 0x8d48: { name: 'STENCIL_INDEX8', bpp: 1 },
};

const BLOCK: Record<number, Block> = {
  0x83f0: { name: 'DXT1_RGB', bw: 4, bh: 4, bytes: 8 }, 0x83f1: { name: 'DXT1_RGBA', bw: 4, bh: 4, bytes: 8 }, 0x83f2: { name: 'DXT3', bw: 4, bh: 4, bytes: 16 }, 0x83f3: { name: 'DXT5', bw: 4, bh: 4, bytes: 16 },
  0x8e8c: { name: 'BC7', bw: 4, bh: 4, bytes: 16 }, 0x8e8d: { name: 'BC7_SRGB', bw: 4, bh: 4, bytes: 16 },
  0x9274: { name: 'ETC2_RGB8', bw: 4, bh: 4, bytes: 8 }, 0x9275: { name: 'ETC2_SRGB8', bw: 4, bh: 4, bytes: 8 }, 0x9278: { name: 'ETC2_RGBA8', bw: 4, bh: 4, bytes: 16 }, 0x9279: { name: 'ETC2_SRGB8_A8', bw: 4, bh: 4, bytes: 16 },
};
const ASTC: [number, number][] = [[4, 4], [5, 4], [5, 5], [6, 5], [6, 6], [8, 5], [8, 6], [8, 8], [10, 5], [10, 6], [10, 8], [10, 10], [12, 10], [12, 12]];
ASTC.forEach(([bw, bh], i) => {
  BLOCK[0x93b0 + i] = { name: `ASTC_${bw}x${bh}`, bw, bh, bytes: 16 };
  BLOCK[0x93d0 + i] = { name: `ASTC_${bw}x${bh}_SRGB`, bw, bh, bytes: 16 };
});

export function formatName(internalFormat: number): string {
  return PLAIN[internalFormat]?.name ?? BLOCK[internalFormat]?.name ?? `0x${internalFormat.toString(16)}`;
}

/** Bytes of one `w` x `h` image (no mips) in the format, or null if the format is not known. */
export function imageBytes(internalFormat: number, w: number, h: number): number | null {
  const p = PLAIN[internalFormat];
  if (p !== undefined) return w * h * p.bpp;
  const b = BLOCK[internalFormat];
  return b === undefined ? null : Math.ceil(w / b.bw) * Math.ceil(h / b.bh) * b.bytes;
}

/** Bytes of `levels` mip levels of a `w` x `h` image. */
export function chainBytes(internalFormat: number, w: number, h: number, levels: number): number | null {
  let total = 0;
  for (let l = 0; l < levels; l++) {
    const b = imageBytes(internalFormat, Math.max(1, w >> l), Math.max(1, h >> l));
    if (b === null) return null;
    total += b;
  }
  return total;
}
