// The question about the game's files after the terms (screens/downloads.ts, UI-D5): what it says, and what the shell does with each answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CORE_OFF, coreFeed, PLAY_WORDS } from '../../src/content/coreDownload';
import { DownloadScreen } from '../../src/ui/theme2050/screens/downloads';
import { Shell2050 } from '../../src/ui/theme2050/shell';
import { FakeElement, installFakeDom } from './fakeDom';

const boot = vi.hoisted(() => ({ facts: null as null | { total: number; missing: number }, started: 0, cleaned: 0 }));
vi.mock('../../src/content/coreBoot', () => ({
  downloadFacts: async () => boot.facts, startCoreDownload: async () => { boot.started++; }, removeOlderFiles: async () => { boot.cleaned++; },
}));

const GB = { total: 2_882e6, missing: 2_882e6 };
let dom: ReturnType<typeof installFakeDom>;
let kept: Map<string, string>;
beforeEach(() => {
  dom = installFakeDom();
  kept = new Map([['gen.settings.terms.accepted', '1']]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  vi.stubGlobal('navigator', {});
  Object.assign(boot, { facts: GB, started: 0, cleaned: 0 });
  coreFeed.publish(CORE_OFF);
});
afterEach(() => { dom.restore(); vi.unstubAllGlobals(); });

const press = (d: DownloadScreen, act: 'all' | 'play'): void => ((d.el as unknown as FakeElement).querySelector(`[data-act="downloads-${act}"]`) as FakeElement).fire('click');
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

describe('the question', () => {
  it('says the size and how long it takes, or what is still missing, and holds the screens behind it until it is answered', async () => {
    const d = new DownloadScreen();
    const behind = new FakeElement('div') as FakeElement & { inert?: boolean };
    const text = (): string => (d.el as unknown as FakeElement).textContent;
    expect((d.el as unknown as FakeElement).attrs.has('hidden')).toBe(true); // from the start
    const answer = d.ask(GB, [behind as unknown as HTMLElement]);
    expect([d.el.hidden, d.isOpen, behind.inert]).toEqual([false, true, true]);
    expect(text()).toContain('art and sound are 2.9 GB');
    expect(text()).toContain('2.9 GB, about 4 minutes at 100 Mbit/s.');
    press(d, 'play');
    expect(await answer).toBe('play');
    expect([d.el.hidden, d.isOpen, behind.inert]).toEqual([true, false, false]);
    const again = d.ask({ total: 2_882e6, missing: 640e6 }, []);
    expect(text()).toContain("still needs 640 MB of the game's 2.9 GB");
    press(d, 'all');
    expect(await again).toBe('all');
  });

  it('Escape does not answer it', () => {
    const d = new DownloadScreen();
    void d.ask(GB, []);
    const e = { key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() };
    (d.el as unknown as FakeElement).fire('keydown', e);
    expect([d.isOpen, e.preventDefault.mock.calls.length]).toEqual([true, 1]);
  });
});

describe('the shell after the terms', () => {
  function shell(search = '?game=2050') {
    const calls: string[] = [];
    const lines: { text: string | undefined; button: string | undefined; act?: () => void }[] = [];
    const s = Object.assign(Object.create(Shell2050.prototype) as object, {
      state: 'menu', files: null, downloads: new DownloadScreen(), deps: { opensMenu: true, search }, root: { children: [] },
      menu: { show: () => calls.push('menu'), setCore: (l: { text: string } | null, c?: { label: string; act(): void } | null) => lines.push({ text: l?.text, button: c?.label, ...(c == null ? {} : { act: c.act }) }) },
      showBackdrop: async () => void calls.push('backdrop'), maybeOffer: () => calls.push('offer'),
    }) as unknown as { downloads: DownloadScreen; afterTerms(): Promise<void> };
    return { s, calls, line: () => lines.at(-1) };
  }

  it('asks before anything is fetched: no download and no scene until there is an answer', async () => {
    const { s, calls } = shell();
    const after = s.afterTerms();
    await settle();
    expect([s.downloads.isOpen, boot.started, calls]).toEqual([true, 0, []]);
    press(s.downloads, 'all');
    await after;
    expect([boot.started, kept.get('gen.2050.downloads'), calls]).toEqual([1, 'all', ['menu', 'backdrop', 'offer']]);
  });

  it('"as I play" fetches nothing, is remembered, and the menu line offers the rest by its size', async () => {
    const { s, line } = shell();
    const after = s.afterTerms();
    await settle();
    press(s.downloads, 'play');
    await after;
    expect([boot.started, kept.get('gen.2050.downloads')]).toEqual([0, 'play']);
    expect([line()?.text, line()?.button]).toEqual([PLAY_WORDS, 'Download everything now (2.9 GB)']);
    // the next visit: not asked, nothing started
    const next = shell();
    await next.s.afterTerms();
    expect([next.s.downloads.isOpen, boot.started]).toEqual([false, 0]);
    // until the player asks for it on the menu
    next.line()?.act?.();
    expect([boot.started, kept.get('gen.2050.downloads')]).toEqual([1, 'all']);
  });

  it('does not ask when every file is here, when this build has no release, or on an automated page; what is left of older releases still goes', async () => {
    for (const [facts, search] of [[{ total: 9, missing: 0 }, '?game=2050'], [null, '?game=2050'], [GB, '?game=2050&qa=x']] as const) {
      boot.facts = facts;
      const { s, calls } = shell(search);
      await s.afterTerms();
      expect([s.downloads.isOpen, boot.started, calls]).toEqual([false, 0, ['backdrop', 'offer']]);
    }
    expect(boot.cleaned).toBe(3);
    expect(kept.has('gen.2050.downloads')).toBe(false);
  });

  it('a player who chose everything before is not asked again, and the download goes on once new terms are accepted', async () => {
    kept.set('gen.2050.downloads', 'all');
    const { s } = shell();
    await s.afterTerms();
    expect([s.downloads.isOpen, boot.started]).toEqual([false, 1]);
  });
});
