// Button hotkeys from the command-set labels (Milestone 6 plan 7.4 item 6). The original puts an `&` before the letter that triggers a button; the control bar
// model already carries that index as `label.hotkeyIndex` and underlines it. Pressing the letter clicks the button, when the selection shows it and it is enabled.
import type { BarCell } from './controlBarModel';

/** The lower-case key a cell answers to, or null when its label has no hotkey. */
export function hotkeyOf(cell: BarCell): string | null {
  const { text, hotkey, hotkeyIndex } = cell.label;
  // a 2050 fallback key (K2) is not in the name, so `hotkey` carries it; a `&` hotkey sets both fields and they agree
  if (hotkey !== null) {
    const k = hotkey.toLowerCase();
    return /^[a-z0-9]$/.test(k) ? k : null;
  }
  if (hotkeyIndex < 0 || hotkeyIndex >= text.length) return null;
  const ch = text.charAt(hotkeyIndex).toLowerCase();
  return /^[a-z0-9]$/.test(ch) ? ch : null;
}

/**
 * The enabled cell a key press triggers: the first in slot order whose hotkey is the key. Disabled cells (restricted, cannot afford) do not answer, so the key
 * falls through to the app's own bindings (A attack-move, G guard, S stop, ...).
 */
export function cellForKey(cells: readonly (BarCell | null)[], key: string): BarCell | null {
  const k = key.toLowerCase();
  for (const c of cells) {
    if (c === null || !c.enabled) continue;
    if (hotkeyOf(c) === k) return c;
  }
  return null;
}

/**
 * The dimmed cell a key names when no enabled cell does: the first in slot order whose hotkey is the key and that cannot be used (a full queue, an upgrade
 * already owned, a missing prerequisite). The press is refused with its reason rather than lost (EA's `HotKeyManager::executeHotKey` plays its disabled click here).
 */
export function dimmedCellForKey(cells: readonly (BarCell | null)[], key: string): BarCell | null {
  const k = key.toLowerCase();
  for (const c of cells) {
    if (c === null || c.enabled) continue;
    if (hotkeyOf(c) === k) return c;
  }
  return null;
}
