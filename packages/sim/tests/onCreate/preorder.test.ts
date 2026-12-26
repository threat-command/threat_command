// onCreate.preorder (docs/components/preorder.md): the preOrder model condition follows the player's preorder flag when the object is finished.
import { describe, expect, it } from 'vitest';
import { hasCondition } from '../../src';
import { didPlayerPreorder, setPreorder } from '../../src/onCreate/preorder';
import { cWorld } from '../fixtures/m6bCWorld';

describe('onCreate.preorder', () => {
  it('is off by default, on for a player who pre-ordered, and set when the object is finished', () => {
    const w = cWorld();
    expect(didPlayerPreorder(w.world, 1)).toBe(false);
    const a = w.spawn('fxc.Poster', 1, 300, 300);
    expect(hasCondition(a.conditions, 'preOrder')).toBe(false);
    setPreorder(w.world, 1, true);
    const b = w.spawn('fxc.Poster', 1, 400, 300);
    expect(hasCondition(b.conditions, 'preOrder')).toBe(true);
    const c = w.spawn('fxc.Poster', 2, 500, 300);
    expect(hasCondition(c.conditions, 'preOrder')).toBe(false); // another player did not
  });

  it('is cleared again when the flag is turned off before a later finish', () => {
    const w = cWorld();
    setPreorder(w.world, 1, true);
    const a = w.spawn('fxc.Poster', 1, 300, 300);
    expect(hasCondition(a.conditions, 'preOrder')).toBe(true);
    setPreorder(w.world, 1, false);
    w.world.buildComplete(a);
    const b = w.spawn('fxc.Poster', 1, 400, 300);
    expect(hasCondition(b.conditions, 'preOrder')).toBe(false);
  });
});
