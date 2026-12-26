// The help's key labels come from the keymap in force (K1), and a label splits into key caps and words for the Field Manual.
import { describe, expect, it } from 'vitest';
import { applyOverrides, defaultKeymap } from '../../src/input/keymap';
import { joinAnd, keyParts, keymapLabels } from '../../src/ui/helpKeys';

describe('keymapLabels', () => {
  const wasd = keymapLabels(defaultKeymap('2050', true));
  const arrows = keymapLabels(defaultKeymap('2050', false));

  it('reads an action\'s chords as a person reads them', () => {
    expect(wasd.label('order.attackMove')).toBe('Shift+A');
    expect(arrows.label('order.attackMove')).toBe('A');
    expect(wasd.label('game.pause')).toBe('Space');
    expect(wasd.label('help.manual')).toBe('F1');
    expect(wasd.label('placement.rotateLeft')).toBe('Z');
  });

  it('names the four scroll directions as one phrase, and follows the WASD option', () => {
    expect(wasd.label('camera.scroll')).toBe('W, A, S and D, or the arrow keys');
    expect(arrows.label('camera.scroll')).toBe('the arrow keys');
  });

  it('names a control-group family by its first and last group', () => {
    expect(wasd.label('group.set')).toBe('Ctrl+1 to Ctrl+9');
    expect(wasd.label('group.recall')).toBe('1 to 9');
    expect(wasd.label('group.add')).toBe('Shift+1 to Shift+9');
  });

  it('has the keys the keymap does not hold, and nothing for an unknown or unbound action', () => {
    expect(wasd.label('menu')).toBe('Esc or F10');
    expect(wasd.label('save.quick')).toBe('F5');
    expect(wasd.label('hyper.jump')).toBeUndefined();
    expect(keymapLabels(defaultKeymap('zh', true)).label('help.manual')).toBeUndefined();
  });

  it('follows a player\'s own key (an override)', () => {
    const km = applyOverrides(defaultKeymap('2050', true), { 'order.stop': ['k'], 'help.manual': ['j'] }).keymap;
    expect(keymapLabels(km).label('order.stop')).toBe('K');
    expect(keymapLabels(km).label('help.manual')).toBe('J');
  });
});

describe('keyParts', () => {
  const caps = (label: string): string[] => keyParts(label).filter((p) => p.key).map((p) => p.text);

  it('finds each key of a phrase and keeps the words between them', () => {
    expect(keyParts('W, A, S and D, or the arrow keys')).toEqual([
      { key: true, text: 'W' }, { key: false, text: ', ' }, { key: true, text: 'A' }, { key: false, text: ', ' }, { key: true, text: 'S' },
      { key: false, text: ' and ' }, { key: true, text: 'D' }, { key: false, text: ', or the arrow keys' },
    ]);
    expect(caps('Ctrl+1 to Ctrl+9')).toEqual(['Ctrl+1', 'Ctrl+9']);
    expect(caps('Esc or F10')).toEqual(['Esc', 'F10']);
  });

  it('keeps a chord whole, and a single character as one key', () => {
    expect(keyParts('Shift+A')).toEqual([{ key: true, text: 'Shift+A' }]);
    expect(keyParts('.')).toEqual([{ key: true, text: '.' }]);
    expect(keyParts('Space')).toEqual([{ key: true, text: 'Space' }]);
  });

  it('never takes a label\'s words for keys', () => {
    expect(caps('the arrow keys')).toEqual([]);
    expect(caps('up I, left J, down K, right unbound')).toEqual(['I', 'J', 'K']);
  });
});

describe('joinAnd', () => {
  it('joins a list as a sentence does', () => {
    expect([joinAnd([]), joinAnd(['W']), joinAnd(['W', 'A']), joinAnd(['W', 'A', 'S'])]).toEqual(['', 'W', 'W and A', 'W, A and S']);
  });
});
