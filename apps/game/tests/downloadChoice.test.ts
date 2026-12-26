// How the 2050 game's files are offered (UI-D5): the size read off the release's own index, the choice and who is asked, and what the game needs of the browser (boot/needs.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentDownloader } from '@threat-command/client/content/download';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { baseRelease, fakeServer, makeIndex } from '../../../packages/client/tests/helpers/contentRelease';
import type { ReleaseSpec } from '../../../packages/client/tests/helpers/contentRelease';
import { releaseFiles } from '../src/content/coreDownload';
import { downloadChoiceDue, loadDownloadChoice, saveDownloadChoice } from '../src/content/downloadChoice';
import { neededFiles, servedBytes, sizeText, timeAtText, totalBytes } from '../src/content/releaseSize';
import { has3d, lacksMouse } from '../src/boot/needs';

const RELEASE: ReleaseSpec = {
  version: '1',
  files: { 'p:a.glb': 'a'.repeat(100), 'p:b.glb': 'b'.repeat(50), 'p:same-as-b.glb': 'b'.repeat(50), 'p:near.glb': 'c'.repeat(7000), 'p:unnamed.glb': 'd'.repeat(9000) },
  groups: { u: { kind: 'unit', files: ['p:a.glb', 'p:b.glb'] }, s: { kind: 'audio', files: ['p:b.glb', 'p:same-as-b.glb'] }, near: { kind: 'closeup', files: ['p:near.glb', 'p:a.glb'] } },
};

describe('the size of the download', () => {
  it('is every file the game can ask for, once each: not the close-ups it never fetches, nor files no group names', () => {
    expect(totalBytes(neededFiles(makeIndex(RELEASE)))).toBe(150);
  });

  it('is the size of what the background download fetches', async () => {
    for (const spec of [RELEASE, baseRelease()]) {
      const srv = fakeServer();
      srv.publish(spec);
      const dl = await ContentDownloader.open({ baseUrl: 'http://game.test/__gen/content/', store: new MemoryContentStore(), game: 't', origin: 'http://game.test', fetch: srv.fetch });
      const fetched = releaseFiles(dl, []);
      expect(fetched.length).toBeGreaterThan(0);
      expect(fetched.reduce((n, f) => n + f.size, 0)).toBe(totalBytes(neededFiles(dl.index)));
    }
  });

  it('is read from the served index; a build with no release has none, and a server that fails is not taken for one', async () => {
    const answer = (status: number, body: string) => vi.fn(async (_url: string) => ({ ok: status === 200, status, text: async () => body }));
    const get = answer(200, JSON.stringify(makeIndex(RELEASE)));
    expect(await servedBytes(get)).toBe(150);
    expect(get.mock.calls.map((c) => c[0])).toEqual(['/__gen/content/index.json']);
    expect(await servedBytes(answer(404, 'not found'))).toBeNull();
    expect(await servedBytes(answer(200, '<!doctype html><title>the page</title>'))).toBeNull();
    await expect(servedBytes(answer(503, ''))).rejects.toThrow('503');
  });

  it('is said in the units browsers and disks use, with how long it takes', () => {
    expect([2_882e6, 1e9, 999.6e6, 640.4e6, 200].map(sizeText)).toEqual(['2.9 GB', '1.0 GB', '1.0 GB', '640 MB', '1 MB']);
    expect([timeAtText(2_882e6), timeAtText(5e6)]).toEqual(['about 4 minutes at 100 Mbit/s', 'about 1 minute at 100 Mbit/s']);
  });
});

describe('the choice', () => {
  const kept = new Map<string, string>();
  beforeEach(() => { kept.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }); });
  afterEach(() => vi.unstubAllGlobals());
  const due = (link: string, opensMenu = true): boolean => downloadChoiceDue({ opensMenu, params: new URLSearchParams(link), choice: loadDownloadChoice() });

  it('is asked once per browser, on a page that opens the menu and is not automated', () => {
    expect(loadDownloadChoice()).toBeNull();
    expect([due('game=2050'), due('game=2050&mapseed=4', false), due('game=2050&qa=x')]).toEqual([true, false, false]);
    for (const c of ['play', 'all'] as const) {
      saveDownloadChoice(c);
      expect([loadDownloadChoice(), due('game=2050')]).toEqual([c, false]);
    }
    kept.set('gen.2050.downloads', 'something else');
    expect(loadDownloadChoice()).toBeNull();
  });

  it('lasts as long as the page when the browser keeps nothing', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    saveDownloadChoice('play');
    expect(loadDownloadChoice()).toBe('play');
  });
});

describe('what the game needs', () => {
  it('a mouse: missing on a touch screen and at a phone\'s width, there on a computer', () => {
    const w = (innerWidth: number, coarse: boolean) => ({ innerWidth, matchMedia: (q: string) => ({ matches: q === '(pointer: coarse)' && coarse }) as MediaQueryList });
    expect([w(390, true), w(390, false), w(1180, true), w(1440, false), w(1024, false)].map(lacksMouse)).toEqual([true, true, true, false, false]);
  });

  it('3D graphics: WebGL 2, or 1 where that is missing; neither, or a browser that throws, is none. The context it tried is given back', () => {
    const asked = (kinds: string[]) => { const lost = vi.fn(); return { lost, d: { createElement: () => ({ getContext: (k: string) => (kinds.includes(k) ? { getExtension: () => ({ loseContext: lost }) } : null) }) } as unknown as Document }; };
    const two = asked(['webgl2']);
    expect([has3d(two.d), has3d(asked(['webgl']).d), has3d(asked([]).d)]).toEqual([true, true, false]);
    expect(two.lost).toHaveBeenCalledOnce();
    expect(has3d({ createElement: () => { throw new Error('blocked'); } } as unknown as Document)).toBe(false);
  });
});
