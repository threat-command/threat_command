// Two things a first-time player could not do or see (release review): leave the Challenges list (eight cards ran off the bottom with no scroll, and Escape went unheard after a click
// on a blank part of it), and tell that Space had paused the match. Layout has no engine here, so the scroll is checked on the stylesheet and on the built DOM, as dialogFit does.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hud2050View } from '../../src/ui/theme2050/hud';
import { ChallengesScreen } from '../../src/ui/theme2050/screens/challenges';
import { FakeElement, installFakeDom } from './fakeDom';

const sheet = (name: string): string => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/ui/theme2050', name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n/g, ' ');
/** Every declaration the sheet gives exactly this selector. */
const rules = (css: string, sel: string): string => [...css.matchAll(new RegExp(`(?<=^|[{}])\\s*${sel.replace(/[.[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join(' ');

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => { dom = installFakeDom(); });
afterEach(() => { dom.restore(); vi.unstubAllGlobals(); });

const text = { mapTitle: (slug: string) => slug, setupLine: (): null => null, words: (): null => null };
const escape = (over: object = {}) => ({ key: 'Escape', defaultPrevented: false, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...over });

describe('the Challenges list', () => {
  it('scrolls its cards between the header and Back, which stay on screen', () => {
    const grid = rules(sheet('challenges/challenges.css'), '.sh-chlist__grid');
    expect(grid).toMatch(/overflow-y: auto/);
    expect(grid).toMatch(/min-height: 0;/);
    expect(grid).toMatch(/flex: 1 1 auto/);
    const s = new ChallengesScreen({ play: vi.fn(), back: vi.fn() });
    s.show({}, text, false);
    const el = s.el as unknown as FakeElement;
    const [scroller] = el.all('sh-chlist__grid');
    expect(scroller?.querySelectorAll('article')).toHaveLength(8);
    expect(scroller?.querySelector('[data-act="challenges-back"]')).toBeNull();
    expect(el.querySelector('[data-act="challenges-back"]')).not.toBeNull();
  });

  it('keeps Tab from the game while open, and leaves the browser to move the focus', () => {
    const s = new ChallengesScreen({ play: vi.fn(), back: vi.fn() });
    s.show({}, text, false);
    const tab = escape({ key: 'Tab' });
    (dom.body.parent as FakeElement).fire('keydown', tab);
    expect(tab.stopPropagation).toHaveBeenCalledTimes(1);
    expect(tab.preventDefault).toHaveBeenCalledTimes(0);
  });

  it('closes on Escape when the focus has left the sheet, and only while it is open', () => {
    const back = vi.fn();
    const s = new ChallengesScreen({ play: vi.fn(), back });
    const page = dom.body.parent as FakeElement;
    page.fire('keydown', escape());
    expect(back).toHaveBeenCalledTimes(0);
    s.show({}, text, false);
    s.show({}, text, false);
    page.fire('keydown', escape({ key: 'Enter' }));
    page.fire('keydown', escape({ defaultPrevented: true }));
    expect(back).toHaveBeenCalledTimes(0);
    page.fire('keydown', escape());
    expect(back).toHaveBeenCalledTimes(1);
    s.hide();
    page.fire('keydown', escape());
    expect(back).toHaveBeenCalledTimes(1);
  });
});

describe('the Paused sign', () => {
  it('shows from the moment the clock stops until it runs again, in a game only', () => {
    vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined });
    let inGame = true;
    const hud = new FakeElement('div');
    const view = new Hud2050View(new FakeElement('footer') as never, hud as never, () => false, {
      inGame: () => inGame, escape: () => false, openMenu: () => undefined, blocksKeys: () => false, groups: () => [], recallGroup: () => undefined, groupArt: () => null,
    });
    const frame = (paused: boolean): void => view.frame({ tick: 0, paused, skirmishLive: true, usesPower: true, selection: null, player: undefined } as never);
    const [sign] = hud.all('sh-paused') as [FakeElement];
    const shown = (): string | null => (sign.hidden ? null : sign.textContent);
    expect(shown()).toBeNull();
    frame(false);
    expect(shown()).toBeNull();
    frame(true);
    expect(shown()).toBe('Paused');
    frame(true);
    expect(shown()).toBe('Paused');
    frame(false);
    expect(shown()).toBeNull();
    frame(true);
    inGame = false;
    frame(true);
    expect(shown()).toBeNull();
    expect(rules(sheet('hud.css'), '.sh-paused')).toMatch(/pointer-events: none/);
    expect(rules(sheet('hud.css'), '.sh-paused[hidden]')).toMatch(/display: none/);
  });
});
