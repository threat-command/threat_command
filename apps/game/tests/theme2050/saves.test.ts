// The 2050 shell's save and load pieces that are pure: the Escape menu's Save game and Load game, the load bar during a replay, and a save's line in the list.
import { describe, expect, it } from 'vitest';
import { onAction, onEscapeKey } from '../../src/ui/theme2050/escapeModel';
import { LOAD_START, advance, onMessage } from '../../src/ui/theme2050/loadModel';
import { saveLine, savedWhen, subLine } from '../../src/ui/theme2050/screens/saves';

describe('2050 save and load', () => {
  it('Save game and Load game open the save screen from the menu only, and Escape there goes back to the menu', () => {
    expect(onAction('menu', 'save')).toEqual({ screen: 'saves', effect: 'none' });
    expect(onAction('menu', 'load')).toEqual({ screen: 'saves', effect: 'none' });
    expect(onAction('closed', 'save')).toEqual({ screen: 'closed', effect: 'none' });
    expect(onAction('saves', 'back')).toEqual({ screen: 'menu', effect: 'none' });
    expect(onEscapeKey('saves', false)).toEqual({ screen: 'menu', effect: 'none' });
  });

  it('a replay moves the load bar through the start step and says what it is doing, never backwards', () => {
    const at = advance(LOAD_START, 'art', 1);
    const half = onMessage(at, 'Replaying the saved game 900/1800');
    expect(half.step).toBe('start');
    expect(half.text).toBe('Replaying the saved game');
    expect(half.fraction).toBeGreaterThan(at.fraction);
    expect(onMessage(half, 'Replaying the saved game 300/1800').fraction).toBe(half.fraction);
    expect(onMessage(half, 'Replaying the saved game 1800/1800').fraction).toBeGreaterThan(half.fraction);
  });

  it('lists a save as its map, game time, player count and date', () => {
    const now = new Date(2026, 11, 17, 18, 0);
    expect(saveLine({ map: { id: 'm', label: 'Seed 7', logicHash: null }, tick: 9000, savedAt: new Date(2026, 9, 23, 5, 5).toISOString(), players: [{} as never, {} as never] }, 'en-US', now))
      .toBe('Seed 7 · 5:00 game time · 2 players · Oct 23, 5:05 AM');
  });

  it('says when a save was made as a person would: today, yesterday, a date this year, or a date in another year', () => {
    const now = new Date(2026, 11, 17, 18, 0);
    expect(savedWhen(new Date(2026, 11, 17, 0, 37).toISOString(), now)).toBe('Today, 12:37 AM');
    expect(savedWhen(new Date(2026, 11, 16, 19, 57).toISOString(), now)).toBe('Yesterday, 7:57 PM');
    expect(savedWhen(new Date(2026, 9, 26, 12, 0).toISOString(), now)).toBe('Oct 26, 12:00 PM');
    expect(savedWhen(new Date(2025, 11, 17, 9, 0).toISOString(), now)).toBe('Dec 17, 2025');
    expect(savedWhen('not a date', now)).toBe('');
  });

  it('under a save\'s name, gives its map unless the name says it, then who played in the setup\'s words (normal is Medium AI)', () => {
    const ai = (difficulty: string) => ({ kind: 'ai', difficulty, faction: 'kiln' }) as never;
    const human = { kind: 'human', difficulty: null, faction: 'argent' } as never;
    expect(subLine({ title: 'North ridge before the push', map: { id: 'm', label: 'Seed 1107', logicHash: null }, players: [human, ai('easy')] })).toBe('Seed 1107');
    expect(subLine({ title: 'Seed 1107 5:09', map: { id: 'm', label: 'Seed 1107', logicHash: null }, players: [human, ai('easy'), ai('easy'), ai('easy')] })).toBe('4 players, Easy AI');
    expect(subLine({ title: 'Autosave: Calder Ford 10:03', map: { id: 'm', label: 'Calder Ford', logicHash: null }, players: [human, ai('normal'), ai('hard')] })).toBe('3 players, Medium and Hard AI');
    expect(subLine({ title: 'calder ford, two humans', map: { id: 'm', label: 'Calder Ford', logicHash: null }, players: [human, human] })).toBe('2 players');
  });
});
