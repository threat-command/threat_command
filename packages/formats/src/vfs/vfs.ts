import type { ByteSource } from '../binary/byteSource';
import { readBigEntry, readBigIndex } from '../big/bigReader';
import type { BigEntry, BigIndex } from '../big/bigReader';
import { normalizeVfsPath } from './path';

export interface VfsArchive {
  readonly name: string;
  readonly source: ByteSource;
}
export interface VfsFile {
  readonly key: string;
  readonly path: string;
  readonly archive: string;
  readonly size: number;
}
export interface Vfs {
  /** priority order, index 0 wins */
  readonly archives: readonly string[];
  get(path: string): VfsFile | undefined;
  /** rejects VfsNotFoundError */
  read(path: string): Promise<Uint8Array>;
  /** keys starting with normalized prefix, sorted by key */
  list(prefix: string): readonly VfsFile[];
  /** lower-priority archives that also contain it */
  shadowedBy(path: string): readonly string[];
}
export class VfsNotFoundError extends Error {
  readonly path: string;
  constructor(path: string) {
    super(`not found in VFS: ${path}`);
    this.name = 'VfsNotFoundError';
    this.path = path;
  }
}

/** An archive whose index has already been read (lets callers handle bad archives themselves). */
export interface IndexedVfsArchive extends VfsArchive {
  readonly index: BigIndex;
}

interface Slot {
  readonly file: VfsFile;
  readonly entry: BigEntry;
  readonly source: ByteSource;
  /** names of lower-priority archives holding the same key, in priority order */
  readonly shadowed: string[];
}

const byKey = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** First archive wins per key. Reads every archive's header and table, nothing else. */
export async function buildVfs(archives: readonly VfsArchive[]): Promise<Vfs> {
  const indexed = await Promise.all(
    archives.map(async (a): Promise<IndexedVfsArchive> => ({ ...a, index: await readBigIndex(a.source) })),
  );
  return buildVfsFromIndexes(indexed);
}

/** As buildVfs, for archives whose index is already in hand (no extra reads). */
export function buildVfsFromIndexes(archives: readonly IndexedVfsArchive[]): Vfs {
  const slots = new Map<string, Slot>();
  for (const a of archives) {
    for (const entry of a.index.entries) {
      const existing = slots.get(entry.key);
      if (existing) {
        // Same archive repeating a key: the first entry wins, as in the game's directory tree.
        if (existing.file.archive !== a.name && !existing.shadowed.includes(a.name)) existing.shadowed.push(a.name);
        continue;
      }
      slots.set(entry.key, {
        file: { key: entry.key, path: entry.path, archive: a.name, size: entry.size },
        entry,
        source: a.source,
        shadowed: [],
      });
    }
  }
  const sortedKeys = [...slots.keys()].sort(byKey);

  /** First index in sortedKeys whose key is >= prefix. */
  const lowerBound = (prefix: string): number => {
    let lo = 0;
    let hi = sortedKeys.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (sortedKeys[mid]! < prefix) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  return {
    archives: archives.map((a) => a.name),
    get: (path) => slots.get(normalizeVfsPath(path))?.file,
    async read(path) {
      const slot = slots.get(normalizeVfsPath(path));
      if (!slot) throw new VfsNotFoundError(path);
      return readBigEntry(slot.source, slot.entry);
    },
    list(prefix) {
      const p = normalizeVfsPath(prefix);
      const out: VfsFile[] = [];
      for (let i = lowerBound(p); i < sortedKeys.length && sortedKeys[i]!.startsWith(p); i++) {
        out.push(slots.get(sortedKeys[i]!)!.file);
      }
      return out;
    },
    shadowedBy: (path) => slots.get(normalizeVfsPath(path))?.shadowed.slice() ?? [],
  };
}
