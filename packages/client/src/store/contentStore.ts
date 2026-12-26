// The content store (docs/plans/two-paths.md 12.3, work package DS-4): one interface over every place the player's converted install can live, so the engine does not care where
// the bytes are. Implementations: `MemoryContentStore` (tests), `HandleContentStore` over a directory handle (OPFS, and the library folder the player chose), and
// `ReadOnlyFolderStore` over the File list a browser without a writable picker gives (Firefox, Safari). Paths are relative, '/'-separated, with no '.' or '..' segments.
//
// PRIVACY (TP-D5): nothing under packages/client/src/store calls fetch, XMLHttpRequest, sendBeacon or WebSocket; apps/game/tests/privacy.test.ts scans for them.
import { PackNotFoundError } from '@threat-command/packs';
import type { PackSource } from '@threat-command/packs';

export type StoreKind = 'memory' | 'opfs' | 'folder' | 'readonly-folder';

export interface StoreEntry { name: string; kind: 'file' | 'directory'; size?: number }

export class ReadOnlyStoreError extends Error {
  constructor(what: string) {
    super(`this store is read-only (${what}): the browser gave read access to the folder only`);
    this.name = 'ReadOnlyStoreError';
  }
}

export interface ContentStore {
  readonly kind: StoreKind;
  readonly writable: boolean;
  /** A short name for the screens ("Threat Command" for a folder, "browser storage" for OPFS). */
  readonly label: string;
  read(path: string): Promise<Uint8Array | null>;
  /** The file as a Blob without reading it into memory (a File for a handle store), or null. Backups are assembled from these. */
  blob(path: string): Promise<Blob | null>;
  /** Size in bytes, or null when there is no such file. */
  size(path: string): Promise<number | null>;
  /** Writes (replacing) a file, creating folders as needed. A write is whole or absent: a crash never leaves half a file. */
  write(path: string, bytes: Uint8Array): Promise<void>;
  /** Entries directly inside a folder ('' is the root); empty for a folder that does not exist. */
  list(dir: string): Promise<StoreEntry[]>;
  /** Deletes a file, or a folder with everything in it. Missing is fine. */
  remove(path: string): Promise<void>;
}

export function checkStorePath(path: string): void {
  if (path === '' || path.startsWith('/') || path.endsWith('/') || path.includes('\\') || path.split('/').some((s) => s === '' || s === '.' || s === '..')) {
    throw new Error(`bad store path "${path}": must be relative, use "/" and contain no empty, "." or ".." segments`);
  }
}

export class MemoryContentStore implements ContentStore {
  readonly kind = 'memory';
  readonly writable: boolean;
  readonly label = 'memory';
  readonly files = new Map<string, Uint8Array>();
  /** Counters the tests read. */
  writes = 0;
  constructor(opts: { writable?: boolean; files?: Iterable<[string, Uint8Array]> } = {}) {
    this.writable = opts.writable ?? true;
    for (const [p, b] of opts.files ?? []) this.files.set(p, b);
  }
  async read(path: string): Promise<Uint8Array | null> { const b = this.files.get(path); return b === undefined ? null : b.slice(); }
  async blob(path: string): Promise<Blob | null> { const b = this.files.get(path); return b === undefined ? null : new Blob([b as BlobPart]); }
  async size(path: string): Promise<number | null> { return this.files.get(path)?.byteLength ?? null; }
  async write(path: string, bytes: Uint8Array): Promise<void> {
    checkStorePath(path);
    if (!this.writable) throw new ReadOnlyStoreError(path);
    this.writes++;
    this.files.set(path, bytes.slice());
  }
  async list(dir: string): Promise<StoreEntry[]> {
    const prefix = dir === '' ? '' : `${dir}/`;
    const seen = new Map<string, StoreEntry>();
    for (const [p, b] of this.files) {
      if (!p.startsWith(prefix)) continue;
      const rest = p.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash === -1) seen.set(rest, { name: rest, kind: 'file', size: b.byteLength });
      else if (!seen.has(rest.slice(0, slash))) seen.set(rest.slice(0, slash), { name: rest.slice(0, slash), kind: 'directory' });
    }
    return [...seen.values()];
  }
  async remove(path: string): Promise<void> {
    if (!this.writable) throw new ReadOnlyStoreError(path);
    for (const p of [...this.files.keys()]) if (p === path || p.startsWith(`${path}/`)) this.files.delete(p);
  }
}

/** A `PackSource` over a folder of a store: the play path reads packs straight from here, with no importer in the page. */
export class StorePackSource implements PackSource {
  constructor(private readonly store: ContentStore, private readonly root: string) {}
  async read(path: string): Promise<Uint8Array> {
    const bytes = await this.store.read(`${this.root}${path}`);
    if (bytes === null) throw new PackNotFoundError(path);
    return bytes;
  }
  async has(path: string): Promise<boolean> { return (await this.store.size(`${this.root}${path}`)) !== null; }
}

/** Every file below a folder, as paths relative to it (sorted). */
export async function walk(store: ContentStore, dir: string): Promise<string[]> {
  const out: string[] = [];
  const visit = async (d: string, rel: string): Promise<void> => {
    for (const e of await store.list(d)) {
      if (e.kind === 'file') out.push(`${rel}${e.name}`);
      else await visit(d === '' ? e.name : `${d}/${e.name}`, `${rel}${e.name}/`);
    }
  };
  await visit(dir, '');
  return out.sort();
}
