// The Save / Save as dialog and test-play (MK-9): when saving is refused and what it warns about; the setup's slots, the options handed to `testPlay` and the App, and the in-game
// menu that Escape opens (pausing the game) with Return to editor.
import { describe, expect, it } from 'vitest';
import type { EditorState, TestPlayOptions, ValidationView } from '../../src/editor/api';
import { saveModel, titleError } from '../../src/editor/ui/save';
import { defaultTestPlay, optionsOf, setSide, setWho, TestPlayMenu } from '../../src/editor/ui/testPlay';
import { decodeTestSlots, encodeTestSlots } from '../../src/editor/testPlaySlots';

type SaveState = Pick<EditorState, 'title' | 'mapId' | 'logicHash' | 'persisted' | 'storeLabel' | 'storeWritable' | 'validation' | 'dirty'>;
const base: SaveState = { title: 'First Light (copy)', mapId: 'user.first-light-copy-d89769', logicHash: '3b831f07e4de1234', persisted: true, storeLabel: 'browser storage', storeWritable: true, validation: null, dirty: true };
const val = (errors: number, stale = false): ValidationView => ({ mode: 'fast', logicHash: 'x', errors: Array.from({ length: errors }, () => ({ code: 'c', severity: 'error' as const, message: 'm', pos: null })), warnings: [], perStart: [], startDistances: [], skipped: [], ms: 1, stale });

describe('Save and Save as', () => {
  it('a map needs a name, and not a long one', () => {
    expect(titleError('  ')).toBe('A map needs a name.');
    expect(titleError('x'.repeat(61))).toMatch(/under 60/);
    expect(titleError('Mine 1')).toBeNull();
    expect(saveModel(base, 'saveAs', '').canSave).toBe(false);
  });

  it('shows the identity and where the map goes; Save keeps the id, Save as makes a new one', () => {
    const s = saveModel(base, 'save', 'First Light (copy)');
    expect(s).toMatchObject({ identity: '3b831f07e4de', idLine: 'user.first-light-copy-d89769', where: 'Saved to browser storage.', canSave: true, action: 'Save' });
    expect(saveModel(base, 'saveAs', 'Mine 1')).toMatchObject({ idLine: 'A new id is made from the name.', action: 'Save as new map', heading: 'Save as a new map' });
    expect(saveModel({ ...base, logicHash: null }, 'save', 'x').identity).toBe('not computed yet');
  });

  it('warns about a map with problems but still saves it; a read-only store blocks it with the reason', () => {
    const w = saveModel({ ...base, validation: val(2) }, 'save', 'x');
    expect(w.warnings[0]).toBe('This map has 2 problems and cannot be played until they are fixed. You can still save it.');
    expect(w.canSave).toBe(true);
    expect(saveModel({ ...base, validation: val(1, true) }, 'save', 'x').warnings).toContain('The map changed since the last check. Saving checks it again.');
    const ro = saveModel({ ...base, storeWritable: false, storeLabel: 'the library folder' }, 'save', 'x');
    expect(ro).toMatchObject({ canSave: false, blocker: 'the library folder cannot be written to, so maps cannot be saved here.' });
  });
});

const tp = (n: number): Pick<EditorState, 'players' | 'testPlaySides'> => ({
  players: Array.from({ length: n }, (_, i) => ({ index: i + 1, team: null, start: [i * 100, 0] as [number, number] })),
  testPlaySides: [{ id: 'fx.AiUsa', label: 'Test side A' }, { id: 'fx.AiChina', label: 'Test side B' }],
});

describe('test-play setup', () => {
  it('starts as you at start 1 against one AI at start 2; other starts are empty; sides alternate', () => {
    const f = defaultTestPlay(tp(4));
    expect(f.slots).toEqual([{ start: 1, who: 'you', side: 'fx.AiUsa' }, { start: 2, who: 'ai', side: 'fx.AiChina' }, { start: 3, who: 'off', side: 'fx.AiUsa' }, { start: 4, who: 'off', side: 'fx.AiChina' }]);
    expect(f).toMatchObject({ difficulty: 'normal', cash: 10000 });
    const r = optionsOf(f);
    expect(r).toMatchObject({ ok: true, summary: 'You at start 1 against 1 AI.' });
    expect(r.ok && r.options).toEqual({ mode: 'play', difficulty: 'normal', cash: 10000, slots: [{ start: 1, who: 'you', side: 'fx.AiUsa' }, { start: 2, who: 'ai', side: 'fx.AiChina' }] });
  });

  it('only one start can be yours: taking another start hands the old one to an AI', () => {
    const f = setWho(defaultTestPlay(tp(4)), 3, 'you');
    expect(f.slots.map((s) => s.who)).toEqual(['ai', 'ai', 'you', 'off']);
    const r = optionsOf(setSide(f, 3, 'fx.AiChina'));
    expect(r.ok && r.options.slots?.find((s) => s.start === 3)).toEqual({ start: 3, who: 'you', side: 'fx.AiChina' });
    expect(r.ok && r.summary).toBe('You at start 3 against 2 AIs.');
  });

  it('with no start of yours the AIs play each other; fewer than two in play is refused', () => {
    const watch = optionsOf(setWho(defaultTestPlay(tp(2)), 1, 'ai'));
    expect(watch).toMatchObject({ ok: true, summary: '2 AIs play each other while you watch.' });
    expect(watch.ok && watch.options.mode).toBe('watch');
    expect(optionsOf(setWho(defaultTestPlay(tp(2)), 2, 'off'))).toEqual({ ok: false, reason: 'Put at least two starts in play.' });
  });

  it('the App reads the slots back: checked against the map, yours first, each start with its game colour', () => {
    const text = encodeTestSlots([{ start: 2, who: 'ai', side: 'fx.AiChina' }, { start: 3, who: 'you', side: 'fx.AiUsa' }]);
    expect(text).toBe('2:ai:fx.AiChina,3:you:fx.AiUsa');
    expect(decodeTestSlots(text, 4, ['fx.AiUsa', 'fx.AiChina'])).toEqual([{ start: 3, who: 'you', side: 'fx.AiUsa', color: 3 }, { start: 2, who: 'ai', side: 'fx.AiChina', color: 1 }]);
    expect(() => decodeTestSlots('1:you:fx.AiUsa,5:ai:fx.AiChina', 4, ['fx.AiUsa', 'fx.AiChina'])).toThrow('the map has no start 5');
    expect(() => decodeTestSlots('1:you:fx.AiUsa,1:ai:fx.AiChina', 4, ['fx.AiUsa', 'fx.AiChina'])).toThrow('start 1 is given twice');
    expect(() => decodeTestSlots('1:you:fx.AiUsa,2:you:fx.AiChina', 4, ['fx.AiUsa', 'fx.AiChina'])).toThrow('only one start can be yours');
    expect(() => decodeTestSlots('1:you:fx.AiUsa', 4, ['fx.AiUsa'])).toThrow('at least two');
    expect(() => decodeTestSlots('1:you:zh.America,2:ai:fx.AiUsa', 4, ['fx.AiUsa'])).toThrow('is not a side');
  });
});

describe('the test-play menu (Escape)', () => {
  function rig() {
    const log: string[] = [];
    let last: TestPlayOptions | null = { mode: 'play', difficulty: 'hard', cash: 5000 };
    const api = {
      setTestPlayPaused: (p: boolean) => { log.push(`pause:${p}`); },
      returnFromTestPlay: () => { log.push('return'); },
      testPlay: async (o: TestPlayOptions) => { log.push(`play:${o.difficulty}`); },
    };
    const menu = new TestPlayMenu(api, () => last);
    return { menu, log, setLast: (o: TestPlayOptions | null) => { last = o; } };
  }

  it('Escape in a test game opens the menu and pauses; Escape again or Resume closes it and resumes', () => {
    const { menu, log } = rig();
    expect(menu.key('Escape', true)).toBe(true);
    expect(menu.open).toBe(true);
    expect(menu.key('Escape', true)).toBe(true);
    expect(menu.open).toBe(false);
    menu.key('Escape', true);
    menu.resume();
    expect(log).toEqual(['pause:true', 'pause:false', 'pause:true', 'pause:false']);
  });

  it('other keys, and Escape outside a test game, are not the menu\'s', () => {
    const { menu, log } = rig();
    expect(menu.key('a', true)).toBe(false);
    expect(menu.key('Escape', false)).toBe(false);
    expect(log).toEqual([]);
  });

  it('Return to editor ends the test game; Restart ends it and starts the same test again', async () => {
    const { menu, log } = rig();
    menu.key('Escape', true);
    menu.returnToEditor();
    expect(menu.open).toBe(false);
    expect(log).toEqual(['pause:true', 'return']);
    await menu.restart();
    expect(log.slice(2)).toEqual(['return', 'play:hard']);
  });
});
