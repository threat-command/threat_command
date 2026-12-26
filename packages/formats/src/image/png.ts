import type { RgbaImage } from './types';

/** Must return a zlib stream (RFC 1950). */
export type Deflate = (zlibInput: Uint8Array) => Uint8Array;

// CRC-32 and Adler-32 are private on purpose: this file must not depend on files other work packages own.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: readonly Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = (CRC_TABLE[(c ^ (p[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  // 5552 is the largest n where 255*n*(n+1)/2 + (n+1)*65520 fits in 32 bits.
  for (let i = 0; i < data.length; ) {
    const end = Math.min(i + 5552, data.length);
    for (; i < end; i++) {
      a += data[i] as number;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Deterministic, no compression: a zlib stream made of stored deflate blocks. */
export function zlibStored(data: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(data.length / 65535));
  const out = new Uint8Array(2 + data.length + blocks * 5 + 4);
  const dv = new DataView(out.buffer);
  out[0] = 0x78; // CM=8 (deflate), 32K window
  out[1] = 0x01; // FLEVEL=0; (0x78*256 + 0x01) % 31 === 0
  let o = 2;
  for (let b = 0; b < blocks; b++) {
    const start = b * 65535;
    const len = Math.min(65535, data.length - start);
    out[o++] = b === blocks - 1 ? 1 : 0; // BFINAL, BTYPE=00 (stored)
    dv.setUint16(o, len, true);
    dv.setUint16(o + 2, ~len & 0xffff, true);
    o += 4;
    out.set(data.subarray(start, start + len), o);
    o += len;
  }
  dv.setUint32(o, adler32(data), false);
  return out;
}

const PNG_SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const TYPE_BYTES = (s: string) => Uint8Array.of(s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(2), s.charCodeAt(3));

function chunk(type: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + payload.length);
  const dv = new DataView(out.buffer);
  const t = TYPE_BYTES(type);
  dv.setUint32(0, payload.length, false);
  out.set(t, 4);
  out.set(payload, 8);
  dv.setUint32(8 + payload.length, crc32([t, payload]), false);
  return out;
}

/**
 * Encode 8-bit PNG. Colour type 2 (RGB) when every alpha is 255 and `dropOpaqueAlpha` (default true),
 * else colour type 6 (RGBA). Every scanline uses filter 0, so the bytes depend only on the pixels and
 * on the injected `deflate` (default `zlibStored`).
 */
export function encodePng(img: RgbaImage, opts?: { deflate?: Deflate; dropOpaqueAlpha?: boolean }): Uint8Array {
  const { width, height, data } = img;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new RangeError(`png: bad size ${width}x${height}`);
  if (data.length !== width * height * 4) throw new RangeError(`png: ${width}x${height} needs ${width * height * 4} bytes, got ${data.length}`);
  const deflate = opts?.deflate ?? zlibStored;
  let opaque = false;
  if (opts?.dropOpaqueAlpha ?? true) {
    opaque = true;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 255) {
        opaque = false;
        break;
      }
    }
  }
  const channels = opaque ? 3 : 4;
  const rowBytes = width * channels;
  const raw = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y++) {
    const dst = y * (rowBytes + 1);
    raw[dst] = 0; // filter: None
    if (channels === 4) {
      raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), dst + 1);
    } else {
      for (let x = 0; x < width; x++) {
        const s = (y * width + x) * 4;
        const d = dst + 1 + x * 3;
        raw[d] = data[s] as number;
        raw[d + 1] = data[s + 1] as number;
        raw[d + 2] = data[s + 2] as number;
      }
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width, false);
  dv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = opaque ? 2 : 6; // colour type
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // interlace
  const parts = [PNG_SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflate(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
