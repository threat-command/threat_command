// W3DModelDraw::setModelState's transition and finish rules (WP-B).
import { describe, expect, it } from 'vitest';
import { StateMachine, transitionFor } from '../../src/render/transitions';

// a war factory: closed (key `closed`), doors opening (the transition), open (key `open`), and a state that waits for the door to finish before it goes back to closed
const factory = {
  states: [
    { transitionKey: 'closed', finishKey: null },
    { transitionKey: 'open', finishKey: null },
    { transitionKey: null, finishKey: 'open' },
  ],
  transitions: [{ fromKey: 'closed', toKey: 'open' }, { fromKey: 'open', toKey: 'closed' }],
};

describe('transitions', () => {
  it('finds the transition between the keys of two states, or none', () => {
    expect(transitionFor(factory, 0, 1)).toBe(0);
    expect(transitionFor(factory, 1, 0)).toBe(1);
    expect(transitionFor(factory, 0, 2)).toBeNull(); // the third has no key
    expect(transitionFor(factory, 0, 0)).toBeNull();
  });

  it('the factory door plays its transition before the open state, and the open state follows when the animation completes (B-2)', () => {
    const m = new StateMachine(factory);
    expect(m.request(0, true)).toBe(true);
    expect(m.shown).toEqual({ kind: 'state', index: 0 });
    // the doors are asked to open: the transition plays, the open state waits behind it
    expect(m.request(1, true)).toBe(true);
    expect(m.shown).toEqual({ kind: 'transition', index: 0 });
    expect(m.next).toBe(1);
    expect(m.tick(false)).toBe(false);
    expect(m.shown).toEqual({ kind: 'transition', index: 0 });
    expect(m.tick(true)).toBe(true);
    expect(m.shown).toEqual({ kind: 'state', index: 1 });
    expect(m.next).toBeNull();
  });

  it('asking for the state already shown, or already pending, does nothing', () => {
    const m = new StateMachine(factory);
    m.request(0, true);
    expect(m.request(0, true)).toBe(false);
    m.request(1, true);
    expect(m.request(1, true)).toBe(false);
    expect(m.shown).toEqual({ kind: 'transition', index: 0 });
  });

  it('a new request during a transition takes precedence (the transition state has no key of its own)', () => {
    const m = new StateMachine(factory);
    m.request(0, true);
    m.request(1, true);
    expect(m.request(0, false)).toBe(true);
    expect(m.shown).toEqual({ kind: 'state', index: 0 });
    expect(m.next).toBeNull();
  });

  it('a state that waits for another to finish is held back while its animation plays, then taken', () => {
    const m = new StateMachine(factory);
    m.request(1, true); // open
    expect(m.request(2, false)).toBe(false);
    expect(m.shown).toEqual({ kind: 'state', index: 1 });
    expect(m.next).toBe(2);
    expect(m.tick(true)).toBe(true);
    expect(m.shown).toEqual({ kind: 'state', index: 2 });
  });

  it('a state that waits for another to finish goes at once when the animation has completed', () => {
    const m = new StateMachine(factory);
    m.request(1, true);
    expect(m.request(2, true)).toBe(true);
    expect(m.shown).toEqual({ kind: 'state', index: 2 });
  });

  it('without a transition between the keys the state changes at once', () => {
    const m = new StateMachine({ states: [{ transitionKey: 'a', finishKey: null }, { transitionKey: 'b', finishKey: null }], transitions: [] });
    m.request(0, true);
    expect(m.request(1, true)).toBe(true);
    expect(m.shown).toEqual({ kind: 'state', index: 1 });
  });

  it('ignores a state index that does not exist', () => {
    const m = new StateMachine(factory);
    expect(m.request(-1, true)).toBe(false);
    expect(m.request(9, true)).toBe(false);
    expect(m.shown).toBeNull();
  });
});
