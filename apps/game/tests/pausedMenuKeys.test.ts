// A game key pressed on the 2050 game menu says the game is paused (solar.io's playtest notes 11/28, item 7: "The pause menu silently swallows every build hotkey. Open the
// menu, press F, nothing happens and nothing says the game is paused."). The key still never reaches the game behind the menu; the menu's own keys (Escape, Tab, Enter,
// Space, the arrows) and typing into a field are left alone; a held key says it once. The press goes through the real pieces: the in-game bar's window listener
// (`Hud2050View`), the Escape menu, the 2050 keymap, and the App's own key dispatch (`dispatchKey`) listening after them, as the page wires them.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultKeymap } from '@threat-command/client/input/keymap';
import type { BarCell } from '@threat-command/client/ui/controlBarModel';
import { dispatchKey } from '../src/input/keys';
import type { KeyHost } from '../src/input/keys';
import { isPausedGameKey, onEscapeKey } from '../src/ui/theme2050/escapeModel';
import { installFakeDom, FakeElement } from './theme2050/fakeDom';

const km = defaultKeymap('2050', true, false);

interface Press { key: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; repeat?: boolean; isComposing?: boolean; target?: unknown }
const ev = (p: Press) => ({ shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...p });

describe('which keys pressed on the menu say the game is paused', () => {
  it('a command button\'s letter, a group, a camera view, an order: the game would have taken each', () => {
    for (const p of [{ key: 'f' }, { key: 'F', shiftKey: true }, { key: '1' }, { key: '1', ctrlKey: true }, { key: '1', metaKey: true }, { key: 'F6' }, { key: 'F6', ctrlKey: true }, { key: ',' }, { key: '/' }, { key: 'h' }, { key: 'a' }, { key: 'q' }]) {
      expect([p, isPausedGameKey(km, ev(p))]).toEqual([p, true]);
    }
  });

  it('never the menu\'s own keys, a modifier alone, a browser shortcut or a held key\'s auto-repeat', () => {
    const quiet: Press[] = [
      { key: 'Escape' }, { key: 'Tab' }, { key: 'Tab', shiftKey: true }, { key: 'Enter' }, { key: ' ' },
      { key: 'ArrowUp' }, { key: 'ArrowDown' }, { key: 'ArrowLeft' }, { key: 'ArrowRight' }, { key: 'Home' }, { key: 'End' },
      { key: 'Shift', shiftKey: true }, { key: 'Meta', metaKey: true }, { key: 'Control', ctrlKey: true }, { key: 'Alt', altKey: true },
      { key: 'r', metaKey: true }, { key: 'c', ctrlKey: true }, { key: 'F5' }, { key: 'F12' }, { key: 'ƒ', altKey: true },
      { key: 'f', repeat: true }, { key: 'f', isComposing: true },
    ];
    for (const p of quiet) expect([p, isPausedGameKey(km, ev(p))]).toEqual([p, false]);
  });
});

/** The Mason's Fusion Plant tile (hotkey F), enabled. */
const fusion = {
  slot: 1, row: 0, col: 0, command: 'u2050.Cmd_ConstructFusionPlant', action: 'dozerConstruct', label: { text: 'Fusion Plant', hotkey: 'F', hotkeyIndex: 0 }, image: null,
  state: 'active', enabled: true, reason: null, requires: null, missing: null, progress: null, count: 0, cost: 800, timeSec: 10, tooltip: null,
  click: { kind: 'construct', template: 'u2050.FusionPlant' }, lit: false, pending: false, badge: null, needsUpgrade: null, why: null, warn: false, costText: null,
} as unknown as BarCell;

describe('a key pressed with the game menu open', () => {
  let dom: ReturnType<typeof installFakeDom>;
  const g = globalThis as unknown as Record<string, unknown>;
  const saved: Record<string, unknown> = {};
  /** The window's key-down listeners in the order the page adds them: capture ones run first, then the rest, until one stops the event. */
  const listeners: { fn: (e: unknown) => void; capture: boolean }[] = [];
  class FakeInput extends FakeElement {}

  beforeEach(() => {
    dom = installFakeDom();
    const doc = g['document'] as Record<string, unknown>;
    doc['createTextNode'] = (t: string) => Object.assign(new FakeElement('#text'), { textContent: t });
    doc['activeElement'] = null;
    doc['querySelector'] = () => null; // no pick list is open
    for (const k of ['window', 'HTMLInputElement', 'HTMLTextAreaElement']) saved[k] = g[k];
    listeners.length = 0;
    g['window'] = {
      addEventListener: (t: string, fn: (e: unknown) => void, o?: boolean | { capture?: boolean }) => { if (t === 'keydown') listeners.push({ fn, capture: o === true || (typeof o === 'object' && o.capture === true) }); },
      removeEventListener: () => undefined, matchMedia: () => ({ matches: false }),
      setTimeout: (fn: () => void) => { fn(); return 0; }, clearTimeout: () => undefined, innerWidth: 1920, innerHeight: 1080,
    };
    g['HTMLInputElement'] = FakeInput;
    g['HTMLTextAreaElement'] = class FakeTextArea extends FakeElement {};
  });
  afterEach(() => { dom.restore(); for (const k of Object.keys(saved)) g[k] = saved[k]; });

  /** The menu, the in-game bar and the App's keys, wired as the shell wires them (`shell.ts`: escape, blocksKeys, heldKey). */
  const game = async () => {
    const { EscapeMenu } = await import('../src/ui/theme2050/screens/escape');
    const { Hud2050View } = await import('../src/ui/theme2050/hud');
    const menu = new EscapeMenu(() => {});
    const make = (tag: string, cls: string, ...kids: FakeElement[]): FakeElement => { const e = new FakeElement(tag); e.className = cls; e.append(...kids); return e; };
    const bar = make('footer', 'controlbar', make('div', 'cb-left', make('div', 'cb-power'), make('div', 'cb-radar')), make('div', 'cb-mid'), make('div', 'cb-right'));
    new Hud2050View(bar as never, new FakeElement('div') as never, () => false, {
      inGame: () => true,
      escape: (armed) => { const s = onEscapeKey(menu.screen, armed); if (s.effect === 'pass') return false; menu.step(s); return true; },
      openMenu: () => menu.act('open'),
      blocksKeys: () => menu.screen !== 'closed',
      heldKey: (e) => { menu.gameKey(km, e); },
      groups: () => [], recallGroup: () => {}, groupArt: () => null,
    });
    // the App's own listener, added after the bar's (app.ts: a plain window key-down into dispatchKey)
    const done: string[] = [];
    const host = {
      skirmishLive: () => true, menuUp: () => false, buttonCells: () => [fusion], placing: () => false,
      pressButton: (c: BarCell) => done.push(`press ${c.command}`), refuseButton: (c: BarCell) => done.push(`refuse ${c.command}`),
      recallGroup: (n: number) => done.push(`recall ${n}`), assignGroup: (n: number) => done.push(`set ${n}`), lastAlert: () => done.push('last alert'),
      togglePause: () => done.push('pause'), cancel: () => done.push('cancel'), goBookmark: (n: number) => done.push(`view ${n}`),
    } as unknown as KeyHost;
    window.addEventListener('keydown', ((e: KeyboardEvent) => dispatchKey(km, e, host)) as EventListener);
    const hint = menu.el.querySelector('.sh-esc__hint') as unknown as FakeElement;
    const press = (p: Press): { stopped: boolean; prevented: boolean } => {
      const r = { stopped: false, prevented: false };
      const e = { ...ev(p), target: p.target ?? dom.body, preventDefault: () => { r.prevented = true; }, stopImmediatePropagation: () => { r.stopped = true; }, stopPropagation: () => { r.stopped = true; } };
      for (const l of [...listeners.filter((x) => x.capture), ...listeners.filter((x) => !x.capture)]) { if (r.stopped) break; l.fn(e); }
      return r;
    };
    return { menu, hint, press, done };
  };

  it('with the menu closed, F presses the Fusion Plant tile (the game takes the key)', async () => {
    const { hint, press, done } = await game();
    press({ key: 'f' });
    expect(done).toEqual(['press u2050.Cmd_ConstructFusionPlant']);
    expect(hint.textContent).toBe('Esc returns to the game');
  });

  it('the menu says the game is paused from the moment it opens', async () => {
    const { menu } = await game();
    menu.act('open');
    const title = menu.el.querySelector('.sh-esc__title') as unknown as FakeElement;
    expect([title.tagName, title.textContent]).toEqual(['h2', 'Game paused']);
  });

  it('with the menu open, F says the game is paused and does not reach the game', async () => {
    const { menu, hint, press, done } = await game();
    menu.act('open');
    const r = press({ key: 'f' });
    expect(done).toEqual([]);
    expect(r.stopped).toBe(true);
    expect(hint.textContent).toBe('The game is paused. Press Esc to return to the game.');
    expect(hint.classList.contains('sh-esc__hint--paused')).toBe(true);
    expect(hint.getAttribute('role')).toBe('status');
  });

  it('a group, Ctrl+1, a camera view and an order key say it too, and none reaches the game', async () => {
    const { menu, hint, press, done } = await game();
    menu.act('open');
    const flashes: (string | undefined)[] = [];
    for (const p of [{ key: '1' }, { key: '1', ctrlKey: true }, { key: 'F6' }, { key: 'a' }]) { expect(press(p).stopped).toBe(true); flashes.push(hint.dataset['flash']); }
    expect(done).toEqual([]);
    expect(hint.textContent).toBe('The game is paused. Press Esc to return to the game.');
    // each press flashes the line again: the animation's name changes every time
    expect(flashes).toEqual(['1', '0', '1', '0']);
  });

  it('a held key says it once: the auto-repeat neither flashes the line again nor adds to it', async () => {
    const { menu, hint, press, done } = await game();
    menu.act('open');
    press({ key: 'f' });
    const once = { text: hint.textContent, kids: hint.children.length, flash: hint.dataset['flash'] };
    for (let i = 0; i < 30; i++) expect(press({ key: 'f', repeat: true }).stopped).toBe(true);
    expect({ text: hint.textContent, kids: hint.children.length, flash: hint.dataset['flash'] }).toEqual(once);
    expect(once.kids).toBe(2);
    expect(done).toEqual([]);
  });

  it('the menu\'s own keys keep their jobs: Tab, Enter, Space and the arrows keep their default action and say nothing; Escape closes the menu', async () => {
    const { menu, hint, press, done } = await game();
    menu.act('open');
    for (const p of [{ key: 'Tab' }, { key: 'Tab', shiftKey: true }, { key: 'Enter' }, { key: ' ' }, { key: 'ArrowDown' }, { key: 'ArrowUp' }, { key: 'Shift', shiftKey: true }]) {
      expect([p.key, press(p).prevented]).toEqual([p.key, false]);
    }
    expect(hint.textContent).toBe('Esc returns to the game');
    expect(done).toEqual([]);
    press({ key: 'Escape' });
    expect(menu.screen).toBe('closed');
    expect(done).toEqual([]);
  });

  it('typing into a field (the save name) is left to the field: not stopped, not held back, no line', async () => {
    const { menu, hint, press } = await game();
    menu.act('open');
    const field = new FakeInput('input');
    for (const k of ['f', 'S', '1', ' ']) expect(press({ key: k, target: field }).stopped).toBe(false);
    expect(hint.textContent).toBe('Esc returns to the game');
  });

  it('the line is quiet again the next time the menu opens', async () => {
    const { menu, hint, press } = await game();
    menu.act('open');
    press({ key: 'f' });
    press({ key: 'Escape' });
    menu.act('open');
    expect(hint.textContent).toBe('Esc returns to the game');
    expect(hint.classList.contains('sh-esc__hint--paused')).toBe(false);
  });

  it('a confirm step or a screen opened from the menu does not show it (there Esc goes back to the menu, not the game); the key is still held back', async () => {
    const { menu, hint, press, done } = await game();
    menu.act('open');
    menu.act('exit');
    expect(press({ key: 'f' }).stopped).toBe(true);
    expect(menu.gameKey(km, ev({ key: 'f' }) as never)).toBe(false);
    menu.act('back');
    menu.act('options');
    expect(press({ key: 'f' }).stopped).toBe(true);
    expect(hint.textContent).toBe('Esc returns to the game');
    expect(done).toEqual([]);
  });
});
