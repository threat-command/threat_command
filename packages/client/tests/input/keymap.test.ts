// The keymap (2050 review step 6, K1). The table test runs every key and modifier combination through the key chain as it was before the keymap existed (copied here as the
// oracle) and through `keyCommand`; Zero Hour and 2050, WASD on and off, must answer identically.
import { describe, expect, it } from 'vitest';
import {
  ACTIONS, ACTION_IDS, KEY_TABLES, actionOf, applyOverrides, boundKeysOf, cameraDirections, chordLabel, chordText, chordsOf, clashes, defaultKeymap, holdsCameraKey, keyCommand, parseChord, reservedReason,
} from '../../src/input/keymap';
import type { Action, KeyEventLike } from '../../src/input/keymap';
import type { BarCell } from '../../src/ui/controlBarModel';
import { cellForKey } from '../../src/ui/hotkeys';

/** A bar cell labelled so that `hotkeyIndex` underlines the letter. */
const cell = (text: string, hotkeyIndex: number, enabled = true): BarCell => ({ enabled, label: { text, hotkey: hotkeyIndex >= 0 ? text.charAt(hotkeyIndex).toUpperCase() : null, hotkeyIndex } }) as unknown as BarCell;
const depot = cell('Supply &Depot', 8); // hotkey d
const stock = cell('&Stock', 0); // hotkey s
const attack = cell('&Attack', 0); // hotkey a
const ev = (key: string, mods = ''): KeyEventLike => ({ key: mods.includes('s') ? key.toUpperCase() : key, shiftKey: mods.includes('s'), ctrlKey: mods.includes('c'), metaKey: mods.includes('m'), altKey: mods.includes('a') });

// ---- the old chain, as it stood in apps/game/src/app.ts (key) and packages/client/src/input/keyboard.ts, reduced to "which intent" ----
const OLD_WASD: Record<string, true> = { a: true, d: true, w: true, s: true };
type Intent = string | null;
function oldChain(e: KeyEventLike, wasd: boolean, skirmishLive: boolean, cells: readonly (BarCell | null)[] | null, game = 'zh'): Intent {
  const digit = /^[1-9]$/.test(e.key) ? Number(e.key) : null;
  if (digit !== null && skirmishLive) {
    if (e.ctrlKey || e.metaKey) return `group.set.${digit}`;
    if (e.shiftKey) return `group.add.${digit}`;
    return `group.recall.${digit}`;
  }
  // keyAction
  if (e.ctrlKey || e.metaKey) return null;
  const k = e.key.toLowerCase();
  const letter = OLD_WASD[k] === true;
  if (wasd && letter && !e.shiftKey) return null; // camera
  if (e.shiftKey && !(wasd && letter)) return null;
  if (cells !== null) { const c = cellForKey(cells, k); if (c !== null) return 'button'; }
  if (k === 'a') return 'order.attackMove';
  if (k === 'g') return 'order.guard';
  if (k === 's') return 'order.stop';
  const rest: Record<string, string> = {
    z: 'placement.rotateLeft', x: 'placement.rotateRight', p: 'order.guardArea', m: 'game.mute', escape: 'game.cancel', ' ': 'game.pause', '.': 'game.step',
    q: 'camera.rotateLeft', e: 'camera.rotateRight', t: 'game.tuning', f1: 'debug.paths', f2: 'debug.ranges', f3: 'debug.grid',
  };
  // the 2050 game since decision D2: F1 is the Field Manual and the debug views are a development build's (see the dev keymap test below)
  if (game === '2050') { if (k === 'f1') return 'help.manual'; if (k === 'f2' || k === 'f3') return null; }
  return rest[k] ?? null;
}
const newChain = (km: ReturnType<typeof defaultKeymap>, e: KeyEventLike, skirmishLive: boolean, cells: readonly (BarCell | null)[] | null): Intent => {
  const c = keyCommand(km, e, { skirmishLive, cells });
  if (c === null) return null;
  if (c.type === 'button') return 'button';
  // the old chain dropped a dimmed button's key; the new one says why it cannot be used, and (this table proves it) only where the old chain had nothing else to do
  if (c.type === 'refused') return null;
  return c.action.startsWith('camera.') && !c.action.startsWith('camera.rotate') ? null : c.action; // scrolling is the frame loop's, as `camera` was for the old chain
};

const CTX = { skirmishLive: true, cells: null };
const KEYS = ['a', 'b', 'd', 'e', 'g', 'm', 'p', 'q', 's', 't', 'w', 'x', 'z', '1', '5', '9', '0', ' ', '.', 'escape', 'f1', 'f2', 'f3', 'f4', 'arrowleft', 'arrowup', 'enter', 'tab'];
const MODS = ['', 's', 'c', 'm', 'a', 'sc', 'sa', 'ca', 'sca'];
const CELLS: (readonly (BarCell | null)[] | null)[] = [null, [depot], [stock, depot], [attack], [cell('&Wall', 0), null], [{ ...depot, enabled: false } as BarCell]];

describe('the keymap answers every key as the old chain did', () => {
  // Zero Hour (and a test content set on the classic keys) must not move. 2050 has its own keys now (D2): see '2050's own keys' below.
  for (const game of ['zh', 'test-native'])
    for (const wasd of [true, false])
      it(`${game}, WASD ${wasd ? 'on' : 'off'}: ${KEYS.length * MODS.length * CELLS.length * 2} combinations`, () => {
        const km = defaultKeymap(game, wasd);
        let n = 0;
        for (const key of KEYS) for (const mods of MODS) for (const cells of CELLS) for (const live of [true, false]) {
          const e = ev(key, mods);
          expect(newChain(km, e, live, cells), `${game} wasd=${wasd} live=${live} ${mods}+${key} cells=${cells?.length ?? 'none'}`).toBe(oldChain(e, wasd, live, cells, game));
          n++;
        }
        expect(n).toBe(KEYS.length * MODS.length * CELLS.length * 2);
      });

  it('the oracle could fail: a keymap that put Stop on the wrong key disagrees with it', () => {
    const km = applyOverrides(defaultKeymap('zh', false), { 'order.stop': ['k'] }).keymap;
    expect(newChain(km, ev('s'), true, null)).not.toBe(oldChain(ev('s'), false, true, null));
  });

  it('held camera keys: arrows always, WASD only with the option on, never a Shift+letter', () => {
    const on = defaultKeymap('2050', true), off = defaultKeymap('2050', false);
    expect(cameraDirections(on, new Set(['w', 'arrowleft']))).toEqual({ left: true, right: false, up: true, down: false });
    expect(cameraDirections(off, new Set(['w', 'a', 's', 'd']))).toEqual({ left: false, right: false, up: false, down: false });
    expect(cameraDirections(off, new Set(['arrowup'])).up).toBe(true);
    expect(holdsCameraKey(on, ev('s', 's'))).toBe(false);
    expect(holdsCameraKey(on, ev('s'))).toBe(true);
    expect(holdsCameraKey(on, ev('arrowleft', 's'))).toBe(true);
    expect(holdsCameraKey(off, ev('s', 's'))).toBe(true);
  });
});

describe('the key of a dimmed button (playtest 12/05: a dimmed tile pressed by its hotkey said nothing)', () => {
  const dimDepot = { ...depot, enabled: false } as BarCell;
  const dimAttack = { ...attack, enabled: false } as BarCell;
  const zh = defaultKeymap('zh', false);
  it('is refused with the cell, for the app to say why, where nothing else answers the key', () => {
    expect(keyCommand(zh, ev('d'), { skirmishLive: true, cells: [dimDepot] })).toEqual({ type: 'refused', cell: dimDepot });
    expect(keyCommand(zh, ev('D'), { skirmishLive: true, cells: [null, dimDepot] })).toEqual({ type: 'refused', cell: dimDepot });
  });
  it('an enabled button with the same key answers first, and a bound action keeps its key (attack move on A)', () => {
    expect(keyCommand(zh, ev('d'), { skirmishLive: true, cells: [dimDepot, depot] })).toEqual({ type: 'button', cell: depot });
    expect(keyCommand(zh, ev('a'), { skirmishLive: true, cells: [dimAttack] })).toEqual({ type: 'action', action: 'order.attackMove' });
  });
  it('with no buttons up (no selection, a building being placed), or with Ctrl, the key is nobody\'s', () => {
    expect(keyCommand(zh, ev('d'), { skirmishLive: true, cells: null })).toBeNull();
    expect(keyCommand(zh, ev('d', 'c'), { skirmishLive: true, cells: [dimDepot] })).toBeNull();
  });
});

describe('2050\'s own keys (decision D2, K3)', () => {
  const NEW_KEYS = ['h', 'tab', ',', '/', 'f6', 'f7', 'f8', 'f9', 'ctrl+f6', 'ctrl+f9'];
  // a shipped build: 2050 answers every key the old chain did, except the F1-F3 debug views (dev builds only) and the new keys
  it('answer every other key as Zero Hour does, WASD on and off, with and without a live skirmish and buttons', () => {
    for (const wasd of [true, false]) {
      const km = defaultKeymap('2050', wasd, false), zh = defaultKeymap('zh', wasd, false);
      for (const key of KEYS.filter((k) => !/^f[123]$/.test(k) && !NEW_KEYS.includes(k))) for (const mods of MODS) for (const cells of CELLS) for (const live of [true, false]) {
        // Shift+P (patrol) and Shift+X (scatter) are 2050's own keys too (K5, decision D2a): the only shifted letters Zero Hour is not asked to answer
        if (mods.includes('s') && (key === 'p' || key === 'x')) continue;
        if ((mods.includes('c') || mods.includes('m')) && !mods.includes('s') && key === 'a') continue; // Ctrl+A and Cmd+A, the whole army
        const e = ev(key, mods);
        expect(newChain(km, e, live, cells), `2050 wasd=${wasd} ${mods}+${key}`).toBe(newChain(zh, e, live, cells));
      }
    }
  });
  it('K5: Shift+P patrols and Shift+X scatters in 2050 only; Zero Hour\'s table does not carry either action', () => {
    for (const wasd of [true, false]) {
      expect(actionOf(defaultKeymap('2050', wasd), ev('p', 's'))).toBe('order.patrol');
      expect(actionOf(defaultKeymap('2050', wasd), ev('x', 's'))).toBe('order.scatter');
      expect(actionOf(defaultKeymap('zh', wasd), ev('p', 's'))).toBeNull();
      expect(actionOf(defaultKeymap('zh', wasd), ev('x', 's'))).toBeNull();
      expect(chordsOf(defaultKeymap('zh', wasd), 'order.patrol')).toEqual([]);
      expect(chordsOf(defaultKeymap('zh', wasd), 'order.scatter')).toEqual([]);
    }
    expect(chordsOf(defaultKeymap('2050', false), 'order.patrol')).toEqual(['shift+p']);
    expect(chordsOf(defaultKeymap('2050', false), 'order.scatter')).toEqual(['shift+x']);
    // the plain letters keep their own actions (guard area on P, rotate the building on X)
    expect(actionOf(defaultKeymap('2050', false), ev('p'))).toBe('order.guardArea');
    expect(actionOf(defaultKeymap('2050', false), ev('x'))).toBe('placement.rotateRight');
  });
  it('a shipped build has no debug view on F1-F3; a dev build has them (paths on Shift+F1: F1 is the Field Manual\'s); Zero Hour has them as always', () => {
    expect(keyCommand(defaultKeymap('2050', false, false), ev('f1'), CTX)).toEqual({ type: 'action', action: 'help.manual' });
    expect(keyCommand(defaultKeymap('2050', false, false), ev('f2'), CTX)).toBeNull();
    expect(keyCommand(defaultKeymap('2050', false, true), ev('f1', 's'), CTX)).toEqual({ type: 'action', action: 'debug.paths' });
    expect(keyCommand(defaultKeymap('2050', false, true), ev('f2'), CTX)).toEqual({ type: 'action', action: 'debug.ranges' });
    expect(keyCommand(defaultKeymap('zh', false, false), ev('f1'), CTX)).toEqual({ type: 'action', action: 'debug.paths' });
  });
  it('bind the new keys: H the headquarters, Tab the last alert, the idle builder and army, the camera views (Ctrl saves)', () => {
    const km = defaultKeymap('2050', true);
    expect(chordsOf(km, 'camera.hq')).toEqual(['h']);
    expect(chordsOf(km, 'select.lastAlert')).toEqual(['tab']);
    expect(chordsOf(km, 'select.idleWorker')).toEqual([',']);
    expect(chordsOf(km, 'select.idleArmy')).toEqual(['/']);
    expect(chordsOf(km, 'select.allArmy')).toEqual(['ctrl+a']);
    expect(chordsOf(km, 'camera.bookmark.set.1')).toEqual(['ctrl+f6']);
    expect(chordsOf(km, 'camera.bookmark.go.4')).toEqual(['f9']);
    expect(keyCommand(km, ev('tab'), CTX)).toEqual({ type: 'action', action: 'select.lastAlert' });
    expect(keyCommand(km, ev('h'), CTX)).toEqual({ type: 'action', action: 'camera.hq' });
    expect(keyCommand(km, ev('f7'), CTX)).toEqual({ type: 'action', action: 'camera.bookmark.go.2' });
    expect(keyCommand(km, ev('f7', 'c'), CTX)).toEqual({ type: 'action', action: 'camera.bookmark.set.2' });
    expect(keyCommand(km, ev('f7', 'sc'), CTX)).toBeNull();
  });
  it('a button hotkey and a new key never share a chord: the new single letters are reserved in the bound-keys set', () => {
    const bound = boundKeysOf(defaultKeymap('2050', true));
    for (const k of ['h', 'tab', ',', '/', 'a', 'g', 'p', 's', 'w', 'd', 'q', 'e', 'z', 'x', 't', 'm']) expect(bound.has(k), k).toBe(true);
    expect(bound.has('b')).toBe(false);
  });
});

describe('the default tables', () => {
  it('have no chord on two actions, and every bound id is a known action', () => {
    for (const game of Object.keys(KEY_TABLES)) for (const wasd of [true, false]) for (const dev of [true, false]) {
      const km = defaultKeymap(game, wasd, dev);
      expect(clashes(km)).toEqual([]);
      for (const id of Object.keys(km.bindings)) expect(ACTION_IDS).toContain(id as Action);
    }
  });
  it('2050 is Zero Hour\'s table plus its own keys, and without the F1-F3 debug views outside dev', () => {
    const base = KEY_TABLES['2050']!.base, zh = KEY_TABLES.zh!.base;
    for (const id of Object.keys(zh) as Action[]) if (!/^debug\./.test(id)) expect(base[id], id).toEqual(zh[id]);
    expect(base['debug.paths']).toBeUndefined();
    expect(KEY_TABLES['2050']!.dev).toEqual({ 'debug.paths': ['shift+f1'], 'debug.ranges': ['f2'], 'debug.grid': ['f3'] });
  });
  it('2050 (decision D2): F1 opens the Field Manual; the debug views are a development build\'s only, paths on Shift+F1', () => {
    const play = defaultKeymap('2050', true), dev = defaultKeymap('2050', true, true);
    expect(actionOf(play, ev('f1'))).toBe('help.manual');
    for (const [key, mods] of [['f1', 's'], ['f2', ''], ['f3', '']] as const) expect(actionOf(play, ev(key, mods)), `${mods}+${key}`).toBeNull();
    expect(actionOf(dev, ev('f1'))).toBe('help.manual');
    expect(actionOf(dev, ev('f1', 's'))).toBe('debug.paths');
    expect(actionOf(dev, ev('f2'))).toBe('debug.ranges');
    expect(actionOf(dev, ev('f3'))).toBe('debug.grid');
  });
  it('Zero Hour keeps F1 to F3 for the debug views in every build, and has no manual key', () => {
    for (const dev of [true, false]) {
      const km = defaultKeymap('zh', false, dev);
      expect([actionOf(km, ev('f1')), actionOf(km, ev('f2')), actionOf(km, ev('f3'))]).toEqual(['debug.paths', 'debug.ranges', 'debug.grid']);
      expect(chordsOf(km, 'help.manual')).toEqual([]);
    }
  });
  it('print chords as a person reads them', () => {
    const label = (s: string): string => chordLabel(parseChord(s) as never);
    expect(['shift+a', 'ctrl+1', 'f1', 'space', 'escape', '*arrowleft', 'g', '.', 'ctrl+shift+3', 'pageup'].map(label))
      .toEqual(['Shift+A', 'Ctrl+1', 'F1', 'Space', 'Esc', '←', 'G', '.', 'Ctrl+Shift+3', 'Page Up']);
  });
  it('read back as text: the WASD option moves attack move and stop to Shift', () => {
    expect(chordsOf(defaultKeymap('zh', false), 'order.attackMove')).toEqual(['a']);
    expect(chordsOf(defaultKeymap('zh', true), 'order.attackMove')).toEqual(['shift+a']);
    expect(chordsOf(defaultKeymap('zh', true), 'camera.left')).toEqual(['*arrowleft', 'a']);
    expect(chordsOf(defaultKeymap('zh', true), 'group.set.3')).toEqual(['ctrl+3', 'ctrl+shift+3']);
    expect(ACTIONS['order.stop'].label).toBe('Stop');
  });
});

describe('chords', () => {
  it('parse and print', () => {
    expect(parseChord('Shift+A')).toEqual({ key: 'a', ctrl: false, shift: true });
    expect(parseChord('cmd+1')).toEqual({ key: '1', ctrl: true, shift: false });
    expect(parseChord('space')).toEqual({ key: ' ', ctrl: false, shift: false });
    expect(parseChord('alt+f4')).toEqual({ key: 'f4', ctrl: false, shift: false, alt: true });
    expect(chordText(parseChord('ctrl+shift+x') as never)).toBe('ctrl+shift+x');
    expect(parseChord('')).toBeNull();
    expect(parseChord('hyper+a')).toBeNull();
  });
  it('Alt is ignored unless the chord names it', () => {
    expect(actionOf(defaultKeymap('zh', false), ev('s', 'a'))).toBe('order.stop');
  });
});

describe('player overrides', () => {
  const base = defaultKeymap('2050', true);
  it('replace an action’s chords and take effect', () => {
    const { keymap, refused } = applyOverrides(base, { 'order.stop': ['x'], 'placement.rotateRight': ['c'] });
    expect(refused).toEqual([]);
    expect(actionOf(keymap, ev('x'))).toBe('order.stop');
    expect(actionOf(keymap, ev('c'))).toBe('placement.rotateRight');
    expect(actionOf(keymap, ev('s', 's'))).toBeNull(); // the old chord is gone
  });
  it('refuse a browser-reserved chord, with the reason, and keep the default', () => {
    const { keymap, refused } = applyOverrides(base, { 'order.stop': ['ctrl+w'], 'game.mute': ['f5'], 'game.step': ['alt+f4'] });
    expect(refused.map((r) => [r.action, r.spec, r.reason])).toEqual([
      ['order.stop', 'ctrl+w', 'Ctrl+W closes the tab'],
      ['game.mute', 'f5', 'F5 reloads the page'],
      ['game.step', 'alt+f4', 'Alt+F4 closes the window'],
    ]);
    expect(chordsOf(keymap, 'order.stop')).toEqual(['shift+s']);
  });
  it('refuse an unknown action, a non-key, and a chord another action keeps', () => {
    const { keymap, refused } = applyOverrides(base, { 'no.such': ['k'], 'order.guard': ['hyper+k'], 'game.mute': ['t'] });
    expect(refused.map((r) => r.reason)).toEqual(['unknown action', '"hyper+k" is not a key', 't is already used by game.tuning']);
    expect(chordsOf(keymap, 'game.mute')).toEqual(['m']);
    expect(chordsOf(keymap, 'order.guard')).toEqual(['g']);
  });
  it('allow two actions to swap keys', () => {
    const { keymap, refused } = applyOverrides(base, { 'game.mute': ['t'], 'game.tuning': ['m'] });
    expect(refused).toEqual([]);
    expect(actionOf(keymap, ev('t'))).toBe('game.mute');
    expect(actionOf(keymap, ev('m'))).toBe('game.tuning');
  });
  it('an empty list unbinds', () => {
    expect(actionOf(applyOverrides(base, { 'game.mute': [] }).keymap, ev('m'))).toBeNull();
  });
  it('reserved list: bare letters and digits are free, the usual browser chords are not', () => {
    for (const s of ['a', 'f1', 'ctrl+1', 'shift+p', 'ctrl+shift+1']) expect(reservedReason(parseChord(s) as never), s).toBeNull();
    for (const s of ['ctrl+t', 'ctrl+tab', 'ctrl+shift+t', 'f11', 'f12', 'alt+left'.replace('left', 'arrowleft'), 'ctrl+0']) expect(reservedReason(parseChord(s) as never), s).not.toBeNull();
  });
});
