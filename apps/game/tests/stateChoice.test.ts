// Visual-state choice (plan 3.7, mutation 17: ignoring the extraneous-bit tie-break fails the crushed test).
import { describe, expect, it } from 'vitest';
import { MODEL_CONDITIONS, conditionBit } from '@threat-command/packs/sim';
import { chooseState, compilePart, maskOf, namesOf, popcount32 } from '../src/render/stateChoice';

const flags = (...names: string[]): Uint32Array => maskOf(names).words;
const part = (states: string[][][], extra: { defaultState?: number; ignore?: string[] } = {}) =>
  compilePart({ states: states.map((conditions) => ({ conditions })), defaultState: extra.defaultState ?? 0, ignoreConditions: extra.ignore ?? [] });

describe('bit helpers', () => {
  it('popcount32 counts bits including the top one', () => {
    expect([popcount32(0), popcount32(1), popcount32(0xffffffff), popcount32(0x80000001), popcount32(0b1011)]).toEqual([0, 1, 32, 2, 3]);
  });
  it('maskOf and namesOf round-trip names across word boundaries, and report unknown names', () => {
    const names = ['toppled', 'firingA', 'disguised', 'moving'];
    const m = maskOf([...names, 'notACondition']);
    expect(m.unknown).toEqual(['notACondition']);
    expect(namesOf(m.words)).toEqual(['toppled', 'firingA', 'moving', 'disguised']); // bit order
    expect(conditionBit('disguised')).toBe(MODEL_CONDITIONS.length - 1);
  });
});

describe('chooseState (EA SparseMatchFinder)', () => {
  it('the state with the most matching required bits wins', () => {
    const p = part([[[]], [['moving']], [['moving', 'firingA']]]);
    expect(chooseState(p, flags())).toBe(0);
    expect(chooseState(p, flags('moving'))).toBe(1);
    expect(chooseState(p, flags('moving', 'firingA'))).toBe(2);
  });

  it('a tie goes to the state with fewer required bits that are not set: frontCrushed beats frontCrushed + backCrushed', () => {
    const both = part([[['frontCrushed', 'backCrushed']], [['frontCrushed']]]); // the wider state is listed FIRST
    expect(chooseState(both, flags('frontCrushed'))).toBe(1);
    expect(chooseState(both, flags('frontCrushed', 'backCrushed'))).toBe(0);
  });

  it('with equal match and equal extraneous bits the earlier state wins', () => {
    const p = part([[['moving']], [['moving']]]);
    expect(chooseState(p, flags('moving'))).toBe(0);
  });

  it('alternatives inside a state are OR: any of them can win the state', () => {
    const p = part([[[]], [['reallyDamaged'], ['rubble', 'night']]]);
    expect(chooseState(p, flags('reallyDamaged'))).toBe(1);
    expect(chooseState(p, flags('rubble', 'night'))).toBe(1);
    expect(chooseState(p, flags('rubble'))).toBe(1); // one of two required bits still beats the empty default
  });

  it('ignoreConditions are cleared from the flags before matching', () => {
    const states = [[[]], [['moving']]];
    expect(chooseState(part(states), flags('moving'))).toBe(1);
    expect(chooseState(part(states, { ignore: ['moving'] }), flags('moving'))).toBe(0);
  });

  it('a state requiring a name no object can have never beats the default', () => {
    const p = part([[[]], [['someFutureCondition']], [['firingA']]]);
    expect(chooseState(p, flags())).toBe(0);
    expect(chooseState(p, flags('firingA'))).toBe(2);
  });

  it('no alternatives at all: the default state, or -1 for a part without states', () => {
    expect(chooseState(part([], {}), flags('moving'))).toBe(-1);
    // EA accepts a zero-match candidate (extraneous < 999), so the first state is taken before the default is consulted
    expect(chooseState(part([[['moving']], [['firingA']]], { defaultState: 1 }), flags('toppled'))).toBe(0);
  });
});

describe('a part shown only under a condition (the Cargo Drone slung crate: write_unit_pack.py partsWhen)', () => {
  // the generated layout: every state hides the part, and a twin with `loaded` added shows it
  const p = part([[[]], [['damaged']], [['reallyDamaged']], [['loaded']], [['damaged', 'loaded']], [['loaded', 'reallyDamaged']]]);
  const shown = (i: number): boolean => i >= 3;
  it('an empty drone picks a state that hides the crate, in every damage level', () => {
    expect(shown(chooseState(p, flags()))).toBe(false);
    expect(shown(chooseState(p, flags('damaged')))).toBe(false);
    expect(shown(chooseState(p, flags('reallyDamaged')))).toBe(false);
  });
  it('a loaded drone picks the state that shows it, at the same damage level (same model)', () => {
    expect(chooseState(p, flags('loaded'))).toBe(3);
    expect(chooseState(p, flags('loaded', 'damaged'))).toBe(4);
    expect(chooseState(p, flags('loaded', 'reallyDamaged'))).toBe(5);
  });
});
