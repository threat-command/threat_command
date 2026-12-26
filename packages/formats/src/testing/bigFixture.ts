import type { ByteSource } from '../binary/byteSource';
import { memorySource } from '../binary/byteSource';
import { writeBig } from '../big/bigWriter';

export type BigFixtureFiles = Record<string, Uint8Array | string> | ReadonlyArray<{ path: string; data: Uint8Array | string }>;

/** Synthetic .big bytes from a path to content map (or an ordered list). Built in code; never EA data. */
export function bigBytes(files: BigFixtureFiles, opts?: { signature?: 'BIGF' | 'BIG4' }): Uint8Array {
  const list = Array.isArray(files)
    ? (files as ReadonlyArray<{ path: string; data: Uint8Array | string }>)
    : Object.entries(files as Record<string, Uint8Array | string>).map(([path, data]) => ({ path, data }));
  return writeBig(list, opts);
}

/** A ByteSource over synthetic .big bytes. */
export function bigSource(files: BigFixtureFiles, opts?: { signature?: 'BIGF' | 'BIG4' }): ByteSource {
  return memorySource(bigBytes(files, opts));
}

export interface SpySource extends ByteSource {
  /** every read in call order */
  readonly reads: ReadonlyArray<{ offset: number; length: number }>;
  /** sum of all requested lengths */
  readonly bytesRead: number;
  /** highest offset+length touched, 0 if nothing was read */
  readonly highWater: number;
}

/** Wraps a ByteSource and records every read, for random-access tests. */
export function spySource(inner: ByteSource): SpySource {
  const reads: { offset: number; length: number }[] = [];
  return {
    size: inner.size,
    reads,
    get bytesRead() {
      return reads.reduce((n, r) => n + r.length, 0);
    },
    get highWater() {
      return reads.reduce((n, r) => Math.max(n, r.offset + r.length), 0);
    },
    read(offset, length) {
      reads.push({ offset, length });
      return inner.read(offset, length);
    },
  };
}
