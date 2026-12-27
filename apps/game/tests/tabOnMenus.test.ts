// Tab is "last alert" in a running match only. On a menu it was taken too (preventDefault), so the focus never moved.
import { describe, expect, it } from 'vitest';
import { defaultKeymap } from '@threat-command/client/input/keymap';
import { dispatchKey, modalUp } from '../src/input/keys';
import type { KeyHost } from '../src/input/keys';

const km = defaultKeymap('2050', true, false);

function tab(live: boolean, menu: boolean): { alerts: number; prevented: boolean; taken: boolean } {
  let alerts = 0;
  let prevented = false;
  const host = { skirmishLive: () => live, menuUp: () => menu, buttonCells: () => null, lastAlert: () => { alerts++; } } as unknown as KeyHost;
  const taken = dispatchKey(km, { key: 'Tab', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => { prevented = true; } }, host);
  return { alerts, prevented, taken };
}

describe('Tab', () => {
  it('outside a match is left to the browser, so it moves the focus', () => {
    expect(tab(false, false)).toEqual({ alerts: 0, prevented: false, taken: false });
  });

  it('on a screen over a match (the score screen) is left to the browser too', () => {
    expect(tab(true, true)).toEqual({ alerts: 0, prevented: false, taken: false });
  });

  it('in a running match means the last alert', () => {
    expect(tab(true, false)).toEqual({ alerts: 1, prevented: true, taken: true });
  });

  it('a modal screen counts only while it shows', () => {
    const doc = (...hidden: boolean[]) => ({ querySelectorAll: () => hidden.map((h) => ({ closest: () => (h ? {} : null) })) }) as unknown as Document;
    expect(modalUp(doc())).toBe(false);
    expect(modalUp(doc(true, true))).toBe(false);
    expect(modalUp(doc(true, false))).toBe(true);
  });
});
