import { describe, expect, it } from 'vitest';
import { stableJson } from '@threat-command/packs';
import { f32 } from '../../src/maps/floats';

describe('float formatting (D10)', () => {
  it('writes a float32 as its shortest decimal, not as the double it widens to', () => {
    expect(stableJson({ v: f32(Math.fround(0.1)) })).toContain('0.1');
    expect(stableJson({ v: f32(Math.fround(0.1)) })).not.toContain('0.10000000149');
    expect(f32(Math.fround(0.625))).toBe(0.625);
    expect(f32(Math.fround(86))).toBe(86);
    expect(JSON.stringify(f32(Math.fround(1234.5678)))).toBe('1234.5677');
  });
  it('is the identity on integers and maps -0 to 0', () => {
    expect(f32(86)).toBe(86);
    expect(Object.is(f32(-0), 0)).toBe(true);
  });
  it('rounds back to the same float32', () => {
    for (const v of [0.3, 1 / 3, 123456.78, 1e-7, -2.4, 16777216]) expect(Math.fround(f32(Math.fround(v)))).toBe(Math.fround(v));
  });
  it('rejects NaN and infinities', () => {
    expect(() => f32(NaN)).toThrow(RangeError);
    expect(() => f32(Infinity)).toThrow(RangeError);
  });
});
