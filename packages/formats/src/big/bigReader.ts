import type { ByteSource } from '../binary/byteSource';
import { ByteReader } from '../binary/reader';
import { decodeUtf8 } from '../binary/text';
import { normalizeVfsPath } from '../vfs/path';

/*
 * .big layout (Win32BIGFileSystem::openArchiveFile, verified against every archive in a real install):
 *   0x00  'BIGF' | 'BIG4'
 *   0x04  archive size, little-endian
 *   0x08  entry count, big-endian
 *   0x0C  offset of the first file's data, big-endian (= end of the table)
 *   0x10  table: per entry  offset u32 BE, size u32 BE, NUL-terminated name with '\' separators
 */
const HEADER_SIZE = 16;
/** Smallest table entry: offset (4) + size (4) + the name's NUL terminator (1). */
const MIN_ENTRY_SIZE = 9;
const FALLBACK_CHUNK = 64 * 1024;

export interface BigEntry {
  /** '/' separators, original case */
  readonly path: string;
  /** normalizeVfsPath(path) */
  readonly key: string;
  readonly offset: number;
  readonly size: number;
}
export interface BigIndex {
  readonly signature: 'BIGF' | 'BIG4';
  readonly entries: readonly BigEntry[];
}
export class BigFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BigFormatError';
  }
}


async function readExactly(src: ByteSource, offset: number, length: number, what: string): Promise<Uint8Array> {
  try {
    return await src.read(offset, length);
  } catch (e) {
    if (e instanceof RangeError) throw new BigFormatError(`truncated archive: cannot read ${what}: ${e.message}`);
    throw e;
  }
}

/** Reads the header and the entry table only (never any file data). */
export async function readBigIndex(src: ByteSource): Promise<BigIndex> {
  if (src.size < HEADER_SIZE) throw new BigFormatError(`not a BIG archive: only ${src.size} bytes`);
  const head = new ByteReader(await readExactly(src, 0, HEADER_SIZE, 'header'));
  const tag = head.tag4();
  if (tag !== 'BIGF' && tag !== 'BIG4') {
    throw new BigFormatError(`bad signature ${JSON.stringify(tag)}: expected BIGF or BIG4`);
  }
  const signature: 'BIGF' | 'BIG4' = tag;
  head.skip(4); // archive size (LE); informational
  const count = head.u32be();
  const firstFileOffset = head.u32be();

  if (count * MIN_ENTRY_SIZE > src.size - HEADER_SIZE) {
    throw new BigFormatError(`entry count ${count} cannot fit in a ${src.size}-byte archive`);
  }

  // The table ends at firstFileOffset. Read it in one range when that field is sane; otherwise
  // fall back to growing reads so a damaged field can never make us read file data blindly.
  let table: Uint8Array;
  if (firstFileOffset >= HEADER_SIZE && firstFileOffset <= src.size) {
    table = await readExactly(src, HEADER_SIZE, firstFileOffset - HEADER_SIZE, 'entry table');
  } else {
    const want = Math.min(src.size - HEADER_SIZE, Math.max(FALLBACK_CHUNK, count * 64));
    table = await readExactly(src, HEADER_SIZE, want, 'entry table');
  }

  const r = new ByteReader(table);
  const entries: BigEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (r.remaining < MIN_ENTRY_SIZE) {
      throw new BigFormatError(`entry table truncated at entry ${i} of ${count}`);
    }
    const offset = r.u32be();
    const size = r.u32be();
    const start = r.pos;
    const nul = table.indexOf(0, start);
    if (nul === -1) throw new BigFormatError(`entry ${i}: name is not NUL-terminated`);
    const raw = decodeUtf8(table.subarray(start, nul));
    r.seek(nul + 1);
    if (offset + size > src.size) {
      throw new BigFormatError(`entry ${i} (${raw}) lies past end of file: offset ${offset} + size ${size} > ${src.size}`);
    }
    const path = raw.replace(/\\/g, '/');
    entries.push({ path, key: normalizeVfsPath(path), offset, size });
  }
  return { signature, entries };
}

export function readBigEntry(src: ByteSource, entry: BigEntry): Promise<Uint8Array> {
  return src.read(entry.offset, entry.size);
}
