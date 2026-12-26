// The browser store: IndexedDB database `gen-mods`, object store `state`, key = game id, value = the `gen.modstate/0` text. It holds the mods on static
// hosting (no dev store) and caches the dev store's on the dev service. Every access is wrapped: a blocked or missing IndexedDB makes `available()` false and `save`
// answer `unavailable`, never a silent loss. There is no fake IndexedDB in this repo, so the adapter is exercised in browser QA; the revision rule
// (`checkRev`) is a pure function with unit tests.

import { parseModStateText, serializeModState } from './modStateIo';
import type { ModState } from './modState';
import type { ModCache, SaveResult } from './store';

export const IDB_NAME = 'gen-mods';
export const IDB_STORE = 'state';

/** The revision rule of every store: a save expects the revision it loaded (0 when nothing was stored). */
export const checkRev = (stored: ModState | null, expectedRev: number): boolean => (stored?.rev ?? 0) === expectedRev;

const wrap = <T>(req: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
});

export class IdbModStore implements ModCache {
  readonly kind = 'browser' as const;
  private opened: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB) {}

  private open(): Promise<IDBDatabase> {
    if (this.factory === undefined) return Promise.reject(new Error('this browser has no IndexedDB'));
    if (this.opened === null) {
      const factory = this.factory;
      this.opened = new Promise<IDBDatabase>((resolve, reject) => {
        const req = factory.open(IDB_NAME, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(IDB_STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB could not be opened'));
        req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
      });
      this.opened.catch(() => { this.opened = null; });
    }
    return this.opened;
  }

  async available(): Promise<boolean> {
    try { await this.open(); return true; } catch { return false; }
  }

  private async read(db: IDBDatabase, game: string): Promise<ModState | null> {
    const text = await wrap<unknown>(db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(game));
    if (text === undefined) return null;
    const parsed = parseModStateText(String(text));
    if (!parsed.ok) throw new Error(`the mods saved in this browser for ${game} cannot be read: ${parsed.message}`);
    return parsed.state;
  }

  async load(game: string): Promise<ModState | null> {
    return this.read(await this.open(), game);
  }

  async save(state: ModState, expectedRev: number): Promise<SaveResult> {
    try {
      const db = await this.open();
      // one readwrite transaction: the read and the write cannot be split by another tab
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const text = await wrap<unknown>(store.get(state.game));
      const stored = text === undefined ? null : parseModStateText(String(text));
      const current = stored !== null && stored.ok ? stored.state : null;
      if (!checkRev(current, expectedRev)) return { ok: false, reason: 'conflict', current };
      const next: ModState = { ...state, rev: expectedRev + 1 };
      await wrap(store.put(serializeModState(next), state.game));
      await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed')); tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted')); });
      return { ok: true, state: next, via: 'browser' };
    } catch (e) {
      return { ok: false, reason: 'unavailable', message: `mods cannot be saved in this browser: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  async put(state: ModState): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(IDB_STORE, 'readwrite');
    await wrap(tx.objectStore(IDB_STORE).put(serializeModState(state), state.game));
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed')); tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted')); });
  }

  /** Asks the browser to keep this origin's storage (TP-D3); false when it refuses or cannot be asked. */
  async persist(): Promise<boolean> {
    try { return (await navigator.storage?.persist?.()) === true; } catch { return false; }
  }
}
