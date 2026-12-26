// dmath's bits, pinned. These fingerprints were made in Node 24 and the same inputs were then run in Chrome 156 (apps/game/qa/detmath.html), which matched bit for bit on all 1.1 million dmath results
// (docs/decisions.md "Deterministic maths across engines"). A change to dmath moves them: that is a sim change (every recorded hash moves), so re-record deliberately and run the browser proof again.
import { describe, expect, it } from 'vitest';
import { FUNCTIONS, compute, fingerprint } from '../proof';

const GOLDEN: Record<string, string> = {
  sin: 'a120b372', cos: 'add0059e', tan: '7eaead0f', atan: '2ec35ab4', atan2: '5449813a', asin: 'ce52aa78', acos: 'ac0856e3', exp: '75f6c5d5', log: 'be861f62', pow: '3e2efc7c', hypot: 'de6bd0e0',
};

describe('dmath bits', () => {
  const c = compute(2000);
  it('covers every function dmath provides', () => {
    expect(FUNCTIONS.filter((f) => f.det !== null).map((f) => f.name).sort()).toEqual(Object.keys(GOLDEN).sort());
  });
  for (const [name, fp] of Object.entries(GOLDEN)) {
    it(`${name} gives the pinned bits`, () => {
      const k = c.names.indexOf(name);
      expect(c.det[k]?.length).toBe(2000);
      expect(fingerprint(c.det[k] as Float64Array)).toBe(fp);
    });
  }
});
