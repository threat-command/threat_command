// Low power (solar.io's report 20261025-190334): while the player is browned out the entry being built says it is building slowly; waiting entries and a healthy grid say nothing.
import { describe, expect, it } from 'vitest';
import { LOW_POWER_QUEUE_NOTE, lowPowerNote } from '../../../src/ui/wnd/controlBarView';

describe('the low-power note of a queue window', () => {
  it('is on the front entry while browned out', () => {
    expect(lowPowerNote({ front: true }, true)).toBe('Low power: building slowly');
    expect(LOW_POWER_QUEUE_NOTE).toBe('Low power: building slowly');
  });
  it('is not on an entry waiting behind it (nothing is being built for it)', () => {
    expect(lowPowerNote({ front: false }, true)).toBe('');
  });
  it('is not there with power fine, or before the first snapshot has a player', () => {
    expect(lowPowerNote({ front: true }, false)).toBe('');
    expect(lowPowerNote({ front: true }, undefined)).toBe('');
  });
});
