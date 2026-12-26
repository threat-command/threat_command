import { describe, expect, it } from 'vitest';
import { ByteReader } from '../../src/binary/reader';
import { decodeUtf8, encodeUtf8 } from '../../src/binary/text';
import { ByteWriter } from '../../src/binary/writer';

describe('ByteReader', () => {
  it('reads each integer width with the right endianness', () => {
    const r = new ByteReader(Uint8Array.from([1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 1, 2, 0xff]));
    expect(r.u32le()).toBe(0x04030201);
    expect(r.u32be()).toBe(0x01020304);
    expect(r.u16le()).toBe(0x0201);
    expect(r.u16be()).toBe(0x0102);
    expect(r.u8()).toBe(255);
    expect(r.remaining).toBe(0);
  });
  it('honours a subarray offset into a larger buffer', () => {
    const big = Uint8Array.from([9, 9, 7, 0, 0, 0, 9]);
    const r = new ByteReader(big.subarray(2, 6));
    expect(r.u32le()).toBe(7);
  });
  it('throws RangeError instead of reading past the end', () => {
    const r = new ByteReader(Uint8Array.from([1, 2, 3]));
    expect(() => r.u32le()).toThrow(RangeError);
    expect(r.pos).toBe(0);
    expect(() => r.seek(4)).toThrow(RangeError);
  });
  it('tag4 reads four ASCII chars and bytesView is a window, not a copy', () => {
    const src = Uint8Array.from([66, 73, 71, 70, 5, 6]);
    const r = new ByteReader(src);
    expect(r.tag4()).toBe('BIGF');
    const v = r.bytesView(2);
    expect(Array.from(v)).toEqual([5, 6]);
    expect(v.buffer).toBe(src.buffer);
  });
});

describe('ByteWriter', () => {
  it('round-trips through ByteReader across a buffer growth', () => {
    const w = new ByteWriter(16);
    for (let i = 0; i < 100; i++) w.u32le(i).u32be(i * 3);
    w.ascii('end').u8(0);
    const out = w.toUint8Array();
    expect(out.length).toBe(100 * 8 + 4);
    const r = new ByteReader(out);
    for (let i = 0; i < 100; i++) {
      expect(r.u32le()).toBe(i);
      expect(r.u32be()).toBe(i * 3);
    }
    expect(r.tag4()).toBe('end\0');
  });
  it('bytes() and ascii() that force a growth land in the new buffer', () => {
    const w = new ByteWriter(16);
    w.u8(1);
    w.bytes(new Uint8Array(40).fill(7));
    w.ascii('z'.repeat(100));
    const out = w.toUint8Array();
    expect(out).toHaveLength(141);
    expect(out[0]).toBe(1);
    expect(out.subarray(1, 41).every((b) => b === 7)).toBe(true);
    expect(out.subarray(41).every((b) => b === 0x7a)).toBe(true);
  });
  it('patches a u32 in place', () => {
    const w = new ByteWriter();
    w.u32le(0).u32be(0);
    w.patchU32le(0, 0xdeadbeef);
    w.patchU32be(4, 0xdeadbeef);
    expect(Array.from(w.toUint8Array())).toEqual([0xef, 0xbe, 0xad, 0xde, 0xde, 0xad, 0xbe, 0xef]);
  });
});

describe('utf8', () => {
  it('round-trips 1-, 2-, 3- and 4-byte sequences and matches known bytes', () => {
    const s = 'aé€\u{1f600}';
    const bytes = encodeUtf8(s);
    expect(Array.from(bytes)).toEqual([0x61, 0xc3, 0xa9, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x98, 0x80]);
    expect(decodeUtf8(bytes)).toBe(s);
  });
  it('replaces an invalid byte with U+FFFD instead of throwing', () => {
    expect(decodeUtf8(Uint8Array.from([0x41, 0xff, 0x42]))).toBe('A�B');
  });
});
