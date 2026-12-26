import { describe, expect, it } from 'vitest';
import { LossEvidence } from '../src/render/lossEvidence';

const gl = (codes: number[]) => ({ getError: () => codes.shift() ?? 0 });

describe('LossEvidence', () => {
  it('keeps the browser\'s status message, and an empty one does not wipe it', () => {
    const e = new LossEvidence(() => 0, 'UA');
    e.noteLostEvent('GPU reset');
    e.noteLostEvent('');
    expect(e.facts()).toMatchObject({ statusMessage: 'GPU reset', userAgent: 'UA' });
  });

  it('counts GL errors, says how long ago the last was, and stops at the first clear read', () => {
    let t = 1000;
    const e = new LossEvidence(() => t, 'UA');
    const codes = [0x502, 0x505, 0, 0x500];
    e.sample(gl(codes));
    expect(codes).toEqual([0x500]);
    t = 1600;
    expect(e.facts()).toMatchObject({ glErrors: 2, lastGlError: { code: 0x505, agoMs: 600 } });
  });

  it('does not count the loss itself as an error', () => {
    const e = new LossEvidence(() => 0, 'UA');
    e.sample(gl([0x9242]));
    expect(e.facts()).toMatchObject({ glErrors: 0, lastGlError: null });
  });
});
