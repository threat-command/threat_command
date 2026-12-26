// State hash writer (plan 5.5, decision D5): FNV-1a 32 over a canonical little-endian byte stream.
// Real implementation (phase 0 kernel); owner after phase 0: WP-A (docs/components/state-hash.md and vectors).

import type { HashWriter } from '../contracts';

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export interface DigestHashWriter extends HashWriter {
  /** The current hash as an unsigned 32-bit integer. */
  digest(): number;
}

/** FNV-1a 32 over a byte array. */
export function fnv1a32(bytes: Uint8Array): number {
  let h = FNV_OFFSET;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ (bytes[i] ?? 0), FNV_PRIME);
  return h >>> 0;
}

export function createHashWriter(): DigestHashWriter {
  // persist: transient - one hash writer's running value and scratch, used within one hash
  let h = FNV_OFFSET;
  const scratch = new DataView(new ArrayBuffer(8));
  const byte = (b: number): void => {
    h = Math.imul(h ^ (b & 0xff), FNV_PRIME);
  };
  const u32 = (v: number): void => {
    byte(v);
    byte(v >>> 8);
    byte(v >>> 16);
    byte(v >>> 24);
  };
  return {
    u8: byte,
    u32,
    i32: (v) => u32(v | 0),
    f64(v: number): void {
      scratch.setFloat64(0, v, true);
      for (let i = 0; i < 8; i++) byte(scratch.getUint8(i));
    },
    bool: (v) => byte(v ? 1 : 0),
    str(v: string): void {
      u32(v.length);
      for (let i = 0; i < v.length; i++) {
        const c = v.charCodeAt(i);
        byte(c);
        byte(c >>> 8);
      }
    },
    bytes(v: Uint8Array): void {
      for (let i = 0; i < v.length; i++) byte(v[i] ?? 0);
    },
    digest: () => h >>> 0,
  };
}
