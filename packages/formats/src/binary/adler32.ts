const MOD = 65521;
// zlib's NMAX: the largest run that cannot overflow 32 bits before the modulo.
const NMAX = 5552;

/**
 * Adler-32 (RFC 1950, the zlib trailer). Chainable: `adler32(b, adler32(a))` equals
 * `adler32(concat(a, b))`. The empty input yields 1. Returns an unsigned 32-bit integer.
 */
export function adler32(data: Uint8Array, previous = 1): number {
  let a = previous & 0xffff;
  let b = (previous >>> 16) & 0xffff;
  let i = 0;
  while (i < data.length) {
    const end = Math.min(i + NMAX, data.length);
    for (; i < end; i++) {
      a += data[i]!;
      b += a;
    }
    a %= MOD;
    b %= MOD;
  }
  return ((b << 16) | a) >>> 0;
}
