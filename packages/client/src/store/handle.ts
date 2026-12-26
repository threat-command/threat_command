// The small records that live in IndexedDB (`gen-store`), never the converted packs: the library folder's handle (a FileSystemDirectoryHandle is structured-cloneable), which store
// the player chose, and a summary of the install so the front door can show a line without opening the store. Site data clearing deletes all of it; the files in a chosen
// folder stay, and one pick ("Find my game folder") attaches them again (docs/plans/two-paths.md 12.3).
import type { FsDirectoryHandleLike } from './handleStore';

export interface KeyValue {
  get(key: string): Promise<unknown | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

export class MemoryKeyValue implements KeyValue {
  readonly data = new Map<string, unknown>();
  async get(key: string): Promise<unknown | undefined> { return this.data.get(key); }
  async set(key: string, value: unknown): Promise<void> { this.data.set(key, value); }
  async delete(key: string): Promise<void> { this.data.delete(key); }
}

const DB = 'gen-store';
const STORE = 'kv';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error ?? new Error('indexedDB request failed')); });
}

/** The browser key/value store; null when IndexedDB is missing or refuses (a private window, blocked storage): the page then works without remembering anything. */
export async function openIdbKeyValue(): Promise<KeyValue | null> {
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (idb === undefined) return null;
  try {
    const open = idb.open(DB, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    const db = await req(open);
    const tx = (mode: IDBTransactionMode): IDBObjectStore => db.transaction(STORE, mode).objectStore(STORE);
    return {
      get: (k) => req(tx('readonly').get(k)) as Promise<unknown>,
      set: async (k, v) => { await req(tx('readwrite').put(v, k)); },
      delete: async (k) => { await req(tx('readwrite').delete(k)); },
    };
  } catch { return null; }
}

/** `source` is the read-only handle of the folder the player's copy was converted from, so a refresh is one click. */
export const KEYS = { folder: 'library-folder', choice: 'store-choice', summary: 'install-summary', source: 'source-folder' } as const;

/** `qa-http` is the dev-server QA folder (store/target.ts); it never appears in a production build. */
export type StoreChoice = 'folder' | 'opfs' | 'qa-http';
export interface InstallSummary {
  game: string;
  installId: string;
  importerVersion: string;
  bytes: number;
  store: StoreChoice;
  /** the library folder's name, for the card */
  folderName: string | null;
  at: string;
}

export async function rememberFolder(kv: KeyValue, handle: FsDirectoryHandleLike): Promise<void> {
  await kv.set(KEYS.folder, handle);
  await kv.set(KEYS.choice, 'folder' satisfies StoreChoice);
}
export async function recallFolder(kv: KeyValue): Promise<FsDirectoryHandleLike | null> {
  const h = await kv.get(KEYS.folder);
  return h !== undefined && (h as { kind?: unknown }).kind === 'directory' ? (h as FsDirectoryHandleLike) : null;
}
export async function recallChoice(kv: KeyValue): Promise<StoreChoice | null> {
  const c = await kv.get(KEYS.choice);
  return c === 'folder' || c === 'opfs' || c === 'qa-http' ? c : null;
}
export async function rememberChoice(kv: KeyValue, choice: StoreChoice): Promise<void> { await kv.set(KEYS.choice, choice); }
export async function forgetFolder(kv: KeyValue): Promise<void> { await kv.delete(KEYS.folder); await kv.delete(KEYS.choice); await kv.delete(KEYS.summary); }

/**
 * The permission on a remembered handle. `request: true` asks the player (it needs a click, so call it from a click handler): Chromium then offers
 * "Allow this time / Allow on every visit", and a granted handle works with no further prompt.
 */
export async function folderPermission(handle: FsDirectoryHandleLike, request: boolean, mode: 'read' | 'readwrite' = 'readwrite'): Promise<'granted' | 'prompt' | 'denied'> {
  const desc = { mode };
  const now = (await handle.queryPermission?.(desc)) ?? 'granted';
  if (now === 'granted' || !request) return now;
  return (await handle.requestPermission?.(desc)) ?? now;
}
