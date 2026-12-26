// Options → Keys (2050 review step 6, K6): the screen drawn from the keymap, a click on a key and the next press, the conflict that asks before it swaps, a refused key,
// Escape, Reset, the layout, and Accept writing the keys through its port (Cancel writing nothing).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KeysScreen } from '../../src/ui/theme2050/screens/keys';
import type { KeysPort } from '../../src/ui/theme2050/screens/keys';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';

interface Press { key: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean }

describe('the keys screen', () => {
  let dom: ReturnType<typeof installFakeDom>;
  const listeners: { type: string; fn: (e: unknown) => void }[] = [];
  const g = globalThis as unknown as { window?: unknown };
  let before: unknown;
  beforeEach(() => {
    dom = installFakeDom();
    before = g.window;
    listeners.length = 0;
    g.window = { addEventListener: (type: string, fn: (e: unknown) => void) => listeners.push({ type, fn }), removeEventListener: () => undefined, matchMedia: () => ({ matches: false }) };
  });
  afterEach(() => { dom.restore(); g.window = before; });

  /** A key-down through the screen's window listener; says whether the screen kept it from the rest of the page. */
  const press = (p: Press): { stopped: boolean; prevented: boolean } => {
    const r = { stopped: false, prevented: false };
    const e = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, repeat: false, ...p, preventDefault: () => { r.prevented = true; }, stopImmediatePropagation: () => { r.stopped = true; } };
    for (const l of listeners) if (l.type === 'keydown') l.fn(e);
    return r;
  };

  const open = (stored: { wasd: boolean; overrides: Record<string, readonly string[]> } = { wasd: true, overrides: {} }) => {
    const writes: [boolean, Readonly<Record<string, readonly string[]>>][] = [];
    const port: KeysPort = { read: () => stored, write: (wasd, overrides) => writes.push([wasd, overrides]) };
    const s = new KeysScreen(port, false);
    const done: boolean[] = [];
    s.open((ok) => done.push(ok));
    const el = s.el as unknown as FakeElement;
    const cap = (id: string): FakeElement => el.querySelector(`[data-cap="${id}"]`) as FakeElement;
    const act = (id: string): FakeElement => el.querySelector(`[data-act="${id}"]`) as FakeElement;
    const prompt = (): FakeElement | null => el.querySelector('.sh-kmap__prompt');
    return { s, el, writes, done, cap, act, prompt };
  };

  it('lists the keymap\'s sections, each key a cap', () => {
    const { el, cap } = open();
    expect(el.all('sh-kmap__sec').map((sec) => sec.attrs.get('data-cat'))).toEqual(['camera', 'select', 'orders', 'groups', 'game']);
    expect(cap('order.stop:0').textContent).toBe('Shift+S');
    expect(cap('camera.left:1').textContent).toBe('A');
    expect(cap('group.set.3:1').textContent).toBe('Ctrl+Shift+3');
    expect((el.querySelector('.sh-kmap__lead') as FakeElement).textContent).toBe('W, A, S and D scroll the view, as do the arrow keys. Attack move is Shift+A and Stop is Shift+S.');
  });

  it('a click listens; the next key is the action\'s, and nothing else on the page sees it', () => {
    const { s, cap, writes } = open();
    cap('select.idleWorker:0').fire('click');
    expect(s.listening).toBe(true);
    expect(cap('select.idleWorker:0').textContent).toBe('Press a key');
    expect(press({ key: 'Shift', shiftKey: true })).toEqual({ stopped: true, prevented: true });
    expect(s.listening).toBe(true); // a modifier alone waits for the key
    expect(press({ key: 'j' })).toEqual({ stopped: true, prevented: true });
    expect(s.listening).toBe(false);
    expect(s.current.overrides).toEqual({ 'select.idleWorker': ['j'] });
    expect(cap('select.idleWorker:0').className).toContain('sh-keycap--changed');
    expect(writes).toEqual([]);
  });

  it('a key another action has asks first, and swaps only when told to', () => {
    const { s, cap, act, prompt } = open();
    cap('order.stop:0').fire('click');
    press({ key: 'a' });
    expect(prompt()?.attrs.get('data-kind')).toBe('conflict');
    expect(prompt()?.textContent).toContain('A is already Scroll left\'s key.');
    expect(prompt()?.textContent).toContain('Swap them: Stop takes it and Scroll left takes Shift+S.');
    expect(s.current.overrides).toEqual({});
    // only Scroll left's A is marked, not its arrow
    expect(cap('camera.left:1').className).toContain('sh-keycap--clash');
    expect(cap('camera.left:0').className).not.toContain('sh-keycap--clash');
    act('keys-swap').fire('click');
    expect(prompt()).toBeNull();
    expect(s.current.overrides).toEqual({ 'order.stop': ['a'], 'camera.left': ['*arrowleft', 'shift+s'] });
  });

  it('Another key and Cancel leave the keys as they were', () => {
    const { s, cap, act, prompt } = open();
    cap('order.stop:0').fire('click');
    press({ key: 'a' });
    act('keys-again').fire('click');
    expect(s.listening).toBe(true);
    press({ key: 'a' });
    act('keys-prompt-cancel').fire('click');
    expect(prompt()).toBeNull();
    expect(s.current.overrides).toEqual({});
  });

  it('a changed key in a table offers its default back', () => {
    const { s, cap, act } = open();
    cap('camera.bookmark.go.4:0').fire('click');
    press({ key: 'j' });
    expect(s.current.overrides).toEqual({ 'camera.bookmark.go.4': ['j'] });
    cap('camera.bookmark.go.4:0').fire('click');
    expect(act('keys-default').textContent).toContain('F9');
    act('keys-default').fire('click');
    expect(s.current.overrides).toEqual({});
  });

  it('refuses a key the browser keeps, with the reason, and keeps listening', () => {
    const { s, cap, prompt } = open();
    cap('order.guard:0').fire('click');
    press({ key: 's', ctrlKey: true });
    expect(prompt()?.attrs.get('data-kind')).toBe('refused');
    expect(prompt()?.textContent).toContain('Ctrl+S saves the page, so the game cannot use it. Press another key.');
    expect(s.listening).toBe(true);
    expect(s.current.overrides).toEqual({});
  });

  it('Escape cancels the listening, then closes the screen without writing', () => {
    const { s, cap, writes, done } = open();
    cap('order.guard:0').fire('click');
    press({ key: 'Escape' });
    expect(s.listening).toBe(false);
    expect(s.isOpen).toBe(true);
    press({ key: 'Escape' });
    expect(s.isOpen).toBe(false);
    expect(done).toEqual([false]);
    expect(writes).toEqual([]);
  });

  it('while open and not listening, the game sees no key, but the page\'s own keys still work', () => {
    const { s } = open();
    expect(press({ key: 'Tab' })).toEqual({ stopped: true, prevented: false });
    s.close(false);
    expect(press({ key: 'Tab' })).toEqual({ stopped: false, prevented: false });
  });

  it('Accept writes the layout and the keys; Reset puts the defaults back', () => {
    const { cap, act, writes, done } = open({ wasd: true, overrides: { 'order.guard': ['j'] } });
    expect(cap('order.guard:0').textContent).toBe('J');
    act('keys-reset').fire('click');
    expect(cap('order.guard:0').textContent).toBe('G');
    act('keys-accept').fire('click');
    expect(writes).toEqual([[true, {}]]);
    expect(done).toEqual([true]);
  });

  it('the layout replaces the WASD switch: Arrow keys moves Attack move and Stop back to A and S', () => {
    const { s, el, cap, act, writes } = open();
    const arrows = el.querySelectorAll('[data-opt="keys-layout"]').find((b) => b.attrs.get('data-value') === 'arrows') as FakeElement;
    arrows.fire('click');
    expect(s.current.wasd).toBe(false);
    expect(cap('order.stop:0').textContent).toBe('S');
    expect(cap('camera.left:0').textContent).toBe('←');
    expect(el.querySelector('[data-cap="camera.left:1"]')?.className).toContain('sh-keycap--add');
    act('keys-accept').fire('click');
    expect(writes).toEqual([[false, {}]]);
  });
});
