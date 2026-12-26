// Automatic command-card hotkeys (2050 review step 6, K2): the letter comes from the button's own name, each letter once per command set, never a reserved key.
import { describe, expect, it } from 'vitest';
import { assignCardKeys } from '../../src/ui/cardKeys';
import { cellForKey, hotkeyOf } from '../../src/ui/hotkeys';
import type { BarCell } from '../../src/ui/controlBarModel';

const cell = (slot: number, text: string, enabled = true): BarCell =>
  ({ slot, enabled, label: { text, hotkey: null, hotkeyIndex: -1 } }) as unknown as BarCell;

describe('assignCardKeys', () => {
  it('takes the first letter of the name that is free, underlines it, and keeps the name', () => {
    const out = assignCardKeys([cell(1, 'Sabre'), cell(2, 'Stop')], new Set(['a', 's']));
    expect(out[0]?.label).toEqual({ text: 'Sabre', hotkey: 'B', hotkeyIndex: 2 });
    expect(out[1]?.label).toEqual({ text: 'Stop', hotkey: 'T', hotkeyIndex: 1 });
  });

  it('gives each letter to one button of the set: the second button with the same first letter takes the next letter of its name', () => {
    const out = assignCardKeys([cell(1, 'Ranger'), cell(2, 'Rocket')], new Set());
    expect(out.map((c) => c?.label.hotkey)).toEqual(['R', 'O']);
  });

  it('never takes a reserved key; with no free letter in the name it takes a free letter that is not in the name, with no underline', () => {
    const reserved = new Set(['a', 'b', 'c', 'd', 'e']);
    const out = assignCardKeys([cell(1, 'Abcde')], reserved);
    expect(out[0]?.label).toEqual({ text: 'Abcde', hotkey: 'F', hotkeyIndex: -1 });
  });

  it('falls back to the digit 0 once the letters are gone, and a button is keyless only when every key of the set is taken', () => {
    const reserved = new Set('abcdefghijklmnopqrstuvwxyz'.split(''));
    const out = assignCardKeys([cell(1, 'Sabre'), cell(2, 'Stop')], reserved);
    expect(out.map((c) => c?.label.hotkey)).toEqual(['0', null]); // one digit left for two buttons: the second is truly without a key
  });

  it('buttons whose names have no free letter get distinct fallback keys', () => {
    const reserved = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    const out = assignCardKeys([cell(1, 'Abc'), cell(2, 'Cab'), cell(3, 'Dea')], reserved);
    const keys = out.map((c) => c?.label.hotkey);
    expect(keys.every((k) => k !== null && k !== undefined)).toBe(true);
    expect(new Set(keys).size).toBe(3);
  });

  it('passes empty slots through, and the press finds the button through hotkeyOf', () => {
    const out = assignCardKeys([null, cell(2, 'Sell'), cell(3, 'Rally', true)], new Set(['s']));
    expect(out[0]).toBeNull();
    expect(hotkeyOf(out[1] as BarCell)).toBe('e');
    expect(cellForKey(out, 'r')).toEqual(out[2]);
    expect(cellForKey(out, 'e')).toEqual(out[1]);
    expect(cellForKey(out, 's')).toBeNull();
  });

  it('keeps the slot and enabled state of each cell, so a key does not move when a button is switched off', () => {
    const on = assignCardKeys([cell(1, 'Sabre', true)], new Set());
    const off = assignCardKeys([cell(1, 'Sabre', false)], new Set());
    expect(on[0]?.label.hotkey).toBe(off[0]?.label.hotkey);
    expect(off[0]?.enabled).toBe(false);
  });
});
