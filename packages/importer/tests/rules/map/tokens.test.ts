import { describe, expect, it } from 'vitest';
import { fallbackName, fieldLine, isNone, scanBool, scanInt, scanReal, scanUnsigned } from '../../../src/rules/map/tokens';

describe('scanInt reads a token as sscanf("%d") does', () => {
  it('truncates a real: 2000.5 is 2000 and 250.0 is 250', () => {
    expect(scanInt('2000.5')).toBe(2000);
    expect(scanInt('250.0')).toBe(250);
  });
  it('reads signs and ignores trailing text', () => {
    expect(scanInt('-12')).toBe(-12);
    expect(scanInt('+7')).toBe(7);
    expect(scanInt('15%')).toBe(15);
    expect(scanInt('3abc')).toBe(3);
  });
  it('rejects a token with no leading integer', () => {
    for (const bad of ['abc', '', '.5', '-', 'x1']) expect(scanInt(bad), JSON.stringify(bad)).toBeUndefined();
    expect(scanInt(undefined)).toBeUndefined();
  });
  it('never returns negative zero', () => {
    expect(Object.is(scanInt('-0'), 0)).toBe(true);
  });
});

describe('scanUnsigned reads sscanf("%u")', () => {
  it('reads digits and drops a fraction', () => {
    expect(scanUnsigned('3000')).toBe(3000);
    expect(scanUnsigned('1500.9')).toBe(1500);
  });
  it('rejects a negative number and text', () => {
    expect(scanUnsigned('-5')).toBeUndefined();
    expect(scanUnsigned('abc')).toBeUndefined();
  });
});

describe('scanReal reads sscanf("%f")', () => {
  it('reads the leading number and ignores trailing text: 1.5x is 1.5', () => {
    expect(scanReal('1.5x')).toBe(1.5);
    expect(scanReal('0.25')).toBe(0.25);
    expect(scanReal('.5')).toBe(0.5);
    expect(scanReal('7.')).toBe(7);
  });
  it('reads a percent as the number before the percent sign: 12.5% is 12.5', () => {
    expect(scanReal('12.5%')).toBe(12.5);
    expect(scanReal('100%')).toBe(100);
    expect(scanReal('-50%')).toBe(-50);
  });
  it('reads exponents and signs', () => {
    expect(scanReal('1e3')).toBe(1000);
    expect(scanReal('-2.5E-1')).toBe(-0.25);
    expect(scanReal('1e')).toBe(1);
  });
  it('applies no unit conversion and no float32 rounding', () => {
    expect(scanReal('2.1')).toBe(2.1);
    expect(scanReal('0.1')).toBe(0.1);
  });
  it('rejects text', () => {
    for (const bad of ['abc', '', '-', 'e5']) expect(scanReal(bad), JSON.stringify(bad)).toBeUndefined();
    expect(scanReal(undefined)).toBeUndefined();
  });
  it('never returns negative zero', () => {
    expect(Object.is(scanReal('-0.0'), 0)).toBe(true);
  });
});

describe('scanBool', () => {
  it('reads Yes and No in any case', () => {
    expect(scanBool('Yes')).toBe(true);
    expect(scanBool('yes')).toBe(true);
    expect(scanBool('YES')).toBe(true);
    expect(scanBool('No')).toBe(false);
    expect(scanBool('nO')).toBe(false);
  });
  it('rejects anything else, as EA throws on it', () => {
    for (const bad of ['Maybe', 'true', '1', '', 'Y']) expect(scanBool(bad), JSON.stringify(bad)).toBeUndefined();
    expect(scanBool(undefined)).toBeUndefined();
  });
});

describe('small helpers', () => {
  it('isNone matches None in any case only', () => {
    expect(isNone('None')).toBe(true);
    expect(isNone('NONE')).toBe(true);
    expect(isNone('NoneX')).toBe(false);
    expect(isNone(undefined)).toBe(false);
  });
  it('fieldLine joins tokens with single spaces', () => {
    expect(fieldLine('MaxHealth', ['480.0'])).toBe('MaxHealth 480.0');
    expect(fieldLine('End', [])).toBe('End');
    expect(fieldLine('DisplayColor', ['R:1', 'G:2', 'B:3'])).toBe('DisplayColor R:1 G:2 B:3');
  });
  it('fallbackName is lower camel case and always starts with a letter', () => {
    expect(fallbackName('SOME_NEW_FLAG')).toBe('someNewFlag');
    expect(fallbackName('X')).toBe('x');
    expect(fallbackName('2FAST')).toBe('x2fast');
  });
});
