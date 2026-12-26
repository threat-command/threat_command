import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32 } from '../../src/binary/crc32';
import { zlibStored } from '../../src/image/png';
import { decodePng, encodePngRaw, inflateZlib, type RawImage } from '../../src/image/pngRaw';

// --- test-side PNG writer with real per-row filters (independent of the code under test) ---

const SIG = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);

function chunk(type: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, payload.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  dv.setUint32(8 + payload.length, crc32(out.subarray(4, 8 + payload.length)));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function ihdr(w: number, h: number, depth: number, colour: number, interlace = 0): Uint8Array {
  const b = new Uint8Array(13);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  b[8] = depth;
  b[9] = colour;
  b[12] = interlace;
  return b;
}

function paethRef(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Filter `rows` (pixel bytes, row 0 first) with a chosen filter per row, `bpp` bytes per pixel. */
function filterRows(rows: Uint8Array[], bpp: number, filters: number[]): Uint8Array {
  const out: number[] = [];
  rows.forEach((row, y) => {
    const f = filters[y % filters.length]!;
    out.push(f);
    for (let i = 0; i < row.length; i++) {
      const a = i >= bpp ? row[i - bpp]! : 0;
      const b = y > 0 ? rows[y - 1]![i]! : 0;
      const c = y > 0 && i >= bpp ? rows[y - 1]![i - bpp]! : 0;
      const pred = [0, a, b, (a + b) >> 1, paethRef(a, b, c)][f]!;
      out.push((row[i]! - pred) & 0xff);
    }
  });
  return Uint8Array.from(out);
}

function makePng(w: number, h: number, depth: number, colour: number, filtered: Uint8Array, opts: { interlace?: number; real?: boolean } = {}): Uint8Array {
  const z = opts.real ? new Uint8Array(deflateSync(filtered)) : zlibStored(filtered);
  return concat([SIG, chunk('IHDR', ihdr(w, h, depth, colour, opts.interlace ?? 0)), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))]);
}

function gradientRows(w: number, h: number, bpp: number): Uint8Array[] {
  return Array.from({ length: h }, (_, y) => Uint8Array.from({ length: w * bpp }, (_, i) => (i * 37 + y * 91 + ((i * y) % 13) * 5) & 0xff));
}

describe('encodePngRaw / decodePng round trip', () => {
  it('grey 8-bit', async () => {
    const img: RawImage = { width: 5, height: 3, channels: 1, bitDepth: 8, data: Uint8Array.from({ length: 15 }, (_, i) => i * 17) };
    const back = await decodePng(encodePngRaw(img));
    expect(back).toEqual(img);
  });

  it('grey+alpha 8-bit', async () => {
    const img: RawImage = { width: 4, height: 2, channels: 2, bitDepth: 8, data: Uint8Array.from({ length: 16 }, (_, i) => 255 - i * 9) };
    expect(await decodePng(encodePngRaw(img))).toEqual(img);
  });

  it('RGB 8-bit', async () => {
    const img: RawImage = { width: 3, height: 3, channels: 3, bitDepth: 8, data: Uint8Array.from({ length: 27 }, (_, i) => (i * 29) & 255) };
    expect(await decodePng(encodePngRaw(img))).toEqual(img);
  });

  it('RGBA 8-bit', async () => {
    const img: RawImage = { width: 6, height: 4, channels: 4, bitDepth: 8, data: Uint8Array.from({ length: 96 }, (_, i) => (i * 53 + 7) & 255) };
    expect(await decodePng(encodePngRaw(img))).toEqual(img);
  });

  it('RGBA 16-bit keeps values above 255', async () => {
    const data = Uint16Array.from({ length: 2 * 2 * 4 }, (_, i) => [0, 1, 255, 256, 257, 4660, 65534, 65535][i % 8]!);
    const img: RawImage = { width: 2, height: 2, channels: 4, bitDepth: 16, data };
    const png = encodePngRaw(img);
    const back = await decodePng(png);
    expect(back.bitDepth).toBe(16);
    expect(back.data).toBeInstanceOf(Uint16Array);
    expect(Array.from(back.data)).toEqual(Array.from(data));
    expect(Array.from(back.data)).toContain(4660);
  });

  it('grey 16-bit is stored big-endian', async () => {
    const img: RawImage = { width: 2, height: 1, channels: 1, bitDepth: 16, data: Uint16Array.of(0x1234, 0xabcd) };
    const png = encodePngRaw(img);
    // IHDR: bit depth 16, colour type 0
    expect(png[24]).toBe(16);
    expect(png[25]).toBe(0);
    // With the stored-block deflate default the raw rows are visible: filter byte, then 12 34 ab cd.
    const hex = Array.from(png, (b) => b.toString(16).padStart(2, '0')).join('');
    expect(hex).toContain('001234abcd');
    expect(Array.from((await decodePng(png)).data)).toEqual([0x1234, 0xabcd]);
  });

  it('a 16-bit grey height-style image up to 65535 round trips', async () => {
    const data = Uint16Array.from({ length: 7 * 5 }, (_, i) => (i * 1873) & 0xffff);
    const img: RawImage = { width: 7, height: 5, channels: 1, bitDepth: 16, data };
    expect(Array.from((await decodePng(encodePngRaw(img))).data)).toEqual(Array.from(data));
  });

  it('is deterministic and independent of the injected deflate for the pixels', async () => {
    const img: RawImage = { width: 9, height: 9, channels: 4, bitDepth: 8, data: Uint8Array.from({ length: 324 }, (_, i) => (i * 11) & 255) };
    expect(encodePngRaw(img)).toEqual(encodePngRaw(img));
    const deflated = encodePngRaw(img, { deflate: (b) => new Uint8Array(deflateSync(b)) });
    expect(deflated).not.toEqual(encodePngRaw(img));
    expect(await decodePng(deflated)).toEqual(img);
  });

  it('writes the colour type for each channel count', () => {
    const colour = (channels: 1 | 2 | 3 | 4): number =>
      encodePngRaw({ width: 1, height: 1, channels, bitDepth: 8, data: new Uint8Array(channels) })[25]!;
    expect([colour(1), colour(2), colour(3), colour(4)]).toEqual([0, 4, 2, 6]);
  });

  it('rejects data of the wrong length or type', () => {
    expect(() => encodePngRaw({ width: 2, height: 2, channels: 1, bitDepth: 8, data: new Uint8Array(3) })).toThrow(RangeError);
    expect(() => encodePngRaw({ width: 1, height: 1, channels: 1, bitDepth: 16, data: new Uint8Array(1) })).toThrow(/Uint16Array/);
    expect(() => encodePngRaw({ width: 0, height: 1, channels: 1, bitDepth: 8, data: new Uint8Array(0) })).toThrow(RangeError);
  });
});

describe('decodePng filters', () => {
  const names = ['None', 'Sub', 'Up', 'Average', 'Paeth'];
  it.each([0, 1, 2, 3, 4])('filter type %i (%s) reconstructs RGBA rows', async (f) => {
    const rows = gradientRows(7, 6, 4);
    const png = makePng(7, 6, 8, 6, filterRows(rows, 4, [f]));
    const img = await decodePng(png);
    expect(img.channels).toBe(4);
    expect(Array.from(img.data)).toEqual(rows.flatMap((r) => Array.from(r)));
    expect(names[f]).toBeDefined();
  });

  it('all five filter types mixed row by row, with a real deflate stream', async () => {
    const rows = gradientRows(11, 10, 3);
    const png = makePng(11, 10, 8, 2, filterRows(rows, 3, [0, 1, 2, 3, 4, 4, 3, 2, 1, 0]), { real: true });
    const img = await decodePng(png);
    expect(Array.from(img.data)).toEqual(rows.flatMap((r) => Array.from(r)));
  });

  it('filters work per byte for 16-bit pixels (bpp 8 for RGBA)', async () => {
    const rows = gradientRows(5, 5, 8); // 5 px x RGBA16 = 8 bytes each
    const png = makePng(5, 5, 16, 6, filterRows(rows, 8, [4, 3, 2, 1, 0]));
    const img = await decodePng(png);
    expect(img.bitDepth).toBe(16);
    const flat = rows.flatMap((r) => Array.from(r));
    const expected = Array.from({ length: flat.length / 2 }, (_, i) => (flat[i * 2]! << 8) | flat[i * 2 + 1]!);
    expect(Array.from(img.data)).toEqual(expected);
  });

  it('grey 8-bit with Sub and Paeth (bpp 1)', async () => {
    const rows = gradientRows(9, 4, 1);
    const img = await decodePng(makePng(9, 4, 8, 0, filterRows(rows, 1, [1, 4])));
    expect(img.channels).toBe(1);
    expect(Array.from(img.data)).toEqual(rows.flatMap((r) => Array.from(r)));
  });

  it('IDAT split over several chunks', async () => {
    const rows = gradientRows(4, 4, 4);
    const z = zlibStored(filterRows(rows, 4, [2]));
    const png = concat([SIG, chunk('IHDR', ihdr(4, 4, 8, 6)), chunk('IDAT', z.subarray(0, 10)), chunk('IDAT', z.subarray(10)), chunk('IEND', new Uint8Array(0))]);
    expect(Array.from((await decodePng(png)).data)).toEqual(rows.flatMap((r) => Array.from(r)));
  });
});

describe('decodePng rejects what it does not support', () => {
  const good = () => makePng(2, 2, 8, 6, filterRows(gradientRows(2, 2, 4), 4, [0]));
  it('bad signature', async () => {
    const png = good();
    png[1] = 0;
    await expect(decodePng(png)).rejects.toThrow(/signature/);
  });
  it('interlaced images', async () => {
    const png = makePng(2, 2, 8, 6, filterRows(gradientRows(2, 2, 4), 4, [0]), { interlace: 1 });
    await expect(decodePng(png)).rejects.toThrow(/interlaced/);
  });
  it('palette images', async () => {
    const png = makePng(2, 2, 8, 3, new Uint8Array(2 * 3));
    await expect(decodePng(png)).rejects.toThrow(/colour type 3/);
  });
  it('1-bit images', async () => {
    const png = makePng(8, 1, 1, 0, new Uint8Array(2));
    await expect(decodePng(png)).rejects.toThrow(/bit depth 1/);
  });
  it('a CRC mismatch', async () => {
    const png = good();
    png[20] ^= 0xff; // inside IHDR payload
    await expect(decodePng(png)).rejects.toThrow(/CRC/);
  });
  it('an unknown filter type', async () => {
    const f = filterRows(gradientRows(2, 2, 4), 4, [0]);
    f[0] = 9;
    await expect(decodePng(makePng(2, 2, 8, 6, f))).rejects.toThrow(/filter type 9/);
  });
  it('a pixel stream of the wrong length', async () => {
    await expect(decodePng(makePng(2, 2, 8, 6, new Uint8Array(5)))).rejects.toThrow(/inflated/);
  });
  it('a missing IDAT', async () => {
    const png = concat([SIG, chunk('IHDR', ihdr(1, 1, 8, 0)), chunk('IEND', new Uint8Array(0))]);
    await expect(decodePng(png)).rejects.toThrow(/IDAT/);
  });
  it('a truncated file', async () => {
    const png = good();
    await expect(decodePng(png.subarray(0, png.length - 20))).rejects.toThrow();
  });
});

describe('inflateZlib', () => {
  it('inflates a zlib stream', async () => {
    const data = Uint8Array.from({ length: 5000 }, (_, i) => (i * i) & 255);
    expect(await inflateZlib(new Uint8Array(deflateSync(data)))).toEqual(data);
  });
  it('inflates the stored-block streams the encoder writes', async () => {
    const data = Uint8Array.from({ length: 70000 }, (_, i) => i & 255); // more than one stored block
    expect(await inflateZlib(zlibStored(data))).toEqual(data);
  });
  it('rejects garbage', async () => {
    await expect(inflateZlib(Uint8Array.of(1, 2, 3, 4, 5))).rejects.toThrow();
  });
});
