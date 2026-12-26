import { describe, expect, it } from 'vitest';
import { adler32 } from '../../src/binary/adler32';
import { crc32 } from '../../src/binary/crc32';

const ascii = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

describe('crc32', () => {
  it('matches the standard check value for "123456789"', () => {
    expect(crc32(ascii('123456789'))).toBe(0xcbf43926);
  });
  it('is 0 for empty input', () => {
    expect(crc32(new Uint8Array(0))).toBe(0);
  });
  it('chains: crc32(b, crc32(a)) equals crc32(a+b)', () => {
    const a = ascii('12345');
    const b = ascii('6789');
    expect(crc32(b, crc32(a))).toBe(0xcbf43926);
  });
  it('matches the IEND chunk CRC every PNG carries', () => {
    expect(crc32(ascii('IEND'))).toBe(0xae426082);
  });
});

describe('adler32', () => {
  it('matches the known value for "Wikipedia"', () => {
    expect(adler32(ascii('Wikipedia'))).toBe(0x11e60398);
  });
  it('is 1 for empty input', () => {
    expect(adler32(new Uint8Array(0))).toBe(1);
  });
  it('chains across a split', () => {
    expect(adler32(ascii('pedia'), adler32(ascii('Wiki')))).toBe(0x11e60398);
  });
  it('stays correct past the 5552-byte overflow window (all 0xff, 20000 bytes)', () => {
    const data = new Uint8Array(20000).fill(0xff);
    // Independent reference: reduce modulo 65521 after every byte.
    let a = 1;
    let b = 0;
    for (const byte of data) {
      a = (a + byte) % 65521;
      b = (b + a) % 65521;
    }
    expect(adler32(data)).toBe(((b << 16) | a) >>> 0);
    expect(adler32(data)).not.toBe(0); // guards against a vacuous reference
  });
});
