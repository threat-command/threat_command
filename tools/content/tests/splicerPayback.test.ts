// The Splicer's price against what its Tap pays (review 2050 section 3.3, Kiln roster audit: "$550 against $300 Cipher/Wire, siphoning only $3/s, takes >3 minutes to break even").
// Checked on the built rules: the Splicer, Cipher and Wire have the same Tap rate (and 90 health before Kiln's +10% made the Splicer's 100), but only the Splicer's Tap siphons (Cipher shells, Wire disables).
// Payback is the price over the siphon rate: seconds of siphon the Splicer needs to repay itself.
import { describe, expect, it } from 'vitest';
import { objectOf, toolchain } from './helpers';

const tapOf = (id: string): { effect: string; ratePerSecond: number } => {
  const t = objectOf(toolchain().built, id)['components'].find((c: { type: string }) => c.type === 'tap');
  return t.config;
};

describe('the Splicer against its Tap', () => {
  const { built } = toolchain();

  it('the Splicer has 100 health and the other hackers 90; only the Splicer siphons, the others shell and disable', () => {
    for (const [id, hp] of [['u2050.Splicer', 100], ['u2050.Cipher', 90], ['u2050.Wire', 90]] as const) expect(objectOf(built, id)['components'].find((c: { type: string }) => c.type === 'body.active').config.maxHealth, id).toBe(hp);
    expect(tapOf('u2050.Splicer')).toMatchObject({ effect: 'siphon', ratePerSecond: 3 });
    expect(tapOf('u2050.Cipher').effect).toBe('shell');
    expect(tapOf('u2050.Wire').effect).toBe('disable');
  });

  it('costs 290, so its siphon of 3 a second pays it back in about 97 seconds', () => {
    const splicer = objectOf(built, 'u2050.Splicer');
    expect(splicer).toMatchObject({ cost: { money: 290 } });
    expect(splicer['cost'].money / tapOf('u2050.Splicer').ratePerSecond).toBeCloseTo(96.7, 1);
    expect(splicer['cost'].money / tapOf('u2050.Splicer').ratePerSecond).toBeLessThanOrEqual(110);
  });
});
