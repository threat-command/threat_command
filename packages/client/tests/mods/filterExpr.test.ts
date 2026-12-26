// The grid filter row: Generals Forge's `matchNum` semantics, as a table of literal cases and row counts over a fixed column of costs.
import { describe, expect, it } from 'vitest';
import { isNumericExpr, matchNum, matchText } from '../../src/mods';

const COSTS = [null, 0, 100, 150, 225, 300, 800, 1000, 1200, 1500, 2000, 5555];

describe('mods.filterExpr: matchNum', () => {
  const cases: [string, number | null, boolean][] = [
    ['', null, true], ['  ', 100, true],
    ['>1,000', 1500, true], ['>1,000', 1000, false], ['>=1,000', 1000, true], ['<500', 200, true], ['<=150', 150, true], ['< 1,000', 1000, false],
    ['=150', 150, true], ['150', 150, true], ['150', 151, false], ['=5,555', 5555, true],
    ['100-300', 300, true], ['100-300', 301, false], ['1..2', 1.5, true], ['1..2', 2.5, false], ['1,000..2,000', 1500, true], ['-5..5', -3, true],
    ['abc', 7, true], ['>', 7, true], ['1-', 7, true],
    ['>100', null, false], ['=0', null, false], ['1-10', Number.NaN, false], ['abc', null, true],
    ['=0', 0, true], ['>-1', 0, true],
  ];
  it.each(cases)('matchNum(%j, %j) is %s', (expr, value, want) => {
    expect(matchNum(value, expr)).toBe(want);
  });

  it('counts rows: the cost column of 12 cells under each filter', () => {
    const count = (expr: string): number => COSTS.filter((c) => matchNum(c, expr)).length;
    expect(COSTS).toHaveLength(12);
    expect([count(''), count('>1000'), count('>=1000'), count('<300'), count('100-300'), count('1,000..2,000'), count('=150'), count('0'), count('junk')]).toEqual([12, 4, 5, 4, 4, 4, 1, 1, 12]);
  });

  it('isNumericExpr says which text the filter acts on', () => {
    expect(['', '>1,000', '100-300', '1..2', 'abc', '>'].map(isNumericExpr)).toEqual([true, true, true, true, false, false]);
  });
});

describe('mods.filterExpr: matchText', () => {
  it('is a case-insensitive substring match; empty matches all; a missing value matches nothing else', () => {
    expect([matchText('Bison', ''), matchText(null, '  '), matchText('Bison', 'BIS'), matchText('Bison', 'son'), matchText('Bison', 'tank'), matchText(null, 'tank')]).toEqual([true, true, true, true, false, false]);
  });
});
