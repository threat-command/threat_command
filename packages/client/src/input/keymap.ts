// The keymap: which key does which action, per game, with the player's overrides on top (2050 review step 6, task K1). Pure: no DOM, no storage.
//
// Three layers, all data:
//   ACTIONS      every action the game can be told to do by key, with a label and a category (the keys screen and the help page read these);
//   KEY_TABLES   each game's default chords per action (`base`, plus the `wasd` patch applied while the "WASD camera" option is on);
//   overrides    the player's own chords per action (`applyOverrides`), refused when a chord is browser-reserved, unparseable or already taken.
// A new action is one ACTIONS entry plus a chord in the game table that wants it; nothing else in this file changes. `keyCommand` is the single place that turns a
// key press into "which action" (or a command-bar button); the app (`apps/game/src/input/keys.ts`) turns the action into a call.
import type { BarCell } from '../ui/controlBarModel';
import { cellForKey, dimmedCellForKey } from '../ui/hotkeys';

/** The parts of a DOM KeyboardEvent the keymap reads. `ctrlKey` and `metaKey` are one modifier here (Cmd on a Mac is the Ctrl of the classic game). `repeat` is a held key's auto-repeat. */
export interface KeyEventLike { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey?: boolean; repeat?: boolean }
export type Direction = 'left' | 'right' | 'up' | 'down';

export type ActionCategory = 'camera' | 'select' | 'orders' | 'groups' | 'game' | 'debug';
export interface ActionInfo { readonly label: string; readonly category: ActionCategory }

const info = (category: ActionCategory, label: string): ActionInfo => ({ label, category });
const GROUPS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const groupActions = (): Record<string, ActionInfo> => {
  const out: Record<string, ActionInfo> = {};
  for (const n of GROUPS) {
    out[`group.recall.${n}`] = info('groups', `Select group ${n}`);
    out[`group.set.${n}`] = info('groups', `Set group ${n}`);
    out[`group.add.${n}`] = info('groups', `Add selection to group ${n}`);
  }
  return out;
};
/** The four camera bookmarks (2050 review step 6, K3): Ctrl+F6..F9 saves the view, F6..F9 goes back to it. */
const BOOKMARKS = [1, 2, 3, 4] as const;
const bookmarkActions = (): Record<string, ActionInfo> => {
  const out: Record<string, ActionInfo> = {};
  for (const n of BOOKMARKS) {
    out[`camera.bookmark.set.${n}`] = info('camera', `Save camera view ${n}`);
    out[`camera.bookmark.go.${n}`] = info('camera', `Go to camera view ${n}`);
  }
  return out;
};

/** Every action, by id. Add an entry here to make an action bindable, then give it a default chord in `KEY_TABLES` (or leave it unbound). */
export const ACTIONS = {
  'camera.left': info('camera', 'Scroll left'),
  'camera.right': info('camera', 'Scroll right'),
  'camera.up': info('camera', 'Scroll up'),
  'camera.down': info('camera', 'Scroll down'),
  'camera.rotateLeft': info('camera', 'Rotate the view left'),
  'camera.rotateRight': info('camera', 'Rotate the view right'),
  'camera.hq': info('camera', 'Jump to the headquarters'),
  'select.lastAlert': info('select', 'Jump to the last alert (cycles the last five)'),
  'select.idleWorker': info('select', 'Select an idle builder or gatherer (cycles)'),
  'select.idleArmy': info('select', 'Select an idle army unit (cycles)'),
  'select.allArmy': info('select', 'Select the whole army'),
  'order.attackMove': info('orders', 'Attack move'),
  'order.guard': info('orders', 'Guard'),
  'order.guardArea': info('orders', 'Guard area'),
  'order.patrol': info('orders', 'Patrol'),
  'order.scatter': info('orders', 'Scatter'),
  'order.stop': info('orders', 'Stop'),
  'placement.rotateLeft': info('orders', 'Turn the building left'),
  'placement.rotateRight': info('orders', 'Turn the building right'),
  'game.cancel': info('game', 'Cancel'),
  'game.pause': info('game', 'Pause'),
  'game.step': info('game', 'Step one tick (paused)'),
  'game.mute': info('game', 'Mute sound'),
  'game.tuning': info('game', 'Tuning panel'),
  'help.manual': info('game', 'Field Manual'),
  'debug.paths': info('debug', 'Show paths'),
  'debug.ranges': info('debug', 'Show ranges'),
  'debug.grid': info('debug', 'Show grid'),
  ...groupActions(),
  ...bookmarkActions(),
} as const satisfies Record<string, ActionInfo>;
export type Action = keyof typeof ACTIONS;
export const ACTION_IDS = Object.keys(ACTIONS) as Action[];
export const isAction = (id: string): id is Action => Object.prototype.hasOwnProperty.call(ACTIONS, id);
export const CAMERA_DIRECTIONS: Readonly<Record<string, Direction>> = {
  'camera.left': 'left', 'camera.right': 'right', 'camera.up': 'up', 'camera.down': 'down',
};

/**
 * One key and the modifiers it needs. `key` is `KeyboardEvent.key` lower-cased. `ctrl` and `shift` are exact (true: held, false: not held) and `shift: 'any'` ignores Shift.
 * `alt` is ignored unless the chord says `true` (required) or `false` (must be absent): the classic chain never looked at Alt.
 */
export interface Chord { readonly key: string; readonly ctrl: boolean; readonly shift: boolean | 'any'; readonly alt?: boolean }

/** Spec text for a chord: `a`, `shift+a`, `ctrl+1`, `alt+f4`, `*arrowleft` (the `*` ignores Shift). Order of modifiers is free; the key is the last part (`+` itself is written `plus`). */
export function parseChord(spec: string): Chord | null {
  let s = spec.trim().toLowerCase();
  if (s === '') return null;
  let shift: boolean | 'any' = false;
  if (s.startsWith('*')) { shift = 'any'; s = s.slice(1); }
  const parts = s.split('+');
  let key = parts.pop() as string;
  if (key === 'plus') key = '+';
  if (key === '') return null;
  let ctrl = false, alt: boolean | undefined;
  for (const m of parts) {
    if (m === 'ctrl' || m === 'cmd' || m === 'meta') ctrl = true;
    else if (m === 'shift' && shift !== 'any') shift = true;
    else if (m === 'alt') alt = true;
    else return null;
  }
  if (key === 'space') key = ' ';
  return alt === undefined ? { key, ctrl, shift } : { key, ctrl, shift, alt };
}

export function chordText(c: Chord): string {
  const k = c.key === ' ' ? 'space' : c.key === '+' ? 'plus' : c.key;
  return `${c.shift === 'any' ? '*' : ''}${c.ctrl ? 'ctrl+' : ''}${c.shift === true ? 'shift+' : ''}${c.alt === true ? 'alt+' : ''}${k}`;
}

export function chordMatches(c: Chord, e: KeyEventLike): boolean {
  if (e.key.toLowerCase() !== c.key) return false;
  if (c.ctrl !== (e.ctrlKey || e.metaKey)) return false;
  if (c.shift !== 'any' && c.shift !== e.shiftKey) return false;
  if (c.alt !== undefined && c.alt !== (e.altKey === true)) return false;
  return true;
}

type ChordTable = Readonly<Partial<Record<Action, readonly string[]>>>;
/**
 * A game's default chords, as spec text, per action. `wasd` is applied over `base` while the "WASD camera" option is on; `dev` is applied last in a development build only
 * (the debug views of the 2050 game, decision D2).
 */
export interface KeyTable { readonly base: ChordTable; readonly wasd: ChordTable; readonly dev?: ChordTable }

const digitChords = (): Partial<Record<Action, readonly string[]>> => {
  const out: Partial<Record<Action, readonly string[]>> = {};
  for (const n of GROUPS) {
    out[`group.recall.${n}` as Action] = [`${n}`];
    out[`group.set.${n}` as Action] = [`ctrl+${n}`, `ctrl+shift+${n}`];
    out[`group.add.${n}` as Action] = [`shift+${n}`];
  }
  return out;
};

/**
 * Zero Hour's keys (EA's, plus this build's own: Q and E turn the view, T the tuning panel, M mute). The WASD patch moves the camera onto W, A, S, D and the letters those used
 * to answer (A attack-move, S stop, and a command button's `&` hotkey) onto Shift+letter (solar.io, 2026-10-20).
 */
const CLASSIC_BASE: Partial<Record<Action, readonly string[]>> = {
  'camera.left': ['*arrowleft'], 'camera.right': ['*arrowright'], 'camera.up': ['*arrowup'], 'camera.down': ['*arrowdown'],
  'camera.rotateLeft': ['q'], 'camera.rotateRight': ['e'],
  'order.attackMove': ['a'], 'order.guard': ['g'], 'order.guardArea': ['p'], 'order.stop': ['s'],
  'placement.rotateLeft': ['z'], 'placement.rotateRight': ['x'],
  'game.cancel': ['escape'], 'game.pause': ['space'], 'game.step': ['.'], 'game.mute': ['m'], 'game.tuning': ['t'],
  ...digitChords(),
};
/** The debug views (F1-F3). Zero Hour has them in every build; 2050 has them in dev builds only (`KeyTable.dev`), so F1 stays free for the Field Manual. */
const DEBUG_CHORDS: Partial<Record<Action, readonly string[]>> = { 'debug.paths': ['f1'], 'debug.ranges': ['f2'], 'debug.grid': ['f3'] };
const CLASSIC_WASD: Partial<Record<Action, readonly string[]>> = {
  'camera.left': ['*arrowleft', 'a'], 'camera.right': ['*arrowright', 'd'], 'camera.up': ['*arrowup', 'w'], 'camera.down': ['*arrowdown', 's'],
  'order.attackMove': ['shift+a'], 'order.stop': ['shift+s'],
};
const CLASSIC: KeyTable = { base: { ...CLASSIC_BASE, ...DEBUG_CHORDS }, wasd: CLASSIC_WASD };

/**
 * 2050's own keys (decision D2, solar.io approved 2026-11-11): H the headquarters, Tab the last alert, `,` and `/` the idle builder and army, F6..F9 the camera views (Ctrl saves).
 * Shift+P patrol and Shift+X scatter (K5), Ctrl+A (Cmd+A) the whole army. The Shift+command-click queue is no key: it is a click (`App`, the command click). F1 belongs to the Field Manual.
 */
const TWO050_CHORDS: Partial<Record<Action, readonly string[]>> = {
  'camera.hq': ['h'], 'select.lastAlert': ['tab'], 'select.idleWorker': [','], 'select.idleArmy': ['/'], 'select.allArmy': ['ctrl+a'],
  'order.patrol': ['shift+p'], 'order.scatter': ['shift+x'],
  ...Object.fromEntries(BOOKMARKS.flatMap((n) => [[`camera.bookmark.set.${n}`, [`ctrl+f${n + 5}`]], [`camera.bookmark.go.${n}`, [`f${n + 5}`]]])),
};

/**
 * The 2050 game: Zero Hour's keys plus its own (above), but F1 opens the Field Manual and the debug views (paths, ranges, grid) are a development build's only, paths on Shift+F1
 * because F1 is the manual's (decision D2, solar.io 2026-11-11). Zero Hour keeps its F1 to F3 in every build.
 */
const { 'debug.paths': _paths, 'debug.ranges': _ranges, 'debug.grid': _grid, ...CLASSIC_PLAY } = CLASSIC.base;
const U2050: KeyTable = {
  base: { ...CLASSIC_PLAY, ...TWO050_CHORDS, 'help.manual': ['f1'] },
  wasd: CLASSIC.wasd,
  dev: { 'debug.paths': ['shift+f1'], 'debug.ranges': ['f2'], 'debug.grid': ['f3'] },
};

/** The tables by game id. A game with none (a test content set) plays on the classic keys. */
export const KEY_TABLES: Readonly<Record<string, KeyTable>> = { zh: CLASSIC, '2050': U2050 };
export const keyTableOf = (game: string): KeyTable => KEY_TABLES[game] ?? CLASSIC;

/** The letters a command button's hotkey needs Shift for, with the WASD option on (they are the camera's bare). */
export const WASD_LETTERS: ReadonlySet<string> = new Set(['w', 'a', 's', 'd']);

export interface Keymap {
  readonly game: string;
  readonly wasd: boolean;
  /** The chords of each action; an action without an entry is unbound. */
  readonly bindings: Readonly<Partial<Record<Action, readonly Chord[]>>>;
  /** Letters whose command-button hotkey needs Shift (see `WASD_LETTERS`); empty with the option off, where Shift+letter is nobody's. */
  readonly cardShift: ReadonlySet<string>;
}

function parseTable(t: Readonly<Partial<Record<Action, readonly string[]>>>): Partial<Record<Action, readonly Chord[]>> {
  const out: Partial<Record<Action, readonly Chord[]>> = {};
  for (const id of Object.keys(t) as Action[]) {
    const chords = (t[id] ?? []).map(parseChord);
    if (chords.some((c) => c === null)) throw new Error(`keymap: bad chord in ${id}: ${(t[id] ?? []).join(', ')}`);
    out[id] = chords as Chord[];
  }
  return out;
}

/** A game's default keymap, with the WASD option's patch applied or not, and the development build's keys (`dev`) or not. */
export function defaultKeymap(game: string, wasd: boolean, dev = false): Keymap {
  const t = keyTableOf(game);
  return { game, wasd, bindings: parseTable({ ...t.base, ...(wasd ? t.wasd : {}), ...(dev ? t.dev ?? {} : {}) }), cardShift: wasd ? WASD_LETTERS : new Set() };
}

/** Every key some action answers, with or without modifiers. A command button's automatic hotkey (`cardKeys.ts`) never takes one of these. */
export function boundKeysOf(km: Keymap): ReadonlySet<string> {
  const out = new Set<string>();
  for (const id of Object.keys(km.bindings) as Action[]) for (const c of km.bindings[id] ?? []) out.add(c.key);
  return out;
}

/** The player's chords per action, as spec text (what `gen.settings.keys.<game>` holds). */
export type KeyOverrides = Readonly<Partial<Record<string, readonly string[]>>>;
export interface Refusal { readonly action: string; readonly spec: string; readonly reason: string }

/** Why a browser or the OS keeps this chord for itself, or null. The page cannot take these (Ctrl and Cmd are one modifier here, so both spellings are covered). */
export function reservedReason(c: Chord): string | null {
  const key = c.key.length === 1 ? c.key.toUpperCase() : c.key;
  if (c.ctrl) {
    const tab = ['tab', 'pageup', 'pagedown'];
    if (tab.includes(c.key)) return `Ctrl+${key} switches tab`;
    if (c.key === 'f4' || c.key === 'f5') return `Ctrl+${key} ${c.key === 'f4' ? 'closes the tab' : 'reloads the page'}`;
    if (c.shift === true) {
      const s: Record<string, string> = { t: 'reopens a closed tab', n: 'opens a private window', w: 'closes the window', q: 'quits the browser', r: 'reloads the page', delete: 'clears browsing data' };
      return s[c.key] === undefined ? null : `Ctrl+Shift+${key} ${s[c.key]}`;
    }
    const plain: Record<string, string> = {
      w: 'closes the tab', t: 'opens a tab', n: 'opens a window', q: 'quits the browser', r: 'reloads the page', l: 'selects the address bar', f: 'opens find', p: 'prints',
      s: 'saves the page', o: 'opens a file', u: 'shows the page source', h: 'opens the history', j: 'opens the downloads', k: 'selects the search bar', '+': 'zooms the page',
      '-': 'zooms the page', '=': 'zooms the page', '0': 'resets the page zoom',
    };
    return plain[c.key] === undefined ? null : `Ctrl+${key} ${plain[c.key]}`;
  }
  if (c.alt === true) {
    if (c.key === 'f4') return 'Alt+F4 closes the window';
    if (c.key === 'tab') return 'Alt+Tab switches window';
    if (c.key === 'arrowleft' || c.key === 'arrowright') return 'Alt+Left and Alt+Right go back and forward';
    if (c.key === 'home') return 'Alt+Home opens the home page';
    return null;
  }
  const bare: Record<string, string> = { f5: 'reloads the page', f11: 'toggles full screen', f12: 'opens the developer tools' };
  return bare[c.key] === undefined ? null : `${key.toUpperCase()} ${bare[c.key]}`;
}

export interface OverrideResult { readonly keymap: Keymap; readonly refused: readonly Refusal[] }

/**
 * The keymap with the player's overrides on top. An override replaces ALL of its action's chords (an empty list unbinds it). An override is refused, and that action keeps its
 * default chords, when its action is unknown, a chord does not parse, a chord is browser-reserved (`reservedReason`), or after all overrides apply a chord is bound to two actions.
 * Two actions may swap keys: the check is on the final table. Refusals say why, for the keys screen to show.
 */
export function applyOverrides(base: Keymap, overrides: KeyOverrides): OverrideResult {
  const refused: Refusal[] = [];
  const parsed = new Map<Action, readonly Chord[]>();
  for (const id of Object.keys(overrides)) {
    const specs = overrides[id] ?? [];
    if (!isAction(id)) { refused.push({ action: id, spec: specs.join(', '), reason: 'unknown action' }); continue; }
    const chords: Chord[] = [];
    let bad = false;
    for (const spec of specs) {
      const c = parseChord(spec);
      const reason = c === null ? 'not a key' : reservedReason(c);
      if (c === null || reason !== null) { refused.push({ action: id, spec, reason: c === null ? `"${spec}" is not a key` : reason ?? '' }); bad = true; break; }
      chords.push(c);
    }
    if (!bad) parsed.set(id, chords);
  }
  const merged = (): Partial<Record<Action, readonly Chord[]>> => { const m = { ...base.bindings }; for (const [id, cs] of parsed) m[id] = cs; return m; };
  // a chord two actions would both answer: the overriding action(s) lose, so the player never ends up with a key that does two things
  for (;;) {
    const clash = findClash(merged(), new Set(parsed.keys()));
    if (clash === null) break;
    parsed.delete(clash.action);
    refused.push({ action: clash.action, spec: clash.spec, reason: `${clash.spec} is already used by ${clash.other}` });
  }
  return { keymap: { ...base, bindings: merged() }, refused };
}

function findClash(b: Partial<Record<Action, readonly Chord[]>>, preferLoser: ReadonlySet<Action>): { action: Action; other: Action; spec: string } | null {
  const seen = new Map<string, Action>();
  for (const id of Object.keys(b) as Action[]) {
    for (const c of b[id] ?? []) {
      const t = chordText(c);
      const prior = seen.get(t);
      if (prior !== undefined && prior !== id && (preferLoser.has(id) || preferLoser.has(prior))) {
        const loser = preferLoser.has(id) ? id : preferLoser.has(prior) ? prior : id;
        return { action: loser, other: loser === id ? prior : id, spec: t };
      }
      seen.set(t, id);
    }
  }
  return null;
}

/** Actions that answer the same chord (a map that should have none; the shipped tables are tested for it). */
export function clashes(km: Keymap): { chord: string; actions: Action[] }[] {
  const by = new Map<string, Action[]>();
  for (const id of Object.keys(km.bindings) as Action[]) for (const c of km.bindings[id] ?? []) { const t = chordText(c); by.set(t, [...(by.get(t) ?? []), id]); }
  return [...by].filter(([, a]) => new Set(a).size > 1).map(([chord, actions]) => ({ chord, actions }));
}

/** The chords of an action as spec text (what a help page's `{{key:<action>}}` or the keys screen shows); empty when unbound. */
export const chordsOf = (km: Keymap, action: Action): string[] => (km.bindings[action] ?? []).map(chordText);

const KEY_NAMES: Readonly<Record<string, string>> = {
  ' ': 'Space', escape: 'Esc', enter: 'Enter', tab: 'Tab', backspace: 'Backspace', delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End',
  pageup: 'Page Up', pagedown: 'Page Down', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓',
};

/** A chord as a person reads it: `Shift+A`, `Ctrl+1`, `F1`, `Space`, `←` (Ctrl stands for Cmd too on a Mac; a chord that ignores Shift shows none). */
export function chordLabel(c: Chord): string {
  const k = KEY_NAMES[c.key] ?? (/^f\d{1,2}$/.test(c.key) || c.key.length === 1 ? c.key.toUpperCase() : c.key.charAt(0).toUpperCase() + c.key.slice(1));
  return `${c.ctrl ? 'Ctrl+' : ''}${c.shift === true ? 'Shift+' : ''}${c.alt === true ? 'Alt+' : ''}${k}`;
}

/** The action a key press is, ignoring where in the app it happens (the first action in table order whose chord matches), or null. */
export function actionOf(km: Keymap, e: KeyEventLike): Action | null {
  for (const id of Object.keys(km.bindings) as Action[]) if ((km.bindings[id] ?? []).some((c) => chordMatches(c, e))) return id;
  return null;
}

export type KeyCommand =
  | { readonly type: 'action'; readonly action: Action }
  | { readonly type: 'button'; readonly cell: BarCell }
  /** The key of a dimmed button that nothing else answers: the app says why the button cannot be used. */
  | { readonly type: 'refused'; readonly cell: BarCell };

export interface KeyContext {
  /** A skirmish is running (control groups answer only then). */
  readonly skirmishLive: boolean;
  /** The command bar's cells when a button may answer (a skirmish with a selection and no placement), else null. */
  readonly cells: readonly (BarCell | null)[] | null;
}

/**
 * What a key-down means. Precedence, as the classic chain had it: control groups (skirmish only), the camera (bare), a command button's hotkey, then the other actions;
 * last, a dimmed button's hotkey (`refused`): a bound action keeps its key, as the classic chain let a disabled button's key fall through to it.
 * A Ctrl or Cmd press answers only a bound chord that names Ctrl (the groups' and the camera bookmarks'). Returns null when nothing answers.
 */
export function keyCommand(km: Keymap, e: KeyEventLike, ctx: KeyContext): KeyCommand | null {
  const a = actionOf(km, e);
  const k = e.key.toLowerCase();
  if (a !== null && a.startsWith('group.')) return ctx.skirmishLive ? { type: 'action', action: a } : null;
  if (a !== null && a.startsWith('camera.') && a in CAMERA_DIRECTIONS) return { type: 'action', action: a };
  // a Ctrl press answers only a chord that names Ctrl (`actionOf` matched it exactly); the groups and the bookmarks are the ones that do
  if (e.ctrlKey || e.metaKey) return a === null ? null : { type: 'action', action: a };
  // a button's hotkey: with the WASD option on its WASD letters need Shift, and any other Shift press is nobody's
  const buttonOk = e.shiftKey ? km.cardShift.has(k) : true;
  if (buttonOk && ctx.cells !== null) {
    const cell = cellForKey(ctx.cells, k);
    if (cell !== null) return { type: 'button', cell };
  }
  if (a !== null) return { type: 'action', action: a };
  const dimmed = buttonOk && ctx.cells !== null ? dimmedCellForKey(ctx.cells, k) : null;
  return dimmed === null ? null : { type: 'refused', cell: dimmed };
}

/** The direction each held key scrolls: the keys of the four camera actions, by key name. */
export function cameraKeyMap(km: Keymap): ReadonlyMap<string, Direction> {
  const m = new Map<string, Direction>();
  for (const id of Object.keys(CAMERA_DIRECTIONS)) for (const c of km.bindings[id as Action] ?? []) m.set(c.key, CAMERA_DIRECTIONS[id] as Direction);
  return m;
}

/** The directions held, from the keys currently down (lower-case names). */
export function cameraDirections(km: Keymap, keys: ReadonlySet<string>): Record<Direction, boolean> {
  const out: Record<Direction, boolean> = { left: false, right: false, up: false, down: false };
  const dirs = cameraKeyMap(km);
  for (const k of keys) { const d = dirs.get(k); if (d !== undefined) out[d] = true; }
  return out;
}

/**
 * Whether a key-down belongs in the set of held keys: a Shift+letter press is a command, so a camera letter that needs no Shift must not also scroll; nor may a Ctrl or Cmd
 * press that is another action's chord (Ctrl+A with WASD scrolling; a Mac sends no key-up for a letter let go while Cmd is down).
 */
export function holdsCameraKey(km: Keymap, e: KeyEventLike): boolean {
  const k = e.key.toLowerCase();
  const a = e.ctrlKey || e.metaKey ? actionOf(km, e) : null;
  if (a !== null && !(a in CAMERA_DIRECTIONS)) return false;
  for (const id of Object.keys(CAMERA_DIRECTIONS)) for (const c of km.bindings[id as Action] ?? []) if (c.key === k && c.shift === false && e.shiftKey) return false;
  return true;
}
