// A dialog's buttons sit under its words, so their tooltips go below them (4.4 playtest, 12/22: the tooltip of Back covered "This game is lost." on the Restart dialog). The real tooltip
// layer is put on a stand-in page and asked where it drew.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installTooltips } from '../../src/ui/tooltip';
import type { Tooltips } from '../../src/ui/tooltip';

const plate = (): Record<string, unknown> => ({
  style: {}, dataset: {}, hidden: false, offsetWidth: 200, offsetHeight: 40, className: '', id: '', textContent: '',
  setAttribute: () => undefined, append: () => undefined, replaceChildren: () => undefined, remove: () => undefined,
});
/** A button 400 px down the page, inside the elements `within` names by selector. */
const button = (within: readonly string[]): Element => {
  const attrs = new Map([['title', 'Back to the game menu, nothing changes']]);
  return {
    getAttribute: (k: string) => attrs.get(k) ?? null, setAttribute: (k: string, v: string) => attrs.set(k, v), removeAttribute: (k: string) => attrs.delete(k), hasAttribute: (k: string) => attrs.has(k),
    closest: (sel: string) => (within.includes(sel) ? { getAttribute: () => null } : null), textContent: 'Back', isConnected: true,
    getBoundingClientRect: () => ({ left: 500, right: 580, top: 400, bottom: 432, width: 80, height: 32 }),
  } as unknown as Element;
};

const g = globalThis as unknown as { MutationObserver?: unknown };
let had: unknown;
let tips: Tooltips;
beforeAll(() => {
  had = g.MutationObserver;
  g.MutationObserver = class { observe(): void {} disconnect(): void {} };
  const win = { innerWidth: 1280, innerHeight: 800, addEventListener: () => undefined, removeEventListener: () => undefined, clearTimeout: () => undefined, setInterval: () => 0, clearInterval: () => undefined };
  tips = installTooltips({ defaultView: win, createElement: plate, body: { append: () => undefined }, addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as Document);
});
afterAll(() => { tips.dispose(); g.MutationObserver = had; });

describe('where a tooltip goes', () => {
  it('below a button of a dialog', () => {
    tips.show(button(['[role="alertdialog"]']));
    expect(tips.el.dataset['side']).toBe('below');
    expect(tips.el.style.top).toBe('440px');
  });
  it('above any other button', () => {
    tips.show(button([]));
    expect(tips.el.dataset['side']).toBe('above');
    expect(tips.el.style.top).toBe('352px');
  });
});
