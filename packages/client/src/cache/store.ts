// The persistent half of the load cache (docs/decisions.md, "Load cache"): a small key/value store of structured-cloneable values.
// Browser: IndexedDB. Tests: an in-memory twin that clones like IndexedDB does, so a test sees aliasing and detached-buffer mistakes.

export interface CacheStore {
  /** Values in the order of `keys`; undefined for a key that is not stored. */
  getMany(keys: readonly string[]): Promise<(unknown | undefined)[]>;
  /** Stores all entries in ONE transaction: either all of them are there afterwards or none. Values are cloned at the call. */
  putMany(entries: ReadonlyArray<readonly [string, unknown]>): Promise<void>;
  /** Deletes every key that does not start with `keepPrefix` (entries of a superseded install fingerprint or importer version). Returns how many. */
  prune(keepPrefix: string): Promise<number>;
}

export class MemoryCacheStore implements CacheStore {
  readonly data = new Map<string, unknown>();
  /** Counters the tests read. */
  reads = 0;
  writes = 0;

  async getMany(keys: readonly string[]): Promise<(unknown | undefined)[]> {
    this.reads += keys.length;
    return keys.map((k) => (this.data.has(k) ? structuredClone(this.data.get(k)) : undefined));
  }

  async putMany(entries: ReadonlyArray<readonly [string, unknown]>): Promise<void> {
    const cloned = entries.map(([k, v]) => [k, structuredClone(v)] as const);
    this.writes += cloned.length;
    for (const [k, v] of cloned) this.data.set(k, v);
  }

  async prune(keepPrefix: string): Promise<number> {
    let n = 0;
    for (const k of [...this.data.keys()]) if (!k.startsWith(keepPrefix)) { this.data.delete(k); n++; }
    return n;
  }
}

const DB_NAME = 'gen-engine-load-cache';
const STORE = 'kv';

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('indexedDB request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('indexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('indexedDB transaction aborted'));
  });
}

class IdbCacheStore implements CacheStore {
  constructor(private readonly db: IDBDatabase) {}

  async getMany(keys: readonly string[]): Promise<(unknown | undefined)[]> {
    if (keys.length === 0) return [];
    const tx = this.db.transaction(STORE, 'readonly');
    const store = tx.objectStore(STORE);
    return Promise.all(keys.map((k) => request(store.get(k)) as Promise<unknown>));
  }

  async putMany(entries: ReadonlyArray<readonly [string, unknown]>): Promise<void> {
    if (entries.length === 0) return;
    const tx = this.db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const [k, v] of entries) store.put(v, k); // each put clones its value now, before this function returns
    await done(tx);
  }

  async prune(keepPrefix: string): Promise<number> {
    const tx = this.db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let n = 0;
    await new Promise<void>((resolve, reject) => {
      const cursor = store.openKeyCursor();
      cursor.onerror = () => reject(cursor.error ?? new Error('indexedDB cursor failed'));
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (c === null) { resolve(); return; }
        if (typeof c.key === 'string' && !c.key.startsWith(keepPrefix)) { store.delete(c.key); n++; }
        c.continue();
      };
    });
    await done(tx);
    return n;
  }
}

/** Opens (creating) the browser store; null when IndexedDB is missing or refuses (private windows, blocked storage): the caller then loads without a cache. */
export async function openIdbCacheStore(): Promise<CacheStore | null> {
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (idb === undefined) return null;
  try {
    const open = idb.open(DB_NAME, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    return new IdbCacheStore(await request(open));
  } catch {
    return null;
  }
}

/** Deletes the whole browser store (QA: `?cache=reset` makes the next load cold). Call before any worker has it open. */
export async function clearIdbCacheStore(): Promise<void> {
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (idb === undefined) return;
  await new Promise<void>((resolve) => {
    const r = idb.deleteDatabase(DB_NAME);
    r.onsuccess = () => resolve();
    r.onerror = () => resolve();
    r.onblocked = () => resolve();
  });
}
