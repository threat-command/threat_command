import { describe, expect, it } from 'vitest';
import { createHashWriter, fnv1a32 } from '../../src';

const enc = (s: string) => new TextEncoder().encode(s);

describe('FNV-1a 32', () => {
  // Published test vectors (Fowler/Noll/Vo, isthe.com/chongo/tech/comp/fnv).
  it('matches the published vectors', () => {
    expect(fnv1a32(enc(''))).toBe(0x811c9dc5);
    expect(fnv1a32(enc('a'))).toBe(0xe40c292c);
    expect(fnv1a32(enc('foobar'))).toBe(0xbf9cf968);
  });

  it('the streaming writer equals the one-shot hash over the same bytes', () => {
    const h = createHashWriter();
    h.bytes(enc('foo'));
    h.u8(0x62);
    h.u8(0x61);
    h.u8(0x72);
    expect(h.digest()).toBe(0xbf9cf968);
  });

  it('writes integers little-endian', () => {
    const h = createHashWriter();
    h.u32(0x04030201);
    expect(h.digest()).toBe(fnv1a32(new Uint8Array([1, 2, 3, 4])));
    const i = createHashWriter();
    i.i32(-2);
    expect(i.digest()).toBe(fnv1a32(new Uint8Array([0xfe, 0xff, 0xff, 0xff])));
  });

  it('writes floats as 8 IEEE bytes, little-endian, and distinguishes -0 from 0', () => {
    const h = createHashWriter();
    h.f64(1);
    expect(h.digest()).toBe(fnv1a32(new Uint8Array([0, 0, 0, 0, 0, 0, 0xf0, 0x3f])));
    const z = createHashWriter();
    z.f64(0);
    const nz = createHashWriter();
    nz.f64(-0);
    expect(nz.digest()).not.toBe(z.digest());
  });

  it('strings are length-prefixed, so concatenation boundaries matter', () => {
    const a = createHashWriter();
    a.str('ab');
    a.str('c');
    const b = createHashWriter();
    b.str('a');
    b.str('bc');
    expect(a.digest()).not.toBe(b.digest());
  });
});
