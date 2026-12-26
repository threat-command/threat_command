import { describe, expect, it } from 'vitest';
import { foldBitFlags, mergeRuleFor, replacesBitFlags } from '../../../src/rules/source/mergeRules';

describe('M2A merge rules', () => {
  it('M2A-M01 foldBitFlags: a plain list replaces, +X adds, -X removes, NONE clears; names are upper-cased', () => {
    expect([...foldBitFlags([['a', 'b']])]).toEqual(['A', 'B']);
    expect([...foldBitFlags([['A', 'B'], ['C']])]).toEqual(['C']);
    expect([...foldBitFlags([['A', 'B'], ['+c', '-A']])]).toEqual(['B', 'C']);
    expect([...foldBitFlags([['A'], ['NONE']])]).toEqual([]);
    expect([...foldBitFlags([['A'], ['+B'], ['D']])]).toEqual(['D']);
    expect([...foldBitFlags([])]).toEqual([]);
  });

  it('M2A-M02 replacesBitFlags: only a leading + or - keeps the earlier lines', () => {
    expect(replacesBitFlags(['A'])).toBe(true);
    expect(replacesBitFlags(['NONE'])).toBe(true);
    expect(replacesBitFlags([])).toBe(true);
    expect(replacesBitFlags(['+A'])).toBe(false);
    expect(replacesBitFlags(['-A', 'B'])).toBe(false);
  });

  it('M2A-M03 the rule table: accumulating parsers are not last-wins', () => {
    expect(mergeRuleFor('object', 'KindOf').kind).toBe('bitflags');
    expect(mergeRuleFor('object', 'Locomotor')).toEqual({ kind: 'keyed', width: 1 });
    expect(mergeRuleFor('armor', 'Armor').kind).toBe('sequence');
    expect(mergeRuleFor('weapon', 'WeaponBonus')).toEqual({ kind: 'keyed', width: 2 });
    expect(mergeRuleFor('weapon', 'FireFX')).toEqual({ kind: 'vet', family: 'fireFX', scope: 'all' });
    expect(mergeRuleFor('weapon', 'AttackRange').kind).toBe('last');
    expect(mergeRuleFor('object', 'BuildCost').kind).toBe('last');
  });
});
