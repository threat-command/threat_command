// The doctrine (battle plan) HUD model: the plan button's state, and what a plan reads as when the ruleset has no battle-plan module. The Doctrines went out of the 2050
// rules in the Zero Hour strip (FI-1), so the words that read their numbers from that module (doctrineEffects, doctrineTip, doctrineNotice) have no content left to describe and
// their tests are gone; the code is still there (packages/client/src/ui/battlePlanModel.ts) and is for solar.io to decide on.
import { describe, expect, it } from 'vitest';
import { doctrineNumbersFrom, planButtonState } from '../../src/ui/battlePlanModel';

describe('doctrineNumbersFrom with no battle-plan module (the 2050 ruleset since the strip)', () => {
  it('is null for a ruleset with no battle-plan module', () => {
    expect(doctrineNumbersFrom([{ components: [{ type: 'body' }] }], [])).toBeNull();
  });
});

describe('planButtonState', () => {
  it('lights the active plan\'s button, marks the chosen one pending, and leaves the rest alone', () => {
    const state = { active: 'bombardment', pending: 'holdTheLine' } as const;
    expect(planButtonState('bombardment', state)).toEqual({ lit: true, pending: false });
    expect(planButtonState('holdTheLine', state)).toEqual({ lit: false, pending: true });
    expect(planButtonState('searchAndDestroy', state)).toEqual({ lit: false, pending: false });
    expect(planButtonState('bombardment', null)).toEqual({ lit: false, pending: false });
    expect(planButtonState(null, state)).toEqual({ lit: false, pending: false });
  });
});
