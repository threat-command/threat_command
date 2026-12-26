// A generated map's size must have room for its bases. The screens offered every size for every player count, and on a too small one the generator refused every seed
// ("size 240 cells cannot hold 6 players"), leaving the old preview up.
import { describe, expect, it } from 'vitest';
import { defaultForm, minSizeFor, sizeFits, withPlayers } from '../../src/editor/ui/generate';

describe('generated map sizes by player count', () => {
  it('knows the smallest size that holds each count', () => {
    expect([2, 3, 4, 5, 6, 7, 8].map(minSizeFor)).toEqual(['S', 'S', 'S', 'M', 'L', 'L', 'XL']);
    expect(sizeFits('S', 5)).toBe(false);
    expect(sizeFits('M', 5)).toBe(true);
    expect(sizeFits('M', 6)).toBe(false);
  });

  it('enlarges a size the player picked when the new count no longer fits on it, and keeps it when it does', () => {
    const small = { ...defaultForm(1, 'u2050.temperate'), size: 'S' as const };
    expect(withPlayers(small, 4).size).toBe('S');
    expect(withPlayers(small, 5).size).toBe('M');
    expect(withPlayers(small, 8).size).toBe('XL');
  });
});
