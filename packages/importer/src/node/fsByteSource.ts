import { open } from 'node:fs/promises';
import type { ByteSource } from '@threat-command/formats';

export interface FsByteSource extends ByteSource {
  close(): Promise<void>;
}

/** A read-only random-access source over a file on disk. The file is opened `r` and never written. */
export async function fsByteSource(path: string): Promise<FsByteSource> {
  const handle = await open(path, 'r');
  let size: number;
  try {
    size = (await handle.stat()).size;
  } catch (e) {
    await handle.close();
    throw e;
  }
  return {
    size,
    async read(offset, length) {
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset + length > size) {
        throw new RangeError(`read out of bounds: offset=${offset} length=${length} size=${size}`);
      }
      const buf = new Uint8Array(length);
      let done = 0;
      while (done < length) {
        const { bytesRead } = await handle.read(buf, done, length - done, offset + done);
        if (bytesRead === 0) throw new RangeError(`short read: wanted ${length} bytes at ${offset}, file ended after ${done}`);
        done += bytesRead;
      }
      return buf;
    },
    close: () => handle.close(),
  };
}
