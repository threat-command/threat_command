/** Random-access, read-only byte source. Browser-safe (no Node imports). */
export interface ByteSource {
  readonly size: number;
  /** Resolves exactly `length` bytes or rejects (RangeError) if out of bounds. */
  read(offset: number, length: number): Promise<Uint8Array>;
}

function checkRange(size: number, offset: number, length: number): void {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0) {
    throw new RangeError(`invalid read range: offset=${offset} length=${length}`);
  }
  if (offset + length > size) {
    throw new RangeError(`read out of bounds: offset=${offset} length=${length} size=${size}`);
  }
}

/** A source over an in-memory buffer. Reads return copies, so callers may mutate them. */
export function memorySource(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.length,
    async read(offset, length) {
      checkRange(bytes.length, offset, length);
      return bytes.slice(offset, offset + length);
    },
  };
}

export interface BlobLike {
  readonly size: number;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

/** A source over a Blob-like object: File, Blob, FileSystemFileHandle.getFile(). */
export function blobSource(blob: BlobLike): ByteSource {
  return {
    size: blob.size,
    async read(offset, length) {
      checkRange(blob.size, offset, length);
      const buf = await blob.slice(offset, offset + length).arrayBuffer();
      if (buf.byteLength !== length) {
        throw new RangeError(`short read: wanted ${length} bytes, got ${buf.byteLength}`);
      }
      return new Uint8Array(buf);
    },
  };
}
