// Button hotkeys from the command-set labels (Milestone 6 plan 7.4 item 6).
import { describe, expect, it } from 'vitest';
import type { BarCell } from '../../src/ui/controlBarModel';
import { cellForKey, dimmedCellForKey, hotkeyOf } from '../../src/ui/hotkeys';

const cell = (command: string, text: string, hotkeyIndex: number, enabled = true): BarCell => ({
  slot: 1, row: 0, col: 0, command, action: 'unitBuild', label: { text, hotkey: hotkeyIndex >= 0 ? text.charAt(hotkeyIndex).toUpperCase() : null, hotkeyIndex }, image: null, state: enabled ? 'active' : 'restricted', enabled, reason: null,
  click: { kind: 'none' }, tooltip: null, cost: null, timeSec: null, progress: null, count: 0,
} as unknown as BarCell);

describe('hotkeyOf', () => {
  it('is the lower-case letter the label underlines', () => {
    expect(hotkeyOf(cell('a', 'Power Plant', 0))).toBe('p');
    expect(hotkeyOf(cell('b', 'Supply Center', 7))).toBe('c');
  });

  it('is null when the label has no hotkey or the index is off the label or not a letter or digit', () => {
    expect(hotkeyOf(cell('a', 'Sell', -1))).toBeNull();
    expect(hotkeyOf(cell('a', 'Sell', 9))).toBeNull();
    expect(hotkeyOf(cell('a', 'A B', 1))).toBeNull();
  });
});

describe('cellForKey', () => {
  const cells = [cell('power', 'Power Plant', 0), cell('barracks', 'Barracks', 0), cell('war', 'War Factory', 0, false), cell('stop', 'Stop', 0), null];

  it('the first enabled cell in slot order that answers to the key', () => {
    expect(cellForKey(cells, 'p')?.command).toBe('power');
    expect(cellForKey(cells, 'P')?.command).toBe('power');
    expect(cellForKey(cells, 'b')?.command).toBe('barracks');
    expect(cellForKey(cells, 's')?.command).toBe('stop');
  });

  it('a disabled cell does not answer, so the key falls through to the app\'s own bindings', () => {
    expect(cellForKey(cells, 'w')).toBeNull();
  });

  it('a key nobody has, and an empty bar', () => {
    expect(cellForKey(cells, 'z')).toBeNull();
    expect(cellForKey([], 'p')).toBeNull();
  });
});

describe('dimmedCellForKey', () => {
  const cells = [cell('power', 'Power Plant', 0), cell('war', 'War Factory', 0, false), cell('wall', 'Wall', 0, false), null];

  it('the first dimmed cell in slot order whose key it is, for the app to say why it cannot be used', () => {
    expect(dimmedCellForKey(cells, 'w')?.command).toBe('war');
    expect(dimmedCellForKey(cells, 'W')?.command).toBe('war');
  });

  it('never an enabled cell (that one is pressed), nor a key nobody has', () => {
    expect(dimmedCellForKey(cells, 'p')).toBeNull();
    expect(dimmedCellForKey(cells, 'z')).toBeNull();
    expect(dimmedCellForKey([], 'w')).toBeNull();
  });
});
