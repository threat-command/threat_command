// The first-run terms (screens/terms.ts): the About and terms page over the 2050 main menu once per browser, never over a direct start or automated QA, and gone for good once
// accepted (settings.ts keeps the accepted version in localStorage).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installFakeDom } from './fakeDom';
import { helpBook } from '../../src/help/helpBook';
import { loadTermsAccepted, saveTermsAccepted } from '../../src/settings';
import { opensShell } from '../../src/ui/theme2050';
import { TERMS_TOPIC, TERMS_VERSION, TermsScreen, termsDue } from '../../src/ui/theme2050/screens/terms';

const q = (s: string): URLSearchParams => new URLSearchParams(s);
/** What the shell asks on mount (shell.ts): the page's link and what this browser keeps. */
const dueFor = (link: string): boolean => termsDue({ opensMenu: opensShell(q(link)), params: q(link), accepted: loadTermsAccepted() });

const store = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};

describe('when the first-run terms show', () => {
  beforeEach(() => vi.stubGlobal('localStorage', store()));
  afterEach(() => vi.unstubAllGlobals());

  it('shows on a fresh browser that opens the main menu', () => {
    expect(loadTermsAccepted()).toBeNull();
    expect(dueFor('game=2050')).toBe(true);
    expect(dueFor('game=2050&dev-data=1')).toBe(true);
  });

  it('never shows over a link that starts a game at once, or under automated QA', () => {
    for (const link of ['game=2050&mapseed=7', 'game=2050&mapcore=s1-first-light', 'game=2050&scenario=synthetic/determinism', 'game=2050&rules=fixture', 'game=2050&autopilot=easy', 'game=2050&mapsettings={}']) {
      expect(dueFor(link), link).toBe(false);
    }
    expect(dueFor('game=2050&qa=sk-play')).toBe(false);
  });

  it('shows once: after accepting this version it does not show again; a newer version shows once more', () => {
    expect(dueFor('game=2050')).toBe(true);
    saveTermsAccepted(TERMS_VERSION);
    expect(localStorage.getItem('gen.settings.terms.accepted')).toBe(TERMS_VERSION);
    expect(dueFor('game=2050')).toBe(false);
    // the reload: a fresh read of the same storage
    expect(termsDue({ opensMenu: true, params: q('game=2050'), accepted: loadTermsAccepted() })).toBe(false);
    expect(termsDue({ opensMenu: true, params: q('game=2050'), accepted: 'an older version' })).toBe(true);
  });

  it('shows on every visit when the browser keeps nothing (storage blocked), rather than never', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    saveTermsAccepted(TERMS_VERSION);
    expect(loadTermsAccepted()).toBeNull();
    expect(dueFor('game=2050')).toBe(true);
  });
});

describe('the terms dialog', () => {
  let dom: ReturnType<typeof installFakeDom>;
  beforeAll(async () => { await helpBook(); }, 30000);
  beforeEach(() => { dom = installFakeDom(); vi.stubGlobal('localStorage', store()); });
  afterEach(() => { dom.restore(); vi.unstubAllGlobals(); });

  it('shows the whole About and terms page over the screens behind it, ignores Escape, and accepting keeps it, hides it and gives the screens back', async () => {
    const accepted: string[] = [];
    const t = new TermsScreen(() => { saveTermsAccepted(TERMS_VERSION); accepted.push('yes'); });
    const el = t.el as unknown as FakeElement;
    const menu = new FakeElement('section');
    const shownBefore = new FakeElement('div');
    expect(await t.open(helpBook(), [menu, shownBefore, el] as unknown as HTMLElement[])).toBe(true);
    expect(el.hidden).toBe(false);
    expect(t.isOpen).toBe(true);
    expect((menu as unknown as HTMLElement).inert).toBe(true);
    expect((el as unknown as HTMLElement).inert).not.toBe(true);
    // the same words as the Field Manual's page: the title, every section, the asides, the closing line
    expect(el.querySelector('[id="sh-terms-title"]')?.textContent).toBe('About and terms');
    const text = el.textContent;
    for (const s of ['Threat Command is an independent, fan-made real-time strategy game.', 'No warranty', 'No support', 'Your data and backups', 'Privacy', 'Hosted version',
      'Limitation of liability', 'By using Threat Command, you accept these terms.', 'Thanks for playing. We hope it makes your day a little more fun.']) expect(text, s).toContain(s);
    expect(text).not.toContain('*');
    expect(el.all('sh-prose__aside')).toHaveLength(6);
    // Escape does not close it
    el.fire('keydown', { key: 'Escape', preventDefault: () => {}, stopPropagation: () => {} });
    expect(el.hidden).toBe(false);
    // one button, with its tooltip
    const buttons = el.querySelectorAll('button');
    expect(buttons.map((b) => b.getAttribute('data-act'))).toEqual(['terms-accept']);
    expect(buttons[0]?.textContent).toBe('Accept and continue');
    buttons[0]?.fire('click');
    expect(el.hidden).toBe(true);
    expect(t.isOpen).toBe(false);
    expect((menu as unknown as HTMLElement).inert).toBe(false);
    expect(accepted).toEqual(['yes']);
    expect(loadTermsAccepted()).toBe(TERMS_VERSION);
    // a second click (a double click) accepts once
    buttons[0]?.fire('click');
    expect(accepted).toEqual(['yes']);
  });

  it('shows nothing when the help cannot be read, so a game is never locked behind it', async () => {
    const t = new TermsScreen(() => {});
    expect(await t.open(Promise.reject(new Error('no rules')), [])).toBe(false);
    expect(t.isOpen).toBe(false);
    // still as built: hidden (the stand-in DOM keeps `hidden` as the attribute h() wrote; open() would have set the property false)
    expect((t.el as unknown as FakeElement).hasAttribute('hidden')).toBe(true);
    expect((t.el as unknown as FakeElement).all('sh-hsection')).toHaveLength(0);
    const book = await helpBook();
    expect(book.topic(TERMS_TOPIC)).toBeDefined();
  });
});
