// EA RefPack ("QFS") decoder. Spec: EA's GPL refdecode.cpp (REF_decode). Browser-safe, synchronous.

export class RefPackError extends Error {
  constructor(message: string, readonly offset: number) {
    super(message);
    this.name = 'RefPackError';
  }
}

/** Upper bound on the declared output size, to refuse absurd headers before allocating. */
const MAX_OUTPUT = 1 << 30;

export interface RefPackResult {
  data: Uint8Array;
  /** Bytes of `src` consumed, counted from `start`. */
  consumed: number;
}

/**
 * Decode one RefPack stream starting at `src[start]` (the 2-byte type word; the `EAR\0` + size wrapper is
 * not part of the stream). The output length comes from the stream's own header. Every read and every
 * back-reference is bounds-checked; malformed input throws `RefPackError`.
 */
export function refpackDecode(src: Uint8Array, start = 0): RefPackResult {
  let s = start;
  const need = (n: number): void => {
    if (s + n > src.length) throw new RefPackError(`refpack: input ends at ${src.length}, needed ${n} more bytes at ${s}`, s);
  };
  need(2);
  const type = (src[s]! << 8) | src[s + 1]!;
  s += 2;
  // The four headers EA's REF_is accepts.
  if (type !== 0x10fb && type !== 0x11fb && type !== 0x90fb && type !== 0x91fb) {
    throw new RefPackError(`refpack: bad stream type 0x${type.toString(16)}`, start);
  }
  const sizeBytes = type & 0x8000 ? 4 : 3;
  if (type & 0x100) {
    need(sizeBytes); // the skipped (compressed-size) field
    s += sizeBytes;
  }
  need(sizeBytes);
  let ulen = 0;
  for (let i = 0; i < sizeBytes; i++) ulen = ulen * 256 + src[s++]!;
  if (ulen > MAX_OUTPUT) throw new RefPackError(`refpack: declared size ${ulen} is too large`, start);
  const out = new Uint8Array(ulen);
  let d = 0;

  const literals = (n: number): void => {
    need(n);
    if (d + n > ulen) throw new RefPackError(`refpack: output overruns declared size ${ulen}`, s);
    for (let i = 0; i < n; i++) out[d++] = src[s++]!;
  };
  /** Copy `run` bytes from output index `from` (byte by byte: the ranges may overlap). */
  const copy = (from: number, run: number): void => {
    if (from < 0) throw new RefPackError(`refpack: back-reference before the start of the output (at output ${d})`, s);
    if (d + run > ulen) throw new RefPackError(`refpack: output overruns declared size ${ulen}`, s);
    for (let i = 0; i < run; i++) out[d++] = out[from++]!;
  };

  for (;;) {
    need(1);
    const first = src[s++]!;
    if (!(first & 0x80)) {
      // short form: 0-3 literals, then 3-10 bytes from up to 1024 back
      need(1);
      const second = src[s++]!;
      literals(first & 3);
      copy(d - 1 - (((first & 0x60) << 3) + second), ((first & 0x1c) >> 2) + 3);
    } else if (!(first & 0x40)) {
      // int form: 0-3 literals, then 4-67 bytes from up to 16384 back
      need(2);
      const second = src[s++]!;
      const third = src[s++]!;
      literals(second >> 6);
      copy(d - 1 - (((second & 0x3f) << 8) + third), (first & 0x3f) + 4);
    } else if (!(first & 0x20)) {
      // very-int form: 0-3 literals, then 5-1028 bytes from up to 131072 back
      need(3);
      const second = src[s++]!;
      const third = src[s++]!;
      const forth = src[s++]!;
      literals(first & 3);
      copy(d - 1 - ((((first & 0x10) >> 4) << 16) + (second << 8) + third), (((first & 0x0c) >> 2) << 8) + forth + 5);
    } else {
      const run = ((first & 0x1f) << 2) + 4; // literal run
      if (run <= 112) {
        literals(run);
      } else {
        literals(first & 3); // end, with 0-3 trailing literals
        break;
      }
    }
  }
  if (d !== ulen) throw new RefPackError(`refpack: decoded ${d} bytes but the header declares ${ulen}`, s);
  return { data: out, consumed: s - start };
}
