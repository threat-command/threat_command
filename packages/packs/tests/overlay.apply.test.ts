// `applyOverlays` (M7 WP-A): ops, rounding, copy-on-write, the trace and every resolution error code with its literal fields (docs/formats/overlay.md).
import { describe, expect, it } from 'vitest';
import type { OverlayIssue, OverlayV1 } from '../src';
import { applyOverlays, traceKey, validateRulesFile } from '../src';
import { deepFreeze, entryOf, overlay, overlayDocs } from './overlayDocs';

type Doc = Record<string, any>;
const set = (kind: string, entry: string, path: string, value: unknown): any => ({ op: 'set', kind, entry, path, value });
const mul = (kind: string, entry: string, path: string, value: number): any => ({ op: 'mul', kind, entry, path, value });
const add = (kind: string, entry: string, path: string, value: number): any => ({ op: 'add', kind, entry, path, value });

function ok(stack: OverlayV1[], base = overlayDocs()): Extract<ReturnType<typeof applyOverlays>, { ok: true }> {
  const r = applyOverlays(base, stack);
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.errors)}`);
  return r;
}
function errors(stack: OverlayV1[], base = overlayDocs()): OverlayIssue[] {
  const r = applyOverlays(base, stack);
  if (r.ok) throw new Error('expected errors');
  return r.errors;
}

describe('overlay.apply', () => {
  it('the fixture ruleset is valid (so invalid-result means something)', () => {
    const docs = overlayDocs();
    for (const kind of ['objects', 'weapons', 'armors', 'locomotors']) {
      const r = validateRulesFile({ schema: docs[kind]?.schema, kind, entries: docs[kind]?.entries });
      expect(r.errors, kind).toEqual([]);
    }
  });

  it('mul scales range (350 → 402.5)', () => {
    const r = ok([overlay('o', [mul('weapons', 'zh.MissileGun', 'range', 1.15)])]);
    expect(entryOf(r.rules, 'weapons', 'zh.MissileGun').range).toBe(402.5);
  });

  it('set replaces, add adds, mul multiplies; every other field of every entry is unchanged', () => {
    const base = overlayDocs();
    const r = ok([overlay('o', [
      set('objects', 'zh.Tank', 'cost.money', 675), add('weapons', 'zh.TankGun', 'damage.primary', 15), mul('locomotors', 'zh.TankLoco', 'speed', 2),
    ])], base);
    expect(entryOf(r.rules, 'objects', 'zh.Tank').cost.money).toBe(675);
    expect(entryOf(r.rules, 'weapons', 'zh.TankGun').damage.primary).toBe(75);
    expect(entryOf(r.rules, 'locomotors', 'zh.TankLoco').speed).toBe(60);
    // everything else deep-equals the base
    const want = overlayDocs();
    (want.objects?.entries.find((e) => (e as Doc).id === 'zh.Tank') as Doc).cost.money = 675;
    (want.weapons?.entries.find((e) => (e as Doc).id === 'zh.TankGun') as Doc).damage.primary = 75;
    (want.locomotors?.entries.find((e) => (e as Doc).id === 'zh.TankLoco') as Doc).speed = 60;
    expect(r.rules).toEqual(want);
    expect(r.touched.get('objects')).toEqual(new Set(['zh.Tank']));
    expect(r.touched.get('weapons')).toEqual(new Set(['zh.TankGun']));
    expect(r.touched.has('armors')).toBe(false);
  });

  it('mul on cost.money rounds half away from zero (905 × 1.1 → 996) and the trace says so', () => {
    const r = ok([overlay('o', [mul('objects', 'zh.Tank2', 'cost.money', 1.1)])]);
    expect(entryOf(r.rules, 'objects', 'zh.Tank2').cost.money).toBe(996);
    const t = r.trace.get(traceKey('objects', 'zh.Tank2', 'cost.money'));
    expect(t?.base).toBe(905);
    expect(t?.result).toBe(996);
    expect(t?.steps).toEqual([{ overlay: 'o', patch: 0, op: 'mul', value: 1.1, before: 905, after: 996, rounded: true }]);
  });

  it('integer rounding is half away from zero for negatives too, and a whole result is not marked rounded', () => {
    const a = ok([overlay('o', [add('objects', 'zh.Tank', 'cost.money', -1000.5)])]);
    expect(entryOf(a.rules, 'objects', 'zh.Tank').cost.money).toBe(-101); // 900 - 1000.5 = -100.5 → -101 (and the validator is not asked to accept it here: only the type)
    const b = ok([overlay('o', [mul('objects', 'zh.Tank', 'cost.money', 2)])]);
    expect(b.trace.get(traceKey('objects', 'zh.Tank', 'cost.money'))?.steps[0]?.rounded).toBeUndefined();
  });

  it('float noise is cleaned: 350 * 1.15 is 402.5, not 402.49999999999994', () => {
    expect(350 * 1.15).not.toBe(402.5);
    const r = ok([overlay('o', [mul('weapons', 'zh.MissileGun', 'range', 1.15)])]);
    expect(r.trace.get(traceKey('weapons', 'zh.MissileGun', 'range'))?.result).toBe(402.5);
  });

  it('a set with a non-integer on an integer field, a wrong type and an unlisted enum value are bad-value at the value', () => {
    expect(errors([overlay('o', [set('objects', 'zh.Tank', 'cost.money', 675.5)])])[0]).toMatchObject({ code: 'bad-value', patch: 0, at: 'patches[0].value', path: 'cost.money', overlay: 'o', kind: 'objects', entry: 'zh.Tank' });
    expect(errors([overlay('o', [set('objects', 'zh.Tank', 'cost.money', '675')])])[0]?.code).toBe('bad-value');
    expect(errors([overlay('o', [set('objects', 'zh.Tank', 'buildable', 'maybe')])])[0]).toMatchObject({ code: 'bad-value', at: 'patches[0].value' });
    expect(errors([overlay('o', [set('weapons', 'zh.TankGun', 'autoReload', 'sometimes')])])[0]?.code).toBe('bad-value');
    expect(errors([overlay('o', [set('weapons', 'zh.TankGun', 'autoReloadWhenIdleMs', -1)])])[0]).toMatchObject({ code: 'bad-value' });
  });

  it('a whole array or tuple may be set (experience.value, locomotorSets[set=normal].refs)', () => {
    const r = ok([overlay('o', [
      set('objects', 'zh.Tank', 'experience.value', [1, 2, 3, 4]), set('objects', 'zh.Tank', 'locomotorSets[set=normal].refs', ['zh.FastLoco']),
    ])]);
    expect(entryOf(r.rules, 'objects', 'zh.Tank').experience.value).toEqual([1, 2, 3, 4]);
    expect(entryOf(r.rules, 'objects', 'zh.Tank').locomotorSets[0].refs).toEqual(['zh.FastLoco']);
    expect(errors([overlay('o', [set('objects', 'zh.Tank', 'experience.value', [1, 2, 3])])])[0]).toMatchObject({ code: 'bad-value' });
    expect(errors([overlay('o', [mul('objects', 'zh.Tank', 'experience.value', 2)])])[0]).toMatchObject({ code: 'not-a-number', at: 'patches[0].path' });
  });

  it('record maps: damagePercent.* patches an existing key and a new key keeps the map sorted', () => {
    const r = ok([overlay('o', [add('armors', 'zh.TankArmor', 'damagePercent.smallArms', 25), set('armors', 'zh.TankArmor', 'damagePercent.armorPiercing', 80)])]);
    expect(entryOf(r.rules, 'armors', 'zh.TankArmor').damagePercent).toEqual({ armorPiercing: 80, crush: 100, explosion: 100, smallArms: 50 });
    expect(Object.keys(entryOf(r.rules, 'armors', 'zh.TankArmor').damagePercent)).toEqual(['armorPiercing', 'crush', 'explosion', 'smallArms']);
    expect(errors([overlay('o', [add('armors', 'zh.TankArmor', 'damagePercent.nothing', 1)])])[0]).toMatchObject({ code: 'not-a-number' });
  });

  it('component config fields are checked against the descriptor of the component type', () => {
    const r = ok([overlay('o', [set('objects', 'zh.Tank', 'components[key=ModuleTag_01].config.maxHealth', 600), mul('objects', 'zh.Tank', 'components[key=ModuleTag_01].config.initialHealth', 1.25)])]);
    const body = entryOf(r.rules, 'objects', 'zh.Tank').components.find((c: Doc) => c.key === 'ModuleTag_01');
    expect([body.config.maxHealth, body.config.initialHealth]).toEqual([600, 600]);
    expect(errors([overlay('o', [set('objects', 'zh.Tank', 'components[key=ModuleTag_01].config.nope', 1)])])[0]).toMatchObject({ code: 'unknown-field', at: 'patches[0].path' });
    expect(errors([overlay('o', [set('objects', 'zh.Tank', 'components[key=ModuleTag_01].config.maxHealth', 'big')])])[0]).toMatchObject({ code: 'bad-value', at: 'patches[0].value' });
    expect(errors([overlay('o', [set('objects', 'zh.Sentry', 'components[key=ModuleTag_09].config.x', 1)])])[0]).toMatchObject({ code: 'no-descriptor', at: 'patches[0].path' });
  });

  it('the base is never mutated (frozen), and untouched entries are shared by reference', () => {
    const base = deepFreeze(overlayDocs());
    const r = ok([overlay('o', [set('objects', 'zh.Tank', 'cost.money', 1), set('weapons', 'zh.TankGun', 'range', 10)])], base);
    expect(entryOf(r.rules, 'objects', 'zh.Tank')).not.toBe(entryOf(base, 'objects', 'zh.Tank'));
    expect(entryOf(r.rules, 'objects', 'zh.Tank2')).toBe(entryOf(base, 'objects', 'zh.Tank2'));
    expect(r.rules.armors).toBe(base.armors);
    expect(entryOf(base, 'objects', 'zh.Tank').cost.money).toBe(900);
  });

  it('an empty overlay and an empty stack are valid no-ops that return the base files', () => {
    const base = overlayDocs();
    for (const stack of [[], [overlay('empty', [])]]) {
      const r = ok(stack, base);
      expect(r.rules).toEqual(base);
      expect(r.touched.size).toBe(0);
      expect(r.trace.size).toBe(0);
    }
  });

  it('a patch that changes nothing is still applied and traced', () => {
    const r = ok([overlay('o', [set('objects', 'zh.Tank', 'cost.money', 900)])]);
    expect(r.trace.get(traceKey('objects', 'zh.Tank', 'cost.money'))?.steps[0]).toMatchObject({ before: 900, after: 900 });
  });

  it('the trace key uses the canonical path and lists base, steps and result', () => {
    const r = ok([overlay('o', [set('objects', 'zh.Tank', 'weaponSets[key=].weapons[slot=primary].ref', 'zh.MissileGun')])]);
    const t = r.trace.get('objects|zh.Tank|weaponSets[key=].weapons[slot=primary].ref');
    expect(t).toEqual({ base: 'zh.TankGun', steps: [{ overlay: 'o', patch: 0, op: 'set', value: 'zh.MissileGun', before: 'zh.TankGun', after: 'zh.MissileGun' }], result: 'zh.MissileGun' });
  });
});

describe('overlay.errors', () => {
  const cases: [string, any, Doc][] = [
    ['entry names no entry', set('objects', 'zh.NoSuch', 'cost.money', 1), { code: 'unknown-entry', at: 'patches[0].entry', entry: 'zh.NoSuch' }],
    ['a kind the base has no file for', set('upgrades', 'zh.U', 'cost.money', 1), { code: 'unknown-entry', at: 'patches[0].entry' }],
    ['cost.nope is not a field', set('objects', 'zh.Tank', 'cost.nope', 1), { code: 'unknown-field', at: 'patches[0].path', path: 'cost.nope' }],
    ['a step below a number', set('objects', 'zh.Tank', 'cost.money.x', 1), { code: 'unknown-field', at: 'patches[0].path' }],
    ['no item with the key', set('objects', 'zh.Tank', 'weaponSets[key=upgraded].weapons[slot=primary].ref', 'zh.TankGun'), { code: 'no-such-item', at: 'patches[0].path', path: 'weaponSets[key=upgraded].weapons[slot=primary].ref' }],
    ['an array not in the key table', set('objects', 'zh.Tank', 'buildVariations[key=x]', 1), { code: 'not-addressable', at: 'patches[0].path' }],
    ['a selector that misses a key field', set('weapons', 'zh.TankGun', 'bonuses[condition=playerUpgrade].percent', 1), { code: 'not-addressable', at: 'patches[0].path' }],
    ['a selector that names an extra key', set('objects', 'zh.Tank', 'weaponSets[key=,slot=primary].weapons', []), { code: 'not-addressable', at: 'patches[0].path' }],
    ['a second selector group', set('objects', 'zh.Tank', 'weaponSets[key=][key=x].weapons', []), { code: 'not-addressable', at: 'patches[0].path' }],
    ['an array entered without a selector', set('objects', 'zh.Tank', 'weaponSets.weapons', []), { code: 'not-addressable', at: 'patches[0].path' }],
    ['a path that ends at an array item', set('objects', 'zh.Tank', 'weaponSets[key=]', {}), { code: 'not-addressable', at: 'patches[0].path' }],
    ['an unported component', set('objects', 'zh.Sentry', 'components[key=ModuleTag_09].config.x', 1), { code: 'no-descriptor', at: 'patches[0].path' }],
    ['id is immutable', set('objects', 'zh.Tank', 'id', 'zh.Other'), { code: 'immutable-field', at: 'patches[0].path', path: 'id' }],
    ['unmapped is immutable', set('objects', 'zh.Tank', 'unmapped', []), { code: 'immutable-field', at: 'patches[0].path' }],
    ['unmapped below a set is immutable', set('objects', 'zh.Tank', 'weaponSets[key=].unmapped', []), { code: 'immutable-field', at: 'patches[0].path' }],
    ['add on a string field', add('objects', 'zh.Tank', 'label', 1), { code: 'not-a-number', at: 'patches[0].path' }],
    ['mul on a null field', mul('objects', 'zh.Tank2', 'fence', 2), { code: 'not-a-number', at: 'patches[0].path' }],
    ['clone from nothing', { op: 'clone', kind: 'weapons', entry: 'ov.X', from: 'zh.NoSuch' }, { code: 'unknown-entry', at: 'patches[0].from' }],
    ['clone onto an existing id', { op: 'clone', kind: 'weapons', entry: 'ov.X', from: 'zh.TankGun' }, null as never],
  ];
  it.each(cases.filter(([, , want]) => want !== null))('%s', (_name, patch, want) => {
    const [first] = errors([overlay('o', [patch])]);
    expect(first).toMatchObject({ severity: 'error', overlay: 'o', patch: 0, kind: patch.kind, ...want });
    expect(first?.message.length).toBeGreaterThan(10);
  });

  it('the no-such-item message names the step and lists the keys the entry has', () => {
    const [e] = errors([overlay('o', [set('objects', 'zh.Tank', 'weaponSets[key=upgraded].weapons[slot=primary].ref', 'x')])]);
    expect(e?.message).toBe('weaponSets[key=upgraded]: no item with key "upgraded" (have "", "playerUpgrade")');
  });

  it('errors name the full path (literal string)', () => {
    const [e] = errors([overlay('over-1', [set('objects', 'zh.Tank', 'x', 1), set('objects', 'zh.Tank', 'weaponSets[key=nope].weapons[slot=primary].ref', 'a')])]);
    expect(e).toEqual({
      severity: 'error', code: 'unknown-field', overlay: 'over-1', patch: 0, at: 'patches[0].path', kind: 'objects', entry: 'zh.Tank', path: 'x',
      message: 'x: x is not a field of objectEntryV3',
    });
    const all = errors([overlay('over-1', [set('objects', 'zh.Tank', 'weaponSets[key=nope].weapons[slot=primary].ref', 'a')])]);
    expect(all[0]?.path).toBe('weaponSets[key=nope].weapons[slot=primary].ref');
  });

  it('clone-exists, and every error aborts the whole stack: no partial result', () => {
    const r = applyOverlays(overlayDocs(), [overlay('o', [set('objects', 'zh.Tank', 'cost.money', 1), { op: 'clone', kind: 'weapons', entry: 'ov.Gun', from: 'zh.TankGun' }, { op: 'clone', kind: 'weapons', entry: 'ov.Gun', from: 'zh.MissileGun' }])]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ code: 'clone-exists', patch: 2, at: 'patches[2].entry', entry: 'ov.Gun', kind: 'weapons' });
    expect('rules' in r).toBe(false);
  });

  it('dangling-ref: a ref that names nothing is reported on the patch that wrote it', () => {
    const [e] = errors([overlay('o', [set('objects', 'zh.Tank', 'cost.money', 5), set('objects', 'zh.Tank', 'weaponSets[key=].weapons[slot=primary].ref', 'zh.Nope'), set('objects', 'zh.Tank', 'cost.money', 6)])]);
    expect(e).toMatchObject({
      code: 'dangling-ref', overlay: 'o', patch: 1, at: 'patches[1].value', kind: 'objects', entry: 'zh.Tank', path: 'weaponSets[key=].weapons[slot=primary].ref',
    });
    expect(e?.message).toContain('weapons "zh.Nope"');
    expect(errors([overlay('o', [set('objects', 'zh.Tank', 'locomotorSets[set=normal].refs', ['zh.TankLoco', 'zh.Gone'])])])[0]).toMatchObject({ code: 'dangling-ref', patch: 0 });
    expect(errors([overlay('o', [set('objects', 'zh.Tank', 'armorSets[key=].armor', 'zh.NoArmor')])])[0]).toMatchObject({ code: 'dangling-ref' });
    // null is a valid armor, and a later fix before the end is fine
    ok([overlay('o', [set('objects', 'zh.Tank', 'armorSets[key=].armor', null), set('objects', 'zh.Tank', 'weaponSets[key=].weapons[slot=primary].ref', 'zh.Nope'), set('objects', 'zh.Tank', 'weaponSets[key=].weapons[slot=primary].ref', 'zh.MissileGun')])]);
  });

  it('a reference that was already dangling in the base is not this stack\'s fault', () => {
    const base = overlayDocs();
    (entryOf(base, 'objects', 'zh.Tank').weaponSets[1].weapons[0] as Doc).ref = 'zh.Missing';
    ok([overlay('o', [set('objects', 'zh.Tank', 'cost.money', 1)])], base);
  });

  it('invalid-result: an entry the validator now rejects is reported on the last patch that touched it, with the validator\'s path', () => {
    const [e] = errors([overlay('o', [set('objects', 'zh.Tank', 'weaponSets[key=].conditions', ['b', 'a'])])]);
    expect(e).toMatchObject({ code: 'invalid-result', patch: 0, at: 'patches[0].path', kind: 'objects', entry: 'zh.Tank', path: 'weaponSets[key=].conditions' });
    expect(e?.message).toContain('weaponSets[0].conditions');
    // problems the base already had are ignored
    const base = overlayDocs();
    (entryOf(base, 'objects', 'zh.Tank') as Doc).label = 42;
    ok([overlay('o', [set('objects', 'zh.Tank', 'cost.money', 1)])], base);
  });
});
