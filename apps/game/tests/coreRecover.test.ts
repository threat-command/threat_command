// The background download's start (coreBoot.ts) when the network or the browser's storage let it down: the real downloader, store and run, a fake server.
import { MemoryPackSource } from '@threat-command/packs';
import { ContentDownloader } from '@threat-command/client/content/download';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeServer, sha, enc } from '../../../packages/client/tests/helpers/contentRelease';

const opened = vi.fn<() => Promise<unknown>>();
vi.mock('../src/content/content2050', () => ({ sharedContent2050: () => opened(), contentUnreachable: () => true }));

const NAMES = ['a', 'b', 'c'];
const body = (n: string): string => `model-${n}-`.repeat(20);
const path = (n: string): string => `content/${sha(enc(body(n)))}`;
const rulesPack = (): MemoryPackSource => new MemoryPackSource(Object.fromEntries(
  ['factions', 'objects', 'commandSets', 'commands', 'upgrades', 'specialPowers', 'objectCreationLists', 'weapons', 'sciences']
    .map((n) => [`rules/${n}.json`, enc(JSON.stringify({ entries: [] }))] as const)
    .concat([['unit-bindings.json', enc(JSON.stringify({ bindings: {} }))]])));

async function release() {
  const srv = fakeServer();
  srv.publish({ version: '1', files: Object.fromEntries(NAMES.map((n) => [`p:${n}.glb`, body(n)])), groups: { all: { kind: 'unit', files: NAMES.map((n) => `p:${n}.glb`) } } });
  const store = new MemoryContentStore();
  Object.defineProperty(store, 'kind', { value: 'folder' });
  const downloader = await ContentDownloader.open({ baseUrl: 'http://game.test/__gen/content/', store, game: '2050', origin: 'http://game.test', fetch: srv.fetch, locks: null });
  return { store, downloader };
}

async function fresh() {
  vi.resetModules();
  const { coreFeed, FULL_MARKER } = await import('../src/content/coreDownload');
  const { startCoreDownload } = await import('../src/content/coreBoot');
  return { startCoreDownload, coreFeed, FULL_MARKER };
}

const network = new EventTarget();
/** What the player chose (content/downloadChoice.ts). */
let choice: 'all' | 'play' = 'all';
beforeEach(() => {
  opened.mockReset();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'gen.2050.downloads' ? choice : null), setItem: () => {} });
  choice = 'all';
  vi.stubGlobal('addEventListener', network.addEventListener.bind(network));
  vi.stubGlobal('removeEventListener', network.removeEventListener.bind(network));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('the start of the background download', () => {
  it('starts when the network comes back, on a first visit that could not reach the release', async () => {
    const { store, downloader } = await release();
    opened.mockResolvedValueOnce(null).mockResolvedValue({ downloader, store });
    const { startCoreDownload, coreFeed } = await fresh();
    const started = startCoreDownload(rulesPack());
    await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    await new Promise((r) => setTimeout(r, 100));
    expect(coreFeed.state.stalled).toBe(true);
    network.dispatchEvent(new Event('online'));
    await started;
    expect(coreFeed.state.stalled).toBeUndefined();
    for (const n of NAMES) expect(await store.size(path(n)), n).not.toBeNull();
  }, 30_000);

  it('fetches again what the browser dropped, although an earlier run had stored everything', async () => {
    const { store, downloader } = await release();
    opened.mockResolvedValue({ downloader, store });
    const { startCoreDownload, coreFeed, FULL_MARKER } = await fresh();
    await startCoreDownload(rulesPack());
    await store.write(FULL_MARKER, enc('{}'));
    await store.remove(path('b'));
    coreFeed.want(['x']);
    await vi.waitFor(async () => expect(await store.size(path('b'))).not.toBeNull());
  }, 30_000);

  it('ends when the player changes to downloading as they play, and goes on where it was when they ask for everything again', async () => {
    const { store, downloader } = await release();
    opened.mockResolvedValue({ downloader, store });
    const { startCoreDownload, coreFeed } = await fresh();
    const stored = async (): Promise<number> => (await Promise.all(NAMES.map((n) => store.size(path(n))))).filter((s) => s !== null).length;
    choice = 'play';
    await startCoreDownload(rulesPack());
    coreFeed.want(['x']); // picking an army on the setup screen fetches nothing ahead either
    await new Promise((r) => setTimeout(r, 50));
    expect(await stored()).toBe(0);
    expect(coreFeed.state.status).not.toBe('running');
    choice = 'all';
    await startCoreDownload(rulesPack());
    expect(await stored()).toBe(NAMES.length);
  }, 30_000);

  it('says what the release weighs and what is missing here, and nothing where files are not kept', async () => {
    const { store, downloader } = await release();
    opened.mockResolvedValue({ downloader, store });
    await fresh();
    const { downloadFacts } = await import('../src/content/coreBoot');
    const each = enc(body('a')).length;
    expect(await downloadFacts()).toEqual({ total: 3 * each, missing: 3 * each });
    await store.write(path('b'), enc(body('b')));
    expect(await downloadFacts()).toEqual({ total: 3 * each, missing: 2 * each });
    opened.mockResolvedValue({ downloader, store: new MemoryContentStore() });
    expect(await downloadFacts()).toBeNull();
    opened.mockResolvedValue(null);
    expect(await downloadFacts()).toBeNull();
  }, 30_000);

  it('is one run even when an army is picked while older files are being removed', async () => {
    const { store, downloader } = await release();
    let removed!: () => void;
    const gc = vi.spyOn(downloader, 'gc').mockImplementation(() => new Promise((r) => { removed = () => r({ removedFiles: 0, removedBytes: 0 }); }));
    const write = store.write.bind(store);
    store.write = async (p, b) => { await new Promise((r) => setTimeout(r, 50)); await write(p, b); };
    opened.mockResolvedValue({ downloader, store });
    const asked = vi.spyOn(downloader, 'has'); // a run asks about every file once as it begins
    const { startCoreDownload, coreFeed } = await fresh();
    const started = startCoreDownload(rulesPack());
    await vi.waitFor(() => expect(gc).toHaveBeenCalled(), { timeout: 10_000 });
    coreFeed.want(['x']);
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(NAMES.length)); // the pick's run is under way
    removed();
    await started;
    expect(asked).toHaveBeenCalledTimes(NAMES.length);
  }, 30_000);
});
