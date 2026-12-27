// The keys screen's model (2050 review step 6, K6): what Options → Keys lists, and what a click on a key and the next press do to the player's keys. Pure: no DOM, no storage.
//
// It reads the keymap (`keymap.ts`, K1) and never copies it: the actions listed are the ones the game's key table binds, in `ACTIONS` order, under `ACTIONS`' own labels and
// categories, so an action another task adds to a table (K5's patrol and scatter) appears here with no edit. What the player changes is a `KeyDraft`: the layout (the table's
// WASD variant or not) and the overrides `applyOverrides` takes, kept minimal (an action whose keys equal its default has no override).
import { ACTIONS, ACTION_IDS, applyOverrides, chordLabel, chordText, defaultKeymap, isAction, keyTableOf, reservedReason } from './keymap';
import type { Action, Chord, KeyEventLike, OverrideResult, Refusal } from './keymap';

/** The player's keys as the screen edits them: the layout and the overrides (`gen.settings.keys.<game>`), held until Accept. */
export interface KeyDraft { readonly wasd: boolean; readonly overrides: Readonly<Record<string, readonly string[]>> }

/** The section titles, by `ACTIONS` category; a category not named here shows its id with a capital. */
export const CATEGORY_TITLES: Readonly<Record<string, string>> = { camera: 'Camera', select: 'Selection', orders: 'Orders', groups: 'Control groups', game: 'Game', debug: 'Debug views' };
const CATEGORY_ORDER: readonly string[] = ['camera', 'select', 'orders', 'groups', 'game', 'debug'];

/** The actions a game's key table binds (either layout; the development keys only in a development build), in `ACTIONS` order. */
export function listedActions(game: string, dev: boolean): Action[] {
  const t = keyTableOf(game);
  const bound = new Set<string>([...Object.keys(t.base), ...Object.keys(t.wasd), ...(dev ? Object.keys(t.dev ?? {}) : [])]);
  return ACTION_IDS.filter((a) => bound.has(a));
}

export interface KeyRowSpec { readonly action: Action; readonly label: string }
/** A family of numbered actions shown as a table: one row per number, one column per verb (control groups: Select, Set, Add; camera views: Save, Go to). */
export interface KeyMatrixSpec { readonly columns: readonly string[]; readonly rows: readonly { readonly label: string; readonly actions: readonly Action[] }[] }
export interface KeySection { readonly category: string; readonly title: string; readonly rows: readonly KeyRowSpec[]; readonly matrices: readonly KeyMatrixSpec[] }

const NUMBERED = /^(.*)\.(\d+)$/;
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const labelOf = (a: Action): string => ACTIONS[a].label;

/**
 * The listed actions by category. Numbered families (`group.set.1` .. `group.set.9`) that share their numbers with another family of the same category become one table;
 * everything else is a row. A table's column is the family's label without its number and without the words every column shares, which name the rows instead
 * ("Select group", "Set group" → columns "Select", "Set", rows "Group 1" ...).
 */
export function keySections(game: string, dev: boolean): KeySection[] {
  const listed = listedActions(game, dev);
  const byCat = new Map<string, Action[]>();
  for (const a of listed) { const c = ACTIONS[a].category; byCat.set(c, [...(byCat.get(c) ?? []), a]); }
  const cats = [...byCat.keys()].sort((x, y) => (CATEGORY_ORDER.indexOf(x) + 1 || 99) - (CATEGORY_ORDER.indexOf(y) + 1 || 99));
  return cats.map((category) => {
    const actions = byCat.get(category) ?? [];
    // stem -> numbers, in table order
    const fam = new Map<string, number[]>();
    for (const a of actions) { const m = NUMBERED.exec(a); if (m !== null) fam.set(m[1] as string, [...(fam.get(m[1] as string) ?? []), Number(m[2])]); }
    const byNumbers = new Map<string, string[]>();
    for (const [stem, ns] of fam) if (ns.length >= 2) { const k = ns.join(','); byNumbers.set(k, [...(byNumbers.get(k) ?? []), stem]); }
    const inMatrix = new Set<string>();
    const matrices: KeyMatrixSpec[] = [];
    for (const [k, stems] of byNumbers) {
      if (stems.length < 2) continue;
      const ns = k.split(',').map(Number);
      const n0 = ns[0] as number;
      const heads = stems.map((s) => labelOf(`${s}.${n0}` as Action).replace(new RegExp(`\\s*${n0}$`), ''));
      const { columns, rowWord } = splitShared(heads);
      matrices.push({
        columns,
        rows: ns.map((n) => ({ label: rowWord === '' ? String(n) : `${capital(rowWord)} ${n}`, actions: stems.map((s) => `${s}.${n}` as Action) })),
      });
      for (const s of stems) for (const n of ns) inMatrix.add(`${s}.${n}`);
    }
    return { category, title: CATEGORY_TITLES[category] ?? capital(category), rows: actions.filter((a) => !inMatrix.has(a)).map((a) => ({ action: a, label: labelOf(a) })), matrices };
  });
}

/** The words every heading ends with (the row's noun), and each heading without them (and without a dangling "to"). Nothing shared: the headings as they are. */
function splitShared(heads: readonly string[]): { columns: string[]; rowWord: string } {
  const words = heads.map((h) => h.split(/\s+/));
  let n = 0;
  for (;;) {
    const w = words[0]?.[words[0].length - 1 - n];
    if (w === undefined || !words.every((ws) => ws.length - 1 - n > 0 && ws[ws.length - 1 - n]?.toLowerCase() === w.toLowerCase())) break;
    n++;
  }
  if (n === 0) return { columns: [...heads], rowWord: '' };
  const columns = words.map((ws) => ws.slice(0, ws.length - n).join(' ').replace(/\s+to$/i, ''));
  return { columns, rowWord: (words[0] as string[]).slice(-n).join(' ').toLowerCase() };
}

// ── a key press as a chord

/** Keys that are only modifiers, or that say nothing about which key it was: a capture waits for the real key. */
const NOT_A_KEY: ReadonlySet<string> = new Set(['shift', 'control', 'alt', 'altgraph', 'meta', 'os', 'super', 'hyper', 'fn', 'fnlock', 'capslock', 'numlock', 'scrolllock', 'dead', 'process', 'unidentified', 'compose']);

/** The chord a key-down is (Ctrl and Cmd are one modifier, as in the keymap), or null for a modifier on its own. */
export function chordFromEvent(e: KeyEventLike): Chord | null {
  const key = e.key.toLowerCase();
  if (key === '' || NOT_A_KEY.has(key)) return null;
  const c = { key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey };
  return e.altKey === true ? { ...c, alt: true } : c;
}

/** Keys the game answers before the keymap, wherever it is: the game menu, full screen and the issue reporter. */
export function gameKeyReason(c: Chord): string | null {
  if (c.key === 'f10' && !c.ctrl && c.alt !== true) return 'F10 opens the game menu';
  if (c.key === 'f9' && !c.ctrl && c.alt !== true && c.shift === true) return 'Shift+F9 loads the quicksave';
  if (c.key === 'enter' && c.alt === true && !c.ctrl) return 'Alt+Enter switches full screen';
  if (c.key === 'b' && c.ctrl && c.alt === true) return 'Ctrl+Alt+B sends an issue report';
  return null;
}

/** Why a chord cannot be a key of the game (the browser's or the game's own), or null. */
export const refusalOf = (c: Chord): string | null => reservedReason(c) ?? gameKeyReason(c);

/** Whether one press can match both chords (the same key and Ctrl; Shift and Alt agree or one of them ignores it). */
export function chordsOverlap(a: Chord, b: Chord): boolean {
  if (a.key !== b.key || a.ctrl !== b.ctrl) return false;
  if (a.shift !== 'any' && b.shift !== 'any' && a.shift !== b.shift) return false;
  if (a.alt !== undefined && b.alt !== undefined && a.alt !== b.alt) return false;
  return true;
}

// ── the draft

/** The keymap the draft makes: the layout's defaults with the overrides on top. */
export const draftKeymap = (game: string, d: KeyDraft, dev: boolean): OverrideResult => applyOverrides(defaultKeymap(game, d.wasd, dev), d.overrides);

/** A draft from what storage holds: unknown actions and overrides the keymap refuses are dropped, and so is any override equal to its default. */
export function draftFrom(game: string, wasd: boolean, stored: Readonly<Record<string, readonly string[]>>, dev: boolean): KeyDraft {
  const kept: Record<string, readonly string[]> = {};
  for (const [a, specs] of Object.entries(stored)) if (isAction(a)) kept[a] = specs;
  const { refused } = draftKeymap(game, { wasd, overrides: kept }, dev);
  for (const r of refused) delete kept[r.action];
  return normalise(game, { wasd, overrides: kept }, dev);
}

const specsOf = (cs: readonly Chord[]): string[] => cs.map(chordText);
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The draft without the overrides that equal their action's default under its layout. */
function normalise(game: string, d: KeyDraft, dev: boolean): KeyDraft {
  const base = defaultKeymap(game, d.wasd, dev);
  const out: Record<string, readonly string[]> = {};
  for (const [a, specs] of Object.entries(d.overrides)) if (!isAction(a) || !same(specs, specsOf(base.bindings[a] ?? []))) out[a] = specs;
  return { wasd: d.wasd, overrides: out };
}

/** The actions whose keys differ from their default in this draft. */
export function changedActions(game: string, d: KeyDraft, dev: boolean): Set<Action> {
  return new Set(Object.keys(normalise(game, d, dev).overrides).filter(isAction));
}

/** The default keys of an action under the draft's layout. */
export const defaultChordsOf = (game: string, d: KeyDraft, action: Action, dev: boolean): readonly Chord[] => defaultKeymap(game, d.wasd, dev).bindings[action] ?? [];

export type KeyProposal =
  /** Free: the key is the action's. */
  | { readonly kind: 'set'; readonly chord: Chord }
  /** The action answers this press already: nothing changes. */
  | { readonly kind: 'same' }
  /** The browser or the game keeps the key: it cannot be the action's. */
  | { readonly kind: 'refused'; readonly reason: string }
  /** Another action answers the key. A swap gives it `giveBack`, the key being replaced (null when the key is added, so the other is left without that key). */
  | { readonly kind: 'conflict'; readonly chord: Chord; readonly other: Action; readonly giveBack: Chord | null };

/**
 * What pressing `chord` for key `index` of `action` would do (`index` past the action's last key adds one). A press that is a default key of the action with Shift ignored
 * (`*arrowleft`) takes the default's form, so pressing the arrow again for Scroll left restores it exactly.
 */
export function proposeKey(game: string, d: KeyDraft, action: Action, index: number, pressed: Chord, dev: boolean): KeyProposal {
  const reason = refusalOf(pressed);
  if (reason !== null) return { kind: 'refused', reason };
  const km = draftKeymap(game, d, dev).keymap;
  const chord = defaultChordsOf(game, d, action, dev).find((c) => chordsOverlap(c, pressed) && c.shift === 'any' && pressed.alt === c.alt) ?? pressed;
  const own = km.bindings[action] ?? [];
  if (own.some((c) => chordsOverlap(c, chord))) return { kind: 'same' };
  for (const other of Object.keys(km.bindings) as Action[]) {
    if (other === action) continue;
    if ((km.bindings[other] ?? []).some((c) => chordsOverlap(c, chord))) return { kind: 'conflict', chord, other, giveBack: own[index] ?? null };
  }
  return { kind: 'set', chord };
}

function withChords(game: string, d: KeyDraft, edits: readonly [Action, readonly Chord[]][], dev: boolean): KeyDraft {
  const o: Record<string, readonly string[]> = { ...d.overrides };
  for (const [a, cs] of edits) o[a] = specsOf(cs);
  return normalise(game, { wasd: d.wasd, overrides: o }, dev);
}

/** Key `index` of `action` becomes `chord` (appended when `index` is past the last). For a `set` proposal. */
export function withKey(game: string, d: KeyDraft, action: Action, index: number, chord: Chord, dev: boolean): KeyDraft {
  const km = draftKeymap(game, d, dev).keymap;
  const cs = [...(km.bindings[action] ?? [])];
  if (index < cs.length) cs[index] = chord; else cs.push(chord);
  return withChords(game, d, [[action, cs]], dev);
}

/** A conflict accepted: the action takes the key, and the other action gets the replaced key in its place (or loses it, when the key was added). */
export function withSwap(game: string, d: KeyDraft, action: Action, index: number, p: Extract<KeyProposal, { kind: 'conflict' }>, dev: boolean): KeyDraft {
  const km = draftKeymap(game, d, dev).keymap;
  const mine = [...(km.bindings[action] ?? [])];
  if (index < mine.length) mine[index] = p.chord; else mine.push(p.chord);
  const theirs: Chord[] = [];
  for (const c of km.bindings[p.other] ?? []) {
    if (!chordsOverlap(c, p.chord)) theirs.push(c);
    else if (p.giveBack !== null && !theirs.some((t) => chordsOverlap(t, p.giveBack as Chord))) theirs.push(p.giveBack);
  }
  return withChords(game, d, [[action, mine], [p.other, theirs]], dev);
}

/** Key `index` of `action` removed (the action may be left with none). */
export function withoutKey(game: string, d: KeyDraft, action: Action, index: number, dev: boolean): KeyDraft {
  const km = draftKeymap(game, d, dev).keymap;
  return withChords(game, d, [[action, (km.bindings[action] ?? []).filter((_, i) => i !== index)]], dev);
}

/**
 * The action back on its default keys. Another action holding one of them gives it up (it was moved there by the player), so the result never has a key that does two things;
 * those actions are returned, for the screen to say so.
 */
export function withDefault(game: string, d: KeyDraft, action: Action, dev: boolean): { draft: KeyDraft; displaced: Action[] } {
  const defaults = defaultChordsOf(game, d, action, dev);
  const km = draftKeymap(game, d, dev).keymap;
  const edits: [Action, readonly Chord[]][] = [];
  const displaced: Action[] = [];
  for (const other of Object.keys(km.bindings) as Action[]) {
    if (other === action) continue;
    const cs = km.bindings[other] ?? [];
    const kept = cs.filter((c) => !defaults.some((x) => chordsOverlap(c, x)));
    if (kept.length !== cs.length) { edits.push([other, kept]); displaced.push(other); }
  }
  const o: Record<string, readonly string[]> = { ...d.overrides };
  delete o[action];
  return { draft: withChords(game, { wasd: d.wasd, overrides: o }, edits, dev), displaced };
}

/** Every key back to the layout's default. */
export const resetKeys = (d: KeyDraft): KeyDraft => ({ wasd: d.wasd, overrides: {} });

/**
 * A layout picked (WASD or the arrows): the player's own changes are kept where they still fit; one that would now share a key with the new layout's defaults is dropped, and
 * returned with the reason, for the screen to say. `parked` holds the changes an earlier switch dropped (the screen keeps them while it is open): when they fit together with
 * the draft's own they all come back, so WASD → arrows → WASD ends where it began; otherwise the draft's own come first and a parked one returns only if it fits on its own.
 * The changes still dropped come back as the new `parked`.
 */
export function withLayout(game: string, d: KeyDraft, wasd: boolean, dev: boolean, parked: Readonly<Record<string, readonly string[]>> = {}): {
  draft: KeyDraft; dropped: readonly Refusal[]; restored: Action[]; parked: Record<string, readonly string[]>;
} {
  const waiting = Object.entries(parked).filter(([a]) => isAction(a) && !(a in d.overrides)) as [Action, readonly string[]][];
  const fits = (o: Record<string, readonly string[]>): boolean => draftKeymap(game, { wasd, overrides: o }, dev).refused.length === 0;
  const all = { ...Object.fromEntries(waiting), ...d.overrides };
  if (waiting.length > 0 && fits(all)) return { draft: normalise(game, { wasd, overrides: all }, dev), dropped: [], restored: waiting.map(([a]) => a), parked: {} };
  const next: Record<string, readonly string[]> = { ...d.overrides };
  const { refused } = draftKeymap(game, { wasd, overrides: next }, dev);
  const out: Record<string, readonly string[]> = {};
  for (const r of refused) { const specs = next[r.action]; if (specs !== undefined) out[r.action] = specs; delete next[r.action]; }
  const restored: Action[] = [];
  for (const [a, specs] of waiting) {
    if (fits({ ...next, [a]: specs })) { next[a] = specs; restored.push(a); } else out[a] = specs;
  }
  return { draft: normalise(game, { wasd, overrides: next }, dev), dropped: refused, restored, parked: out };
}

/** The scroll actions in the order a reader says them: W, A, S and D. */
const SCROLL_ORDER: readonly Action[] = ['camera.up', 'camera.left', 'camera.down', 'camera.right'];

/** A layout's one-line description, from the table: what scrolls the view, and the actions whose keys the layout moves (WASD: Attack move and Stop on Shift). */
export function layoutLine(game: string, wasd: boolean, dev: boolean): string {
  const here = defaultKeymap(game, wasd, dev);
  const there = defaultKeymap(game, !wasd, dev);
  const letters = SCROLL_ORDER.flatMap((a) => (here.bindings[a] ?? []).filter((c) => c.key.length === 1).map(chordLabel));
  const scrolls = letters.length === 0 ? 'The arrow keys scroll the view' : `${joinAnd(letters)} scroll the view, as do the arrow keys`;
  const moved = (Object.keys(here.bindings) as Action[]).filter((a) => !SCROLL_ORDER.includes(a) && !same(specsOf(here.bindings[a] ?? []), specsOf(there.bindings[a] ?? [])));
  if (moved.length === 0) return `${scrolls}.`;
  return `${scrolls}. ${joinAnd(moved.map((a) => `${labelOf(a)} is ${(here.bindings[a] ?? []).map(chordLabel).join(' or ') || 'unbound'}`))}.`;
}

function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] as string}`;
}

/** The Options row's summary: the layout and how many actions the player changed. */
export function keysSummary(game: string, d: KeyDraft, dev: boolean): string {
  const n = changedActions(game, d, dev).size;
  return `${d.wasd ? 'WASD' : 'Arrow keys'}${n === 0 ? '' : `, ${n} changed`}`;
}
