// The core download's words on the menu and the load screen (UI-D4).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadScreen, MATCH_WORDS, MORE_IN_PLAY } from '../../src/ui/theme2050/screens/load';
import { MainMenu } from '../../src/ui/theme2050/screens/mainMenu';
import { LOAD_START, onMessage } from '../../src/ui/theme2050/loadModel';
import { CORE_OFF, CORE_WORDS, coreLine, idleLine, PLAY_WORDS } from '../../src/content/coreDownload';
import type { CoreState } from '../../src/content/coreDownload';
import { tipOf } from '../../src/ui/tooltip';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';

const find = (e: FakeElement, id: string): FakeElement | undefined => (e.id === id || e.attrs.get('id') === id ? e : e.children.map((c) => find(c, id)).find((x) => x !== undefined));
const RUNNING: CoreState = { status: 'running', done: 100e6, total: 628e6, update: false, persisted: true, whole: false };

describe('the core download on the screens', () => {
  const dom = installFakeDom();
  const g = globalThis as unknown as Record<string, unknown>;
  const before = g['ResizeObserver'];
  beforeEach(() => { vi.useFakeTimers(); g['ResizeObserver'] = class { observe(): void { /* no layout */ } }; });
  afterEach(() => { vi.useRealTimers(); g['ResizeObserver'] = before; });
  afterAll(() => dom.restore());

  it('keeps the MB of a load only while the art step waits', () => {
    const waiting = onMessage(LOAD_START, 'Loading art 37/100 · 84 of 212 MB');
    expect(waiting).toMatchObject({ step: 'art', download: { done: 84, total: 212 } });
    expect(onMessage(waiting, 'Loading art 100/100').download).toBeUndefined();
    expect(onMessage(waiting, 'Starting...').download).toBeUndefined();
  });

  it('shows how many files of a load are in, beside the megabytes', () => {
    const screen = new LoadScreen(() => new Set(), () => null, async () => false);
    screen.show('Firebreak', '', [], '');
    screen.message('Loading art 50/100 · 608 of 616 MB · 812 of 830 files');
    const line = find(screen.el as unknown as FakeElement, 'sh-load-download') as FakeElement;
    expect(line.textContent).toContain('608 of 616 MB · 812 of 830 files');
  });

  it('shows the line on the menu only while there is something to fetch', () => {
    const noop = (): void => {};
    const menu = new MainMenu({ skirmish: noop, firstGame: noop, lastSetup: noop, loadGame: noop, manual: noop, editor: noop, options: noop, credits: noop, about: noop, fullScreen: noop, changeGame: noop });
    const line = find(menu.el as unknown as FakeElement, 'sh-menu-core') as FakeElement;
    expect(line.attrs.has('hidden')).toBe(true); // hidden from the start
    menu.setCore(coreLine(RUNNING));
    expect(line.hidden).toBe(false);
    expect(line.textContent).toContain(CORE_WORDS);
    expect(line.textContent).toContain('100 of 628 MB');
    menu.setCore(coreLine(CORE_OFF));
    expect(line.hidden).toBe(true);
  });

  it('has one button beside it, the other way to have the files, and none when there is nothing to change', () => {
    const noop = (): void => {};
    const menu = new MainMenu({ skirmish: noop, firstGame: noop, lastSetup: noop, loadGame: noop, manual: noop, editor: noop, options: noop, credits: noop, about: noop, fullScreen: noop, changeGame: noop });
    const line = find(menu.el as unknown as FakeElement, 'sh-menu-core') as FakeElement;
    const button = line.querySelector('[data-act="downloads-change"]') as FakeElement;
    const did: string[] = [];
    menu.setCore(coreLine(RUNNING), { label: 'Stop', title: 'Stop it', act: () => did.push('stop') });
    expect([button.hidden, button.textContent, tipOf(button as unknown as HTMLElement)?.text]).toEqual([false, 'Stop', 'Stop it']);
    button.fire('click');
    menu.setCore(idleLine({ total: 2.9e9, missing: 2.7e9 }), { label: 'Download everything now (2.7 GB)', title: 'Fetch it', act: () => did.push('all') });
    expect(line.textContent).toContain(PLAY_WORDS);
    expect(line.textContent).toContain('200 MB of 2.9 GB here');
    button.fire('click');
    expect(did).toEqual(['stop', 'all']);
    menu.setCore(coreLine(RUNNING));
    expect(button.hidden).toBe(true);
    expect(idleLine({ total: 2.9e9, missing: 2.9e9 }).detail).toBe(''); // nothing here yet: the button already says the size
  });

  it('shows the same on the load screen with no time left, and that more arrives in play', () => {
    const screen = new LoadScreen(() => new Set(), () => null, async () => false);
    screen.setCore(RUNNING);
    screen.show('Firebreak', '', [], '');
    const line = find(screen.el as unknown as FakeElement, 'sh-load-download') as FakeElement;
    screen.message('Building objects 4/4...');
    expect(line.hidden).toBe(true);
    for (let mb = 0; mb <= 50; mb += 10) { screen.message(`Loading art ${mb}/100 · ${mb} of 200 MB`); vi.advanceTimersByTime(1000); }
    expect(line.hidden).toBe(false);
    expect(line.textContent).toContain(MATCH_WORDS);
    expect(line.textContent).toContain('50 of 200 MB');
    expect(line.textContent).not.toContain('left');
    expect(line.textContent).toContain(`${CORE_WORDS}: 100 of 628 MB. It carries on while you play.`);
    screen.setCore(CORE_OFF); // the core is held: only this match's art is on its way
    expect(line.textContent).toContain(MATCH_WORDS);
    expect(line.textContent).not.toContain(CORE_WORDS);
    expect(line.textContent).toContain(MORE_IN_PLAY);
    screen.message('Loading art 100/100');
    expect(line.hidden).toBe(true);
    screen.hide();
  });
});
