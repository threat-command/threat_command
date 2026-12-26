// The announcer's pacing (EA Eva.cpp): one line at a time, highest priority first, a said line cools down, a waiting line expires.
import { describe, expect, it } from 'vitest';
import { EVA_RULES, EvaQueue, isEvaMessage } from '../../src/audio/eva';

const cue = (name: string) => ({ name, priority: 6 });

describe('EvaQueue', () => {
  it('"base under attack" cannot be asked for again for 30 s after it was said (TimeBetweenChecksMS = 30000)', () => {
    const q = new EvaQueue();
    expect(q.request(cue('eva.baseUnderAttack'), 0)).toBe(true);
    expect(q.next(0, false)?.name).toBe('eva.baseUnderAttack');
    for (let t = 1000; t < 30000; t += 1000) expect(q.request(cue('eva.baseUnderAttack'), t)).toBe(false);
    expect(q.request(cue('eva.baseUnderAttack'), 30000)).toBe(true);
  });

  it('a request is refused while the same line is still waiting', () => {
    const q = new EvaQueue();
    expect(q.request(cue('eva.lowPower'), 0)).toBe(true);
    expect(q.request(cue('eva.lowPower'), 10)).toBe(false);
  });

  it('a waiting line that the announcer could not say within ExpirationTimeMS (5 s) is dropped unsaid', () => {
    const q = new EvaQueue();
    q.request(cue('eva.baseUnderAttack'), 0);
    expect(q.next(4999, true)).toBeNull(); // still speaking something else
    expect(q.next(5000, false)).toBeNull();
    expect(q.expired).toBe(1);
    expect(q.request(cue('eva.baseUnderAttack'), 5001)).toBe(true); // it was never said, so no cooldown
  });

  it('nothing starts while the announcer speaks, and the highest priority waiting line goes first', () => {
    const q = new EvaQueue();
    q.request(cue('eva.unitUnderAttack'), 0); // priority 1
    q.request(cue('eva.lowPower'), 1); // 2
    q.request(cue('eva.baseUnderAttack'), 2); // 7
    expect(q.next(3, true)).toBeNull();
    expect(q.next(4, false)?.name).toBe('eva.baseUnderAttack');
    expect(q.next(5, false)?.name).toBe('eva.lowPower');
    expect(q.next(6, false)?.name).toBe('eva.unitUnderAttack');
    expect(q.next(7, false)).toBeNull();
  });

  it('the brown-out tier lines each keep a 10 s gap, so a grid hovering at a tier boundary does not chatter', () => {
    expect(EVA_RULES['eva.brownoutTier2']).toEqual({ priority: 5, gapMs: 10000, expireMs: 5000 });
    expect(EVA_RULES['eva.brownoutTier3']).toEqual({ priority: 6, gapMs: 10000, expireMs: 5000 });
    expect(EVA_RULES['eva.brownoutRecovered']).toEqual({ priority: 4, gapMs: 10000, expireMs: 5000 });
    const q = new EvaQueue();
    expect(q.request(cue('eva.brownoutTier3'), 0)).toBe(true);
    expect(q.next(0, false)?.name).toBe('eva.brownoutTier3');
    expect(q.request(cue('eva.brownoutTier3'), 9999)).toBe(false);
    expect(q.request(cue('eva.brownoutTier3'), 10000)).toBe(true);
    // a different tier line is not held back by the first one's gap (gaps are per line)
    expect(q.request(cue('eva.brownoutTier2'), 100)).toBe(true);
  });

  it('carries the values of the stock Eva.ini and covers every announcer cue', () => {
    expect(EVA_RULES['eva.baseUnderAttack']).toEqual({ priority: 7, gapMs: 30000, expireMs: 5000 });
    expect(EVA_RULES['eva.lowPower']).toEqual({ priority: 2, gapMs: 120000, expireMs: 5000 });
    expect(EVA_RULES['eva.insufficientFunds']).toEqual({ priority: 3, gapMs: 0, expireMs: 5000 });
    expect(EVA_RULES['eva.upgradeComplete']).toEqual({ priority: 3, gapMs: 500, expireMs: 500 });
    for (const n of ['eva.baseUnderAttack', 'eva.unitUnderAttack', 'eva.lowPower', 'eva.insufficientFunds', 'eva.upgradeComplete', 'eva.buildingComplete', 'eva.victory', 'eva.defeat']) expect(isEvaMessage(n)).toBe(true);
    expect(isEvaMessage('eva.unitReady')).toBe(false); // a unit's own voice, not the announcer
  });
});
