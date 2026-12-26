// "Delete downloads" with a download on its way: the real downloader, run and deletion over one store. What was deleted must stay deleted on this page, and the next page must not fetch it
// again by itself (UI-D5).
import { ContentDownloader } from '@threat-command/client/content/download';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enc, fakeServer, sha } from '../../../packages/client/tests/helpers/contentRelease';
import { CoreFeed, runCoreDownload } from '../src/content/coreDownload';
import { coreDownloadWanted } from '../src/content/coreWanted';
import { loadDownloadChoice } from '../src/content/downloadChoice';
import { browserSupport } from '../src/ui/theme2050/support';

const page = vi.hoisted(() => ({ store: null as unknown, downloader: null as unknown }));
vi.mock('../src/intake/library', () => ({ openContentStore: async () => page.store }));
vi.mock('../src/content/content2050', () => ({ haltContent: () => (page.downloader as { halt(): () => void }).halt() }));

const NAMES = Array.from({ length: 20 }, (_, i) => `m${i}`);
const body = (n: string): string => `model-${n}-`.repeat(20);

afterEach(() => { vi.unstubAllGlobals(); });

async function downloading() {
  const kept = new Map([['gen.2050.downloads', 'all'], ['gen.settings.terms.accepted', '1']]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  const srv = fakeServer();
  srv.publish({ version: '1', files: Object.fromEntries(NAMES.map((n) => [`p:${n}.glb`, body(n)])), groups: { all: { kind: 'unit', files: NAMES.map((n) => `p:${n}.glb`) } } });
  const store = new MemoryContentStore();
  Object.defineProperty(store, 'kind', { value: 'opfs' });
  let asked = 0;
  const downloader = await ContentDownloader.open({
    baseUrl: 'http://game.test/__gen/content/', store, game: '2050', origin: 'http://game.test', locks: null,
    fetch: async (url, init) => { if (url.includes('/c/')) { asked++; await new Promise((r) => setTimeout(r, 5)); } return srv.fetch(url, init); },
  });
  Object.assign(page, { store, downloader });
  const files = NAMES.map((n) => ({ hash: sha(enc(body(n))), size: enc(body(n)).length }));
  const run = runCoreDownload({ downloader, store, files, feed: new CoreFeed(), wanted: () => loadDownloadChoice() === 'all', wait: () => new Promise((r) => setTimeout(r, 1)) }).catch(() => 'failed');
  await vi.waitFor(async () => expect((await store.list('content')).filter((e) => /^[0-9a-f]{64}$/.test(e.name)).length).toBeGreaterThan(3), { interval: 1 });
  const blobs = async (): Promise<number> => (await store.list('content')).filter((e) => /^[0-9a-f]{64}$/.test(e.name)).length;
  return { store, run, blobs, asked: () => asked };
}

describe('Delete downloads while the game is downloading', () => {
  it('leaves no file, ends the download, and the page that reloads does not start it again', async () => {
    const { store, run, blobs, asked } = await downloading();
    expect(coreDownloadWanted('?game=2050', { choice: loadDownloadChoice(), terms: '1' })).toBe(true);
    await store.write('saves/library.json', enc('{}'));
    await browserSupport.removeDownloads();
    expect(await blobs()).toBe(0);
    const before = asked();
    await run;
    await new Promise((r) => setTimeout(r, 60));
    expect(asked()).toBe(before);
    expect(await blobs()).toBe(0);
    expect(await store.size('saves/library.json')).toBe(2);
    expect(loadDownloadChoice()).toBe('play');
    expect(coreDownloadWanted('?game=2050', { choice: loadDownloadChoice(), terms: '1' })).toBe(false);
  });

  it('a deletion that fails lets the game go on reading its art', async () => {
    const { store, run } = await downloading();
    store.remove = async () => { throw new Error('the folder is gone'); };
    await expect(browserSupport.removeDownloads()).rejects.toThrow('the folder is gone');
    await run;
    const d = page.downloader as ContentDownloader;
    const left = NAMES.find((n) => (d.requests as { hash: string; ok: boolean }[]).every((r) => r.hash !== sha(enc(body(n))) || !r.ok)) as string;
    expect(left).toBeDefined();
    expect(new TextDecoder().decode(await d.readFile('p', `${left}.glb`))).toBe(body(left));
  });
});
