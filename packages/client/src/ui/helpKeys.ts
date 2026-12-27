// The help's key labels, from the keymap in force (`input/keymap.ts`, K1), and the split of a label into keys and words for display. Pure.
//
// A `{{key:<action>}}` token names one of:
//   a keymap action               `order.attackMove`, `game.pause`, `help.manual` ...: its chords, "Shift+A" (two chords: "← or A")
//   a family of keymap actions    `camera.scroll` (the four scroll directions), `group.set`, `group.recall`, `group.add` (groups 1 to 9)
//   a key outside the keymap      `menu` (Esc or F10, the 2050 HUD's), `save.quick` and `load.quick` (F5 and Shift+F9, the save service's)
// so a rebound key (K6) or the WASD option changes the help's words with no edit to a topic.
import { chordLabel, isAction } from '../input/keymap';
import type { Action, Chord, Keymap } from '../input/keymap';
import type { KeyLabels } from './helpModel';

/** Keys the keymap does not hold (fixed by the screen that answers them). */
export const FIXED_KEYS: Readonly<Record<string, string>> = { menu: 'Esc or F10', 'save.quick': 'F5', 'load.quick': 'Shift+F9' };

const DIRECTIONS = ['camera.up', 'camera.left', 'camera.down', 'camera.right'] as const;
const ARROW_ORDER = ['arrowup', 'arrowleft', 'arrowdown', 'arrowright'] as const;
const ARROWS: ReadonlySet<string> = new Set(ARROW_ORDER);

const chordsOfAction = (km: Keymap, a: Action): readonly Chord[] => km.bindings[a] ?? [];

/** "A, B and C". */
export function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] as string}`;
}

/** The four scroll directions as one phrase: "W, A, S and D, or the arrow keys"; "the arrow keys"; else each direction named. */
function scrollLabel(km: Keymap): string | undefined {
  const per = DIRECTIONS.map((d) => chordsOfAction(km, d));
  if (per.every((cs) => cs.length === 0)) return undefined;
  const arrows = per.every((cs, i) => cs.some((c) => c.key === ARROW_ORDER[i]));
  const others = per.map((cs) => cs.filter((c) => !ARROWS.has(c.key)));
  if (arrows && others.every((o) => o.length === 0)) return 'the arrow keys';
  if (arrows && others.every((o) => o.length === 1)) return `${joinAnd(others.map((o) => chordLabel(o[0] as Chord)))}, or the arrow keys`;
  const names = ['up', 'left', 'down', 'right'];
  return per.map((cs, i) => `${names[i] as string} ${cs.length === 0 ? 'unbound' : cs.map(chordLabel).join(' or ')}`).join(', ');
}

/** A group family (`group.set` and so on) as "Ctrl+1 to Ctrl+9", read from groups 1 and 9. */
function groupLabel(km: Keymap, family: 'set' | 'recall' | 'add'): string | undefined {
  const first = chordsOfAction(km, `group.${family}.1` as Action)[0];
  const last = chordsOfAction(km, `group.${family}.9` as Action)[0];
  if (first === undefined || last === undefined) return undefined;
  return `${chordLabel(first)} to ${chordLabel(last)}`;
}

/** The help's key labels over a keymap. An action with no chord has no label, so its token is a problem (the content test runs on the default keymap). */
export function keymapLabels(km: Keymap, fixed: Readonly<Record<string, string>> = FIXED_KEYS): KeyLabels {
  return {
    label(action) {
      if (fixed[action] !== undefined) return fixed[action];
      if (action === 'camera.scroll') return scrollLabel(km);
      const g = /^group\.(set|recall|add)$/.exec(action);
      if (g !== null) return groupLabel(km, g[1] as 'set' | 'recall' | 'add');
      if (!isAction(action)) return undefined;
      const cs = chordsOfAction(km, action);
      return cs.length === 0 ? undefined : cs.map(chordLabel).join(' or ');
    },
  };
}

export interface KeyPart { readonly key: boolean; readonly text: string }

// a chord as `chordLabel` prints it: modifiers, then a named key, an F key, an arrow, or one capital letter or digit standing alone
const CHORD = /(?:(?:Ctrl|Shift|Alt)\+)*(?:Page Up|Page Down|Backspace|Delete|Insert|Space|Enter|Home|End|Esc|Tab|F\d{1,2}|[←→↑↓]|[A-Z0-9](?![A-Za-z0-9]))/g;
const WHOLE = /^(?:(?:Ctrl|Shift|Alt)\+)*\S$/;

/**
 * A key label split into keys (drawn as key caps) and the words between them: "W, A, S and D, or the arrow keys" is four keys and their words; "Shift+A" is one key.
 * A label that is one character (`.`, `,`) is one key; elsewhere punctuation is a word, so a list's commas never read as keys. For a key label (`keymapLabels`), not prose.
 */
export function keyParts(label: string): KeyPart[] {
  if (WHOLE.test(label)) return [{ key: true, text: label }];
  const out: KeyPart[] = [];
  let at = 0;
  for (const m of label.matchAll(CHORD)) {
    // a key stands alone: a capital inside a word is not one (a label's words are lower case: "and", "or", "to", "the arrow keys")
    const before = m.index === 0 ? '' : label.charAt(m.index - 1);
    if (/[A-Za-z0-9]/.test(before)) continue;
    if (m.index > at) out.push({ key: false, text: label.slice(at, m.index) });
    out.push({ key: true, text: m[0] });
    at = m.index + m[0].length;
  }
  if (at < label.length) out.push({ key: false, text: label.slice(at) });
  return out;
}
