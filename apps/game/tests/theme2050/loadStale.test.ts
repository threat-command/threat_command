// A page left open across a deploy: a load that stops moving, on a server that now has another build, says to reload instead of waiting for ever.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadScreen, STALL_MS, UPDATED_TEXT, WAITING_TEXT } from '../../src/ui/theme2050/screens/load';
import { decoderFile } from '@threat-command/client/render/decoderNet';
import { entryScriptOf, pageIsStale } from '../../src/boot/staleBuild';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';

const find = (e: FakeElement, cls: string): FakeElement | undefined => (e.className.split(' ').includes(cls) ? e : e.children.map((c) => find(c, cls)).find((x) => x !== undefined));
const page = (hash: string): string => `<head><script type="module" crossorigin src="/assets/main-${hash}.js"></script><link rel="modulepreload" href="/assets/babylon-x.js"></head>`;

describe('a load on a page older than the server', () => {
  const dom = installFakeDom();
  const g = globalThis as unknown as Record<string, unknown>;
  const before = { ResizeObserver: g['ResizeObserver'] };
  beforeEach(() => { vi.useFakeTimers(); g['ResizeObserver'] = class { observe(): void { /* no layout */ } }; });
  afterEach(() => { vi.useRealTimers(); g['ResizeObserver'] = before.ResizeObserver; vi.unstubAllGlobals(); });
  afterAll(() => dom.restore());

  const open = (stale: () => Promise<boolean>): { screen: LoadScreen; notice: () => FakeElement } => {
    const screen = new LoadScreen(() => new Set(), () => null, stale);
    screen.show('Firebreak', '', [], '');
    return { screen, notice: () => find(screen.el as unknown as FakeElement, 'sh-load__updated') as FakeElement };
  };

  it('says to reload, with a button, once the load has stopped moving', async () => {
    const t = open(async () => true);
    t.screen.message('Building objects 4/4...');
    await vi.advanceTimersByTimeAsync(STALL_MS - 1000);
    expect(t.notice().hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(STALL_MS);
    expect(t.notice().hidden).toBe(false);
    expect(t.notice().textContent).toContain(UPDATED_TEXT);
    expect(t.notice().textContent).toContain('Reload');
    t.screen.hide();
  });

  it('says nothing while the load moves, and nothing for a slow load on a current page', async () => {
    const moving = open(async () => true);
    for (let i = 1; i <= 6; i++) { moving.screen.message(`Building objects ${i}/6...`); await vi.advanceTimersByTimeAsync(STALL_MS / 2); }
    expect(moving.notice().hidden).toBe(true);
    moving.screen.hide();
    const slow = open(async () => false);
    await vi.advanceTimersByTimeAsync(STALL_MS * 4);
    expect(slow.notice().hidden).toBe(true);
    slow.screen.hide();
  });

  it('says it is waiting for the connection while a decoder file has not arrived, and stops saying so when it has', async () => {
    let up = false;
    vi.stubGlobal('fetch', async () => { if (!up) throw new TypeError('Failed to fetch'); return new Response('x'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = open(async () => false);
    const waiting = (): FakeElement => find(t.screen.el as unknown as FakeElement, 'sh-load__offline') as FakeElement;
    expect(waiting().hidden).toBe(true);
    const file = decoderFile('/decoders/test.js');
    await vi.advanceTimersByTimeAsync(10);
    expect(waiting().hidden).toBe(false);
    expect(waiting().textContent).toContain(WAITING_TEXT);
    up = true;
    await vi.advanceTimersByTimeAsync(STALL_MS);
    await file;
    expect(waiting().hidden).toBe(true);
    warn.mockRestore();
    t.screen.hide();
  });

  it('knows a stale page by its entry script', async () => {
    expect(entryScriptOf(page('CrNcksd-'))).toBe('/assets/main-CrNcksd-.js');
    vi.stubGlobal('document', { querySelector: () => ({ getAttribute: () => '/assets/main-CrNcksd-.js' }) });
    vi.stubGlobal('location', { origin: 'https://game.test', pathname: '/' });
    vi.stubGlobal('fetch', async () => new Response(page('C1V0Zt48')));
    expect(await pageIsStale()).toBe(true);
    vi.stubGlobal('fetch', async () => new Response(page('CrNcksd-')));
    expect(await pageIsStale()).toBe(false);
    vi.stubGlobal('fetch', async () => { throw new TypeError('the server is restarting'); });
    expect(await pageIsStale()).toBe(false);
  });

  it('asks its own site, even on a path that begins //', async () => {
    const asked: string[] = [];
    vi.stubGlobal('document', { querySelector: () => ({ getAttribute: () => '/assets/main-a.js' }) });
    vi.stubGlobal('location', { origin: 'https://game.test', pathname: '//other.example/' });
    vi.stubGlobal('fetch', async (url: string) => { asked.push(url); return new Response(page('a')); });
    await pageIsStale();
    expect(asked.map((u) => new URL(u, 'https://game.test/').host)).toEqual(['game.test']);
  });
});
