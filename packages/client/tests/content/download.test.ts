// DS-3: the content downloader. Each test names what it would catch; the mutations that prove them are recorded in LAST_CHAT.md.
import { describe, expect, it } from 'vitest';
import { ContentIndexError, EngineTooOldError, ENGINE_CONTENT_VERSION } from '../../src/content';
import { BACKGROUND_SLOTS, ContentDownloader, ContentHashError, PRIORITY } from '../../src/content/download';
import type { DownloadProgress, FetchLike, FetchResponse, LocksLike } from '../../src/content/download';
import { ForeignOriginError } from '../../src/content/origin';
import { MemoryContentStore } from '../../src/store/contentStore';
import { baseRelease, enc, fakeServer, sha } from '../helpers/contentRelease';
import type { ReleaseSpec } from '../helpers/contentRelease';

const BASE = 'http://game.test/__gen/content/';
const open = (srv: ReturnType<typeof fakeServer>, store: MemoryContentStore, extra: Partial<Parameters<typeof ContentDownloader.open>[0]> = {}): Promise<ContentDownloader> =>
  ContentDownloader.open({ baseUrl: BASE, store, game: 'test', origin: 'http://game.test', fetch: srv.fetch, ...extra });

describe('downloader: fetches only what is asked for', () => {
  it('a unit group fetches that unit\'s files and nothing of the other unit', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const dl = await open(srv, new MemoryContentStore());
    await dl.ensureGroup('unit:u1');
    const got = srv.blobRequests().map((u) => u.slice(BASE.length + 2));
    const idx = dl.index.packs.p ?? {};
    expect(new Set(got)).toEqual(new Set([idx['models/u1.glb']?.hash, idx['visual-states/u1.json']?.hash, idx['textures/shared.ktx2']?.hash]));
    expect(got).not.toContain(idx['models/u2.glb']?.hash);
    expect(got.length).toBe(3);
  });

  it('a texture two units share is fetched once', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const dl = await open(srv, new MemoryContentStore());
    await dl.ensureGroup('unit:u1');
    await dl.ensureGroup('unit:u2');
    const shared = dl.index.packs.p?.['textures/shared.ktx2']?.hash as string;
    expect(srv.blobRequests().filter((u) => u.endsWith(shared)).length).toBe(1);
    expect(srv.blobRequests().length).toBe(5);
  });

  it('every byte is checked against the index: a file with the wrong bytes is refused and not kept', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const store = new MemoryContentStore();
    const dl = await open(srv, store);
    const hash = dl.index.packs.p?.['models/u1.glb']?.hash as string;
    srv.corrupt(hash);
    await expect(dl.readFile('p', 'models/u1.glb')).rejects.toBeInstanceOf(ContentHashError);
    expect(store.files.has(`content/${hash}`)).toBe(false);
  });

  it('ensureGroupStored fetches what is missing, and a warm store is checked by size without reading a byte back', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const store = new MemoryContentStore();
    const dl = await open(srv, store);
    await dl.ensureGroupStored('unit:u1');
    expect(srv.blobRequests().length).toBe(3);
    const idx = dl.index.packs.p ?? {};
    for (const p of ['models/u1.glb', 'visual-states/u1.json', 'textures/shared.ktx2']) expect(store.files.has(`content/${idx[p]?.hash}`)).toBe(true);
    const reads: string[] = [];
    const read = store.read.bind(store);
    store.read = async (p: string) => { reads.push(p); return read(p); };
    await dl.ensureGroupStored('unit:u1'); // warm
    expect(reads.filter((p) => p.startsWith('content/') && !p.startsWith('content/indexes') && p !== 'content/state.json')).toEqual([]);
    expect(srv.blobRequests().length).toBe(3);
  });

  it('a path the index does not hold is a not-found, never a network request', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const dl = await open(srv, new MemoryContentStore());
    const before = srv.urls.length;
    await expect(dl.readFile('p', 'models/missing.glb')).rejects.toThrow(/not found/);
    expect(srv.urls.length).toBe(before);
  });
});

describe('downloader: the store is the cache', () => {
  it('a second visit fetches no file: only the index', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const store = new MemoryContentStore();
    const a = await open(srv, store);
    await a.ensureGroups(['core', 'unit:u1']);
    const filesFirst = srv.blobRequests().length;
    expect(filesFirst).toBe(5);
    const b = await open(srv, store); // the page reloads
    await b.ensureGroups(['core', 'unit:u1']);
    expect(srv.blobRequests().length).toBe(filesFirst);
    expect(b.stats.cacheHits).toBe(5);
    expect(b.stats.filesFetched).toBe(0);
  });

  it('a file stored with the wrong size (a half write) is dropped and fetched again', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const store = new MemoryContentStore();
    const hash = sha(enc('{"id":"u1"}'));
    store.files.set(`content/${hash}`, enc('{"id":'));
    const dl = await open(srv, store);
    expect(new TextDecoder().decode(await dl.readFile('p', 'visual-states/u1.json'))).toBe('{"id":"u1"}');
    expect(srv.blobRequests().length).toBe(1);
  });

  it('a store that refuses writes still plays: the files are held for the session', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const store = new MemoryContentStore({ writable: false });
    const dl = await open(srv, store);
    await dl.ensureGroup('unit:u2');
    expect((await dl.readFile('p', 'visual-states/u2.json')).length).toBeGreaterThan(0);
    expect(dl.stats.storeErrors).toBeGreaterThan(0);
    expect(srv.blobRequests().length).toBe(3); // read back from memory, not fetched twice
  });
});

describe('downloader: an update fetches only the changed files', () => {
  const release2 = (): ReleaseSpec => {
    const r = baseRelease('2');
    r.files['p:models/u1.glb'] = 'model-u1-CHANGED-'.repeat(100); // one file changes; everything else is byte-identical
    return r;
  };

  it('release 2 costs one file, and the plan says so before any download', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease('1'));
    const store = new MemoryContentStore();
    const a = await open(srv, store);
    await a.ensureGroups(['core', 'unit:u1', 'unit:u2']);
    srv.urls.length = 0;
    srv.publish(release2());
    const b = await open(srv, store);
    expect(b.update).toMatchObject({ from: '1', to: '2', fetchFiles: 1 });
    expect(b.update?.fetchBytes).toBe(enc('model-u1-CHANGED-'.repeat(100)).length);
    await b.ensureGroups(['core', 'unit:u1', 'unit:u2']);
    expect(srv.blobRequests().length).toBe(1);
    expect(b.stats.filesFetched).toBe(1);
  });
});

describe('downloader: files of releases no tab is on are deleted', () => {
  const OLD = sha(enc('model-u1-'.repeat(100)));
  const NEW = sha(enc('model-u1-CHANGED-'.repeat(100)));
  const ALL = ['core', 'unit:u1', 'unit:u2'];
  const next = (): ReleaseSpec => {
    const r = baseRelease('2');
    r.files['p:models/u1.glb'] = 'model-u1-CHANGED-'.repeat(100);
    return r;
  };
  const named = (dl: ContentDownloader): string[] => [...new Set(Object.values(dl.index.packs).flatMap((p) => Object.values(p).map((f) => `content/${f.hash}`)))].sort();
  const blobs = (store: MemoryContentStore): string[] => [...store.files.keys()].filter((k) => /^content\/[0-9a-f]{64}$/.test(k)).sort();
  /** A tab: its own locks manager over the one origin's, so closing it releases what it holds. */
  const origin = (): { tab: () => { locks: LocksLike; close: () => void } } => {
    const id = `${Math.random()}`; // node's real Web Locks, one namespace per test
    return {
      tab: () => {
        const releases: (() => void)[] = [];
        const real = (globalThis as unknown as { navigator: { locks: LocksLike } }).navigator.locks;
        const locks: LocksLike = {
          request: <T>(name: string, options: Parameters<LocksLike['request']>[1], cb: (lock: unknown) => T | Promise<T>): Promise<T> =>
            real.request(`${id}|${name}`, options, (lock) => (name.startsWith('tc-content-release:')
              ? Promise.race([cb(lock) as Promise<T>, new Promise<T>((done) => releases.push(() => done(undefined as T)))])
              : cb(lock))),
          query: async () => ({ held: ((await real.query()).held ?? []).filter((l) => l.name?.startsWith(`${id}|`)).map((l) => ({ name: l.name!.slice(id.length + 1) })) }),
        };
        return { locks, close: () => { for (const r of releases) r(); } };
      },
    };
  };
  /** A store that held all of release 1, whose tab has closed; release 2 is now served. */
  const updated = async (): Promise<{ srv: ReturnType<typeof fakeServer>; store: MemoryContentStore; tabs: ReturnType<typeof origin> }> => {
    const srv = fakeServer();
    const store = new MemoryContentStore();
    const tabs = origin();
    srv.publish(baseRelease('1'));
    const first = tabs.tab();
    await (await open(srv, store, { locks: first.locks })).ensureGroups(ALL);
    first.close();
    srv.publish(next());
    return { srv, store, tabs };
  };

  it('a store with an old release ends up holding only the current one\'s files', async () => {
    const { srv, store, tabs } = await updated();
    store.files.set('content/full.json', enc('{}')); // not a release file
    store.files.set('packs/mine/a', enc('the player\'s own'));
    const dl = await open(srv, store, { locks: tabs.tab().locks });
    await dl.ensureGroups(ALL);
    expect(await dl.gc()).toEqual({ removedFiles: 1, removedBytes: enc('model-u1-'.repeat(100)).length });
    expect(blobs(store)).toEqual(named(dl));
    expect([...store.files.keys()].filter((k) => k.startsWith('content/indexes/'))).toEqual(['content/indexes/test-2.json']);
    expect(store.files.has('content/full.json')).toBe(true);
    expect(store.files.has('packs/mine/a')).toBe(true);
  });

  it('a file another open tab\'s release uses stays until that tab closes', async () => {
    const srv = fakeServer();
    const store = new MemoryContentStore();
    const tabs = origin();
    srv.publish(baseRelease('1'));
    const oldTab = tabs.tab();
    await (await open(srv, store, { locks: oldTab.locks })).ensureGroups(ALL);
    srv.publish(next());
    const dl = await open(srv, store, { locks: tabs.tab().locks });
    await dl.ensureGroups(ALL);
    expect((await dl.gc()).removedFiles).toBe(0);
    expect(store.files.has(`content/${OLD}`)).toBe(true);
    oldTab.close();
    await new Promise((r) => setTimeout(r, 10));
    expect((await dl.gc()).removedFiles).toBe(1);
    expect(store.files.has(`content/${OLD}`)).toBe(false);
  });

  it('a tab still on the old release deletes nothing of the newer one', async () => {
    const srv = fakeServer();
    const store = new MemoryContentStore();
    const tabs = origin();
    srv.publish(baseRelease('1'));
    const old = await open(srv, store, { locks: tabs.tab().locks });
    await old.ensureGroups(ALL);
    srv.publish(next());
    const newer = tabs.tab();
    await (await open(srv, store, { locks: newer.locks })).ensureGroups(ALL);
    newer.close();
    expect(await old.gc()).toMatchObject({ removedFiles: 0, skipped: 'not-current' });
    expect(store.files.has(`content/${NEW}`)).toBe(true);
  });

  it('nothing is deleted without locks, offline, while a tab is opening, or when an open tab\'s release cannot be read', async () => {
    const { srv, store, tabs } = await updated();
    expect(await (await open(srv, store, { locks: null })).gc()).toMatchObject({ skipped: 'no-locks' });
    const tab = tabs.tab();
    const dl = await open(srv, store, { locks: tab.locks });
    let finish!: () => void;
    const opening = tabs.tab().locks.request('tc-content:test', { mode: 'shared' }, () => new Promise<void>((r) => { finish = r; }));
    await new Promise((r) => setTimeout(r, 10));
    expect(await dl.gc()).toMatchObject({ skipped: 'busy' });
    finish();
    await opening;
    void tabs.tab().locks.request('tc-content-release:test:0.9', { mode: 'shared' }, () => new Promise<never>(() => {}));
    await new Promise((r) => setTimeout(r, 10));
    expect(await dl.gc()).toMatchObject({ skipped: 'unknown-release' });
    const offline = await open(srv, store, { locks: tabs.tab().locks, fetch: () => Promise.reject(new Error('no network')) });
    expect(await offline.gc()).toMatchObject({ skipped: 'offline' });
    expect(store.files.has(`content/${OLD}`)).toBe(true);
  });
});

describe('downloader: halted while the stored files are deleted', () => {
  it('ends the requests on their way, keeps nothing that arrives and asks for nothing more, until it is let go', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    let arrive = (): void => {};
    let asked = 0;
    // the first answer comes only after the halt, from a server that ignores the abort: its bytes are whole and right, and still must not be written
    const fetch: FetchLike = async (url, init) => {
      if (url.includes('/c/') && asked++ === 0) await new Promise<void>((r) => { arrive = r; });
      return srv.fetch(url, init);
    };
    const store = new MemoryContentStore();
    const dl = await open(srv, store, { fetch, concurrency: 1 });
    const first = dl.readFile('p', 'models/u1.glb').then(() => 'read', () => 'failed');
    const second = dl.readFile('p', 'models/u2.glb').then(() => 'read', () => 'failed');
    while (asked === 0) await new Promise((r) => setTimeout(r, 1));
    const files = async (): Promise<number> => (await store.list('content')).filter((e) => /^[0-9a-f]{64}$/.test(e.name)).length;
    const goOn = dl.halt();
    arrive();
    expect(await first).toBe('failed');
    await new Promise((r) => setTimeout(r, 20));
    expect(asked).toBe(1); // the second was never asked for
    expect(await files()).toBe(0);
    goOn();
    expect(await second).toBe('read');
    expect(await files()).toBe(1);
  });
});

describe('downloader: a stalled request is abandoned, not waited on', () => {
  it('a fetch that never resolves is abandoned at the request timeout, and the file arrives when a later try answers', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    let hangs = 2; // the two immediate tries of one readFile
    const fetch: FetchLike = (url, init) => {
      if (url.includes('/c/') && hangs > 0) { hangs--; return new Promise<FetchResponse>(() => {}); } // never resolves, and ignores the abort: the deadline must settle it
      return srv.fetch(url, init);
    };
    const dl = await open(srv, new MemoryContentStore(), { fetch, requestTimeoutMs: 10 });
    const hash = dl.index.packs.p?.['models/u1.glb']?.hash as string;
    await expect(dl.readFile('p', 'models/u1.glb')).rejects.toMatchObject({ name: 'ContentTimeoutError', part: 'response', ms: 10 });
    expect(dl.requests.filter((r) => r.hash === hash && !r.ok).length).toBe(1); // the file is settled as failed, not left in flight
    expect(srv.blobRequests().length).toBe(0); // the server was never reached
    // the App's back-off ledger asks again after its pause: this time the server answers, and the model's bytes arrive
    const got = await dl.readFile('p', 'models/u1.glb');
    expect(new TextDecoder().decode(got)).toBe('model-u1-'.repeat(100));
    expect(dl.requests.filter((r) => r.hash === hash && r.ok).length).toBe(1);
    expect(srv.blobRequests().length).toBe(1);
  });

  it('a request that never answers is aborted at the deadline: the signal actually fires', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    let aborted = 0;
    let fetches = 0;
    const fetch: FetchLike = (url, init) => {
      if (!url.includes('/c/')) return srv.fetch(url, init);
      fetches++;
      return new Promise<FetchResponse>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted++;
          reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
        });
      });
    };
    const dl = await open(srv, new MemoryContentStore(), { fetch, requestTimeoutMs: 10 });
    await expect(dl.readFile('p', 'models/u1.glb')).rejects.toMatchObject({ name: 'ContentTimeoutError', part: 'response', ms: 10 });
    expect(fetches).toBe(2); // one file's two tries
    expect(aborted).toBe(2); // each stalled request was aborted, not merely abandoned
  });

  it('a body that never finishes is abandoned at the body timeout', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const fetch: FetchLike = async (url, init) => {
      if (!url.includes('/c/')) return srv.fetch(url, init);
      return { ok: true, status: 200, text: async () => '', arrayBuffer: () => new Promise<ArrayBuffer>(() => {}) };
    };
    const dl = await open(srv, new MemoryContentStore(), { fetch, requestTimeoutMs: 1000, bodyTimeoutMs: 10 });
    await expect(dl.readFile('p', 'models/u1.glb')).rejects.toMatchObject({ name: 'ContentTimeoutError', part: 'body', ms: 10 });
  });

  it('a body that never finishes is aborted at its deadline too', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    let aborted = 0;
    const fetch: FetchLike = async (url, init) => {
      if (!url.includes('/c/')) return srv.fetch(url, init);
      return {
        ok: true, status: 200, text: async () => '',
        arrayBuffer: () => new Promise<ArrayBuffer>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            aborted++;
            reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
          });
        }),
      };
    };
    const dl = await open(srv, new MemoryContentStore(), { fetch, requestTimeoutMs: 1000, bodyTimeoutMs: 10 });
    await expect(dl.readFile('p', 'models/u1.glb')).rejects.toMatchObject({ name: 'ContentTimeoutError', part: 'body', ms: 10 });
    expect(aborted).toBe(2); // one file's two tries, each aborted at the body deadline
  });

  it('a body slower than the request timeout still finishes: a normal slow download is not cut off', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const fetch: FetchLike = async (url, init) => {
      const res = await srv.fetch(url, init);
      if (!url.includes('/c/')) return res;
      const read = res.arrayBuffer.bind(res);
      return { ok: res.ok, status: res.status, text: res.text.bind(res), arrayBuffer: async () => { await new Promise((r) => setTimeout(r, 40)); return read(); } };
    };
    const dl = await open(srv, new MemoryContentStore(), { fetch, requestTimeoutMs: 10, bodyTimeoutMs: 1000 });
    const got = await dl.readFile('p', 'models/u1.glb');
    expect(new TextDecoder().decode(got)).toBe('model-u1-'.repeat(100));
  });
});

describe('downloader: priority', () => {
  it('a button press jumps ahead of queued background files', async () => {
    const srv = fakeServer();
    const r = baseRelease();
    for (let i = 0; i < 6; i++) r.files[`p:bg/${i}.bin`] = `background-${i}-`.repeat(50);
    r.groups.roster = { kind: 'unit', files: Object.keys(r.files).filter((f) => f.startsWith('p:bg/')) };
    srv.publish(r);
    srv.latency = 5;
    const dl = await open(srv, new MemoryContentStore(), { concurrency: 1 });
    const roster = dl.ensureGroup('roster', PRIORITY.background);
    await new Promise((res) => setTimeout(res, 1)); // the first background file is in flight, five wait
    const press = dl.ensureUnit('u2'); // interactive
    await Promise.all([roster, press]);
    const order = dl.requests.map((q) => q.priority);
    // concurrency 1: after the file already running, every interactive file is served before any further background file
    const firstBg = order.indexOf(PRIORITY.background);
    const lastInteractive = order.lastIndexOf(PRIORITY.interactive);
    expect(order.filter((p) => p === PRIORITY.interactive).length).toBe(3);
    expect(lastInteractive).toBeLessThan(order.indexOf(PRIORITY.background, firstBg + 1));
  });

  it('background streaming never uses more than the background slots', async () => {
    const srv = fakeServer();
    const r = baseRelease();
    for (let i = 0; i < 10; i++) r.files[`p:bg/${i}.bin`] = `background-${i}-`.repeat(50);
    r.groups.roster = { kind: 'unit', files: Object.keys(r.files).filter((f) => f.startsWith('p:bg/')) };
    srv.publish(r);
    srv.latency = 4;
    const dl = await open(srv, new MemoryContentStore(), { concurrency: 6 });
    await dl.ensureGroup('roster', PRIORITY.background);
    expect(srv.inflight.max).toBe(BACKGROUND_SLOTS);
    srv.inflight.max = 0;
    await dl.ensureGroup('unit:u1', PRIORITY.needed);
    expect(srv.inflight.max).toBeGreaterThan(0);
  });
});

describe('downloader: progress', () => {
  it('reports files and bytes while it works and goes inactive when the queue is empty', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    srv.latency = 2;
    const seen: DownloadProgress[] = [];
    const dl = await open(srv, new MemoryContentStore(), { onProgress: (p) => seen.push({ ...p }) });
    await dl.ensureGroup('unit:u1', PRIORITY.needed, 'u1');
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.some((p) => p.active && p.filesDone < p.filesTotal)).toBe(true);
    const last = seen[seen.length - 1] as DownloadProgress;
    expect(last.active).toBe(false);
    expect(last.filesDone).toBe(3);
    expect(last.filesTotal).toBe(3);
    expect(last.bytesDone).toBe(last.bytesTotal);
    expect(seen.every((p) => p.label === 'u1')).toBe(true);
  });

  it('leaves background files out of the report until something more urgent asks for one', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    srv.latency = 2;
    const seen: DownloadProgress[] = [];
    const dl = await open(srv, new MemoryContentStore(), { onProgress: (p) => seen.push({ ...p }) });
    await dl.ensureGroup('unit:u1', PRIORITY.background);
    expect(seen).toEqual([]);
    const other = await open(srv, new MemoryContentStore(), { onProgress: (p) => seen.push({ ...p }) });
    await Promise.all([other.ensureGroup('unit:u1', PRIORITY.background), other.ensureGroup('unit:u1', PRIORITY.needed)]);
    const last = seen[seen.length - 1] as DownloadProgress;
    expect(last).toMatchObject({ active: false, filesDone: 3, filesTotal: 3 });
  });

  it('a cached file adds nothing to the bar', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const store = new MemoryContentStore();
    await (await open(srv, store)).ensureGroup('unit:u1');
    const seen: DownloadProgress[] = [];
    const dl = await open(srv, store, { onProgress: (p) => seen.push(p) });
    await dl.ensureGroup('unit:u1');
    expect(seen).toEqual([]);
  });
});

describe('downloader: the network is one origin', () => {
  it('refuses a content URL on another origin before it asks anything', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    await expect(ContentDownloader.open({ baseUrl: 'https://cdn.example.net/content/', store: new MemoryContentStore(), game: 'test', origin: 'http://game.test', fetch: srv.fetch })).rejects.toBeInstanceOf(ForeignOriginError);
    expect(srv.urls).toEqual([]);
  });

  it('every request of a whole session is on the page\'s origin', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const dl = await open(srv, new MemoryContentStore());
    await dl.ensureGroups(['core', 'unit:u1', 'unit:u2']);
    expect(srv.urls.length).toBeGreaterThan(5);
    expect(srv.urls.filter((u) => new URL(u).origin !== 'http://game.test')).toEqual([]);
  });
});

describe('downloader: the release and the engine', () => {
  it('uses the release the store kept when the network is down', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    const store = new MemoryContentStore();
    await (await open(srv, store)).ensureGroup('unit:u1');
    srv.offline = true;
    const dl = await open(srv, store);
    expect(dl.offline).toBe(true);
    expect((await dl.readFile('p', 'models/u1.glb')).length).toBeGreaterThan(0); // from the store
    await expect(dl.readFile('p', 'models/u2.glb')).rejects.toThrow(); // not downloaded, and there is no network
  });

  it('with no network and nothing stored, opening fails plainly', async () => {
    const srv = fakeServer();
    srv.publish(baseRelease());
    srv.offline = true;
    await expect(open(srv, new MemoryContentStore())).rejects.toThrow(/Failed to fetch/);
  });

  it('refuses a release that needs a newer engine, with the reload message', async () => {
    const srv = fakeServer();
    const r = baseRelease();
    r.engine = '9.0';
    srv.publish(r);
    await expect(open(srv, new MemoryContentStore())).rejects.toBeInstanceOf(EngineTooOldError);
    await expect(open(srv, new MemoryContentStore())).rejects.toThrow(/Reload the page/);
  });

  it('refuses a document that is not an index (a dev server answering with its index.html)', async () => {
    const srv = fakeServer();
    const store = new MemoryContentStore();
    await expect(ContentDownloader.open({ baseUrl: BASE, store, game: 'test', origin: 'http://game.test', fetch: async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '<!doctype html>' }) })).rejects.toBeInstanceOf(ContentIndexError);
    void srv;
  });

  it('the engine content version is the one tools/ship writes into every index', async () => {
    const { ENGINE_CONTENT_VERSION: shipped } = await import('../../../../tools/ship/ship');
    expect(shipped).toBe(ENGINE_CONTENT_VERSION);
  });
});
