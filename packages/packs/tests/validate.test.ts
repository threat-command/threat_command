import { describe, expect, it } from 'vitest';
import {
  isSafePackPath, validateBindings, validateImportReport, validatePackManifest, validateUnits, validateVisualStates,
  type ValidationResult,
} from '../src/validate';
import { bindings, clone, importReport, manifest, units, visualStates } from './samples';

type Doc = Record<string, any>;

/** Applies `mutate` to a clone of the valid sample and returns the validation result. */
function check(validate: (v: unknown) => ValidationResult<unknown>, valid: () => unknown, mutate: (d: Doc) => void): ValidationResult<unknown> {
  const doc = clone(valid()) as Doc;
  mutate(doc);
  return validate(doc);
}

function expectRejected(result: ValidationResult<unknown>, path: string, messagePart?: string): void {
  expect(result.ok).toBe(false);
  const hit = result.errors.find((e) => e.path === path);
  expect(hit, `errors: ${JSON.stringify(result.errors)}`).toBeDefined();
  if (messagePart) expect(hit?.message).toContain(messagePart);
}

describe('validatePackManifest', () => {
  it('accepts a valid manifest', () => {
    expect(validatePackManifest(manifest())).toMatchObject({ ok: true, errors: [] });
  });
  it('rejects a missing schema key', () => {
    expectRejected(check(validatePackManifest, manifest, (d) => delete d.schema), '$.schema', 'missing required key');
  });
  it('rejects a wrong schema version', () => {
    expectRejected(check(validatePackManifest, manifest, (d) => (d.schema = 'gen.pack/1')), '$.schema');
  });
  it('rejects an unknown kind (enum)', () => {
    expectRejected(check(validatePackManifest, manifest, (d) => (d.kind = 'mod')), '$.kind');
  });
  it('rejects a dependency without a version', () => {
    expectRejected(check(validatePackManifest, manifest, (d) => delete d.dependencies[0].version), '$.dependencies[0].version');
  });
  it('rejects unknown keys', () => {
    expectRejected(check(validatePackManifest, manifest, (d) => (d.extra = 1)), '$.extra', 'unknown key');
  });
  it('rejects a non-object', () => {
    expect(validatePackManifest(null).ok).toBe(false);
    expect(validatePackManifest([]).ok).toBe(false);
  });
});

describe('validateUnits', () => {
  it('accepts a valid units file', () => {
    expect(validateUnits(units())).toMatchObject({ ok: true });
  });
  it('rejects a unit whose general is not a listed faction', () => {
    expectRejected(check(validateUnits, units, (d) => (d.units[0].general = 'zh.Nope')), '$.units[0].general', 'unknown faction id');
  });
  it('rejects duplicate unit ids', () => {
    expectRejected(check(validateUnits, units, (d) => (d.units[1].id = d.units[0].id)), '$.units', 'duplicate unit id');
  });
  it('rejects duplicate faction ids', () => {
    expectRejected(check(validateUnits, units, (d) => (d.factions[1].id = d.factions[0].id)), '$.factions', 'duplicate faction id');
  });
  it('rejects a non-boolean isBase', () => {
    expectRejected(check(validateUnits, units, (d) => (d.factions[0].isBase = 'yes')), '$.factions[0].isBase');
  });
  it('rejects kinds that are not strings', () => {
    expectRejected(check(validateUnits, units, (d) => (d.units[0].kinds = [1])), '$.units[0].kinds[0]');
  });
  it('accepts a null label and rejects a missing label', () => {
    expect(check(validateUnits, units, (d) => (d.units[0].label = null)).ok).toBe(true);
    expectRejected(check(validateUnits, units, (d) => delete d.units[0].label), '$.units[0].label', 'missing required key');
  });
});

describe('validateBindings', () => {
  it('accepts valid bindings', () => {
    expect(validateBindings(bindings())).toMatchObject({ ok: true });
  });
  it('rejects a traversal path', () => {
    const r = check(validateBindings, bindings, (d) => (d.bindings['zh.AmericaTankCrusader'].visualStates = '../x.json'));
    expectRejected(r, '$.bindings["zh.AmericaTankCrusader"].visualStates', 'not a safe pack path');
  });
  it('rejects an absolute path', () => {
    const r = check(validateBindings, bindings, (d) => (d.bindings['zh.AmericaTankCrusader'].visualStates = '/etc/passwd'));
    expect(r.ok).toBe(false);
  });
  it('rejects a binding without visualStates', () => {
    const r = check(validateBindings, bindings, (d) => (d.bindings['zh.AmericaTankCrusader'] = {}));
    expectRejected(r, '$.bindings["zh.AmericaTankCrusader"].visualStates', 'missing required key');
  });
});

describe('validateVisualStates', () => {
  it('accepts a valid visual-states file', () => {
    const r = validateVisualStates(visualStates());
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });
  it('rejects a missing schema key', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => delete d.schema), '$.schema');
  });
  it('rejects an animation mode outside the enum', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].animationMode = 'LOOP')), '$.parts[0].states[0].animationMode');
  });
  it('rejects hiddenNodes that are not sorted', () => {
    const r = check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].hiddenNodes = ['B', 'A']));
    expectRejected(r, '$.parts[0].states[0].hiddenNodes', 'sorted');
  });
  it('rejects duplicate hiddenNodes', () => {
    const r = check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].hiddenNodes = ['A', 'A']));
    expectRejected(r, '$.parts[0].states[0].hiddenNodes[1]', 'duplicate');
  });
  it('rejects unsorted hiddenNodes inside a transition', () => {
    const r = check(validateVisualStates, visualStates, (d) => (d.parts[0].transitions[0].hiddenNodes = ['z', 'a']));
    expectRejected(r, '$.parts[0].transitions[0].hiddenNodes', 'sorted');
  });
  it('rejects an empty conditions array', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].conditions = [])), '$.parts[0].states[0].conditions');
  });
  it('rejects a model path that escapes the pack', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].model = '../models/x.glb')), '$.parts[0].states[0].model', 'safe pack path');
  });
  it('rejects a defaultState out of range', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[0].defaultState = 2)), '$.parts[0].defaultState', 'out of range');
  });
  it('rejects a model part with no states', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => { d.parts[1].states = []; }), '$.parts[1].states', 'at least one state');
  });
  it('rejects an attachTo that names no part', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[1].attachTo.part = 'nope')), '$.parts[1].attachTo.part', 'no part with key');
  });
  it('rejects a part attached to itself', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[1].attachTo.part = 'ModuleTag_02')), '$.parts[1].attachTo.part', 'itself');
  });
  it('rejects duplicate part keys', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[1].key = 'ModuleTag_01')), '$.parts', 'duplicate part key');
  });
  it('rejects a speedRange with min above max', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].speedRange = [2, 1])), '$.parts[0].states[0].speedRange');
  });
  it('rejects a turret slot outside the enum', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].turrets[0].slot = 'left')), '$.parts[0].states[0].turrets[0].slot');
  });
  it('rejects a renderer outside the enum', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[0].renderer = 'mesh')), '$.parts[0].renderer');
  });
  it('rejects a negative distanceCovered', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].animations[0].distanceCovered = -1)), '$.parts[0].states[0].animations[0].distanceCovered');
  });
  it('rejects an animation clip that is empty', () => {
    expectRejected(check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].animations[0].clip = '')), '$.parts[0].states[0].animations[0].clip');
  });
  it('accepts a null animation asset (unresolved clip)', () => {
    expect(check(validateVisualStates, visualStates, (d) => (d.parts[0].states[0].animations[0].asset = null)).ok).toBe(true);
  });
  it('reports every problem in one pass', () => {
    const r = check(validateVisualStates, visualStates, (d) => { d.parts[0].renderer = 'x'; d.parts[0].states[0].hiddenNodes = ['b', 'a']; delete d.warnings; });
    expect(r.errors.length).toBe(3);
  });
});

describe('validateImportReport', () => {
  it('accepts a valid report', () => {
    expect(validateImportReport(importReport())).toMatchObject({ ok: true });
  });
  it('rejects a file status outside the enum', () => {
    expectRejected(check(validateImportReport, importReport, (d) => (d.files[0].status = 'bad')), '$.files[0].status');
  });
  it('rejects a non-numeric total', () => {
    expectRejected(check(validateImportReport, importReport, (d) => (d.totals.modelFiles = '2')), '$.totals["modelFiles"]');
  });
  it('rejects a diagnostic without a code', () => {
    expectRejected(check(validateImportReport, importReport, (d) => delete d.files[0].diagnostics[0].code), '$.files[0].diagnostics[0].code');
  });
});

describe('isSafePackPath', () => {
  it.each(['models/a.glb', 'a', 'visual-states/zh.X.json'])('accepts %s', (p) => expect(isSafePackPath(p)).toBe(true));
  it.each(['', '/a', '../a', 'a/../b', 'a//b', './a', 'a\\b', 'C:/a', 'a/', 'http://x/y'])('rejects %j', (p) => expect(isSafePackPath(p)).toBe(false));
  it('rejects non-strings', () => expect(isSafePackPath(5)).toBe(false));
});
