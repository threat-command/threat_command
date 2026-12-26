// The keys screen's model (2050 review step 6, K6): what Options → Keys lists, what a press does to the player's keys (set, same, refused, conflict and its swap), Default,
// Reset, the layout switch, and the draft read back from storage. Expected keys are written out, never derived from the table under test.
import { describe, expect, it } from 'vitest';
import {
  chordFromEvent, chordsOverlap, changedActions, draftFrom, draftKeymap, keySections, keysSummary, layoutLine, listedActions, proposeKey, refusalOf, resetKeys, withDefault, withKey,
  withLayout, withSwap, withoutKey,
} from '../../src/input/keyEdit';
import type { KeyDraft } from '../../src/input/keyEdit';
import { ACTIONS, chordText, defaultKeymap, parseChord } from '../../src/input/keymap';
import type { Action, Chord, Keymap } from '../../src/input/keymap';

const G = '2050';
const WASD: KeyDraft = { wasd: true, overrides: {} };
const c = (spec: string): Chord => parseChord(spec) as Chord;
const specs = (km: Keymap, a: Action): string[] => (km.bindings[a] ?? []).map(chordText);
const ev = (key: string, mods: { shift?: boolean; ctrl?: boolean; meta?: boolean; alt?: boolean } = {}) =>
  ({ key, shiftKey: mods.shift === true, ctrlKey: mods.ctrl === true, metaKey: mods.meta === true, altKey: mods.alt === true });

/** Every pair of actions that one key press would both answer. */
function overlaps(km: Keymap): string[] {
  const out: string[] = [];
  const ids = Object.keys(km.bindings) as Action[];
  for (const [i, a] of ids.entries()) for (const b of ids.slice(i + 1)) {
    for (const x of km.bindings[a] ?? []) for (const y of km.bindings[b] ?? []) if (chordsOverlap(x, y)) out.push(`${a}=${chordText(x)} / ${b}=${chordText(y)}`);
  }
  return out;
}

describe('what the keys screen lists', () => {
  it('lists the actions the 2050 table binds, the debug views only in a development build', () => {
    const play = listedActions(G, false);
    expect(play).toContain('order.stop');
    expect(play).toContain('camera.bookmark.go.4');
    expect(play).toContain('help.manual');
    expect(play).not.toContain('debug.paths');
    expect(listedActions(G, true)).toEqual(expect.arrayContaining(['debug.paths', 'debug.ranges', 'debug.grid']));
  });

  it('shows every listed action exactly once, so an action added to the table appears with no edit to the screen', () => {
    for (const dev of [false, true]) {
      const shown = keySections(G, dev).flatMap((s) => [...s.rows.map((r) => r.action), ...s.matrices.flatMap((m) => m.rows.flatMap((r) => r.actions))]);
      expect(shown.slice().sort()).toEqual(listedActions(G, dev).slice().sort());
      expect(new Set(shown).size).toBe(shown.length);
    }
  });

  it('groups by category in reading order, with the numbered families as tables', () => {
    const s = keySections(G, false);
    expect(s.map((x) => x.title)).toEqual(['Camera', 'Selection', 'Orders', 'Control groups', 'Game']);
    const groups = s.find((x) => x.category === 'groups');
    expect(groups?.rows).toEqual([]);
    expect(groups?.matrices[0]?.columns).toEqual(['Select', 'Set', 'Add selection']);
    expect(groups?.matrices[0]?.rows.map((r) => r.label)).toEqual(['Group 1', 'Group 2', 'Group 3', 'Group 4', 'Group 5', 'Group 6', 'Group 7', 'Group 8', 'Group 9']);
    expect(groups?.matrices[0]?.rows[2]?.actions).toEqual(['group.recall.3', 'group.set.3', 'group.add.3']);
    const camera = s.find((x) => x.category === 'camera');
    expect(camera?.rows.map((r) => r.label)).toEqual(['Scroll left', 'Scroll right', 'Scroll up', 'Scroll down', 'Rotate the view left', 'Rotate the view right', 'Jump to the headquarters']);
    expect(camera?.matrices.map((m) => m.columns)).toEqual([['Save', 'Go']]);
    expect(camera?.matrices[0]?.rows.map((r) => r.label)).toEqual(['Camera view 1', 'Camera view 2', 'Camera view 3', 'Camera view 4']);
    expect(s.find((x) => x.category === 'orders')?.rows.map((r) => r.label)).toEqual(['Attack move', 'Guard', 'Guard area', 'Patrol', 'Scatter', 'Stop', 'Turn the building left', 'Turn the building right']);
  });

  it('starts from default tables where no key does two things, in either layout', () => {
    for (const wasd of [true, false]) for (const dev of [false, true]) expect(overlaps(defaultKeymap(G, wasd, dev)), `wasd ${wasd} dev ${dev}`).toEqual([]);
  });

  it('says what each layout does, its keys from the table', () => {
    expect(layoutLine(G, true, false)).toBe('W, A, S and D scroll the view, as do the arrow keys. Attack move is Shift+A and Stop is Shift+S.');
    expect(layoutLine(G, false, false)).toBe('The arrow keys scroll the view. Attack move is A and Stop is S.');
  });
});

describe('a key press as a chord, and the keys the game cannot have', () => {
  it('waits for the real key, and treats Cmd as Ctrl', () => {
    expect(chordFromEvent(ev('Shift', { shift: true }))).toBeNull();
    expect(chordFromEvent(ev('Control', { ctrl: true }))).toBeNull();
    expect(chordFromEvent(ev('J'))).toEqual({ key: 'j', ctrl: false, shift: false });
    expect(chordFromEvent(ev('K', { shift: true }))).toEqual({ key: 'k', ctrl: false, shift: true });
    expect(chordFromEvent(ev('1', { meta: true }))).toEqual({ key: '1', ctrl: true, shift: false });
    expect(chordFromEvent(ev('Enter', { alt: true }))).toEqual({ key: 'enter', ctrl: false, shift: false, alt: true });
  });

  it('refuses the browser\'s keys and the game\'s own, with the reason', () => {
    expect(refusalOf(c('ctrl+s'))).toBe('Ctrl+S saves the page');
    expect(refusalOf(c('ctrl+w'))).toBe('Ctrl+W closes the tab');
    expect(refusalOf(c('f5'))).toBe('F5 reloads the page');
    expect(refusalOf(c('f10'))).toBe('F10 opens the game menu');
    expect(refusalOf({ key: 'enter', ctrl: false, shift: false, alt: true })).toBe('Alt+Enter switches full screen');
    expect(refusalOf({ key: 'b', ctrl: true, shift: false, alt: true })).toBe('Ctrl+Alt+B sends an issue report');
    expect(refusalOf(c('j'))).toBeNull();
    expect(refusalOf(c('ctrl+j'))).toBe('Ctrl+J opens the downloads');
  });
});

describe('changing a key', () => {
  it('a free key is set; the action\'s own key is the same; a kept key is refused', () => {
    expect(proposeKey(G, WASD, 'order.stop', 0, c('j'), false)).toEqual({ kind: 'set', chord: c('j') });
    expect(proposeKey(G, WASD, 'order.stop', 0, c('shift+s'), false)).toEqual({ kind: 'same' });
    expect(proposeKey(G, WASD, 'order.stop', 0, c('ctrl+s'), false)).toEqual({ kind: 'refused', reason: 'Ctrl+S saves the page' });
    // the arrow again for Scroll left, Shift held or not, is its default (Shift ignored)
    expect(proposeKey(G, WASD, 'camera.left', 0, c('shift+arrowleft'), false)).toEqual({ kind: 'same' });
  });

  it('a key another action has asks first, offering the replaced key to the other action', () => {
    expect(proposeKey(G, WASD, 'order.stop', 0, c('a'), false)).toEqual({ kind: 'conflict', chord: c('a'), other: 'camera.left', giveBack: c('shift+s') });
    // adding a second key: nothing to give back
    expect(proposeKey(G, WASD, 'order.stop', 1, c('a'), false)).toEqual({ kind: 'conflict', chord: c('a'), other: 'camera.left', giveBack: null });
    // nothing changes until the swap is accepted
    expect(WASD.overrides).toEqual({});
  });

  it('the swap: the action takes the key and the other action takes the replaced one, so no key does two things', () => {
    const p = proposeKey(G, WASD, 'order.stop', 0, c('a'), false);
    if (p.kind !== 'conflict') throw new Error(p.kind);
    const d = withSwap(G, WASD, 'order.stop', 0, p, false);
    expect(d.overrides).toEqual({ 'order.stop': ['a'], 'camera.left': ['*arrowleft', 'shift+s'] });
    const { keymap, refused } = draftKeymap(G, d, false);
    expect(refused).toEqual([]);
    expect(specs(keymap, 'order.stop')).toEqual(['a']);
    expect(specs(keymap, 'camera.left')).toEqual(['*arrowleft', 'shift+s']);
    expect(overlaps(keymap)).toEqual([]);
    expect([...changedActions(G, d, false)].sort()).toEqual(['camera.left', 'order.stop']);
    expect(keysSummary(G, d, false)).toBe('WASD, 2 changed');
  });

  it('taking an added key leaves the other action without it', () => {
    const p = proposeKey(G, WASD, 'order.stop', 1, c('a'), false);
    if (p.kind !== 'conflict') throw new Error(p.kind);
    const d = withSwap(G, WASD, 'order.stop', 1, p, false);
    expect(d.overrides).toEqual({ 'order.stop': ['shift+s', 'a'], 'camera.left': ['*arrowleft'] });
  });

  it('Default puts the action back, and the action that held its key gives it up', () => {
    const p = proposeKey(G, WASD, 'order.stop', 0, c('a'), false);
    if (p.kind !== 'conflict') throw new Error(p.kind);
    const swapped = withSwap(G, WASD, 'order.stop', 0, p, false);
    const r = withDefault(G, swapped, 'order.stop', false);
    expect(r.displaced).toEqual(['camera.left']);
    expect(r.draft.overrides).toEqual({ 'camera.left': ['*arrowleft'] });
    expect(specs(draftKeymap(G, r.draft, false).keymap, 'order.stop')).toEqual(['shift+s']);
  });

  it('a key set back to its default leaves no override; a removed key is kept as an override', () => {
    const j = withKey(G, WASD, 'select.idleWorker', 0, c('j'), false);
    expect(j.overrides).toEqual({ 'select.idleWorker': ['j'] });
    expect(withKey(G, j, 'select.idleWorker', 0, c(','), false).overrides).toEqual({});
    expect(withKey(G, WASD, 'order.guard', 1, c('j'), false).overrides).toEqual({ 'order.guard': ['g', 'j'] });
    expect(withoutKey(G, WASD, 'camera.left', 1, false).overrides).toEqual({ 'camera.left': ['*arrowleft'] });
    expect(withoutKey(G, WASD, 'order.guard', 0, false).overrides).toEqual({ 'order.guard': [] });
  });

  it('Reset puts every key back and keeps the layout', () => {
    const d: KeyDraft = { wasd: false, overrides: { 'order.stop': ['j'] } };
    expect(resetKeys(d)).toEqual({ wasd: false, overrides: {} });
    expect(keysSummary(G, resetKeys(d), false)).toBe('Arrow keys');
  });
});

describe('the layout', () => {
  const mine: KeyDraft = { wasd: true, overrides: { 'order.stop': ['a'], 'camera.left': ['*arrowleft', 'shift+s'], 'select.idleWorker': ['j'] } };

  it('keeps the player\'s keys that fit the new layout and drops the ones that clash, saying which', () => {
    const r = withLayout(G, mine, false, false);
    // on the arrows A is Attack move: Stop's A clashes
    expect(r.draft).toEqual({ wasd: false, overrides: { 'camera.left': ['*arrowleft', 'shift+s'], 'select.idleWorker': ['j'] } });
    expect(r.dropped.map((d) => d.action)).toEqual(['order.stop']);
    expect(r.parked).toEqual({ 'order.stop': ['a'] });
  });

  it('switching back puts the dropped keys back: WASD, arrows, WASD ends where it began', () => {
    const there = withLayout(G, mine, false, false);
    const back = withLayout(G, there.draft, true, false, there.parked);
    expect(back.draft).toEqual(mine);
    expect(back.restored).toEqual(['order.stop']);
    expect(back.parked).toEqual({});
  });

  it('when a parked key no longer fits with a newer change, the switch keeps what fits, parks the rest, and no key does two things', () => {
    const there = withLayout(G, mine, false, false);
    // on the arrows, Guard takes A from Attack move (a swap: Attack move gets G)
    const p = proposeKey(G, there.draft, 'order.guard', 0, c('a'), false);
    expect(p).toEqual({ kind: 'conflict', chord: c('a'), other: 'order.attackMove', giveBack: c('g') });
    if (p.kind !== 'conflict') throw new Error(p.kind);
    const newer = withSwap(G, there.draft, 'order.guard', 0, p, false);
    const back = withLayout(G, newer, true, false, there.parked);
    // Stop's A and Guard's A cannot both come back
    expect(back.draft.overrides['order.stop']).toBeUndefined();
    expect(back.restored).toEqual([]);
    expect(back.parked['order.stop']).toEqual(['a']);
    const { keymap, refused } = draftKeymap(G, back.draft, false);
    expect(refused).toEqual([]);
    expect(overlaps(keymap)).toEqual([]);
    // nothing is lost while the screen is open: each change is in the draft or parked
    for (const a of ['order.stop', 'camera.left', 'select.idleWorker', 'order.guard', 'order.attackMove']) expect(a in back.draft.overrides || a in back.parked, a).toBe(true);
  });
});

describe('the draft from storage', () => {
  it('drops unknown actions, refused keys and overrides equal to the default', () => {
    const d = draftFrom(G, true, { 'nope.action': ['j'], 'order.guard': ['ctrl+w'], 'order.stop': ['shift+s'], 'select.idleWorker': ['j'] }, false);
    expect(d).toEqual({ wasd: true, overrides: { 'select.idleWorker': ['j'] } });
  });

  it('labels come from the keymap, never a copy', () => {
    expect(keySections(G, false).flatMap((s) => s.rows).every((r) => r.label === ACTIONS[r.action].label)).toBe(true);
  });
});
