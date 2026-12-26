// The writable stores: a FileSystemDirectoryHandle is the same API whether it is the browser's private storage (OPFS, `navigator.storage.getDirectory()`) or a folder the player
// chose with `showDirectoryPicker({mode: 'readwrite'})`, so one class serves both. See docs/plans/two-paths.md 12.3. No network access of any kind lives here.
import { checkStorePath } from './contentStore';
import type { ContentStore, StoreEntry, StoreKind } from './contentStore';

export interface FsFileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable?(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>;
  /** Workers only (OPFS): the write path of browsers whose `createWritable` is missing. */
  createSyncAccessHandle?(): Promise<{ truncate(size: number): void; write(data: Uint8Array, opts?: { at: number }): number; flush(): void; close(): void }>;
}
export interface FsDirectoryHandleLike {
  readonly kind: 'directory';
  readonly name: string;
  values(): AsyncIterable<FsFileHandleLike | FsDirectoryHandleLike>;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<FsDirectoryHandleLike>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FsFileHandleLike>;
  removeEntry(name: string, opts?: { recursive?: boolean }): Promise<void>;
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

const isNotFound = (e: unknown): boolean => e instanceof Error && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError');

export class HandleContentStore implements ContentStore {
  readonly writable = true;
  private readonly dirs = new Map<string, FsDirectoryHandleLike>();
  constructor(readonly kind: Extract<StoreKind, 'opfs' | 'folder'>, readonly label: string, private readonly root: FsDirectoryHandleLike) {
    this.dirs.set('', root);
  }

  private async dir(path: string, create: boolean): Promise<FsDirectoryHandleLike | null> {
    const cached = this.dirs.get(path);
    if (cached !== undefined) return cached;
    const slash = path.lastIndexOf('/');
    const parent = await this.dir(slash === -1 ? '' : path.slice(0, slash), create);
    if (parent === null) return null;
    try {
      const h = await parent.getDirectoryHandle(slash === -1 ? path : path.slice(slash + 1), { create });
      this.dirs.set(path, h);
      return h;
    } catch (e) {
      if (!create && isNotFound(e)) return null;
      throw e;
    }
  }

  private async fileHandle(path: string, create: boolean): Promise<FsFileHandleLike | null> {
    const slash = path.lastIndexOf('/');
    const parent = await this.dir(slash === -1 ? '' : path.slice(0, slash), create);
    if (parent === null) return null;
    try { return await parent.getFileHandle(slash === -1 ? path : path.slice(slash + 1), { create }); } catch (e) {
      if (!create && isNotFound(e)) return null;
      throw e;
    }
  }

  async blob(path: string): Promise<Blob | null> {
    const h = await this.fileHandle(path, false);
    return h === null ? null : h.getFile();
  }
  async read(path: string): Promise<Uint8Array | null> {
    const b = await this.blob(path);
    return b === null ? null : new Uint8Array(await b.arrayBuffer());
  }
  async size(path: string): Promise<number | null> { return (await this.blob(path))?.size ?? null; }

  async write(path: string, bytes: Uint8Array): Promise<void> {
    checkStorePath(path);
    const h = (await this.fileHandle(path, true)) as FsFileHandleLike;
    if (h.createWritable !== undefined) {
      // Chromium writes to a swap file and renames on close: the file is whole or it is the old one
      const w = await h.createWritable();
      await w.write(bytes);
      await w.close();
      return;
    }
    if (h.createSyncAccessHandle !== undefined) {
      const a = await h.createSyncAccessHandle();
      try { a.truncate(0); a.write(bytes, { at: 0 }); a.flush(); } finally { a.close(); }
      return;
    }
    throw new Error('this browser cannot write to a folder handle (no createWritable and no sync access handle)');
  }

  async list(dir: string): Promise<StoreEntry[]> {
    const d = await this.dir(dir, false);
    if (d === null) return [];
    const out: StoreEntry[] = [];
    for await (const e of d.values()) out.push({ name: e.name, kind: e.kind });
    return out;
  }

  async remove(path: string): Promise<void> {
    const slash = path.lastIndexOf('/');
    const parentPath = slash === -1 ? '' : path.slice(0, slash);
    const parent = await this.dir(parentPath, false);
    if (parent === null) return;
    try { await parent.removeEntry(slash === -1 ? path : path.slice(slash + 1), { recursive: true }); } catch (e) { if (!isNotFound(e)) throw e; }
    for (const k of [...this.dirs.keys()]) if (k === path || k.startsWith(`${path}/`)) this.dirs.delete(k);
  }
}

/** The browser's private storage (OPFS) as a store, under a named folder so the rest of OPFS stays untouched; null where OPFS is missing or blocked (some private windows). */
export async function openOpfsStore(folder = 'threat-command'): Promise<HandleContentStore | null> {
  try {
    const storage = (globalThis as { navigator?: { storage?: { getDirectory?: () => Promise<FsDirectoryHandleLike> } } }).navigator?.storage;
    if (storage?.getDirectory === undefined) return null;
    const root = await (await storage.getDirectory()).getDirectoryHandle(folder, { create: true });
    return new HandleContentStore('opfs', 'browser storage', root);
  } catch {
    return null;
  }
}
