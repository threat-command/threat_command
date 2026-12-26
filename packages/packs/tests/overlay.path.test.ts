// The overlay path grammar and its tables (M7 phase 0, docs/formats/overlay.md "Paths"). Real code: every package codes against it.
import { describe, expect, it } from 'vitest';
import {
  FIELDS, OVERLAY_ARRAY_KEYS, OVERLAY_CLONE_KINDS, OVERLAY_KINDS, OVERLAY_REF_FIELDS, RULES_KINDS_V3, arrayKeyRow, formatPath, isImmutablePath, parsePath, patternOf, refFieldRow,
  selectorText,
} from '../src';
import type { OverlayIssue, PathStep } from '../src';

const ok = (path: string): PathStep[] => {
  const r = parsePath(path);
  if (!Array.isArray(r)) throw new Error(`expected ${path} to parse: ${r.message}`);
  return r;
};
const bad = (path: string): OverlayIssue => {
  const r = parsePath(path);
  if (Array.isArray(r)) throw new Error(`expected ${path} to be rejected`);
  return r;
};
const shape = (steps: PathStep[]): unknown => steps.map((s) => [s.name, s.selectors.map((sel) => sel.map((p) => [p.key, p.value]))]);

describe('overlay.path grammar', () => {
  it('parses plain steps', () => {
    expect(shape(ok('cost.money'))).toEqual([['cost', []], ['money', []]]);
    expect(shape(ok('damagePercent.armorPiercing'))).toEqual([['damagePercent', []], ['armorPiercing', []]]);
    expect(shape(ok('range'))).toEqual([['range', []]]);
    expect(shape(ok('_a1.B_2'))).toEqual([['_a1', []], ['B_2', []]]);
  });

  it('parses selectors, including the empty key value and several pairs', () => {
    expect(shape(ok('weaponSets[key=].weapons[slot=primary].ref'))).toEqual([
      ['weaponSets', [[['key', '']]]], ['weapons', [[['slot', 'primary']]]], ['ref', []],
    ]);
    expect(shape(ok('bonuses[condition=veteran,field=damage].percent'))).toEqual([
      ['bonuses', [[['condition', 'veteran'], ['field', 'damage']]]], ['percent', []],
    ]);
    expect(shape(ok('components[key=ModuleTag_02].config.maxHealth'))).toEqual([['components', [[['key', 'ModuleTag_02']]]], ['config', []], ['maxHealth', []]]);
    expect(shape(ok('weaponSets[key=veteran+playerUpgrade]'))).toEqual([['weaponSets', [[['key', 'veteran+playerUpgrade']]]]]);
  });

  it('keeps raw dots, brackets and equals signs inside a selector value, and unescapes \\] \\, \\\\', () => {
    expect(shape(ok('a[k=x.y[z=w].b'))).toEqual([['a', [[['k', 'x.y[z=w']]]], ['b', []]]);
    expect(shape(ok('a[k=one\\,two\\]three\\\\four]'))).toEqual([['a', [[['k', 'one,two]three\\four']]]]]);
  });

  it('accepts several selector groups on one step (resolution decides what they mean)', () => {
    expect(shape(ok('a[k=1][j=2].b'))).toEqual([['a', [[['k', '1']], [['j', '2']]]], ['b', []]]);
  });

  it('rejects every malformed path with bad-path, an empty overlay and a null patch (the caller fills them in)', () => {
    const cases: [string, string][] = [
      ['', 'empty path'],
      ['.a', 'expected a field name at offset 0'],
      ['a.', 'expected a field name at offset 2 (end of path)'],
      ['a..b', 'expected a field name at offset 2'],
      ['1a', 'expected a field name at offset 0'],
      ['a-b', 'unexpected "-" at offset 1'],
      ['a[', 'expected a selector key at offset 2 (end of path)'],
      ['a[k', "expected '=' after selector key \"k\" at offset 3"],
      ['a[k=v', "unclosed selector (missing ']') at offset 5"],
      ['a[=v]', 'expected a selector key at offset 2'],
      ['a[k=v,]', 'expected a selector key at offset 6'],
      ['a[k=v,k=w]', 'selector key "k" is repeated'],
      ['a[k=v]x', 'unexpected "x" at offset 6'],
      ['a[k=v]]', 'unexpected "]" at offset 6'],
      ['a[k=\\n]', 'bad escape at offset 4'],
      ['a[k=v\\', 'bad escape at offset 5'],
      ['a[k=v]b.c', 'unexpected "b" at offset 6'],
      ['a b', 'unexpected " " at offset 1'],
    ];
    for (const [path, message] of cases) {
      const issue = bad(path);
      expect(issue, path).toMatchObject({ severity: 'error', code: 'bad-path', overlay: '', patch: null, path });
      expect(issue.message, path).toContain(message);
    }
  });

  it('formatPath is the inverse of parsePath for canonical text', () => {
    for (const p of [
      'cost.money', 'weaponSets[key=].weapons[slot=primary].ref', 'bonuses[condition=veteran,field=damage].percent', 'a[k=one\\,two\\]three\\\\four].b',
      'locomotorSets[set=normal].refs', 'components[key=ModuleTag_02].config.turrets[slot=main].turnRateDegPerSec',
    ]) expect(formatPath(ok(p)), p).toBe(p);
  });

  it('selectorText escapes the same way', () => {
    expect(selectorText([['key', '']])).toBe('[key=]');
    expect(selectorText([['condition', 'a,b'], ['field', 'x]y\\']])).toBe('[condition=a\\,b,field=x\\]y\\\\]');
    expect(formatPath(ok(`weaponSets${selectorText([['key', 'a,b]']])}.weapons`))).toBe('weaponSets[key=a\\,b\\]].weapons');
  });

  it('patternOf writes [] after every selector group', () => {
    expect(patternOf(ok('weaponSets[key=].weapons[slot=primary].ref'))).toBe('weaponSets[].weapons[].ref');
    expect(patternOf(ok('cost.money'))).toBe('cost.money');
    expect(patternOf(ok('components[key=T].config.turrets[slot=main].turnRate'))).toBe('components[].config.turrets[].turnRate');
    expect(patternOf(ok('a[k=1][j=2]'))).toBe('a[][]');
  });
});

describe('overlay.path tables', () => {
  it('OVERLAY_KINDS is the gen.rules/3 kind list', () => {
    expect([...OVERLAY_KINDS]).toEqual([...RULES_KINDS_V3]);
    expect(OVERLAY_CLONE_KINDS.every((k) => OVERLAY_KINDS.includes(k))).toBe(true);
  });

  it('the array key table has the nine rows of the plan, and each key field exists in the ruleset shape', () => {
    expect(OVERLAY_ARRAY_KEYS.map((r) => `${r.kind}:${r.array}[${r.keys.join(',')}]`)).toEqual([
      'objects:weaponSets[key]', 'objects:weaponSets[].weapons[slot]', 'objects:armorSets[key]', 'objects:locomotorSets[set]', 'objects:components[key]',
      'objects:components[].config.turrets[slot]', 'weapons:bonuses[condition,field]', 'gameData:weaponBonuses[condition,field]', 'gameData:ranks[level]',
    ]);
    const field = (shapeName: string, key: string): void => expect(Object.keys(FIELDS[shapeName as keyof typeof FIELDS] ?? {}), `${shapeName}.${key}`).toContain(key);
    field('weaponSet', 'key');
    field('weaponSetWeapon', 'slot');
    field('armorSet', 'key');
    field('locomotorSet', 'set');
    field('component', 'key');
    field('weaponBonus', 'condition');
    field('weaponBonus', 'field');
  });

  it('arrayKeyRow finds a row by kind and pattern, and nothing for an array outside the table', () => {
    expect(arrayKeyRow('objects', 'weaponSets[].weapons')?.keys).toEqual(['slot']);
    expect(arrayKeyRow('weapons', 'bonuses')?.keys).toEqual(['condition', 'field']);
    expect(arrayKeyRow('objects', 'kinds')).toBeUndefined();
    expect(arrayKeyRow('weapons', 'weaponSets')).toBeUndefined();
  });

  it('reference fields are the three of the plan', () => {
    expect(OVERLAY_REF_FIELDS).toEqual([
      { kind: 'objects', path: 'weaponSets[].weapons[].ref', target: 'weapons', list: false },
      { kind: 'objects', path: 'armorSets[].armor', target: 'armors', list: false },
      { kind: 'objects', path: 'locomotorSets[].refs', target: 'locomotors', list: true },
    ]);
    expect(refFieldRow('objects', patternOf(ok('weaponSets[key=].weapons[slot=primary].ref')))?.target).toBe('weapons');
    expect(refFieldRow('objects', 'cost.money')).toBeUndefined();
  });

  it('id and every unmapped field are immutable', () => {
    expect(isImmutablePath(ok('id'))).toBe(true);
    expect(isImmutablePath(ok('unmapped'))).toBe(true);
    expect(isImmutablePath(ok('weaponSets[key=].unmapped'))).toBe(true);
    expect(isImmutablePath(ok('cost.money'))).toBe(false);
    expect(isImmutablePath(ok('components[key=T].config.id'))).toBe(false);
  });
});
