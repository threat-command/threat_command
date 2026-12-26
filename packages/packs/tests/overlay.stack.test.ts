// Stacks, array keys, clones, targets and the converter (M7 WP-A): the named tests of the plan's mutation table A2, A3, A5, A6 live here.
import { describe, expect, it } from 'vitest';
import type { OverlayIssue, OverlayV1 } from '../src';
import { applyOverlays, migrateOverlay, selectorText, stackHash, traceKey } from '../src';
import type { MovedPath } from '../src/migrateOverlay';
import { entryOf, overlay, overlayDocs } from './overlayDocs';

type Doc = Record<string, any>;
const set = (kind: string, entry: string, path: string, value: unknown): any => ({ op: 'set', kind, entry, path, value });
const mul = (kind: string, entry: string, path: string, value: number): any => ({ op: 'mul', kind, entry, path, value });
const clone = (kind: string, entry: string, from: string): any => ({ op: 'clone', kind, entry, from });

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

describe('overlay.stack', () => {
  const a = overlay('a', [set('objects', 'zh.Tank', 'cost.money', 700)]);
  const b = overlay('b', [mul('objects', 'zh.Tank', 'cost.money', 1.1)]);

  it('later set wins; set then mul gives 770', () => {
    expect(entryOf(ok([a, b]).rules, 'objects', 'zh.Tank').cost.money).toBe(770);
    expect(entryOf(ok([overlay('x', [set('objects', 'zh.Tank', 'cost.money', 1)]), a]).rules, 'objects', 'zh.Tank').cost.money).toBe(700);
  });

  it('reversed, mul then set gives 700 (990 then replaced)', () => {
    expect(entryOf(ok([b, a]).rules, 'objects', 'zh.Tank').cost.money).toBe(700);
  });

  it('trace steps are listed in stack order with each overlay and patch', () => {
    const t = ok([a, b]).trace.get(traceKey('objects', 'zh.Tank', 'cost.money'));
    expect(t?.base).toBe(900);
    expect(t?.steps.map((s) => `${s.overlay}#${s.patch} ${s.op} ${s.before}->${s.after}`)).toEqual(['a#0 set 900->700', 'b#0 mul 700->770']);
    expect(t?.result).toBe(770);
  });

  it('duplicate overlay ids are an error on the second', () => {
    const [e] = errors([a, { ...b, id: 'a' }]);
    expect(e).toEqual({ severity: 'error', code: 'duplicate-overlay', overlay: 'a', patch: null, at: 'id', message: 'the overlay id "a" appears twice in the stack' });
  });

  it('a structurally invalid overlay rejects the stack with validateOverlay\'s issues', () => {
    const bad = overlay('bad', [{ op: 'mul', kind: 'objects', entry: 'zh.Tank', path: 'cost.money', value: 'x' } as never]);
    expect(errors([a, bad])[0]).toMatchObject({ code: 'not-a-number', overlay: 'bad', patch: 0 });
  });

  it('repeated-path inside one overlay is a warning and both patches apply in order', () => {
    const r = ok([overlay('r', [set('objects', 'zh.Tank', 'cost.money', 1), set('objects', 'zh.Tank', 'cost.money', 2)])]);
    expect(entryOf(r.rules, 'objects', 'zh.Tank').cost.money).toBe(2);
    expect(r.warnings.map((w) => w.code)).toEqual(['repeated-path']);
  });
});

describe('overlay.path', () => {
  it('weaponSets[key=playerUpgrade] patches the second set', () => {
    const r = ok([overlay('o', [set('objects', 'zh.Tank', 'weaponSets[key=playerUpgrade].weapons[slot=primary].ref', 'zh.MissileGun')])]);
    const sets = entryOf(r.rules, 'objects', 'zh.Tank').weaponSets;
    expect(sets.map((s: Doc) => [s.key, s.weapons[0].ref])).toEqual([['', 'zh.TankGun'], ['playerUpgrade', 'zh.MissileGun']]);
  });

  it('the empty key is the default set, wherever it sits in the array (first in zh.Tank, second in zh.Tank2)', () => {
    const r = ok([overlay('o', [
      set('objects', 'zh.Tank', 'weaponSets[key=].weapons[slot=primary].ref', 'zh.MissileGun'), set('objects', 'zh.Tank2', 'weaponSets[key=].weapons[slot=primary].ref', 'zh.MissileGun'),
    ])]);
    expect(entryOf(r.rules, 'objects', 'zh.Tank').weaponSets.map((s: Doc) => s.weapons[0].ref)).toEqual(['zh.MissileGun', 'zh.UpgradedGun']);
    expect(entryOf(r.rules, 'objects', 'zh.Tank2').weaponSets.map((s: Doc) => s.weapons[0].ref)).toEqual(['zh.UpgradedGun', 'zh.MissileGun']);
  });

  it('multi-key selectors: weapons bonuses are addressed by condition and field', () => {
    const r = ok([overlay('o', [mul('weapons', 'zh.TankGun', 'bonuses[condition=playerUpgrade,field=damage].percent', 2)])]);
    expect(entryOf(r.rules, 'weapons', 'zh.TankGun').bonuses[0].percent).toBe(250);
    expect(errors([overlay('o', [mul('weapons', 'zh.TankGun', 'bonuses[condition=playerUpgrade,field=range].percent', 2)])])[0]).toMatchObject({ code: 'no-such-item' });
  });

  it('armorSets and locomotorSets are keyed, and a value with an escaped character selects its item', () => {
    const r = ok([overlay('o', [set('objects', 'zh.Tank', 'armorSets[key=playerUpgrade].armor', 'zh.LightArmor'), mul('objects', 'zh.Tank2', 'vision.range', 2)])]);
    expect(entryOf(r.rules, 'objects', 'zh.Tank').armorSets[1].armor).toBe('zh.LightArmor');
    expect(entryOf(r.rules, 'objects', 'zh.Tank2').vision.range).toBe(300);
    const base = overlayDocs();
    entryOf(base, 'objects', 'zh.Tank').components[0].key = 'Tag[1],x';
    const path = `components${selectorText([['key', 'Tag[1],x']])}.config.maxHealth`;
    expect(path).toBe('components[key=Tag[1\\]\\,x].config.maxHealth');
    const e = ok([overlay('o', [set('objects', 'zh.Tank', path, 7)])], base);
    expect(entryOf(e.rules, 'objects', 'zh.Tank').components[0].config.maxHealth).toBe(7);
  });

  it('two items with the same key are ambiguous-key (a corrupt base)', () => {
    const base = overlayDocs();
    entryOf(base, 'objects', 'zh.Tank').weaponSets[1].key = '';
    expect(errors([overlay('o', [set('objects', 'zh.Tank', 'weaponSets[key=].weapons[slot=primary].ref', 'zh.TankGun')])], base)[0]).toMatchObject({ code: 'ambiguous-key', at: 'patches[0].path' });
  });
});

describe('overlay.clone', () => {
  const gun = 'ov.TankGun_MOD_Tank';
  const prep = [clone('weapons', gun, 'zh.TankGun')];

  it('copies the entry under the new id and later patches address it; the source is untouched', () => {
    const r = ok([overlay('o', [...prep, set('weapons', gun, 'damage.primary', 90), set('objects', 'zh.Tank', 'weaponSets[key=].weapons[slot=primary].ref', gun)])]);
    expect(entryOf(r.rules, 'weapons', gun)).toMatchObject({ id: gun, range: 150, damage: { primary: 90 } });
    expect(entryOf(r.rules, 'weapons', 'zh.TankGun').damage.primary).toBe(60);
    expect(r.rules.weapons?.entries.map((e) => (e as Doc).id)).toEqual(['ov.TankGun_MOD_Tank', 'zh.MissileGun', 'zh.TankGun', 'zh.UpgradedGun']); // sorted
    expect(r.touched.get('weapons')).toEqual(new Set([gun]));
    expect(r.touched.get('objects')).toEqual(new Set(['zh.Tank']));
    const t = r.trace.get(traceKey('weapons', gun, 'damage.primary'));
    expect(t).toMatchObject({ base: undefined, clonedFrom: 'zh.TankGun', result: 90 });
    expect(t?.steps[0]).toMatchObject({ before: 60, after: 90 });
  });

  it('clone after mul carries the earlier change (the effective entry, not the base)', () => {
    const r = ok([overlay('o', [mul('weapons', 'zh.TankGun', 'range', 2), ...prep])]);
    expect(entryOf(r.rules, 'weapons', gun).range).toBe(300);
    expect(entryOf(r.rules, 'weapons', 'zh.TankGun').range).toBe(300);
  });

  it('a patch after the clone changes the clone only', () => {
    const r = ok([overlay('o', [...prep, mul('weapons', gun, 'range', 2)])]);
    expect(entryOf(r.rules, 'weapons', gun).range).toBe(300);
    expect(entryOf(r.rules, 'weapons', 'zh.TankGun').range).toBe(150);
  });

  it('a second overlay that clones the same thing reuses it (clone-reused) and stacks', () => {
    const r = ok([overlay('a', [...prep, set('weapons', gun, 'damage.primary', 90)]), overlay('b', [...prep, mul('weapons', gun, 'range', 2)])]);
    expect(entryOf(r.rules, 'weapons', gun)).toMatchObject({ range: 300, damage: { primary: 90 } });
    expect(r.warnings).toEqual([expect.objectContaining({ severity: 'warning', code: 'clone-reused', overlay: 'b', patch: 0, at: 'patches[0].entry', entry: gun })]);
  });

  it('cloning a different source onto a clone id is clone-exists', () => {
    expect(errors([overlay('o', [...prep, clone('weapons', gun, 'zh.MissileGun')])])[0]).toMatchObject({ code: 'clone-exists', patch: 1 });
  });

  it('armours, locomotors and objects clone too (a cloned object is a new entry with its own id)', () => {
    const r = ok([overlay('o', [clone('armors', 'ov.A', 'zh.TankArmor'), clone('locomotors', 'ov.L', 'zh.TankLoco'), clone('objects', 'ov.T', 'zh.Tank')])]);
    expect(entryOf(r.rules, 'armors', 'ov.A').damagePercent).toEqual(entryOf(r.rules, 'armors', 'zh.TankArmor').damagePercent);
    expect(entryOf(r.rules, 'locomotors', 'ov.L').id).toBe('ov.L');
    expect(entryOf(r.rules, 'objects', 'ov.T').id).toBe('ov.T');
  });

  it('a clone is an independent deep copy (no shared nested objects with the source)', () => {
    const r = ok([overlay('o', [...prep])]);
    expect(entryOf(r.rules, 'weapons', gun).damage).not.toBe(entryOf(r.rules, 'weapons', 'zh.TankGun').damage);
  });
});

describe('overlay.targets', () => {
  it('^2 is refused on a gen.rules/3 ruleset, naming the overlay and the range', () => {
    const [e] = errors([overlay('old', [], { targets: { pack: 'x', schema: '^2' } })]);
    expect(e).toEqual({
      severity: 'error', code: 'targets-mismatch', overlay: 'old', patch: null, at: 'targets.schema',
      message: 'the overlay targets "^2", the ruleset is gen.rules/3',
    });
  });

  it('^3, >=2 and "2 - 3" are accepted on schema 3', () => {
    for (const schema of ['^3', '3', '>=2', '2 - 3', '2 || 3']) expect(applyOverlays(overlayDocs(), [overlay('o', [], { targets: { pack: 'x', schema } })]).ok, schema).toBe(true);
  });

  it('the schema number is read from the files', () => {
    const base = overlayDocs();
    const v2 = Object.fromEntries(Object.entries(base).map(([k, f]) => [k, { ...f, schema: 'gen.rules/2' }]));
    expect(applyOverlays(v2, [overlay('o', [], { targets: { pack: 'x', schema: '^3' } })].map((x) => x)).ok).toBe(false);
    expect(applyOverlays(v2, [overlay('o', [], { targets: { pack: 'x', schema: '^2' } })]).ok).toBe(true);
  });
});

describe('overlay.migrate', () => {
  const doc = (schema: string, patches: OverlayV1['patches'] = []): OverlayV1 => overlay('m', patches, { targets: { pack: 'zh-rules', schema } });

  it('a document that already matches is returned as it is, not migrated', () => {
    const d = doc('^3');
    expect(migrateOverlay(d, 3)).toEqual({ doc: d, migrated: false });
  });

  it('a schema bump that moves no touched path only widens targets', () => {
    const r = migrateOverlay(doc('^2', [set('objects', 'zh.Tank', 'cost.money', 1)]), 3);
    expect(r).toEqual({ doc: doc('^3', [set('objects', 'zh.Tank', 'cost.money', 1)]), migrated: true });
  });

  it('a document for a LATER schema cannot be carried back', () => {
    const r = migrateOverlay(doc('>=4'), 3);
    expect(r).toEqual({ error: expect.objectContaining({ code: 'targets-mismatch', overlay: 'm', patch: null, at: 'targets.schema' }) });
  });

  it('a malformed range is the targets issue with the overlay id filled in', () => {
    expect(migrateOverlay(doc('~2'), 3)).toEqual({ error: expect.objectContaining({ code: 'bad-document', overlay: 'm', at: 'targets.schema' }) });
  });

  it('moved paths are rewritten, keeping the selectors in order', () => {
    const moved: MovedPath[] = [{ schema: 4, kind: 'objects', from: 'weaponSets[].weapons[].ref', to: 'weaponSets[].slots[].weapon' }];
    const d = doc('^3', [set('objects', 'zh.Tank', 'weaponSets[key=].weapons[slot=primary].ref', 'x'), set('objects', 'zh.Tank', 'cost.money', 1), set('weapons', 'zh.G', 'weaponSets', 1)]);
    const r = migrateOverlay(d, 4, moved);
    expect(r).toEqual({
      migrated: true,
      doc: doc('^4', [set('objects', 'zh.Tank', 'weaponSets[key=].slots[slot=primary].weapon', 'x'), set('objects', 'zh.Tank', 'cost.money', 1), set('weapons', 'zh.G', 'weaponSets', 1)]),
    });
    // a bump the overlay already targets does not rewrite it again
    expect(migrateOverlay(doc('^4', d.patches), 4, moved)).toEqual({ doc: doc('^4', d.patches), migrated: false });
  });
});

describe('overlay.stackHash', () => {
  it('is 8 hex digits, defined for the empty stack, and covers labels', () => {
    const o = overlay('a', [set('objects', 'zh.Tank', 'cost.money', 1)]);
    expect(stackHash([])).toMatch(/^[0-9a-f]{8}$/);
    expect(stackHash([o])).toMatch(/^[0-9a-f]{8}$/);
    expect(stackHash([o])).toBe(stackHash([JSON.parse(JSON.stringify(o))]));
    expect(stackHash([o])).not.toBe(stackHash([{ ...o, label: 'other' }]));
    expect(stackHash([o])).not.toBe(stackHash([]));
    // key order does not matter
    expect(stackHash([{ patches: o.patches, label: o.label, id: o.id, targets: o.targets, schema: o.schema }])).toBe(stackHash([o]));
  });

  it('FNV-1a 32 of the canonical JSON: [] hashes the two bytes "[]"', () => {
    // FNV-1a over '[' (0x5b) then ']' (0x5d)
    let h = 0x811c9dc5;
    for (const c of [0x5b, 0x5d]) h = Math.imul(h ^ c, 0x01000193) >>> 0;
    expect(stackHash([])).toBe(h.toString(16).padStart(8, '0'));
  });
});
