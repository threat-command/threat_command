// Test-only RefPack encoder. It exists so every decoder branch has a fixture: literal runs, the three
// copy forms, 3- and 4-byte size headers and the skip-ulen bit. Not tuned for ratio.

export type RefPackForm = 'short' | 'int' | 'veryint';

export interface RefPackEncodeOptions {
  /** Restrict copy commands to one form. Default: the shortest form that fits. */
  form?: RefPackForm;
  /** Width of the size field(s): 3 bytes (0x10FB) or 4 bytes (0x90FB). Default 3. */
  sizeBytes?: 3 | 4;
  /** Set the 0x0100 bit: an extra size field precedes the uncompressed length and decoders must skip it. */
  skipUlen?: boolean;
  /** Longest literal-only block to emit, a multiple of 4 in 4..112. Default 112. */
  maxLiteralRun?: number;
}

const LIMITS: Record<RefPackForm, { minLen: number; maxLen: number; maxOff: number }> = {
  short: { minLen: 3, maxLen: 10, maxOff: 1023 },
  int: { minLen: 4, maxLen: 67, maxOff: 0x3fff },
  veryint: { minLen: 5, maxLen: 1028, maxOff: 0x1ffff },
};

function chooseForm(len: number, off: number, force: RefPackForm | undefined): { form: RefPackForm; len: number } | null {
  const forms: RefPackForm[] = force ? [force] : ['short', 'int', 'veryint'];
  for (const form of forms) {
    const l = LIMITS[form];
    if (off > l.maxOff) continue;
    const capped = force ? Math.min(len, l.maxLen) : len;
    if (capped < l.minLen || capped > l.maxLen) continue;
    return { form, len: capped };
  }
  return null;
}

/** The bare RefPack stream (no `EAR\0` wrapper). */
export function refpackEncode(data: Uint8Array, opts: RefPackEncodeOptions = {}): Uint8Array {
  const sizeBytes = opts.sizeBytes ?? 3;
  const maxLit = Math.min(112, Math.max(4, (opts.maxLiteralRun ?? 112) & ~3));
  const out: number[] = [];
  const putSize = (n: number): void => {
    for (let i = sizeBytes - 1; i >= 0; i--) out.push(Math.floor(n / 2 ** (8 * i)) & 0xff);
  };
  const type = 0x10fb | (sizeBytes === 4 ? 0x8000 : 0) | (opts.skipUlen ? 0x0100 : 0);
  out.push(type >> 8, type & 0xff);
  if (opts.skipUlen) putSize(data.length + 1); // the skipped field's value is irrelevant to the decoder
  putSize(data.length);

  const n = data.length;
  const heads = new Map<number, number[]>();
  const key = (i: number): number => (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
  const index = (i: number): void => {
    if (i + 2 >= n) return;
    const k = key(i);
    const list = heads.get(k);
    if (list) list.push(i);
    else heads.set(k, [i]);
  };

  let pos = 0;
  let litStart = 0;
  const flushLiterals = (): number => {
    // Emit literal-only blocks until at most 3 literals remain; return how many remain (they ride on the next command).
    while (pos - litStart > 3) {
      const take = Math.min(maxLit, ((pos - litStart) >> 2) << 2);
      out.push(0xe0 | ((take - 4) >> 2));
      for (let i = 0; i < take; i++) out.push(data[litStart + i]!);
      litStart += take;
    }
    return pos - litStart;
  };
  const takeLiterals = (r: number): void => {
    for (let i = 0; i < r; i++) out.push(data[litStart + i]!);
    litStart += r;
  };

  while (pos < n) {
    let best: { form: RefPackForm; len: number; off: number } | null = null;
    if (pos + 2 < n) {
      const cands = heads.get(key(pos));
      if (cands) {
        let tried = 0;
        for (let c = cands.length - 1; c >= 0 && tried < 64; c--, tried++) {
          const j = cands[c]!;
          const dist = pos - j;
          if (dist > 0x20000) break;
          let len = 0;
          while (len < 1028 && pos + len < n && data[j + len] === data[pos + len]) len++;
          const pick = chooseForm(len, dist - 1, opts.form);
          if (pick && (!best || pick.len > best.len)) best = { form: pick.form, len: pick.len, off: dist - 1 };
        }
      }
    }
    if (!best) {
      index(pos);
      pos++;
      continue;
    }
    const r = flushLiterals();
    const { form, len, off } = best;
    if (form === 'short') {
      out.push(((len - 3) << 2) | ((off >> 8) << 5) | r, off & 0xff);
    } else if (form === 'int') {
      out.push(0x80 | (len - 4), (r << 6) | (off >> 8), off & 0xff);
    } else {
      out.push(0xc0 | ((off >> 16) << 4) | (((len - 5) >> 8) << 2) | r, (off >> 8) & 0xff, off & 0xff, (len - 5) & 0xff);
    }
    takeLiterals(r);
    for (let i = 0; i < len; i++) index(pos + i);
    pos += len;
    litStart = pos;
  }
  const r = flushLiterals();
  out.push(0xfc | r);
  takeLiterals(r);
  return Uint8Array.from(out);
}

/** `tag` + NUL + u32 LE uncompressed size + payload: the EA wrapper CompressionManager recognises. */
export function eaWrap(tag: 'EAR' | 'ZL1' | 'ZL5' | 'ZL9' | 'NOX' | 'EAB' | 'EAH', uncompressedSize: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + payload.length);
  for (let i = 0; i < 3; i++) out[i] = tag.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, uncompressedSize, true);
  out.set(payload, 8);
  return out;
}

/** `EAR\0` wrapper around `refpackEncode(data)`. */
export function refpackWrap(data: Uint8Array, opts?: RefPackEncodeOptions): Uint8Array {
  return eaWrap('EAR', data.length, refpackEncode(data, opts));
}
