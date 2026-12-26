import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encodePng, zlibStored } from '../../src/image/png';

// --- an independent minimal PNG reader for the tests: stored deflate blocks only, filter type 0 only ---

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const v of bytes) {
    a = (a + v) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function inflateStored(z: Uint8Array): Uint8Array {
  expect(z[0]).toBe(0x78);
  expect(((z[0]! << 8) | z[1]!) % 31).toBe(0); // valid zlib header check bits
  const out: number[] = [];
  let o = 2;
  for (;;) {
    const header = z[o]!;
    expect(header & 6).toBe(0); // BTYPE = 00, stored
    const len = z[o + 1]! | (z[o + 2]! << 8);
    const nlen = z[o + 3]! | (z[o + 4]! << 8);
    expect(nlen).toBe(~len & 0xffff);
    for (let i = 0; i < len; i++) out.push(z[o + 5 + i]!);
    o += 5 + len;
    if (header & 1) break;
  }
  const result = Uint8Array.from(out);
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
  expect(dv.getUint32(o, false)).toBe(adler32(result));
  expect(o + 4).toBe(z.length);
  return result;
}

interface DecodedPng {
  width: number;
  height: number;
  bitDepth: number;
  colourType: number;
  chunks: string[];
  rgba: Uint8Array;
}

function decodePng(png: Uint8Array): DecodedPng {
  expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let o = 8;
  const chunks: string[] = [];
  let ihdr: Uint8Array | undefined;
  const idat: Uint8Array[] = [];
  while (o < png.length) {
    const len = dv.getUint32(o, false);
    const type = String.fromCharCode(...png.slice(o + 4, o + 8));
    const body = png.slice(o + 8, o + 8 + len);
    expect(dv.getUint32(o + 8 + len, false)).toBe(crc32(png.slice(o + 4, o + 8 + len))); // CRC covers type + data
    chunks.push(type);
    if (type === 'IHDR') ihdr = body;
    if (type === 'IDAT') idat.push(body);
    o += 12 + len;
  }
  expect(o).toBe(png.length);
  const h = new DataView(ihdr!.buffer, ihdr!.byteOffset, ihdr!.byteLength);
  const width = h.getUint32(0, false);
  const height = h.getUint32(4, false);
  const colourType = ihdr![9]!;
  expect(ihdr![10]).toBe(0);
  expect(ihdr![11]).toBe(0);
  expect(ihdr![12]).toBe(0);
  const raw = inflateStored(Uint8Array.from(idat.flatMap((c) => Array.from(c))));
  const channels = colourType === 2 ? 3 : 4;
  expect(raw.length).toBe(height * (1 + width * channels));
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (1 + width * channels)]).toBe(0); // filter 0 on every row
    for (let x = 0; x < width; x++) {
      const s = y * (1 + width * channels) + 1 + x * channels;
      rgba.set([raw[s]!, raw[s + 1]!, raw[s + 2]!, channels === 4 ? raw[s + 3]! : 255], (y * width + x) * 4);
    }
  }
  return { width, height, bitDepth: ihdr![8]!, colourType, chunks, rgba };
}

const opaque = Uint8Array.from([
  255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
  10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255,
]);

describe('png encoding', () => {
  it('writes colour type 2 (RGB) when every alpha is 255, with valid CRCs, IHDR and Adler-32', () => {
    const png = encodePng({ width: 3, height: 2, data: opaque });
    const d = decodePng(png);
    expect(d.width).toBe(3);
    expect(d.height).toBe(2);
    expect(d.bitDepth).toBe(8);
    expect(d.colourType).toBe(2);
    expect(d.chunks).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(Array.from(d.rgba)).toEqual(Array.from(opaque));
  });

  it('writes colour type 6 (RGBA) when any alpha differs from 255, or when dropOpaqueAlpha is false', () => {
    const translucent = opaque.slice();
    translucent[3] = 128;
    const a = decodePng(encodePng({ width: 3, height: 2, data: translucent }));
    expect(a.colourType).toBe(6);
    expect(Array.from(a.rgba)).toEqual(Array.from(translucent));
    const b = decodePng(encodePng({ width: 3, height: 2, data: opaque }, { dropOpaqueAlpha: false }));
    expect(b.colourType).toBe(6);
    expect(Array.from(b.rgba)).toEqual(Array.from(opaque));
  });

  it('is deterministic and has a fixed golden hash for a 3x2 image with stored zlib', () => {
    const one = encodePng({ width: 3, height: 2, data: opaque });
    const two = encodePng({ width: 3, height: 2, data: opaque });
    expect(Array.from(one)).toEqual(Array.from(two));
    expect(createHash('sha256').update(one).digest('hex')).toBe('a59e9eb5510131236d5ce72e130b4de4c23037707ab1ccb1a61fec1431eafae9');
    const translucent = opaque.slice();
    translucent[3] = 128;
    expect(createHash('sha256').update(encodePng({ width: 3, height: 2, data: translucent })).digest('hex')).toBe('a849a2986e33766c9ba41a6c995942d24461540c8199dd21274fc905f290cae1');
  });

  it('uses the injected deflate for the IDAT payload', () => {
    let seen = 0;
    const fake = (input: Uint8Array) => {
      seen = input.length;
      return zlibStored(input);
    };
    const png = encodePng({ width: 3, height: 2, data: opaque }, { deflate: fake });
    // 2 rows * (1 filter byte + 3 px * 3 channels)
    expect(seen).toBe(2 * (1 + 9));
    expect(decodePng(png).width).toBe(3);
  });

  it('rejects a buffer that does not match the size', () => {
    expect(() => encodePng({ width: 3, height: 2, data: new Uint8Array(5) })).toThrow(/needs/);
    expect(() => encodePng({ width: 0, height: 2, data: new Uint8Array(0) })).toThrow(/size/);
  });
});

describe('zlibStored', () => {
  it('splits data into 65535-byte stored blocks and ends with the Adler-32', () => {
    const data = Uint8Array.from({ length: 70000 }, (_, i) => (i * 7) & 255);
    const z = zlibStored(data);
    expect(z.length).toBe(2 + 70000 + 2 * 5 + 4);
    expect(Array.from(inflateStored(z))).toEqual(Array.from(data));
  });

  it('encodes empty input as one final empty block', () => {
    const z = zlibStored(new Uint8Array(0));
    expect(inflateStored(z)).toHaveLength(0);
    expect(z[2]).toBe(1);
  });

  it('matches the RFC 1950 Adler-32 of "Wikipedia" (0x11E60398)', () => {
    const z = zlibStored(Uint8Array.from('Wikipedia', (c) => c.charCodeAt(0)));
    const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
    expect(dv.getUint32(z.length - 4, false)).toBe(0x11e60398);
  });
});
