// Self-support for players (2026-12-25): the log, the two resets with what each must keep, and a download that says when the server cannot be reached.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { ContentDownloader } from '@threat-command/client/content/download';
import { removeDownloadedFiles, CoreFeed, coreLine, runCoreDownload, STALLED_WORDS } from '../src/content/coreDownload';
import type { CoreState } from '../src/content/coreDownload';
import { isResetKey, resetSettings } from '../src/settingsExport';
import { logText } from '../src/ui/theme2050/support';
import type { SupportPort } from '../src/ui/theme2050/support';
import { OptionsScreen } from '../src/ui/theme2050/screens/options';
import type { OptionPorts } from '../src/ui/theme2050/optionsPorts';
import { installFakeDom } from './theme2050/fakeDom';
import type { FakeElement } from './theme2050/fakeDom';

const HASH = 'a'.repeat(64);

describe('Delete downloads', () => {
  it('removes the downloaded files and keeps saves, replays, maps, mods, an imported install and anything else in content/', async () => {
    const store = new MemoryContentStore();
    const kept = [
      'saves/library.json', 'saves/s-1/save.json', 'saves/s-1/thumb.jpg', 'replays/library.json', 'replays/r-1/replay.json',
      'maps/library.json', 'mods/2050.json', 'library.json', 'installs/zh-1/manifest.json', 'content/the-players-own.txt',
    ];
    const downloaded = [`content/${HASH}`, 'content/state.json', 'content/indexes/2050-v1.json', 'content/core.json', 'content/full.json'];
    for (const p of [...kept, ...downloaded]) await store.write(p, new Uint8Array([1]));
    const removed = await removeDownloadedFiles(store);
    for (const p of kept) expect(await store.size(p), p).toBe(1);
    expect(removed).toBe(5);
    for (const p of downloaded) expect(await store.size(p), p).toBeNull();
  });
});

function fakeStorage(values: Record<string, string>) {
  const m = new Map(Object.entries(values));
  return { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => void m.delete(k), keys: () => [...m.keys()].sort() };
}

describe('Reset settings', () => {
  it('removes the options and keeps progress, the accepted terms and keys that are not settings', () => {
    const storage = fakeStorage({
      'gen.settings.scroll': '50', 'gen.settings.keys.2050': '{}', 'gen.audio.volumes': '{}', 'gen.ui.res': '', 'gen.2050.ui.scale': '1', 'gen.2050.setup.last': '{}',
      'gen.music.prefs.2050': '{}', 'gen.frontDoor.game': '2050', 'gen.contextResume.quality.v1': '{}',
      'gen.settings.terms.accepted': '1', 'gen.2050.firstgame': 'x', 'gen.2050.challenges': '{}', 'gen.2050.campaign': '{}', 'gen.data.source': 'server', 'another.app': '1',
    });
    expect(resetSettings(storage)).toBe(9);
    expect(storage.keys()).toEqual(['another.app', 'gen.2050.campaign', 'gen.2050.challenges', 'gen.2050.firstgame', 'gen.data.source', 'gen.settings.terms.accepted']);
    expect(isResetKey('gen.2050.campaign')).toBe(false);
  });
});

describe('the Options screen\'s resets and log', () => {
  let dom: ReturnType<typeof installFakeDom> | null = null;
  afterEach(() => { dom?.restore(); dom = null; });

  function screen() {
    dom = installFakeDom();
    const done: string[] = [];
    const support: SupportPort = {
      log: () => 'the log', copy: async (t) => void done.push(`copy ${t}`), download: (t) => void done.push(`save ${t}`),
      resetSettings: () => { done.push('settings'); return 1; }, removeDownloads: async () => void done.push('downloads'), reload: () => void done.push('reload'),
    };
    const o = new OptionsScreen({} as OptionPorts, { get: () => 1, set: () => undefined }, null, support);
    const q = (act: string): FakeElement => (o.el as unknown as FakeElement).querySelector(`[data-act="${act}"]`) as FakeElement;
    const note = (): string => (o.el as unknown as FakeElement).querySelector('.sh-options__data-note')!.textContent ?? '';
    return { o, q, note, done };
  }

  it('does nothing on the first click but say what goes and what stays; the second resets and reloads', async () => {
    const { o, q, note, done } = screen();
    o.open(false, () => undefined);
    q('options-reset-settings').fire('click');
    expect(done).toEqual([]);
    expect(note()).toContain('Keeps saves, replays');
    // the other button does not take this one's confirmation
    q('options-reset-downloads').fire('click');
    expect(done).toEqual([]);
    expect(note()).toContain('Removes the downloaded game art and sounds');
    q('options-reset-downloads').fire('click');
    await vi.waitFor(() => expect(done).toEqual(['downloads', 'reload']));
  });

  it('offers no reset during a game', () => {
    const { o, q } = screen();
    o.open(true, () => undefined);
    expect(q('options-reset-settings').disabled).toBe(true);
    expect(q('options-reset-downloads').disabled).toBe(true);
  });

  it('copies and saves the log', async () => {
    const { o, q, done } = screen();
    o.open(false, () => undefined);
    q('options-copy-log').fire('click');
    q('options-save-log').fire('click');
    await vi.waitFor(() => expect(done).toEqual(['copy the log', 'save the log']));
  });

  it('writes the log with the build and each entry', () => {
    expect(logText([{ atMs: 1500, level: 'error', message: 'boom' }], 'b1', 'UA', new Date('2026-12-25T00:00:00Z')))
      .toBe('Threat Command log, 2026-12-25T00:00:00.000Z\nBuild: b1\nBrowser: UA\n\n+1.5s ERROR boom\n');
  });
});

describe('a download whose server cannot be reached', () => {
  it('says so on the line, and stops saying it when a file arrives', async () => {
    const store = new MemoryContentStore();
    Object.defineProperty(store, 'kind', { value: 'folder' });
    let fails = 4;
    const downloader = {
      has: async () => false, lacking: async (hashes: Iterable<string>) => new Set(hashes), ensureStored: async () => { if (fails-- > 0) throw new TypeError('Failed to fetch'); }, persist: async () => true,
      foregroundActive: () => false, stats: { bytesFetched: 0 }, backgroundSlots: 1, index: { version: 'v' },
    } as unknown as ContentDownloader;
    const feed = new CoreFeed();
    const seen: CoreState[] = [];
    feed.subscribe((s) => seen.push(s));
    let clock = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await runCoreDownload({ downloader, store, feed, files: [{ hash: HASH, size: 1_000_000 }, { hash: 'b'.repeat(64), size: 1_000_000 }], now: () => (clock += 10_000), wait: () => new Promise((r) => setTimeout(r, 0)) });
    const stalled = seen.find((s) => s.stalled === true);
    expect(stalled && coreLine(stalled)?.text).toBe(STALLED_WORDS);
    expect(seen.filter((s) => s.status === 'running').at(-1)?.stalled).toBeUndefined();
    expect(warn).toHaveBeenCalledWith('[2050] the downloads keep failing: Failed to fetch');
    warn.mockRestore();
  });
});
