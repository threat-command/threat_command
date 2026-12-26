// "Switch it to just Alt+Enter everywhere" (solar.io, 2026-10-26). One chord on every screen of both games; plain F is not bound anywhere (in a live Zero Hour match it is the command
// bar's `&F` letters: Fire Wall, Fire Rocket, Flash-Bang Grenade, ...). On a Mac Alt is Option.
import { describe, expect, it } from 'vitest';
import { installFullscreenKey, isFullscreenKey, isTypingTarget, toggleFullscreen } from '../src/ui/fullscreen';

const press = (key: string, o: Partial<{ code: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; repeat: boolean; isComposing: boolean; target: unknown }> = {}) =>
  ({ key, altKey: false, ctrlKey: false, metaKey: false, target: { tagName: 'BODY' }, ...o });
const altEnter = (o: Parameters<typeof press>[1] = {}) => press('Enter', { altKey: true, ...o });

/** Every kind of place a key can land: the front door or a menu, a match canvas (either game), a focused button, the editor / mod app. All one window listener, so only the focused element differs. */
const SCREENS: readonly (readonly [string, unknown])[] = [
  ['front door / menu (body)', { tagName: 'BODY' }],
  ['game canvas (a match, either game)', { tagName: 'CANVAS' }],
  ['a focused menu button', { tagName: 'BUTTON' }],
  ['editor / mod app panel', { tagName: 'DIV' }],
];

describe('which presses are the full-screen key', () => {
  it('Alt+Enter answers on every screen kind', () => {
    expect(SCREENS.length).toBeGreaterThan(0);
    for (const [name, target] of SCREENS) expect(isFullscreenKey(altEnter({ target })), name).toBe(true);
  });

  it('plain F (either case) does nothing on any screen, with or without Alt', () => {
    for (const [name, target] of SCREENS) {
      for (const k of ['f', 'F']) {
        expect(isFullscreenKey(press(k, { target })), `${name} ${k}`).toBe(false);
        expect(isFullscreenKey(press(k, { target, altKey: true })), `${name} Alt+${k}`).toBe(false);
      }
    }
  });

  it('Option+Enter on a Mac: detected by altKey with key Enter, and by the physical code (Enter, NumpadEnter) when key reports something else', () => {
    expect(isFullscreenKey(press('Enter', { altKey: true, code: 'Enter' }))).toBe(true);
    expect(isFullscreenKey(press('Enter', { altKey: true, code: 'NumpadEnter' }))).toBe(true);
    expect(isFullscreenKey(press('Unidentified', { altKey: true, code: 'Enter' }))).toBe(true);
    expect(isFullscreenKey(press('Unidentified', { altKey: true, code: 'NumpadEnter' }))).toBe(true);
    expect(isFullscreenKey(press('Unidentified', { altKey: true, code: 'KeyF' }))).toBe(false);
  });

  it('plain Enter, Alt+other keys, and Ctrl/Cmd chords are not it', () => {
    expect(isFullscreenKey(press('Enter'))).toBe(false);
    expect(isFullscreenKey(press('Enter', { code: 'Enter' }))).toBe(false);
    expect(isFullscreenKey(press('g', { altKey: true }))).toBe(false);
    expect(isFullscreenKey(altEnter({ ctrlKey: true }))).toBe(false);
    expect(isFullscreenKey(altEnter({ metaKey: true }))).toBe(false);
  });

  it('a held key and an IME composition are nobody\'s', () => {
    expect(isFullscreenKey(altEnter({ repeat: true }))).toBe(false);
    expect(isFullscreenKey(altEnter({ isComposing: true }))).toBe(false);
  });

  it('is ignored while typing: input, textarea, select, contenteditable, an ARIA textbox', () => {
    for (const target of [{ tagName: 'INPUT' }, { tagName: 'textarea' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true }, { tagName: 'DIV', getAttribute: (n: string) => (n === 'role' ? 'textbox' : null) }]) {
      expect(isTypingTarget(target)).toBe(true);
      expect(isFullscreenKey(altEnter({ target }))).toBe(false);
    }
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

/** A page that behaves like the browser's: requestFullscreen sets the element, exitFullscreen clears it, and the browser itself clears it on Escape. */
function page() {
  const calls: string[] = [];
  const doc = {
    fullscreenElement: null as unknown,
    documentElement: { requestFullscreen: () => { calls.push('enter'); doc.fullscreenElement = doc.documentElement; return Promise.resolve(); } },
    exitFullscreen: () => { calls.push('exit'); doc.fullscreenElement = null; return Promise.resolve(); },
  };
  const win = Object.assign(new EventTarget(), { document: doc });
  /** The browser's Escape: leaves full screen without any key event reaching the page. */
  const browserEscape = (): void => { doc.fullscreenElement = null; };
  const key = (k: string, o: Record<string, unknown> = {}): Event => {
    const { target = { tagName: 'BODY' }, ...rest } = o;
    const e = Object.assign(new Event('keydown', { cancelable: true }), { key: k, altKey: false, ctrlKey: false, metaKey: false, repeat: false, isComposing: false }, rest);
    Object.defineProperty(e, 'target', { value: target }); // the real event's target is where focus is; a plain Event's is a getter
    win.dispatchEvent(e);
    return e;
  };
  return { calls, doc, win: win as unknown as Window, target: win, browserEscape, key };
}

describe('the installed key', () => {
  it('Alt+Enter toggles in and out, and takes the page back in after the browser\'s Escape (solar.io\'s case)', () => {
    const p = page();
    installFullscreenKey({ win: p.win });
    const first = p.key('Enter', { altKey: true });
    expect(p.calls).toEqual(['enter']);
    expect(first.defaultPrevented).toBe(true);
    p.key('Enter', { altKey: true });
    expect(p.calls).toEqual(['enter', 'exit']);
    p.key('Enter', { altKey: true });
    p.browserEscape();
    p.key('Enter', { altKey: true });
    expect(p.calls).toEqual(['enter', 'exit', 'enter', 'enter']);
  });

  it('toggles on every screen kind', () => {
    for (const [name, target] of SCREENS) {
      const p = page();
      installFullscreenKey({ win: p.win });
      p.key('Enter', { altKey: true, target });
      expect(p.calls, name).toEqual(['enter']);
    }
  });

  it('plain F does nothing anywhere: no toggle, and the key is left for the command bar', () => {
    for (const [name, target] of SCREENS) {
      const p = page();
      installFullscreenKey({ win: p.win });
      const f = p.key('f', { target });
      const upper = p.key('F', { target });
      expect(p.calls, name).toEqual([]);
      expect(f.defaultPrevented).toBe(false);
      expect(upper.defaultPrevented).toBe(false);
    }
  });

  it('Option+Enter through the real listener: by key, and by code when key differs', () => {
    const p = page();
    installFullscreenKey({ win: p.win });
    p.key('Enter', { altKey: true, code: 'Enter' });
    p.key('Unidentified', { altKey: true, code: 'NumpadEnter' });
    expect(p.calls).toEqual(['enter', 'exit']);
  });

  it('is not swallowed by a later handler that stops the key (the HUD stops keys while a menu is up), before or after leaving full screen', () => {
    const p = page();
    installFullscreenKey({ win: p.win });
    p.target.addEventListener('keydown', (e) => e.stopImmediatePropagation(), { capture: true });
    p.target.addEventListener('keydown', (e) => e.stopPropagation());
    p.key('Enter', { altKey: true });
    p.browserEscape();
    p.key('Enter', { altKey: true });
    expect(p.calls).toEqual(['enter', 'enter']);
  });

  it('typing is ignored, a held key is ignored, and Alt+Enter is kept from the handlers behind it', () => {
    const p = page();
    installFullscreenKey({ win: p.win });
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) p.key('Enter', { altKey: true, target: { tagName } });
    p.key('Enter', { altKey: true, repeat: true });
    expect(p.calls).toEqual([]);
    let behind = 0;
    p.target.addEventListener('keydown', () => { behind++; });
    p.key('Enter', { altKey: true });
    expect(p.calls).toEqual(['enter']);
    expect(behind).toBe(0);
    p.key('g');
    expect(behind).toBe(1);
  });

  it('listens on the window in the capture phase (the page is a DOM: a screen\'s own handler on the canvas or body runs after a capturing window listener, and cannot swallow it)', () => {
    const seen: { type: string; capture: boolean | undefined }[] = [];
    const win = { document: {}, addEventListener: (type: string, _f: unknown, o?: { capture?: boolean }) => { seen.push({ type, capture: o?.capture }); }, removeEventListener: () => undefined } as unknown as Window;
    installFullscreenKey({ win });
    expect(seen).toEqual([{ type: 'keydown', capture: true }]);
  });

  it('stops listening when told to', () => {
    const p = page();
    const off = installFullscreenKey({ win: p.win });
    off();
    p.key('Enter', { altKey: true });
    expect(p.calls).toEqual([]);
  });
});

describe('toggleFullscreen', () => {
  it('a refusal (no gesture, not allowed) is not an error, thrown or rejected', async () => {
    const throwing = { fullscreenElement: null, documentElement: { requestFullscreen: () => { throw new Error('no'); } } } as unknown as Document;
    expect(() => toggleFullscreen(throwing)).not.toThrow();
    const rejecting = { fullscreenElement: null, documentElement: { requestFullscreen: () => Promise.reject(new Error('no')) } } as unknown as Document;
    const seen: unknown[] = [];
    const h = (r: unknown): void => { seen.push(r); };
    process.on('unhandledRejection', h);
    toggleFullscreen(rejecting);
    await new Promise((r) => setTimeout(r, 10));
    process.off('unhandledRejection', h);
    expect(seen).toEqual([]);
  });
});
