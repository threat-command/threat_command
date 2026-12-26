// `targets.schema` ranges (M7 phase 0, docs/formats/overlay.md "Document"). Real code.
import { describe, expect, it } from 'vitest';
import { parseTargetsRange, schemaMajorOf, targetsMatch } from '../src';

describe('overlay.targets', () => {
  it('"3" and "^3" are exactly schema 3 (integer schemas have no minor)', () => {
    for (const r of ['3', '^3', ' ^3 ']) {
      expect([2, 3, 4].map((n) => targetsMatch(r, n)), r).toEqual([false, true, false]);
    }
  });

  it('^2 is refused on a gen.rules/3 ruleset', () => {
    expect(targetsMatch('^2', 3)).toBe(false);
    expect(targetsMatch('^2', 2)).toBe(true);
  });

  it('>=N is open-ended upwards', () => {
    expect([1, 2, 3, 99].map((n) => targetsMatch('>=2', n))).toEqual([false, true, true, true]);
  });

  it('"A - B" is inclusive on both ends', () => {
    expect([1, 2, 3, 4].map((n) => targetsMatch('2 - 3', n))).toEqual([false, true, true, false]);
    expect(targetsMatch('3   -   3', 3)).toBe(true);
  });

  it('unions with || match any term', () => {
    expect([1, 2, 3, 4, 5].map((n) => targetsMatch('2 || >=4', n))).toEqual([false, true, false, true, true]);
    expect([1, 2, 3, 4].map((n) => targetsMatch('^1 || 3 - 3', n))).toEqual([true, false, true, false]);
  });

  it('rejects everything else with bad-document at targets.schema', () => {
    for (const r of ['', '  ', 'x', '^', '^^3', '3.0', '3.1.0', '~3', '<3', '<=3', '>3', '= 3', '>= 2', '>=-1', '-3', '03', '2-3', '2 -', '- 3', '3 - 2', '2 || ', '||', '^3 ||| 4', 'v3', '3 4']) {
      const t = targetsMatch(r, 3);
      expect(typeof t, JSON.stringify(r)).toBe('object');
      expect(t, JSON.stringify(r)).toMatchObject({ severity: 'error', code: 'bad-document', overlay: '', patch: null, at: 'targets.schema' });
    }
    expect(parseTargetsRange('3 - 2')).toMatchObject({ message: expect.stringContaining('runs backwards') });
  });

  it('parseTargetsRange returns the terms', () => {
    expect(parseTargetsRange('2 || >=4')).toEqual([{ lo: 2, hi: 2 }, { lo: 4, hi: Number.POSITIVE_INFINITY }]);
  });

  it('schemaMajorOf reads the number of a ruleset schema id', () => {
    expect(schemaMajorOf('gen.rules/3')).toBe(3);
    expect(schemaMajorOf('gen.rules/0')).toBe(0);
    for (const bad of ['gen.rules/', 'gen.rules/03', 'gen.rules/x', 'gen.scenario/3', 'gen.rules/3.1', '']) expect(schemaMajorOf(bad), bad).toBeNull();
  });
});
