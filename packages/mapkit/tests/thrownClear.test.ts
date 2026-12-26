// The use gate's `thrown` count (factionUse.ts `thrownClearIn`): riders a carrier put out alive in the step it was destroyed. Hand-written events, expected values written out.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { thrownClearIn } from '../cli/balance/factionUse';

const objs = new Map([[10, { template: 'u2050.Ark', owner: 3 }], [20, { template: 'u2050.Bandit', owner: 3 }]]);
const released = (container: number, passenger: number): SimEvent => ({ type: 'released', tick: 5, container, passenger });
const died = (victim: number): SimEvent => ({ type: 'objectDied', tick: 5, victim, killer: null, deathType: 'normal' });

describe('riders thrown clear, counted from the events of one step', () => {
  it('an Ark that dies and puts out three riders who live is one carrier and three riders', () => {
    expect(thrownClearIn([released(10, 1), released(10, 2), released(10, 3), died(10)], objs)).toEqual([{ owner: 3, template: 'u2050.Ark', riders: 3 }]);
  });

  it('a carrier whose riders die with it counts none', () => {
    expect(thrownClearIn([released(20, 4), released(20, 5), died(4), died(5), died(20)], objs)).toEqual([]);
  });

  it('only the riders that did not die in the step count', () => {
    expect(thrownClearIn([released(10, 1), released(10, 2), died(2), died(10)], objs)).toEqual([{ owner: 3, template: 'u2050.Ark', riders: 1 }]);
  });

  it('riders let out of a carrier that is still alive (an evacuate) are not thrown clear', () => {
    expect(thrownClearIn([released(10, 1), released(10, 2)], objs)).toEqual([]);
  });
});
