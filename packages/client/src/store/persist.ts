// `navigator.storage.persist()` (docs/plans/two-paths.md 4.2): turns the origin from best-effort into persistent so pressure eviction stops. It can be refused, and the install
// must stay usable then; the card says plainly when the browser may remove it. A library folder the player chose is not origin storage and needs none of this.
export interface StorageManagerLike {
  persist?(): Promise<boolean>;
  persisted?(): Promise<boolean>;
  estimate?(): Promise<{ usage?: number; quota?: number }>;
}

export interface PersistState {
  /** the browser has the API at all */
  supported: boolean;
  /** the origin is persistent now */
  persisted: boolean;
  /** usage and quota of the origin, when the browser reports them */
  usage: number | null;
  quota: number | null;
}

const manager = (m?: StorageManagerLike): StorageManagerLike | undefined => m ?? (globalThis as { navigator?: { storage?: StorageManagerLike } }).navigator?.storage;

export async function persistState(m?: StorageManagerLike): Promise<PersistState> {
  const s = manager(m);
  if (s === undefined) return { supported: false, persisted: false, usage: null, quota: null };
  const noEstimate: { usage?: number; quota?: number } = {};
  const [persisted, est] = await Promise.all([s.persisted?.().catch(() => false) ?? false, s.estimate?.().catch(() => noEstimate) ?? noEstimate]);
  return { supported: s.persist !== undefined, persisted, usage: est.usage ?? null, quota: est.quota ?? null };
}

/** Asks the browser to keep the origin's storage. A refusal (or a throw) leaves `persisted: false`; it never fails the install. */
export async function requestPersistence(m?: StorageManagerLike): Promise<PersistState> {
  const s = manager(m);
  if (s?.persist !== undefined) {
    try { await s.persist(); } catch { /* refused: the state below says so */ }
  }
  return persistState(m);
}
