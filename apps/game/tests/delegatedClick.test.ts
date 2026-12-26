import { describe, expect, it } from 'vitest';
import { delegateClick } from '../src/ui/delegatedClick';
import type { PressTarget } from '../src/ui/delegatedClick';

/** A container that hands its listeners the events the test sends; `target` is whatever stands under the pointer at that moment (a string key here). */
function container() {
  const on: Record<string, (e: { button: number; target: unknown }) => void> = {};
  const root: PressTarget = { addEventListener: (type, l) => { on[type] = l; } };
  return { root, send: (type: 'pointerdown' | 'pointerup', target: unknown, button = 0) => on[type]!({ button, target }) };
}
/** An element is an object that stands for a key; a rebuilt button is a different object with the same key. */
const el = (k: string) => ({ k });
const keyOf = (t: unknown): string | null => (typeof t === 'object' && t !== null ? (t as { k: string }).k : null);

describe('delegateClick (the bar rebuilds its buttons between the press and the release)', () => {
  it('fires when the release lands on a rebuilt element standing for the same slot', () => {
    const { root, send } = container();
    const fired: string[] = [];
    delegateClick(root, keyOf, (k) => fired.push(k));
    send('pointerdown', el('slot-3')); // the old button
    send('pointerup', el('slot-3')); // a NEW element for the same slot: a native `click` would be lost here
    expect(fired).toEqual(['slot-3']);
  });
  it('does not fire when the release is on another slot, on nothing, or with another button', () => {
    const { root, send } = container();
    const fired: string[] = [];
    delegateClick(root, keyOf, (k) => fired.push(k));
    send('pointerdown', el('slot-3')); send('pointerup', el('slot-4'));
    send('pointerdown', el('slot-3')); send('pointerup', null);
    send('pointerdown', el('slot-3'), 2); send('pointerup', el('slot-3'), 2);
    send('pointerup', el('slot-3')); // a release with no press of ours
    expect(fired).toEqual([]);
  });
  it('a second click fires again, and a press is consumed by its release', () => {
    const { root, send } = container();
    const fired: string[] = [];
    delegateClick(root, keyOf, (k) => fired.push(k));
    send('pointerdown', el('a')); send('pointerup', el('a'));
    send('pointerup', el('a'));
    send('pointerdown', el('a')); send('pointerup', el('a'));
    expect(fired).toEqual(['a', 'a']);
  });
});
