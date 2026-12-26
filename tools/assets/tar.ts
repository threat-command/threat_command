// The archive container of the 2050 asset release (docs/tools/assets-release.md). Plain USTAR, written and read here with no dependency:
// regular files only, names of ASCII letters, digits, `.`, `_`, `-` and `/` up to 100 bytes, no prefix field, zero owner and mtime, so the same
// inputs give the same bytes. Archives are not compressed: the blobs are already KTX2, GLB and Ogg.
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';

export const BLOCK = 512;
const CHUNK = 1 << 20;
const MAX_SIZE = 8 ** 11 - 1; // the 11 octal digits of the size field
const NAME = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

export class TarError extends Error {
  override name = 'TarError';
}

export interface TarSource {
  /** The name inside the archive. */
  name: string;
  /** The file to copy in. Its size must still be `size` when it is read. */
  from: string;
  size: number;
}

export interface TarEntry {
  name: string;
  size: number;
  /** Streams the body in order. Call it at most once, inside the `readTar` callback. */
  read(onChunk: (chunk: Buffer) => void | Promise<void>): Promise<void>;
}

/** A name is safe when it is relative, has no empty, `.` or `..` segment, and only uses the characters above. */
export function assertTarName(name: string): void {
  if (Buffer.byteLength(name, 'utf8') > 100 || !NAME.test(name) || name.split('/').some((s) => s === '.' || s === '..')) {
    throw new TarError(`not a tar name this tool writes: ${JSON.stringify(name)}`);
  }
}

function writeOctal(buf: Buffer, off: number, len: number, n: number): void {
  buf.write(`${n.toString(8).padStart(len - 1, '0')}\0`, off, 'ascii');
}

export function tarHeader(name: string, size: number): Buffer {
  assertTarName(name);
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_SIZE) throw new TarError(`${name}: size ${size} is out of range for a tar header`);
  const h = Buffer.alloc(BLOCK);
  h.write(name, 0, 'ascii');
  writeOctal(h, 100, 8, 0o644);
  writeOctal(h, 108, 8, 0);
  writeOctal(h, 116, 8, 0);
  writeOctal(h, 124, 12, size);
  writeOctal(h, 136, 12, 0);
  h.fill(0x20, 148, 156); // the checksum counts the field as spaces
  h[156] = 0x30; // '0': a regular file
  h.write('ustar\0', 257, 'ascii');
  h.write('00', 263, 'ascii');
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return h;
}

async function writeAll(fh: FileHandle, buf: Uint8Array): Promise<void> {
  let off = 0;
  while (off < buf.length) {
    const { bytesWritten } = await fh.write(buf, off, buf.length - off);
    off += bytesWritten;
  }
}

/** Writes the archive to `outPath` (created or truncated) and returns its size and SHA-256 as written. */
export async function writeTar(outPath: string, sources: readonly TarSource[]): Promise<{ bytes: number; sha256: string }> {
  const fh = await open(outPath, 'w');
  const hash = createHash('sha256');
  let bytes = 0;
  const put = async (buf: Uint8Array): Promise<void> => {
    hash.update(buf);
    await writeAll(fh, buf);
    bytes += buf.length;
  };
  try {
    for (const s of sources) {
      await put(tarHeader(s.name, s.size));
      const rf = await open(s.from, 'r');
      try {
        const buf = Buffer.alloc(Math.min(CHUNK, Math.max(s.size, 1)));
        let seen = 0;
        while (seen < s.size) {
          const want = Math.min(buf.length, s.size - seen);
          const { bytesRead } = await rf.read(buf, 0, want, seen);
          if (bytesRead === 0) throw new TarError(`${s.name}: ${s.from} is shorter than its declared ${s.size} bytes`);
          await put(buf.subarray(0, bytesRead));
          seen += bytesRead;
        }
        const extra = await rf.read(Buffer.alloc(1), 0, 1, s.size);
        if (extra.bytesRead !== 0) throw new TarError(`${s.name}: ${s.from} is longer than its declared ${s.size} bytes`);
      } finally {
        await rf.close();
      }
      const pad = (BLOCK - (s.size % BLOCK)) % BLOCK;
      if (pad > 0) await put(Buffer.alloc(pad));
    }
    await put(Buffer.alloc(BLOCK * 2));
  } finally {
    await fh.close();
  }
  return { bytes, sha256: hash.digest('hex') };
}

async function readExact(fh: FileHandle, pos: number, len: number): Promise<Buffer> {
  const buf = Buffer.alloc(len);
  let off = 0;
  while (off < len) {
    const { bytesRead } = await fh.read(buf, off, len - off, pos + off);
    if (bytesRead === 0) throw new TarError(`the archive ends early: wanted ${len} bytes at ${pos + off}`);
    off += bytesRead;
  }
  return buf;
}

function field(h: Buffer, off: number, len: number): string {
  const end = h.indexOf(0, off);
  return h.subarray(off, end < 0 || end > off + len ? off + len : end).toString('ascii');
}

function parseOctal(h: Buffer, off: number, len: number, what: string): number {
  const s = field(h, off, len).trim();
  if (!/^[0-7]+$/.test(s)) throw new TarError(`bad ${what} field: ${JSON.stringify(s)}`);
  return parseInt(s, 8);
}

function isZero(buf: Buffer): boolean {
  for (const b of buf) if (b !== 0) return false;
  return true;
}

/**
 * Reads the archive in order and calls `onEntry` for each regular file. The body is read only through `entry.read`; a body the callback
 * leaves unread is skipped. Throws on a bad header, a bad checksum, a truncated archive or a name `assertTarName` refuses.
 * Returns the number of entries.
 */
export async function readTar(path: string, onEntry: (entry: TarEntry) => Promise<void>): Promise<number> {
  const fh = await open(path, 'r');
  try {
    const total = (await fh.stat()).size;
    let pos = 0;
    let count = 0;
    for (;;) {
      if (pos + BLOCK > total) throw new TarError('the archive ends without its end-of-archive block');
      const header = await readExact(fh, pos, BLOCK);
      pos += BLOCK;
      if (isZero(header)) {
        if (pos + BLOCK > total) throw new TarError('the archive ends without its end-of-archive block');
        if (!isZero(await readExact(fh, pos, BLOCK))) throw new TarError('a second zero block is missing');
        pos += BLOCK;
        if (pos !== total) throw new TarError(`${total - pos} bytes after the end-of-archive block`);
        return count;
      }
      if (header.subarray(257, 263).toString('ascii') !== 'ustar\0' || header.subarray(263, 265).toString('ascii') !== '00') {
        throw new TarError(`entry ${count}: not a USTAR header`);
      }
      let sum = 0;
      for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : (header[i] ?? 0);
      if (sum !== parseOctal(header, 148, 8, 'checksum')) throw new TarError(`entry ${count}: header checksum does not match`);
      const type = header[156];
      if (type !== 0x30 && type !== 0) throw new TarError(`entry ${count}: only regular files are allowed (type ${String.fromCharCode(type ?? 0)})`);
      if (field(header, 345, 155) !== '') throw new TarError(`entry ${count}: a prefix field is not used by this format`);
      const name = field(header, 0, 100);
      if (!NAME.test(name) || name.split('/').some((s) => s === '.' || s === '..')) throw new TarError(`entry ${count}: unsafe name ${JSON.stringify(name)}`);
      const size = parseOctal(header, 124, 12, 'size');
      if (pos + size > total) throw new TarError(`${name}: the archive ends inside this entry (declared ${size} bytes)`);
      const start = pos;
      let open = true;
      let used = false;
      const entry: TarEntry = {
        name,
        size,
        async read(onChunk) {
          if (!open) throw new TarError(`${name}: the body is only readable inside the callback`);
          if (used) throw new TarError(`${name}: the body was already read`);
          used = true;
          let off = 0;
          while (off < size) {
            const n = Math.min(CHUNK, size - off);
            await onChunk(await readExact(fh, start + off, n));
            off += n;
          }
        },
      };
      try {
        await onEntry(entry);
      } finally {
        open = false;
      }
      pos = start + size + ((BLOCK - (size % BLOCK)) % BLOCK);
      count++;
    }
  } finally {
    await fh.close();
  }
}
