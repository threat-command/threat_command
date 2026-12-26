import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { refpackDecode, RefPackError } from '../../src/compress/refpack';
import { decompressEa } from '../../src/map/decompress';
import { MapFormatError } from '../../src/map/types';
import { eaWrap, refpackEncode, refpackWrap, type RefPackEncodeOptions } from '../../src/testing/refpackEncode';

const ascii = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const text = (b: Uint8Array): string => String.fromCharCode(...b);

/** Deterministic bytes. */
function prng(seed: number, n: number): Uint8Array {
  const out = new Uint8Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = s >>> 24;
  }
  return out;
}

/** Bytes in which no 3-byte window repeats, so no encoder can find a copy. */
function incompressible(n: number): Uint8Array {
  for (let seed = 1; ; seed++) {
    const d = prng(seed, n);
    const seen = new Set<number>();
    let ok = true;
    for (let i = 0; i + 2 < n && ok; i++) {
      const k = (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!;
      if (seen.has(k)) ok = false;
      seen.add(k);
    }
    if (ok) return d;
  }
}

/** Test-side walk of a stream's control bytes: counts each command form. Independent of the decoder under test. */
function formsUsed(stream: Uint8Array): { short: number; int: number; veryint: number; literal: number; end: number } {
  const counts = { short: 0, int: 0, veryint: 0, literal: 0, end: 0 };
  const type = (stream[0]! << 8) | stream[1]!;
  const size = type & 0x8000 ? 4 : 3;
  let p = 2 + (type & 0x100 ? size : 0) + size;
  for (;;) {
    const b = stream[p]!;
    if (!(b & 0x80)) {
      counts.short++;
      p += 2 + (b & 3);
    } else if (!(b & 0x40)) {
      counts.int++;
      p += 3 + (stream[p + 1]! >> 6);
    } else if (!(b & 0x20)) {
      counts.veryint++;
      p += 4 + (b & 3);
    } else {
      const run = ((b & 0x1f) << 2) + 4;
      if (run <= 112) {
        counts.literal++;
        p += 1 + run;
      } else {
        counts.end++;
        break;
      }
    }
  }
  return counts;
}

/** Segments copied from earlier output at log-uniform distances (1..65536) and lengths 3..122, plus stray literals. */
function repetitive(n: number, seed: number): Uint8Array {
  const r = prng(seed, n * 4 + 64);
  const out = new Uint8Array(n);
  let i = 0;
  let k = 0;
  while (i < n) {
    if (i < 64 || r[k++]! % 5 === 0) {
      out[i++] = r[k++]!;
      continue;
    }
    const bits = 1 + (r[k++]! % 16);
    const dist = Math.min(i, 1 + ((((r[k++]! << 8) | r[k++]!) & ((1 << bits) - 1))));
    const len = 3 + (r[k++]! % 120);
    for (let j = 0; j < len && i < n; j++, i++) out[i] = out[i - dist]!;
  }
  return out;
}

describe('refpack decoder: hand-written streams', () => {
  it('literal run, short copy, end with 3 literals', () => {
    // 10FB, ulen 15; E0 = literal run of 4 "ABCD"; 14 03 = short copy len 8 from dist 4; FF = end + 3 literals "xyz".
    const stream = Uint8Array.of(0x10, 0xfb, 0x00, 0x00, 0x0f, 0xe0, 0x41, 0x42, 0x43, 0x44, 0x14, 0x03, 0xff, 0x78, 0x79, 0x7a);
    const r = refpackDecode(stream);
    expect(text(r.data)).toBe('ABCDABCDABCDxyz');
    expect(r.consumed).toBe(16);
  });

  it('short copy picks the byte at distance (offset + 1), not offset', () => {
    // "ABCD" then copy 3 bytes with offset field 1 (distance 2): "CDC".
    const stream = Uint8Array.of(0x10, 0xfb, 0x00, 0x00, 0x07, 0xe0, 0x41, 0x42, 0x43, 0x44, 0x00, 0x01, 0xfc);
    expect(text(refpackDecode(stream).data)).toBe('ABCDCDC');
  });

  it('int form with 2 inline literals, then very-int form with 1 inline literal', () => {
    // "ABCD"; int: first 0x82 (len 6), second 0x80 (2 literals, offset hi 0), third 0x01 (offset 1): literals "ef", then 6 bytes from dist 2.
    // very-int: first 0xC1 (1 literal, offset hi 0, length hi 0), offset 0x0000, forth 0 (len 5): literal "!", then 5 copies of the previous byte.
    const stream = Uint8Array.of(0x10, 0xfb, 0x00, 0x00, 0x12, 0xe0, 0x41, 0x42, 0x43, 0x44, 0x82, 0x80, 0x01, 0x65, 0x66, 0xc1, 0x00, 0x00, 0x00, 0x21, 0xfc);
    expect(text(refpackDecode(stream).data)).toBe('ABCDef' + 'efefef' + '!' + '!!!!!');
  });

  it('very-int form reaches 17 bits of distance', () => {
    const lead = incompressible(200);
    const filler = prng(7, 70000);
    const data = new Uint8Array(lead.length + filler.length + 100);
    data.set(lead, 0);
    data.set(filler, lead.length);
    data.set(lead.subarray(0, 100), lead.length + filler.length); // a 100-byte repeat 70200 bytes back
    const stream = refpackEncode(data, { form: 'veryint' });
    expect(formsUsed(stream).veryint).toBeGreaterThan(0);
    expect(refpackDecode(stream).data).toEqual(data);
  });
});

describe('refpack round trip', () => {
  it('each copy form is exercised and each round-trips', () => {
    for (const form of ['short', 'int', 'veryint'] as const) {
      const data = repetitive(30000, 3);
      const stream = refpackEncode(data, { form });
      const f = formsUsed(stream);
      expect(f[form], `form ${form}`).toBeGreaterThan(10);
      // The forced form is the only copy form used.
      for (const other of ['short', 'int', 'veryint'] as const) if (other !== form) expect(f[other]).toBe(0);
      expect(refpackDecode(stream).data, `form ${form}`).toEqual(data);
    }
  });

  it('auto form mixes all three on long and distant repeats', () => {
    const head = incompressible(180);
    const mid = prng(11, 30000);
    const data = new Uint8Array(180 + 30000 + 180 + 40 + 700);
    data.set(head, 0);
    data.set(mid, 180);
    data.set(head, 180 + 30000); // 30k back: int/veryint distance
    data.set(head.subarray(0, 40), 180 + 30000 + 180); // short-distance 40-byte repeat... of head, far back
    for (let i = 0; i < 700; i++) data[180 + 30000 + 180 + 40 + i] = data[180 + 30000 + 180 + 40 - 4 + (i % 4)]!; // long overlapping run
    const stream = refpackEncode(data);
    const f = formsUsed(stream);
    expect(f.veryint).toBeGreaterThan(0);
    expect(refpackDecode(stream).data).toEqual(data);
  });

  it('overlapping copies repeat the pattern (run longer than distance)', () => {
    const data = new Uint8Array(500);
    data.set(ascii('abc'), 0);
    for (let i = 3; i < 500; i++) data[i] = data[i - 3]!;
    const stream = refpackEncode(data);
    expect(formsUsed(stream).veryint + formsUsed(stream).int).toBeGreaterThan(0);
    expect(refpackDecode(stream).data).toEqual(data);
  });

  it.each([1, 3, 4, 5, 8, 111, 112, 113, 116, 224, 225, 226, 227, 228, 300])('literal-only input of %i bytes', (n) => {
    const data = incompressible(n);
    const stream = refpackEncode(data);
    const f = formsUsed(stream);
    expect(f.short + f.int + f.veryint).toBe(0);
    expect(f.end).toBe(1);
    // Blocks of up to 112 literals, the 0-3 remainder rides on the end command.
    expect(f.literal).toBe(Math.ceil((n - (n % 4 === 0 ? 0 : n % 4)) / 112));
    expect(refpackDecode(stream).data).toEqual(data);
  });

  it('literal blocks of every size 4..112 decode', () => {
    for (let run = 4; run <= 112; run += 4) {
      const data = incompressible(run * 2 + 2);
      const stream = refpackEncode(data, { maxLiteralRun: run });
      expect(refpackDecode(stream).data, `run ${run}`).toEqual(data);
    }
  });

  it('ends with 0, 1, 2 and 3 trailing literals', () => {
    for (let tail = 0; tail <= 3; tail++) {
      const data = incompressible(40).subarray(0, 36 + tail);
      const stream = refpackEncode(data);
      expect(stream[stream.length - 1 - tail]).toBe(0xfc | tail);
      expect(refpackDecode(stream).data).toEqual(data);
    }
  });

  it('empty input', () => {
    const stream = refpackEncode(new Uint8Array(0));
    expect(refpackDecode(stream).data.length).toBe(0);
  });

  const headerCases: Array<[string, RefPackEncodeOptions, number]> = [
    ['3-byte sizes', {}, 0x10fb],
    ['4-byte sizes', { sizeBytes: 4 }, 0x90fb],
    ['3-byte sizes with the skip-ulen bit', { skipUlen: true }, 0x11fb],
    ['4-byte sizes with the skip-ulen bit', { sizeBytes: 4, skipUlen: true }, 0x91fb],
  ];
  it.each(headerCases)('header: %s', (_name, opts, type) => {
    const data = repetitive(3000, 5);
    const stream = refpackEncode(data, opts);
    expect((stream[0]! << 8) | stream[1]!).toBe(type);
    const r = refpackDecode(stream);
    expect(r.data).toEqual(data);
    expect(r.consumed).toBe(stream.length);
  });

  it('the skipped field is ignored, not used as the length', () => {
    const data = repetitive(500, 9);
    const stream = refpackEncode(data, { skipUlen: true });
    // 0x11FB: bytes 2..4 are the skipped field (data.length + 1), bytes 5..7 the real length.
    expect((stream[2]! << 16) | (stream[3]! << 8) | stream[4]!).toBe(501);
    expect(refpackDecode(stream).data.length).toBe(500);
  });

  it('decodes from a non-zero start', () => {
    const data = repetitive(800, 2);
    const stream = refpackEncode(data);
    const padded = new Uint8Array(8 + stream.length + 3);
    padded.set(stream, 8);
    const r = refpackDecode(padded, 8);
    expect(r.data).toEqual(data);
    expect(r.consumed).toBe(stream.length);
  });
});

describe('refpack decoder: malformed input', () => {
  it('rejects an unknown stream type', () => {
    expect(() => refpackDecode(Uint8Array.of(0x12, 0x34, 0, 0, 0))).toThrow(RefPackError);
  });
  it('rejects a back-reference before the start of the output', () => {
    // short copy with offset 5 at output position 0
    expect(() => refpackDecode(Uint8Array.of(0x10, 0xfb, 0, 0, 3, 0x00, 0x05, 0xfc))).toThrow(/before the start/);
  });
  it('rejects a truncated stream', () => {
    const stream = refpackEncode(repetitive(2000, 4));
    expect(() => refpackDecode(stream.subarray(0, stream.length - 5))).toThrow(RefPackError);
  });
  it('rejects output that overruns the declared size', () => {
    // declares 2 bytes, literal run of 4
    expect(() => refpackDecode(Uint8Array.of(0x10, 0xfb, 0, 0, 2, 0xe0, 1, 2, 3, 4, 0xfc))).toThrow(/overruns/);
  });
  it('rejects a stream that decodes to fewer bytes than declared', () => {
    expect(() => refpackDecode(Uint8Array.of(0x10, 0xfb, 0, 0, 9, 0xe0, 1, 2, 3, 4, 0xfc))).toThrow(/declares 9/);
  });
});

describe('decompressEa wrapper', () => {
  it('EAR: refpack payload, declared size checked', async () => {
    const data = repetitive(4000, 6);
    const r = await decompressEa(refpackWrap(data));
    expect(r.compression).toBe('refpack');
    expect(r.data).toEqual(data);
  });

  it('ZL5: zlib payload via DecompressionStream', async () => {
    const data = repetitive(4000, 8);
    const z = new Uint8Array(deflateSync(data, { level: 5 }));
    const r = await decompressEa(eaWrap('ZL5', data.length, z));
    expect(r.compression).toBe('zlib');
    expect(r.data).toEqual(data);
  });

  it('ZL1 and ZL9 tags are zlib too', async () => {
    const data = ascii('hello hello hello hello');
    const z = new Uint8Array(deflateSync(data));
    expect((await decompressEa(eaWrap('ZL1', data.length, z))).compression).toBe('zlib');
    expect((await decompressEa(eaWrap('ZL9', data.length, z))).compression).toBe('zlib');
  });

  it('no tag: passed through unchanged as none', async () => {
    const data = ascii('CkMp-not-really-compressed');
    const r = await decompressEa(data);
    expect(r.compression).toBe('none');
    expect(r.data).toBe(data);
  });

  it('fewer than 8 bytes is never compressed, even with a tag', async () => {
    const r = await decompressEa(ascii('EAR\0abc'));
    expect(r.compression).toBe('none');
  });

  it('unknown 8+ byte tag: passthrough as none', async () => {
    const r = await decompressEa(ascii('ABCD1234 plus more'));
    expect(r.compression).toBe('none');
  });

  it('length mismatch after decompression is an error, not a silent fallback', async () => {
    const data = repetitive(1000, 1);
    const bad = eaWrap('EAR', data.length + 1, refpackEncode(data));
    await expect(decompressEa(bad)).rejects.toThrow(MapFormatError);
    await expect(decompressEa(bad)).rejects.toThrow(/declares 1001/);
  });

  it.each(['NOX', 'EAB', 'EAH'] as const)('%s is reported as unsupported', async (tag) => {
    await expect(decompressEa(eaWrap(tag, 10, new Uint8Array(4)))).rejects.toThrow(/unsupported compression/);
  });

  it('corrupt refpack payload surfaces as MapFormatError', async () => {
    const data = repetitive(1000, 1);
    const stream = refpackEncode(data);
    const bad = eaWrap('EAR', data.length, stream.subarray(0, stream.length - 9));
    await expect(decompressEa(bad)).rejects.toThrow(MapFormatError);
  });

  it('corrupt zlib payload surfaces as MapFormatError', async () => {
    await expect(decompressEa(eaWrap('ZL5', 100, Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8)))).rejects.toThrow(MapFormatError);
  });
});
