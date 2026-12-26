// The claim mission's `from` is the owner its structure had when the mission began; the pass ends the mission when the structure changes hands, so two
// missions that differ only in `from` make different decisions. The pass must therefore hash it: a mission that hashes the same with two origins would let a
// save or replay diverge without the controller hash naming it (docs/components/ai-doctrine-passes.md, `ClaimPass.writeHash`).
import { describe, expect, it } from 'vitest';
import { createHashWriter } from '../../src';
import { ClaimPass } from '../../src/aiplayer/doctrine/claim';

interface Mission { unit: number; building: number; start: number; leaving: number; idle: number; from?: number }

/** The controller-hash part of one open claim mission, with the origin `from` it began at. */
const digest = (from: number | undefined): number => {
  const pass = new ClaimPass();
  const mission: Mission = { unit: 3, building: 7, start: 90, leaving: -1, idle: -1, ...(from === undefined ? {} : { from }) };
  (pass as unknown as { open: Mission[] }).open = [mission];
  const h = createHashWriter();
  pass.writeHash(h);
  return h.digest();
};

describe('the claim mission hash', () => {
  it('writes the owner the structure had when the mission began', () => {
    expect(digest(0)).not.toBe(digest(2));
    expect(digest(undefined)).toBe(digest(0)); // a mission that predates the field reads as neutral
  });
});
