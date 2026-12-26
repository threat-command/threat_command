// Automatic command-card hotkeys (2050 review step 6, K2, decision D3a): each button of a command set gets a key that no other button of the set has and that no key of
// the keymap answers (camera, command and group keys). A letter from the button's own name is preferred and underlined in the name; when no letter of the name is free,
// the button takes any free letter, then the digit 0 (digits 1-9 are the control groups' keys, so they are reserved). Such a key is shown as a badge with no underline.
// A button stays keyless only when every key of its set is taken. Pure: the bar draws the result, and a press finds the button through `hotkeyOf` as it finds a Zero Hour
// `&` hotkey, so the key chain does not change.
//
// Pass 1 gives each button its first free name letter, in slot order. Pass 2 gives a button still without a key its first free key of any kind. Pass 3 is an
// augmenting-path match for the buttons pass 2 found no free key for, so a key is taken from another button only when nothing else is left. Deterministic.
import type { BarCell } from './controlBarModel';
import type { Label } from './cameoBook';

/** Every key a button can take after its name's letters, in order: the letters, then the digit 0. */
const FALLBACK = 'abcdefghijklmnopqrstuvwxyz0';

interface Candidate { letter: string; at: number }

/**
 * The cells of one command set with their automatic hotkey set (`label.hotkey`, `label.hotkeyIndex`), in slot order. `hotkeyIndex` is the letter's place in the name,
 * or -1 when the key is not in the name. A button with no key left keeps none. `reserved` is the lower-case keys the keymap answers (`boundKeysOf`). A cell's key does
 * not depend on whether the button is enabled, so a key does not move when a button is switched off.
 */
export function assignCardKeys(cells: readonly (BarCell | null)[], reserved: ReadonlySet<string>): (BarCell | null)[] {
  // each cell's candidate keys: the name's letters in name order (each once, at its first place in the name), then the fallback keys not already there
  const cand = cells.map((c): Candidate[] => {
    if (c === null) return [];
    const out: Candidate[] = [];
    const text = c.label.text;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charAt(i).toLowerCase();
      if (/^[a-z]$/.test(ch) && !reserved.has(ch) && !out.some((x) => x.letter === ch)) out.push({ letter: ch, at: i });
    }
    for (const ch of FALLBACK) {
      if (!reserved.has(ch) && !out.some((x) => x.letter === ch)) out.push({ letter: ch, at: -1 });
    }
    return out;
  });
  const holder = new Map<string, number>(); // key -> the cell that holds it
  const place = (i: number, seen: Set<string>): boolean => {
    for (const { letter } of cand[i] ?? []) {
      if (seen.has(letter)) continue;
      seen.add(letter);
      const other = holder.get(letter);
      if (other === undefined || place(other, seen)) { holder.set(letter, i); return true; }
    }
    return false;
  };
  // pass 1: each cell its first free letter of its name
  cells.forEach((c, i) => {
    if (c === null) return;
    const free = cand[i]?.find((x) => x.at >= 0 && !holder.has(x.letter));
    if (free !== undefined) holder.set(free.letter, i);
  });
  // pass 2: a cell still without a key takes its first free key of any kind
  cells.forEach((c, i) => {
    if (c === null || [...holder.values()].includes(i)) return;
    const free = cand[i]?.find((x) => !holder.has(x.letter));
    if (free !== undefined) holder.set(free.letter, i);
  });
  // pass 3: a cell with no free key at all takes one from a cell that has another
  cells.forEach((c, i) => {
    if (c === null || [...holder.values()].includes(i)) return;
    place(i, new Set());
  });
  const hitOf = new Map<number, Candidate>();
  for (const [letter, i] of holder) hitOf.set(i, cand[i]?.find((x) => x.letter === letter) ?? { letter, at: -1 });
  return cells.map((c, i) => {
    if (c === null) return null;
    const hit = hitOf.get(i);
    const label: Label = hit === undefined ? { text: c.label.text, hotkey: null, hotkeyIndex: -1 } : { text: c.label.text, hotkey: hit.letter.toUpperCase(), hotkeyIndex: hit.at };
    return { ...c, label };
  });
}
