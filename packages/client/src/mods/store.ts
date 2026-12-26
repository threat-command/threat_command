// Where a game's mods are kept (plan docs/plans/mod-app.md 3.5): the `ModStore` interface and the `LayeredModStore` the mod app and the game both build.
// The dev store (`devModStore.ts`) is the source of truth on the dev service; the IndexedDB store (`idbModStore.ts`) holds the mods on static hosting and caches the dev store's.

import type { ModState } from './modState';

export type SaveFailure =
  /** Someone saved first: `current` is what is stored now (null if it cannot be read). The caller reloads and re-applies. */
  | { ok: false; reason: 'conflict'; current: ModState | null }
  /** The store refused the document (a guard or a validation): the message says why. */
  | { ok: false; reason: 'refused'; message: string }
  /** The store cannot be reached or written (service down, blocked storage): nothing was saved. */
  | { ok: false; reason: 'unavailable'; message: string };

export type SaveResult = { ok: true; state: ModState; via: 'dev' | 'browser' } | SaveFailure;

export interface ModStore {
  /** Which store this is, for the footer ("Saved on <host>" / "Saved in this browser"). */
  readonly kind: 'dev' | 'browser' | 'layered';
  /** True when this store can be used in this page at all. Never throws. */
  available(): Promise<boolean>;
  /** The stored state of a game, or null when none has been saved. Throws when a stored document cannot be read. */
  load(game: string): Promise<ModState | null>;
  /**
   * Saves `state` as revision `expectedRev + 1`. `expectedRev` is the `rev` the caller loaded (0 when nothing was stored): a store holding another
   * revision answers `conflict` and keeps what it has. On success the stored state carries the new `rev`.
   */
  save(state: ModState, expectedRev: number): Promise<SaveResult>;
}

/** A store that can also be written as a copy of another store's state (the browser store as the dev store's cache). */
export interface ModCache extends ModStore {
  /** Overwrites the stored state with `state` as it is, whatever the revision. */
  put(state: ModState): Promise<void>;
}

/**
 * The store both the page and the game construct, so they always agree on where to read: the dev store when it is there, else the browser store.
 * With the dev store, every successful save and load is mirrored into the browser store, so the game can still read its mod when the service
 * restarts mid-session. A save that cannot reach a dev store that was in use fails (`unavailable`) rather than quietly going to the browser: two
 * places holding different mods is worse than a visible error.
 */
export class LayeredModStore implements ModStore {
  readonly kind = 'layered' as const;
  private dev: boolean | null = null;

  constructor(private readonly devStore: ModStore, private readonly cache: ModCache) {}

  /** True when the dev store is the one in use (probed once, then remembered). */
  async usingDev(): Promise<boolean> {
    if (this.dev === null) this.dev = await this.devStore.available().catch(() => false);
    return this.dev;
  }

  async available(): Promise<boolean> {
    return (await this.usingDev()) || (await this.cache.available().catch(() => false));
  }

  async load(game: string): Promise<ModState | null> {
    if (!(await this.usingDev())) return this.cache.load(game);
    let fromDev: ModState | null;
    try {
      fromDev = await this.devStore.load(game);
    } catch {
      return this.cache.load(game).catch(() => null); // the service is down or the file unreadable: the last copy this browser saw
    }
    if (fromDev !== null) await this.cache.put(fromDev).catch(() => undefined);
    return fromDev;
  }

  async save(state: ModState, expectedRev: number): Promise<SaveResult> {
    if (!(await this.usingDev())) return this.cache.save(state, expectedRev);
    let r: SaveResult;
    try {
      r = await this.devStore.save(state, expectedRev);
    } catch (e) {
      return { ok: false, reason: 'unavailable', message: e instanceof Error ? e.message : String(e) };
    }
    if (r.ok) await this.cache.put(r.state).catch(() => undefined);
    return r;
  }
}
