// The content downloader (DS-3, docs/plans/two-paths.md 12.1 "On-demand download"). The game asks for what the current match needs, in priority order; the downloader fetches only
// files it does not already hold, checks every byte against the index's hash, keeps them in the content store (the library folder on Chromium, OPFS elsewhere), and says how far it is.
//
//   priority <0  OWN, OWN_AWAY, IN_VIEW  art of what stands in the running match and is drawn: the player's own on screen, then off it, then others on screen (`demand`)
//   priority 0  INTERACTIVE  a unit's art, because its build button was just pressed: its build time hides the download
//   priority 1  NEEDED       the map and the start units, before the match can show them
//   priority 1.5  UNSEEN     art of what is in the match but hidden from the player: at most UNSEEN_SLOTS at once, and none started while anything more urgent is on its way
//   priority 2  BACKGROUND   the rest of each side's roster, streamed while the player plays (never more than BACKGROUND_SLOTS requests at once, so priority 0 always has a free slot)
//
// Files are named by their SHA-256 (`<base>c/<sha256>`, immutable) and stored under the same name (`content/<sha256>`), so a file that did not change between releases is never
// fetched twice and a file that moved or was renamed costs nothing. The index and the stored state (`content/state.json`, `content/indexes/*.json`) say which releases the store has
// seen; `gc` deletes what neither the current release nor a release open in another tab names. Tabs tell each other which release they are on with Web Locks, held while the page lives.
//
// The game's own code talks to its own origin only: `baseUrl` must be on the page's origin or the downloader refuses to open.
import { diffIndexes } from '@threat-command/packs';
import type { ContentIndexV0, PackSource } from '@threat-command/packs';
import { PackNotFoundError } from '@threat-command/packs';
import type { ContentStore } from '../store/contentStore';
import { IndexView, parseContentIndex, ContentIndexError } from './index';
import { assertSameOrigin, pageOrigin } from './origin';

export interface PendingArt { bytesDone: number; bytesTotal: number }

export const PRIORITY = { own: -3, ownAway: -2, inView: -1, interactive: 0, needed: 1, unseen: 1.5, background: 2 } as const;
export type Priority = (typeof PRIORITY)[keyof typeof PRIORITY];

export const BACKGROUND_SLOTS = 2;
/** Requests at once for art nobody can see: the rest of the slots and most of the line stay free for what comes into view. */
export const UNSEEN_SLOTS = 3;

export interface FetchResponse { ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer>; text(): Promise<string> }
export type FetchLike = (url: string, init?: { cache?: 'no-store' | 'no-cache' | 'default'; signal?: AbortSignal; priority?: 'low' }) => Promise<FetchResponse>;

/** How long a blob request may wait for the server's answer before it is abandoned and tried again (a stalled connection would otherwise hold its stand-in all match). */
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
/** How long the body of a blob request may take once the answer arrived: the release's largest file (18 MB) fits at 512 kbps. */
export const DEFAULT_BODY_TIMEOUT_MS = 300_000;

export interface DownloadProgress {
  /** True while files are queued or in flight; false once the queue is empty (the bar hides). */
  active: boolean;
  label: string;
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
}

export interface RequestRecord { url: string; hash: string; bytes: number; ms: number; priority: Priority; ok: boolean }

export interface DownloaderOptions {
  /** The directory `index.json` and `c/<sha256>` live in (`/__gen/content/`); must be on the page's origin. */
  baseUrl: string;
  store: ContentStore;
  game: string;
  origin?: string;
  fetch?: FetchLike;
  /** Requests in flight at once; default 8. */
  concurrency?: number;
  /** Milliseconds to wait for the server's answer (the response headers) before abandoning the request; default 30 s. */
  requestTimeoutMs?: number;
  /** Milliseconds the body may take once the answer arrived; default 5 min (the release's largest file at 512 kbps). */
  bodyTimeoutMs?: number;
  onProgress?: (p: DownloadProgress) => void;
  /** The Web Locks manager the tabs of an origin share; the browser's by default. Without one (null) nothing is ever deleted. */
  locks?: LocksLike | null;
}

/** What the downloader uses of `navigator.locks`. */
export interface LocksLike {
  request<T>(name: string, options: { mode?: 'shared' | 'exclusive'; ifAvailable?: boolean }, callback: (lock: unknown) => T | Promise<T>): Promise<T>;
  query(): Promise<{ held?: { name?: string }[] }>;
}

/** Held shared while a tab records its release, exclusively while one deletes. */
const gateLock = (game: string): string => `tc-content:${game}`;
/** Held shared for a page's whole life: "a tab is on this release". */
const releaseLock = (game: string, version: string): string => `tc-content-release:${game}:${version}`;

export interface GcResult {
  removedFiles: number;
  removedBytes: number;
  /** Why nothing was looked at; absent when the store was cleaned. */
  skipped?: 'offline' | 'no-locks' | 'busy' | 'not-current' | 'unknown-release';
}

export class ContentHashError extends Error {
  constructor(readonly hash: string, readonly got: string) {
    super(`a downloaded file does not match its hash (expected ${hash}, got ${got}); it was not kept`);
    this.name = 'ContentHashError';
  }
}

/** A blob request the downloader gave up on: no answer, or no finished body, within its deadline. Retried like any other failure. */
export class ContentTimeoutError extends Error {
  constructor(readonly url: string, readonly ms: number, readonly part: 'response' | 'body') {
    super(`${url}: ${part === 'response' ? 'no answer' : 'the body did not finish'} within ${ms} ms`);
    this.name = 'ContentTimeoutError';
  }
}

/** Store checks `lacking` has under way at once. */
const HAS_AT_ONCE = 64;
const enc = new TextEncoder();
const dec = new TextDecoder();

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const blobPath = (hash: string): string => `content/${hash}`;
const indexPath = (game: string, version: string): string => `content/indexes/${game}-${version}.json`;
const STATE = 'content/state.json';

interface StateFile { schema: 'gen.content-state/0'; games: Record<string, { current: string; previous?: string }> }

interface Task {
  hash: string;
  size: number;
  priority: Priority;
  started: boolean;
  /** In the progress report: something more urgent than the background asked for it. */
  counted: boolean;
  promise: Promise<Uint8Array>;
  resolve(b: Uint8Array): void;
  reject(e: unknown): void;
  order: number;
}

export class ContentDownloader {
  readonly view: IndexView;
  readonly requests: RequestRecord[] = [];
  readonly stats = { bytesFetched: 0, filesFetched: 0, cacheHits: 0, storeErrors: 0 };
  /** What the last `open` found against the release the store held: the bytes a full download of the new release would cost. Null on the first run. */
  update: { from: string; to: string; fetchFiles: number; fetchBytes: number; keepBytes: number } | null = null;
  /** True when the index came from the store because the network was not reachable. */
  offline = false;

  private readonly origin: string;
  private readonly doFetch: FetchLike;
  private readonly base: string;
  private readonly concurrency: number;
  private readonly requestTimeoutMs: number;
  private readonly bodyTimeoutMs: number;
  private readonly tasks = new Map<string, Task>();
  private readonly queue: Task[] = [];
  private readonly memory = new Map<string, Uint8Array>(); // files the store would not take (full disk, blocked writes): the session still works
  private sizes: Map<string, number> | null = null;
  private running = 0;
  private runningBackground = 0;
  private runningUnseen = 0;
  /** What the running match wants sooner than it was asked for, by file (`demand`). */
  private demanded = new Map<string, Priority>();
  /** Background requests at once; the page's background download raises it while nothing else is going on. */
  backgroundSlots = BACKGROUND_SLOTS;
  private order = 0;
  private totals = { filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0 };
  private label = '';
  /** Blob requests on their way, so `halt` can end them. */
  private readonly inFlight = new Set<AbortController>();
  private halted = false;

  private constructor(private readonly opts: DownloaderOptions, index: ContentIndexV0) {
    this.view = new IndexView(index);
    this.origin = opts.origin ?? pageOrigin();
    this.base = new URL(opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`, `${this.origin}/`).href;
    this.doFetch = opts.fetch ?? ((u, i) => (globalThis as unknown as { fetch: FetchLike }).fetch(u, i));
    this.concurrency = Math.max(1, opts.concurrency ?? 8);
    this.requestTimeoutMs = Math.max(1, opts.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS);
    this.bodyTimeoutMs = Math.max(1, opts.bodyTimeoutMs ?? DEFAULT_BODY_TIMEOUT_MS);
  }

  get index(): ContentIndexV0 { return this.view.index; }

  /**
   * Opens the release the content URL serves. The index is fetched fresh (it is the one file that changes under its name); when the network is not reachable the release the store
   * kept is used instead. A new release is remembered, with the one before it, so a rollback costs nothing.
   */
  static async open(opts: DownloaderOptions): Promise<ContentDownloader> {
    const origin = opts.origin ?? pageOrigin();
    const base = new URL(opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`, `${origin}/`).href;
    assertSameOrigin(base, origin);
    const doFetch: FetchLike = opts.fetch ?? ((u, i) => (globalThis as unknown as { fetch: FetchLike }).fetch(u, i));
    const state = await readState(opts.store);
    const recorded = state.games[opts.game];
    let index: ContentIndexV0 | null = null;
    let offline = false;
    let fetchError: unknown = null;
    try {
      const res = await doFetch(`${base}index.json`, { cache: 'no-cache' });
      if (!res.ok) throw new ContentIndexError(`the content index is not at ${base}index.json (HTTP ${res.status})`);
      index = parseContentIndex(await res.text());
    } catch (e) {
      fetchError = e;
      if (e instanceof ContentIndexError) throw e; // a bad or too-new index is not "offline"
      const kept = recorded === undefined ? null : await readStoredIndex(opts.store, opts.game, recorded.current);
      if (kept === null) throw e instanceof Error ? e : new Error(String(e));
      index = kept;
      offline = true;
    }
    void fetchError;
    const dl = new ContentDownloader(opts, index);
    dl.offline = offline;
    await dl.join();
    return dl;
  }

  private get locks(): LocksLike | null {
    return this.opts.locks !== undefined ? this.opts.locks : ((globalThis as { navigator?: { locks?: LocksLike } }).navigator?.locks ?? null);
  }

  /** Says which release this page is on, then records it in the store: both before any file of it is written, and never while another tab is deleting. */
  private async join(): Promise<void> {
    const record = async (): Promise<void> => {
      if (this.offline) return;
      const state = await readState(this.opts.store);
      await this.rememberRelease(state.games[this.opts.game]?.current, state);
    };
    const locks = this.locks;
    if (locks === null) return record();
    await locks.request(gateLock(this.opts.game), { mode: 'shared' }, async () => {
      await new Promise<void>((held, failed) => {
        locks.request(releaseLock(this.opts.game, this.index.version), { mode: 'shared' }, () => { held(); return new Promise<never>(() => {}); }).catch(failed);
      });
      await record();
    });
  }

  private async rememberRelease(currentVersion: string | undefined, state: StateFile): Promise<void> {
    const v = this.index.version;
    const store = this.opts.store;
    try {
      if (currentVersion !== v) {
        const before = currentVersion === undefined ? null : await readStoredIndex(store, this.opts.game, currentVersion);
        if (before !== null) {
          const d = diffIndexes(before, this.index);
          this.update = { from: before.version, to: v, fetchFiles: d.fetch.length, fetchBytes: d.fetchBytes, keepBytes: d.keepBytes };
        }
        await store.write(indexPath(this.opts.game, v), enc.encode(JSON.stringify(this.index)));
        state.games[this.opts.game] = { current: v, ...(currentVersion !== undefined ? { previous: currentVersion } : {}) };
        await store.write(STATE, enc.encode(JSON.stringify(state)));
      } else if ((await store.size(indexPath(this.opts.game, v))) === null) {
        await store.write(indexPath(this.opts.game, v), enc.encode(JSON.stringify(this.index)));
      }
    } catch { this.stats.storeErrors++; }
  }

  // ── what is held ────────────────────────────────────────────────────────

  /** True when the file with this hash is in the store (or held in memory). */
  async has(hash: string): Promise<boolean> {
    if (this.memory.has(hash)) return true;
    const size = (this.sizes ??= this.view.allHashes()).get(hash); // made once: the background asks about every file of the release
    const stored = await this.opts.store.size(blobPath(hash)).catch(() => null);
    return stored !== null && (size === undefined || stored === size);
  }

  /**
   * Which of these files are not held, as `has` would say one by one. One listing answers for what was never stored and the rest are asked about together: a store call waits
   * for the page's main thread, so thousands of them in turn take most of an hour on a page that draws slowly.
   */
  async lacking(hashes: Iterable<string>): Promise<Set<string>> {
    const listed = new Set((await this.opts.store.list('content').catch(() => [])).map((e) => e.name));
    const out = new Set<string>();
    const ask: string[] = [];
    for (const h of new Set(hashes)) {
      if (this.memory.has(h)) continue;
      if (listed.has(h)) ask.push(h); else out.add(h);
    }
    for (let i = 0; i < ask.length; i += HAS_AT_ONCE) {
      const group = ask.slice(i, i + HAS_AT_ONCE);
      const held = await Promise.all(group.map((h) => this.has(h)));
      group.forEach((h, n) => { if (held[n] !== true) out.add(h); });
    }
    return out;
  }

  /** Writes a file the store refused earlier (it is held in memory meanwhile); true when the store has it or nothing was owed. */
  async persist(hash: string): Promise<boolean> {
    const bytes = this.memory.get(hash);
    if (bytes === undefined) return true;
    try { await this.opts.store.write(blobPath(hash), bytes); } catch { this.stats.storeErrors++; return false; }
    this.memory.delete(hash);
    return true;
  }

  /** What fetching these groups would cost right now. */
  async plan(groupIds: readonly string[]): Promise<{ files: number; bytes: number; cachedFiles: number; cachedBytes: number }> {
    const out = { files: 0, bytes: 0, cachedFiles: 0, cachedBytes: 0 };
    for (const [hash, size] of this.view.hashesOf(groupIds)) {
      if (await this.has(hash)) { out.cachedFiles++; out.cachedBytes += size; } else { out.files++; out.bytes += size; }
    }
    return out;
  }

  // ── asking for files ─────────────────────────────────────────────────────

  /** The bytes of a logical file, fetching them if the store does not hold them yet. */
  async readFile(pack: string, path: string, priority: Priority = PRIORITY.interactive): Promise<Uint8Array> {
    const f = this.view.file(pack, path);
    if (f === undefined) throw new PackNotFoundError(`${pack}/${path}`);
    return this.ensureHash(f.hash, f.size, priority);
  }

  /** Makes every file of a group present (fetching what is missing, `priority` first); resolves when all are stored. */
  async ensureGroup(groupId: string, priority: Priority = PRIORITY.needed, label?: string): Promise<void> {
    if (label !== undefined) this.label = label;
    else this.label = groupId;
    const files = this.view.group(groupId);
    const seen = new Set<string>();
    await Promise.all(files.filter((f) => { if (seen.has(f.file.hash)) return false; seen.add(f.file.hash); return true; }).map((f) => this.ensureHash(f.file.hash, f.file.size, priority).then(() => undefined)));
  }

  /**
   * Makes every file of a group present like `ensureGroup`, but a file the store already holds is not read back: for a fetch whose bytes nobody wants yet (the load screen's preload of art
   * a match will ask for later). A warm store costs one size check per file, not the group's megabytes.
   */
  async ensureGroupStored(groupId: string, priority: Priority = PRIORITY.needed, label?: string): Promise<void> {
    this.label = label ?? groupId;
    const seen = new Set<string>();
    const work: Promise<unknown>[] = [];
    for (const f of this.view.group(groupId)) {
      if (seen.has(f.file.hash)) continue;
      seen.add(f.file.hash);
      const { hash, size } = f.file;
      work.push(this.ensureStored(hash, size, priority));
    }
    await Promise.all(work);
  }

  async ensureGroups(groupIds: readonly string[], priority: Priority = PRIORITY.needed): Promise<void> {
    await Promise.all(groupIds.map((g) => this.ensureGroup(g, priority)));
  }

  /** The unit's art, `priority` interactive by default: this is the build-button call. */
  ensureUnit(unitId: string, priority: Priority = PRIORITY.interactive): Promise<void> {
    const u = this.view.unit(unitId);
    if (u === undefined) return Promise.reject(new PackNotFoundError(`unit ${unitId}`));
    return this.ensureGroup(u.group, priority, unitId);
  }

  /** Makes one file present without reading it back: resolves at once when the store holds it, joins the request already on its way, else fetches it. */
  async ensureStored(hash: string, size: number, priority: Priority): Promise<void> {
    if (this.memory.has(hash)) return;
    if (!this.tasks.has(hash) && (await this.opts.store.size(blobPath(hash)).catch(() => null)) === size) return;
    await this.ensureHash(hash, size, priority);
  }

  /** True while anything more urgent than the background is queued or on its way. */
  /** What is on its way, or null when nothing is. The bytes are those of the files somebody is waiting for (background files are not counted). */
  pending(): PendingArt | null {
    return this.tasks.size === 0 ? null : { bytesDone: this.totals.bytesDone, bytesTotal: this.totals.bytesTotal };
  }

  /**
   * Ends every request on its way and starts no other until the returned function is called: the stored files are about to be deleted, and nothing may be written behind the deletion.
   * The files that were asked for fail like any other.
   */
  halt(): () => void {
    this.halted = true;
    for (const c of this.inFlight) c.abort();
    return () => { this.halted = false; this.pump(); };
  }

  foregroundActive(): boolean {
    for (const t of this.tasks.values()) if (t.priority < PRIORITY.background) return true;
    return false;
  }

  /**
   * What the match shows right now, by group. It replaces the last call's, and a queued file goes at the more urgent of this and what its caller asked, so a group that left the screen
   * or the match drops back by itself. It asks for nothing: a group nobody has `ensure`d is not fetched.
   */
  demand(groups: ReadonlyMap<string, Priority>): void {
    const next = new Map<string, Priority>();
    for (const [group, priority] of groups) {
      for (const { file } of this.view.group(group)) if (priority < (next.get(file.hash) ?? Infinity)) next.set(file.hash, priority);
    }
    this.demanded = next;
    this.pump();
  }

  private rank(t: Task): Priority {
    const d = this.demanded.get(t.hash);
    return d !== undefined && d < t.priority ? d : t.priority;
  }

  private ensureHash(hash: string, size: number, priority: Priority): Promise<Uint8Array> {
    const live = this.tasks.get(hash);
    if (live !== undefined) {
      if (!live.started && priority < live.priority) live.priority = priority; // a later, more urgent request jumps the queue
      if (priority < PRIORITY.background && !live.counted && (live.started || this.queue.includes(live))) { this.count(live); this.progress(); }
      return live.promise;
    }
    const mem = this.memory.get(hash);
    if (mem !== undefined) return Promise.resolve(mem);
    let resolve!: (b: Uint8Array) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<Uint8Array>((res, rej) => { resolve = res; reject = rej; });
    const task: Task = { hash, size, priority, started: false, counted: false, promise, resolve, reject, order: this.order++ };
    this.tasks.set(hash, task);
    promise.catch(() => {}); // the caller handles it; an unhandled copy must not crash the page
    void this.fromStoreOrQueue(task);
    return promise;
  }

  private async fromStoreOrQueue(task: Task): Promise<void> {
    try {
      const stored = await this.opts.store.read(blobPath(task.hash)).catch(() => null);
      if (stored !== null && stored.length === task.size) {
        this.stats.cacheHits++;
        this.tasks.delete(task.hash);
        task.resolve(stored);
        return;
      }
      if (stored !== null) await this.opts.store.remove(blobPath(task.hash)).catch(() => {}); // a half-written or foreign file under a hash name: drop it and fetch
    } catch { /* fall through to the network */ }
    // the progress report is of what somebody is waiting for: a background file is not in it
    if (task.priority < PRIORITY.background) this.count(task);
    this.queue.push(task);
    if (task.counted) this.progress();
    this.pump();
  }

  private count(task: Task): void {
    task.counted = true;
    this.totals.filesTotal++;
    this.totals.bytesTotal += task.size;
  }

  private pump(): void {
    while (!this.halted && this.running < this.concurrency) {
      const next = this.pick();
      if (next === null) break;
      next.started = true;
      this.queue.splice(this.queue.indexOf(next), 1);
      this.running++;
      const rank = this.rank(next);
      const background = rank === PRIORITY.background;
      const unseen = rank === PRIORITY.unseen;
      if (background) this.runningBackground++;
      if (unseen) this.runningUnseen++;
      void this.run(next, background).finally(() => {
        this.running--;
        if (background) this.runningBackground--;
        if (unseen) this.runningUnseen--;
        this.pump();
      });
    }
  }

  /** The most urgent queued file; background and unseen files wait while their slots are full, so an urgent request never queues behind them. */
  private pick(): Task | null {
    const urgent = this.running - this.runningBackground - this.runningUnseen;
    let best: Task | null = null;
    let bestRank = Infinity;
    for (const t of this.queue) {
      const rank = this.rank(t);
      if (rank === PRIORITY.background && this.runningBackground >= this.backgroundSlots) continue;
      if (rank === PRIORITY.unseen && (urgent > 0 || this.runningUnseen >= UNSEEN_SLOTS)) continue;
      if (rank < bestRank || (rank === bestRank && best !== null && t.order < best.order)) { best = t; bestRank = rank; }
    }
    return best;
  }

  /**
   * One blob request under two deadlines: the server must answer within `requestTimeoutMs` (a stalled connection would otherwise hold the file, and the artifact's stand-in,
   * for the rest of the match), and the body must finish within `bodyTimeoutMs`. A deadline aborts the request, and its failure is retried like any other.
   */
  private async fetchBlob(url: string, low: boolean): Promise<Uint8Array> {
    const controller = new AbortController();
    this.inFlight.add(controller);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const deadline = (ms: number, part: 'response' | 'body'): Promise<never> => new Promise((_, reject) => {
      // settle the race with our own error first; aborting then rejects the fetch's own promise, which must not win the race
      timer = setTimeout(() => { reject(new ContentTimeoutError(url, ms, part)); controller.abort(); }, ms);
    });
    const stop = (): void => { if (timer !== null) { clearTimeout(timer); timer = null; } };
    try {
      // a background file is a low-priority request, so the page's own loads go ahead of it on the wire
      const answer = this.doFetch(url, { signal: controller.signal, ...(low ? { priority: 'low' as const } : {}) });
      answer.catch(() => {}); // the loser of a race must not report an unhandled rejection
      const res = await Promise.race([answer, deadline(this.requestTimeoutMs, 'response')]);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      stop();
      const body = res.arrayBuffer();
      body.catch(() => {});
      return new Uint8Array(await Promise.race([body, deadline(this.bodyTimeoutMs, 'body')]));
    } finally {
      stop();
      this.inFlight.delete(controller);
    }
  }

  private async run(task: Task, low: boolean): Promise<void> {
    const url = `${this.base}c/${task.hash}`;
    const t0 = Date.now();
    let bytes: Uint8Array | null = null;
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2 && bytes === null && !this.halted; attempt++) {
      try {
        assertSameOrigin(url, this.origin);
        const got = await this.fetchBlob(url, low);
        const hash = await sha256Hex(got);
        if (hash !== task.hash) throw new ContentHashError(task.hash, hash);
        bytes = got;
      } catch (e) {
        lastError = e;
        if (e instanceof ContentHashError) break; // the same bytes again are the same wrong bytes
      }
    }
    if (this.halted) bytes = null; // it arrived as the store was being emptied: not kept
    this.requests.push({ url, hash: task.hash, bytes: bytes?.length ?? 0, ms: Date.now() - t0, priority: task.priority, ok: bytes !== null });
    if (bytes === null) {
      this.tasks.delete(task.hash);
      if (task.counted) { this.totals.filesDone++; this.totals.bytesDone += task.size; this.progress(); } // settled (failed): the bar must not wait for it forever
      task.reject(lastError instanceof Error ? lastError : new Error(this.halted ? 'the downloads were stopped' : String(lastError)));
      return;
    }
    try { await this.opts.store.write(blobPath(task.hash), bytes); } catch { this.stats.storeErrors++; this.memory.set(task.hash, bytes); }
    this.stats.bytesFetched += bytes.length;
    this.stats.filesFetched++;
    this.tasks.delete(task.hash);
    if (task.counted) { this.totals.filesDone++; this.totals.bytesDone += bytes.length; this.progress(); }
    task.resolve(bytes);
  }

  private progress(): void {
    const t = this.totals;
    const active = t.filesDone < t.filesTotal;
    this.opts.onProgress?.({ active, label: this.label, ...t });
    if (!active) this.totals = { filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0 };
  }

  // ── the store's housekeeping ─────────────────────────────────────────────

  /**
   * Deletes the stored files of releases nobody is on: everything under `content/` named by a hash that neither this release nor a release another open tab holds names, and
   * their indexes. It deletes nothing when it cannot be sure: offline (nothing could be fetched again), without Web Locks, while another tab is opening, when the store has
   * since recorded another release than this page's (a newer tab, or another browser on the same library folder), or when a release in use has no readable index.
   */
  async gc(): Promise<GcResult> {
    const nothing = (skipped: NonNullable<GcResult['skipped']>): GcResult => ({ removedFiles: 0, removedBytes: 0, skipped });
    if (this.offline) return nothing('offline');
    const locks = this.locks;
    if (locks === null) return nothing('no-locks');
    const { game } = this.opts;
    const store = this.opts.store;
    return locks.request(gateLock(game), { mode: 'exclusive', ifAvailable: true }, async (lock) => {
      if (lock === null) return nothing('busy');
      const state = await readState(store);
      if (state.games[game]?.current !== this.index.version) return nothing('not-current');
      const keep = new Set<string>();
      const keepIndexes = new Set<string>();
      const add = (g: string, index: ContentIndexV0): void => {
        keepIndexes.add(indexPath(g, index.version));
        for (const files of Object.values(index.packs)) for (const f of Object.values(files)) keep.add(f.hash);
      };
      add(game, this.index);
      const others = Object.entries(state.games).filter(([g]) => g !== game).map(([g, r]) => [g, r.current] as const);
      for (const { name } of (await locks.query()).held ?? []) {
        const m = /^tc-content-release:([^:]+):(.+)$/.exec(name ?? '');
        if (m !== null && !(m[1] === game && m[2] === this.index.version)) others.push([m[1] as string, m[2] as string]);
      }
      for (const [g, version] of others) {
        const index = await readStoredIndex(store, g, version);
        if (index === null) return nothing('unknown-release');
        add(g, index);
      }
      let removedFiles = 0;
      let removedBytes = 0;
      for (const e of await store.list('content')) {
        if (e.kind !== 'file' || !/^[0-9a-f]{64}$/.test(e.name) || keep.has(e.name)) continue;
        const size = (await store.size(`content/${e.name}`)) ?? 0;
        await store.remove(`content/${e.name}`);
        removedBytes += size;
        removedFiles++;
      }
      for (const e of await store.list('content/indexes')) if (e.kind === 'file' && !keepIndexes.has(`content/indexes/${e.name}`)) await store.remove(`content/indexes/${e.name}`);
      return { removedFiles, removedBytes };
    });
  }

  /** A PackSource over one pack of the release: `read` fetches on demand. */
  packSource(pack: string): PackSource {
    return {
      read: (path: string) => this.readFile(pack, path, PRIORITY.interactive),
      has: async (path: string) => this.view.file(pack, path) !== undefined,
    };
  }
}

async function readState(store: ContentStore): Promise<StateFile> {
  const bytes = await store.read(STATE).catch(() => null);
  if (bytes !== null) {
    try {
      const v = JSON.parse(dec.decode(bytes)) as StateFile;
      if (v.schema === 'gen.content-state/0' && typeof v.games === 'object' && v.games !== null) return v;
    } catch { /* a damaged state file is the same as none: the store is a cache */ }
  }
  return { schema: 'gen.content-state/0', games: {} };
}

async function readStoredIndex(store: ContentStore, game: string, version: string): Promise<ContentIndexV0 | null> {
  const bytes = await store.read(indexPath(game, version)).catch(() => null);
  if (bytes === null) return null;
  try { return parseContentIndex(bytes); } catch { return null; }
}
