import { describe, expect, it } from 'vitest';
import { decodeIniText, tokenizeIniLine } from '../../src/ini/tokenize';

describe('tokenizeIniLine', () => {
  it('strips the comment and collapses whitespace', () => {
    expect(tokenizeIniLine('  Model   AVLeopard ; comment')).toEqual(['Model', 'AVLeopard']);
  });
  it('treats "=" as a separator, any number of them', () => {
    expect(tokenizeIniLine('A=B=C')).toEqual(['A', 'B', 'C']);
    expect(tokenizeIniLine('Key = Value')).toEqual(['Key', 'Value']);
    expect(tokenizeIniLine('AnimationSpeedFactorRange 0.9 1.1')).toEqual(['AnimationSpeedFactorRange', '0.9', '1.1']);
  });
  it('turns control bytes, tabs and CR into separators', () => {
    expect(tokenizeIniLine('a\x01b\tc\r')).toEqual(['a', 'b', 'c']);
  });
  it('keeps the case of End/END and returns it as an ordinary token', () => {
    expect(tokenizeIniLine('End')).toEqual(['End']);
    expect(tokenizeIniLine('  END\r')).toEqual(['END']);
  });
  it('returns nothing for blank, comment-only and "//" is NOT a comment', () => {
    expect(tokenizeIniLine('')).toEqual([]);
    expect(tokenizeIniLine('   ; only a comment')).toEqual([]);
    expect(tokenizeIniLine('// not a comment')).toEqual(['//', 'not', 'a', 'comment']);
  });
  it('keeps high bytes inside tokens', () => {
    expect(tokenizeIniLine('Name café')).toEqual(['Name', 'café']);
  });
});

describe('decodeIniText', () => {
  it('is lossless for every byte value, including past the 32 KiB chunk size', () => {
    const bytes = new Uint8Array(70000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i & 0xff;
    const s = decodeIniText(bytes);
    expect(s).toHaveLength(70000);
    expect(s.charCodeAt(0xe9)).toBe(0xe9);
    expect(s.charCodeAt(69999)).toBe(69999 & 0xff);
    expect(Array.from(s, (c) => c.charCodeAt(0)).every((c, i) => c === bytes[i])).toBe(true);
  });
});
