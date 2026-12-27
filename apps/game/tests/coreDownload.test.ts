// The core download (content/coreDownload.ts, UI-D4): what it fetches and in what order, how it gives way to the menu and a match, what keeps it from running, and its words.
import { describe, expect, it, vi } from 'vitest';
import { ContentDownloader, PRIORITY } from '@threat-command/client/content/download';
import type { FetchLike } from '@threat-command/client/content/download';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import type { ContentStore } from '@threat-command/client/store/contentStore';
import { BACKOFF_FIRST_MS, CORE_FULL_WORDS, CORE_MARKER, CORE_NOT_PERSISTED, CORE_OFF, CORE_SPARE_BYTES, CORE_TIER_BYTES, CORE_UPDATE_WORDS, CORE_WORDS, CoreFeed, coreLine, coreTemplates, FULL_MARKER, GAME_UPDATE_WORDS, GAME_WORDS, paceCore, releaseFiles, runCoreDownload } from '../src/content/coreDownload';
import type { CoreFile, CoreRules, CoreState } from '../src/content/coreDownload';
import { fakeServer, sha, enc } from '../../../packages/client/tests/helpers/contentRelease';
import type { ReleaseSpec } from '../../../packages/client/tests/helpers/contentRelease';

const BASE = 'http://game.test/__gen/content/';
const NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const body = (n: string): string => `model-${n}-`.repeat(20);
const file = (n: string): CoreFile => ({ hash: sha(enc(body(n))), size: enc(body(n)).length });
const FILES = NAMES.map(file);

function release(): ReleaseSpec {
  return { version: '1', files: Object.fromEntries(NAMES.map((n) => [`p:${n}.glb`, body(n)])), groups: { all: { kind: 'unit', files: NAMES.map((n) => `p:${n}.glb`) } } };
}

/** A store that keeps its files across a reload, as OPFS does (the memory store's twin under another kind). */
function keptStore(): MemoryContentStore {
  const s = new MemoryContentStore();
  Object.defineProperty(s, 'kind', { value: 'opfs' });
  return s;
}

/** A server whose file requests wait until the test lets them go. */
function gated() {
  const srv = fakeServer();
  srv.publish(release());
  const waiting: { hash: string; low: boolean; go(): void }[] = [];
  const asked: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    if (!url.includes('/c/')) return srv.fetch(url);
    const hash = url.slice(url.lastIndexOf('/') + 1);
    asked.push(hash);
    await new Promise<void>((go) => waiting.push({ hash, low: init?.priority === 'low', go }));
    return srv.fetch(url);
  };
  return { srv, fetch, waiting, asked, release: () => { for (const w of waiting.splice(0)) w.go(); } };
}

const open = (store: ContentStore, fetch: FetchLike): Promise<ContentDownloader> => ContentDownloader.open({ baseUrl: BASE, store, game: 't', origin: 'http://game.test', fetch });
const nameOf = (hash: string): string => NAMES[FILES.findIndex((f) => f.hash === hash)] as string;
const quick = (): Promise<void> => new Promise((r) => setTimeout(r, 2));
const until = (f: () => boolean): Promise<void> => vi.waitFor(() => { expect(f()).toBe(true); }, { interval: 2, timeout: 2000 });
const pump = async (g: ReturnType<typeof gated>, run: Promise<unknown>): Promise<void> => {
  let over = false;
  void run.then(() => { over = true; });
  while (!over) { g.release(); await quick(); }
};

describe('the core set', () => {
  const rules: CoreRules = {
    factions: [
      { id: 'A', playable: true, startingBuilding: 'hqA', startingUnits: ['builderA'] },
      { id: 'B', playable: true, startingBuilding: 'hqB', startingUnits: ['builderB'] },
      { id: 'Civilian', playable: false, startingBuilding: 'civ', startingUnits: [] },
    ],
    objects: [{ id: 'builderA', commandSet: 'sa' }, { id: 'builderB', commandSet: 'sb' }, { id: 'dear', commandSet: null, cost: { money: 900 } }, { id: 'cheap', commandSet: null, cost: { money: 100 } }, { id: 'mid', commandSet: null, cost: { money: 500 } }],
    commandSets: [{ id: 'sa', slots: [{ command: 'dear' }, { command: 'mid' }] }, { id: 'sb', slots: [{ command: 'cheap' }] }],
    commands: [{ id: 'dear', action: 'dozerConstruct', object: 'dear' }, { id: 'mid', action: 'dozerConstruct', object: 'mid' }, { id: 'cheap', action: 'unitBuild', object: 'cheap' }],
  };

  it('is every playable start, then the map objects, then what they build cheapest first within the budget', () => {
    const t = coreTemplates(rules, () => 100, (x) => x, 200);
    expect(t).toEqual(['hqA', 'builderA', 'hqB', 'builderB', 'u2050.SupplyDock', 'u2050.obj.MisfireCannon', 'u2050.obj.DroneTower', 'u2050.obj.WarFactory', 'u2050.obj.SolarTower', 'cheap', 'mid']);
    expect(CORE_TIER_BYTES).toBe(385_000_000);
  });
});

describe('the core download', () => {
  it('fetches what is missing in order, six at a time in the menus, as low-priority requests, and nothing on a second visit', async () => {
    const g = gated();
    const store = keptStore();
    const feed = new CoreFeed();
    const states: CoreState[] = [];
    feed.subscribe((s) => states.push(s));
    const dl = await open(store, g.fetch);
    const run = runCoreDownload({ downloader: dl, store, files: FILES, feed, wait: quick });
    await until(() => g.waiting.length === 6);
    await quick(); await quick();
    expect(g.waiting.map((w) => [nameOf(w.hash), w.low])).toEqual(NAMES.slice(0, 6).map((n) => [n, true]));
    await pump(g, run);
    expect(await run).toBe('done');
    expect(g.asked.map(nameOf)).toEqual(NAMES);
    expect(states[1]).toMatchObject({ status: 'running', done: 0, total: FILES.reduce((a, f) => a + f.size, 0), update: false });
    expect(feed.state).toEqual(CORE_OFF);
    expect(await store.size(CORE_MARKER)).not.toBeNull();

    const again = gated();
    const seen: CoreState[] = [];
    const feed2 = new CoreFeed();
    feed2.subscribe((s) => seen.push(s));
    expect(await runCoreDownload({ downloader: await open(store, again.fetch), store, files: FILES, feed: feed2, wait: quick })).toBe('done');
    expect(again.asked).toEqual([]);
    expect(seen).toEqual([CORE_OFF]); // nothing was ever said
  });

  it('says it is downloading while it still looks through the store, without asking the store about files it never had', async () => {
    const g = gated();
    const store = keptStore();
    const dl = await open(store, g.fetch);
    await store.write(`content/${FILES[0]?.hash}`, enc(body('a')));
    await store.write(`content/${FILES[1]?.hash}`, enc('cut short'));
    const size = store.size.bind(store);
    const asked: string[] = [];
    let answer = (): void => {};
    const answered = new Promise<void>((r) => { answer = r; });
    // a page that draws slowly: the store's answers about its files do not come
    store.size = async (path) => { if (/^content\/[0-9a-f]{64}$/.test(path)) { asked.push(path.slice(8)); await answered; } return size(path); };
    const feed = new CoreFeed();
    const run = runCoreDownload({ downloader: dl, store, files: FILES, feed, wait: quick });
    await until(() => asked.length > 0 && feed.state.status === 'running');
    expect(feed.state).toMatchObject({ status: 'running', total: 0, whole: true });
    expect(coreLine(feed.state)?.text).toBe(GAME_WORDS);
    // the two that are there, both at once; the six never stored are known from one listing
    expect(asked.map(nameOf)).toEqual(['a', 'b']);
    answer();
    await pump(g, run);
    expect(await run).toBe('done');
    expect(g.asked.map(nameOf).sort()).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(feed.state).toEqual(CORE_OFF);
  });

  it('lets a match jump the queue and never fetches a file on its way twice', async () => {
    const g = gated();
    const store = keptStore();
    const dl = await open(store, g.fetch);
    const feed = new CoreFeed();
    const run = runCoreDownload({ downloader: dl, store, files: FILES, feed, wait: quick });
    await until(() => g.waiting.length === 6);
    // Start: the match wants `b`, already on its way, and `f`, the last of the core set
    feed.hold(true);
    const match = Promise.all([FILES[1], FILES[7]].map((f) => dl.ensureStored((f as CoreFile).hash, (f as CoreFile).size, PRIORITY.needed)));
    await until(() => g.waiting.length === 7);
    expect(g.asked.map(nameOf)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'h']);
    g.release();
    await match;
    await quick(); await quick();
    expect(g.asked).toHaveLength(7); // held: nothing new while the game loads and runs
    feed.hold(false);
    await pump(g, run);
    expect(g.asked.map(nameOf)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'h', 'g']);
  });

  it("waits while the menu's own files are on their way", async () => {
    const g = gated();
    const store = keptStore();
    const dl = await open(store, g.fetch);
    const menu = dl.ensureStored((FILES[4] as CoreFile).hash, (FILES[4] as CoreFile).size, PRIORITY.needed);
    const run = runCoreDownload({ downloader: dl, store, files: FILES, feed: new CoreFeed(), wait: quick });
    await until(() => g.waiting.length === 1);
    await quick(); await quick();
    expect(g.asked.map(nameOf)).toEqual(['e']);
    await pump(g, run);
    await menu;
    expect(g.asked.map(nameOf)).toEqual(['e', 'a', 'b', 'c', 'd', 'f', 'g', 'h']);
  });

  it('does not run in a store that cannot keep files, or without the room', async () => {
    const g = gated();
    const feed = new CoreFeed();
    const kept = keptStore();
    const memory = new MemoryContentStore();
    expect(await runCoreDownload({ downloader: await open(memory, g.fetch), store: memory, files: FILES, feed })).toBe('skipped');
    const storage = { estimate: async () => ({ usage: 0, quota: 100_000_000 }), persisted: async () => false, persist: async () => false };
    expect(await runCoreDownload({ downloader: await open(kept, g.fetch), store: kept, files: FILES, feed, storage })).toBe('skipped');
    expect(g.asked).toEqual([]);
    expect(feed.state).toEqual(CORE_OFF);
  });

  it('stops when the player no longer wants it: the files on their way arrive, no other is asked for, and the line goes', async () => {
    const g = gated();
    const store = keptStore();
    const feed = new CoreFeed();
    let wanted = true;
    const run = runCoreDownload({ downloader: await open(store, g.fetch), store, files: FILES, feed, wait: quick, wanted: () => wanted });
    await until(() => g.waiting.length === 6);
    wanted = false;
    await pump(g, run);
    expect(await run).toBe('stopped');
    expect(g.asked.map(nameOf)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(feed.state).toEqual(CORE_OFF);
    expect(await store.size(CORE_MARKER)).toBeNull();
    expect(await runCoreDownload({ downloader: await open(store, g.fetch), store, files: FILES, feed, wanted: () => false })).toBe('stopped');
    expect(g.asked.length).toBe(6);
  });

  it('asks the browser to keep the files, and stops with its reason when the store will not take one', async () => {
    const g = gated();
    const store = keptStore();
    const write = store.write.bind(store);
    // a full disk: no file of the release is taken any more
    store.write = async (path, bytes) => { if (FILES.some((f) => path === `content/${f.hash}`)) throw new Error('QuotaExceededError'); await write(path, bytes); };
    const persist = vi.fn(async () => true);
    const feed = new CoreFeed();
    const run = runCoreDownload({ downloader: await open(store, g.fetch), store, files: FILES, feed, storage: { persist, persisted: async () => false }, wait: quick });
    await pump(g, run);
    expect(await run).toBe('full');
    expect(persist).toHaveBeenCalledOnce();
    expect(g.asked.length).toBeLessThan(NAMES.length);
    expect(coreLine(feed.state)?.text).toBe(CORE_FULL_WORDS);
    expect(await store.size(CORE_MARKER)).toBeNull();
  });

  it('keeps trying after failures, with a growing wait, until every file is stored', async () => {
    const srv = fakeServer();
    srv.publish(release());
    let down = 16; // eight files' worth: the downloader itself tries each twice
    let clock = 0;
    const tried: number[] = [];
    const store = keptStore();
    const dl = await open(store, async (url, init) => {
      if (url.includes('/c/')) { tried.push(clock); if (down-- > 0) throw new TypeError('Failed to fetch'); }
      return srv.fetch(url, init);
    });
    const wait = async (ms: number): Promise<void> => { clock += ms * 20; await quick(); };
    expect(await runCoreDownload({ downloader: dl, store, files: FILES, feed: new CoreFeed(), now: () => clock, wait })).toBe('done');
    expect(await store.size(CORE_MARKER)).not.toBeNull();
    // after the line comes back the failed files are fetched too
    for (const f of FILES) expect(await dl.has(f.hash)).toBe(true);
    const gaps = [...new Set(tried)].map((t, i, all) => t - (all[i - 1] ?? 0)).filter((g) => g >= BACKOFF_FIRST_MS);
    expect(gaps.length).toBeGreaterThanOrEqual(3);
    expect(gaps[1]).toBeGreaterThan(gaps[0] as number);
  });

  it('the connection coming back ends the growing wait at once', async () => {
    const network = new EventTarget();
    vi.stubGlobal('addEventListener', network.addEventListener.bind(network));
    vi.stubGlobal('removeEventListener', network.removeEventListener.bind(network));
    try {
      const store = keptStore();
      const srv = fakeServer();
      srv.publish(release());
      let down = false;
      let tries = 0;
      const dl = await open(store, async (url, init) => { if (down && !url.endsWith('index.json')) { tries++; throw new TypeError('Failed to fetch'); } return srv.fetch(url, init); });
      down = true;
      // the clock stands still: a wait, once started, never runs out by itself
      const run = runCoreDownload({ downloader: dl, store, files: FILES, feed: new CoreFeed(), now: () => 0, wait: quick });
      await until(() => tries >= 6);
      await quick(); await quick();
      down = false;
      network.dispatchEvent(new Event('online'));
      expect(await run).toBe('done');
      for (const f of FILES) expect(await dl.has(f.hash)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('runs on a page that opened offline from the stored index, and finishes when the line is back', async () => {
    const store = keptStore();
    const srv = fakeServer();
    srv.publish(release());
    await open(store, srv.fetch); // an earlier visit kept the index
    let down = true;
    let tries = 0;
    const dl = await open(store, async (url, init) => { if (down) { tries++; throw new TypeError('Failed to fetch'); } return srv.fetch(url, init); });
    expect(dl.offline).toBe(true);
    let t = 0;
    const run = runCoreDownload({ downloader: dl, store, files: FILES, feed: new CoreFeed(), now: () => (t += 60_000), wait: quick });
    await until(() => tries > 4);
    down = false;
    expect(await run).toBe('done');
    for (const f of FILES) expect(await dl.has(f.hash)).toBe(true);
  });

  it('writes a file again after one refused write, without fetching it twice, and goes on', async () => {
    const store = keptStore();
    const write = store.write.bind(store);
    let refused = 0;
    store.write = async (path, bytes) => {
      if (path === `content/${(FILES[2] as CoreFile).hash}` && refused < 2) { refused++; throw new Error('UnknownError'); }
      await write(path, bytes);
    };
    const srv = fakeServer();
    srv.publish(release());
    const dl = await open(store, srv.fetch);
    expect(await runCoreDownload({ downloader: dl, store, files: FILES, feed: new CoreFeed(), wait: quick })).toBe('done');
    for (const f of FILES) expect(await store.size(`content/${f.hash}`)).toBe(f.size);
    expect(srv.blobRequests().filter((u) => u.endsWith((FILES[2] as CoreFile).hash))).toHaveLength(1);
  });
});

/** A release with everything the whole download has to sort: the core set, sounds, a prop, other units, a close-up model and a file no group names. */
function wholeRelease(version = '1', changed: Record<string, string> = {}): ReleaseSpec {
  const names = ['start', 'late', 'prop', 'sound', 'close', 'loose'];
  return {
    version,
    files: Object.fromEntries(names.map((n) => [`p:${n}.glb`, changed[n] ?? body(n)])),
    groups: {
      'unit:late': { kind: 'unit', files: ['p:late.glb'] }, 'unit:start': { kind: 'unit', files: ['p:start.glb'] }, 'prop:Barn': { kind: 'unit', files: ['p:prop.glb'] },
      'audio:t': { kind: 'audio', files: ['p:sound.glb'] }, 'closeup:late': { kind: 'closeup', files: ['p:close.glb'] },
    },
  };
}
const hashOf = (n: string): string => sha(enc(body(n)));
function runWholeDownloader(store: ContentStore): Promise<ContentDownloader> {
  const srv = fakeServer();
  srv.publish(wholeRelease());
  return open(store, srv.fetch);
}

async function runWhole(store: ContentStore, spec: ReleaseSpec, opts: { feed?: CoreFeed; storage?: { estimate?(): Promise<{ usage: number; quota: number }> } } = {}) {
  const srv = fakeServer();
  srv.publish(spec);
  const asked: string[] = [];
  const dl = await open(store, async (url, init) => { if (url.includes('/c/')) asked.push(url.slice(url.lastIndexOf('/') + 1)); return srv.fetch(url, init); });
  const core = [file('start')];
  const feed = opts.feed ?? new CoreFeed();
  const states: CoreState[] = [];
  feed.subscribe((s) => states.push(s));
  const result = await runCoreDownload({ downloader: dl, store, files: core, rest: releaseFiles(dl, core), feed, wait: quick, ...(opts.storage === undefined ? {} : { storage: opts.storage }) });
  return { dl, asked, result, running: states.filter((s) => s.status === 'running') };
}

describe('the whole release', () => {
  it('carries on past the core set until every file a match can ask for is stored, core first', async () => {
    const store = keptStore();
    const { dl, asked, result, running } = await runWhole(store, wholeRelease());
    expect(result).toBe('done');
    expect(asked).toEqual(['start', 'sound', 'prop', 'late'].map(hashOf)); // no close-up model, nothing no group names
    expect(releaseFiles(dl, []).map((f) => f.hash)).not.toContain(hashOf('close'));
    expect(running[0]).toMatchObject({ done: 0, total: ['start', 'sound', 'prop', 'late'].reduce((a, n) => a + file(n).size, 0), update: false, whole: true });
    expect(coreLine(running[0] as CoreState)?.text).toBe(GAME_WORDS);
    expect(await store.size(FULL_MARKER)).not.toBeNull();
  });

  it('asks for nothing when all of it is stored, and only for what an update changed', async () => {
    const store = keptStore();
    await runWhole(store, wholeRelease());
    const again = await runWhole(store, wholeRelease());
    expect(again.asked).toEqual([]);
    expect(again.running).toEqual([]);
    const next = 'model-late-second-'.repeat(20);
    const update = await runWhole(store, wholeRelease('2', { late: next }));
    expect(update.asked).toEqual([sha(enc(next))]);
    expect(update.running[0]).toMatchObject({ done: 0, total: enc(next).length, update: true });
    expect(coreLine(update.running[0] as CoreState)?.text).toBe(GAME_UPDATE_WORDS);
  });

  it('calls the rest a first download for a player who only had the core set', async () => {
    const store = keptStore();
    await runCoreDownload({ downloader: await runWholeDownloader(store), store, files: [file('start')], feed: new CoreFeed(), wait: quick });
    const { asked, running } = await runWhole(store, wholeRelease());
    expect(asked).toEqual(['sound', 'prop', 'late'].map(hashOf));
    expect(running[0]).toMatchObject({ done: file('start').size, update: false });
  });

  it('keeps to the core set where there is no room for the rest', async () => {
    const store = keptStore();
    const storage = { estimate: async () => ({ usage: 0, quota: CORE_SPARE_BYTES + file('start').size }), persisted: async () => true, persist: async () => true };
    const { asked, result, running } = await runWhole(store, wholeRelease(), { storage });
    expect(result).toBe('done');
    expect(asked).toEqual([hashOf('start')]);
    expect(running[0]).toMatchObject({ total: file('start').size, whole: false });
    expect(await store.size(FULL_MARKER)).toBeNull();
    expect((await runWhole(store, wholeRelease(), { storage: { ...storage, estimate: async () => ({ usage: 0, quota: CORE_SPARE_BYTES }) } })).result).toBe('skipped');
  });

  it('goes on one file at a time while a match runs, behind whatever the match asks for, and waits out its load', async () => {
    const g = gated();
    const store = keptStore();
    const dl = await open(store, g.fetch);
    const feed = new CoreFeed();
    paceCore('loading', feed);
    const run = runCoreDownload({ downloader: dl, store, files: FILES, feed, wait: quick });
    await quick(); await quick();
    expect(g.asked).toEqual([]);
    paceCore('game', feed);
    await until(() => g.waiting.length === 1);
    await quick(); await quick();
    expect(g.asked.map(nameOf)).toEqual(['a']);
    // a build button: it goes out at once, and nothing more of the background's until it is in
    const f = FILES[7] as CoreFile;
    const urgent = dl.ensureStored(f.hash, f.size, PRIORITY.interactive);
    await until(() => g.waiting.length === 2);
    expect(g.waiting[1]).toMatchObject({ hash: f.hash, low: false });
    (g.waiting.splice(0, 1)[0] as { go(): void }).go();
    await quick(); await quick();
    expect(g.asked.map(nameOf)).toEqual(['a', 'h']);
    g.release();
    await urgent;
    await pump(g, run);
    expect(await run).toBe('done');
    expect(g.asked.map(nameOf)).toEqual(['a', 'h', 'b', 'c', 'd', 'e', 'f', 'g']);
  });

  it('fetches the armies in play three at a time through the load and the match, then nothing in a load and one at a time in a match', async () => {
    const g = gated();
    const store = keptStore();
    const dl = await open(store, g.fetch);
    const feed = new CoreFeed();
    const army = [FILES[2], FILES[3], FILES[4], FILES[5]] as CoreFile[]; // c d e f
    feed.want(['A']);
    paceCore('loading', feed);
    const run = runCoreDownload({ downloader: dl, store, files: FILES, armies: () => ({ first: [], order: army, wanted: [army], others: [] }), feed, wait: quick });
    await until(() => g.waiting.length === 3);
    await quick(); await quick();
    expect(g.asked.map(nameOf)).toEqual(['c', 'd', 'e']);
    g.release();
    await until(() => g.waiting.length === 1);
    g.release();
    await quick(); await quick(); await quick();
    expect(g.asked.map(nameOf)).toEqual(['c', 'd', 'e', 'f']); // the armies are in: the load has the line to itself again
    paceCore('game', feed);
    await until(() => g.waiting.length === 1);
    await quick(); await quick();
    expect(g.asked.map(nameOf)).toEqual(['c', 'd', 'e', 'f', 'a']);
    await pump(g, run);
    expect(await run).toBe('done');
  });
});

describe('the words', () => {
  const running: CoreState = { status: 'running', done: 210_400_000, total: 628_000_000, update: false, persisted: true, whole: false };

  it('says one time and the megabytes, and no time left', () => {
    expect(coreLine(running)).toEqual({ text: CORE_WORDS, detail: '210 of 628 MB', note: '' });
    expect(CORE_WORDS).toBe("Downloading the game's core files, one time");
  });

  it('says when the browser may clear them, calls a later download an update, and says nothing when there is nothing to fetch', () => {
    expect(coreLine({ ...running, persisted: false })?.note).toBe(CORE_NOT_PERSISTED);
    expect(coreLine({ ...running, update: true })?.text).toBe(CORE_UPDATE_WORDS);
    expect(coreLine(CORE_OFF)).toBeNull();
  });
});

describe('the file count beside the megabytes', () => {
  it('counts each file as it arrives, so a slow download is seen to move', async () => {
    const g = gated();
    const store = keptStore();
    const feed = new CoreFeed();
    const dl = await open(store, g.fetch);
    const run = runCoreDownload({ downloader: dl, store, files: FILES, feed, wait: quick });
    await until(() => g.waiting.length > 0);
    expect(feed.state.files).toEqual({ done: 0, total: 8 });
    expect(coreLine(feed.state)?.detail).toContain('MB · 0 of 8 files');
    const seen: number[] = [];
    feed.subscribe((s) => { if (s.files !== undefined) seen.push(s.files.done); });
    await pump(g, run);
    expect(seen).toContain(1);
    expect(seen.at(-1)).toBe(8);
  });
});

