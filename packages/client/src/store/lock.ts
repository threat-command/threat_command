// One writer at a time (docs/plans/two-paths.md 12.3): a library folder can be attached by two browsers; `lock.json` carries the owner and a heartbeat written every 30 seconds,
// and a stale lock (no beat for 2 minutes) is taken over. This is a collision guard for people, not a mutex: the check-then-write is not atomic across processes.
import type { ContentStore } from './contentStore';

export const LOCK_FILE = 'lock.json';
export const HEARTBEAT_MS = 30_000;
export const STALE_MS = 120_000;

interface LockDoc { owner: string; at: number }
const dec = new TextDecoder();
const enc = new TextEncoder();

export type LockResult = { ok: true; lock: HeldLock } | { ok: false; owner: string; ageMs: number };

export class HeldLock {
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(private readonly store: ContentStore, readonly owner: string, private readonly now: () => number) {}
  /** Writes the heartbeat. */
  async beat(): Promise<void> { await this.store.write(LOCK_FILE, enc.encode(JSON.stringify({ owner: this.owner, at: this.now() } satisfies LockDoc))); }
  startHeartbeat(): void { this.timer ??= setInterval(() => { void this.beat().catch(() => undefined); }, HEARTBEAT_MS); }
  async release(): Promise<void> {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    const cur = await readLock(this.store);
    if (cur?.owner === this.owner) await this.store.remove(LOCK_FILE);
  }
}

async function readLock(store: ContentStore): Promise<LockDoc | null> {
  const bytes = await store.read(LOCK_FILE);
  if (bytes === null) return null;
  try {
    const v = JSON.parse(dec.decode(bytes)) as Partial<LockDoc>;
    return typeof v.owner === 'string' && typeof v.at === 'number' ? { owner: v.owner, at: v.at } : null;
  } catch { return null; }
}

/** Takes the library's lock for `owner`, or says who holds it. A lock the same owner holds, or one with no beat for `STALE_MS`, is taken. */
export async function acquireLock(store: ContentStore, owner: string, now: () => number = Date.now): Promise<LockResult> {
  const cur = await readLock(store);
  if (cur !== null && cur.owner !== owner && now() - cur.at < STALE_MS) return { ok: false, owner: cur.owner, ageMs: now() - cur.at };
  const lock = new HeldLock(store, owner, now);
  await lock.beat();
  return { ok: true, lock };
}
