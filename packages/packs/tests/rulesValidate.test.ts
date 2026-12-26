import { describe, expect, it } from 'vitest';
import type { ValidationResult } from '../src/validate';
import { RULES_KINDS, validateProvenance, validateRulesFile, validateRulesReport, validateSkinUnmapped } from '../src/validateRules';
import type { RulesKindV0 } from '../src/rules';
import { clone, provenance, rulesFile, rulesReport, skinUnmapped } from './samples';

type Doc = Record<string, any>;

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

const objects = (mutate: (d: Doc) => void): ValidationResult<unknown> => check(validateRulesFile, () => rulesFile('objects'), mutate);
/** the second object entry (zh.Tank) */
const tank = (d: Doc): Doc => d.entries[1];

describe('validateRulesFile accepts a valid file of every kind', () => {
  it('has a sample for each of the twelve kinds', () => {
    expect(RULES_KINDS.length).toBe(12);
  });
  for (const kind of RULES_KINDS) {
    it(`${kind}`, () => {
      const file = rulesFile(kind);
      expect(file.entries.length).toBeGreaterThan(0);
      expect(validateRulesFile(file)).toMatchObject({ ok: true, errors: [] });
    });
  }
  it('accepts an empty entry list', () => {
    expect(validateRulesFile({ schema: 'gen.rules/1', kind: 'weapons', entries: [] }).ok).toBe(true);
  });
});

describe('validateRulesFile envelope', () => {
  it('rejects a document that is not an object', () => {
    for (const bad of [undefined, null, [], 'x', 3]) expect(validateRulesFile(bad).ok, String(bad)).toBe(false);
  });
  it('rejects a missing and a wrong schema', () => {
    expectRejected(check(validateRulesFile, () => rulesFile('weapons'), (d) => delete d.schema), '$.schema', 'missing required key');
    expectRejected(check(validateRulesFile, () => rulesFile('weapons'), (d) => (d.schema = 'gen.rules/0')), '$.schema');
  });
  it('rejects an unknown kind', () => {
    expectRejected(check(validateRulesFile, () => rulesFile('weapons'), (d) => (d.kind = 'tanks')), '$.kind');
  });
  it('rejects unknown top-level keys', () => {
    expectRejected(check(validateRulesFile, () => rulesFile('weapons'), (d) => (d.extra = 1)), '$.extra', 'unknown key');
  });
  it('rejects an entry of another kind (a weapon in an objects file)', () => {
    const r = objects((d) => d.entries.push({ ...rulesFile('weapons').entries[0], id: 'zh.Zed' }));
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.path.startsWith('$.entries[2]'))).toBe(true);
  });
  it('rejects ids that are not sorted ascending', () => {
    expectRejected(objects((d) => d.entries.reverse()), '$.entries', 'sorted');
  });
  it('compares ids by UTF-16 code unit, so "zh.B" sorts before "zh.a"', () => {
    const r = check(validateRulesFile, () => rulesFile('objects'), (d) => {
      d.entries[0].id = 'zh.B';
      d.entries[1].id = 'zh.a';
    });
    expect(r.ok).toBe(true);
  });
  it('rejects a duplicate id', () => {
    expectRejected(objects((d) => (d.entries[0].id = d.entries[1].id)), '$.entries[1]', 'duplicate id');
  });
  it('rejects an empty id', () => {
    expectRejected(objects((d) => (tank(d).id = '')), '$.entries[1].id', 'must not be empty');
  });
});

describe('validateRulesFile object entries', () => {
  const E = '$.entries[1]';
  it('rejects a missing key', () => {
    expectRejected(objects((d) => delete tank(d).vision), `${E}.vision`, 'missing required key');
  });
  it('rejects an unknown key', () => {
    expectRejected(objects((d) => (tank(d).power = 1)), `${E}.power`, 'unknown key');
  });
  it('rejects a money that is not an integer, and a string', () => {
    expectRejected(objects((d) => (tank(d).cost.money = 900.5)), `${E}.cost.money`, 'integer');
    expectRejected(objects((d) => (tank(d).cost.money = '900')), `${E}.cost.money`, 'finite number');
  });
  it('rejects a non-finite number', () => {
    expectRejected(objects((d) => (tank(d).cost.buildTimeSec = Number.NaN)), `${E}.cost.buildTimeSec`, 'finite number');
  });
  it('rejects a buildable value outside the list', () => {
    expectRejected(objects((d) => (tank(d).buildable = 'Yes')), `${E}.buildable`);
  });
  it('rejects a geometry shape outside the list', () => {
    expectRejected(objects((d) => (tank(d).geometry.shape = 'SPHERE')), `${E}.geometry.shape`);
  });
  it('rejects experience lists that do not have four levels', () => {
    expectRejected(objects((d) => tank(d).experience.value.pop()), `${E}.experience.value`, 'exactly 4');
  });
  it('rejects null where the field is not nullable', () => {
    expectRejected(objects((d) => (tank(d).faction = null)), `${E}.faction`);
    expectRejected(objects((d) => (tank(d).cost = null)), `${E}.cost`);
  });
  it('accepts null where it is nullable', () => {
    expect(objects((d) => { tank(d).label = null; tank(d).general = null; tank(d).commandSet = null; }).ok).toBe(true);
  });
  it('rejects a prerequisite that is neither shape', () => {
    expectRejected(objects((d) => tank(d).prerequisites.push({ nothing: 1 })), `${E}.prerequisites[2]`, 'expected one of');
  });
  it('rejects a prerequisite with an extra key', () => {
    expectRejected(objects((d) => (tank(d).prerequisites[0].extra = 1)), `${E}.prerequisites[0].extra`, 'unknown key');
  });
  it('rejects an armor set whose key is not its conditions joined by +', () => {
    expectRejected(objects((d) => (tank(d).armorSets[1].key = 'secondLife')), `${E}.armorSets[1].key`, "joined by '+'");
  });
  it('rejects unsorted and duplicate conditions', () => {
    expectRejected(objects((d) => {
      tank(d).weaponSets[0].conditions = ['playerUpgrade', 'carBomb'];
      tank(d).weaponSets[0].key = 'playerUpgrade+carBomb';
    }), `${E}.weaponSets[0].conditions`, 'sorted');
    expectRejected(objects((d) => {
      tank(d).weaponSets[0].conditions = ['carBomb', 'carBomb'];
      tank(d).weaponSets[0].key = 'carBomb+carBomb';
    }), `${E}.weaponSets[0].conditions[1]`, 'duplicate');
  });
  it('accepts a combined key for several conditions', () => {
    expect(objects((d) => {
      tank(d).armorSets[1].conditions = ['playerUpgrade', 'secondLife'];
      tank(d).armorSets[1].key = 'playerUpgrade+secondLife';
    }).ok).toBe(true);
  });
  it('rejects two armor sets with the same key', () => {
    expectRejected(objects((d) => tank(d).armorSets.push(clone(tank(d).armorSets[0]))), `${E}.armorSets`, 'duplicate armor set key');
  });
  it('rejects a weapon in a slot that does not exist, and two weapons in one slot', () => {
    expectRejected(objects((d) => (tank(d).weaponSets[0].weapons[0].slot = 'quaternary')), `${E}.weaponSets[0].weapons[0].slot`);
    expectRejected(objects((d) => tank(d).weaponSets[0].weapons.push({ slot: 'primary', ref: 'zh.Other' })), `${E}.weaponSets[0].weapons`, 'duplicate weapon slot');
  });
  it('rejects a locomotor set name outside the list and a repeated set', () => {
    expectRejected(objects((d) => (tank(d).locomotorSets[0].set = 'SET_NORMAL')), `${E}.locomotorSets[0].set`);
    expectRejected(objects((d) => tank(d).locomotorSets.push({ set: 'normal', refs: [] })), `${E}.locomotorSets`, 'duplicate locomotor set');
  });
  it('rejects repeated component keys', () => {
    expectRejected(objects((d) => (tank(d).components[1].key = tank(d).components[0].key)), `${E}.components`, 'duplicate component key');
  });
  it('rejects component config that is not JSON', () => {
    expectRejected(objects((d) => (tank(d).components[0].config.bad = Number.POSITIVE_INFINITY)), `${E}.components[0].config["bad"]`, 'finite');
  });
  it('accepts nested JSON in component config', () => {
    expect(objects((d) => (tank(d).components[1] = { key: 'ModuleTag_02', type: 'mystery', config: { a: [1, 'x', null, { b: true }] }, unmapped: [] })).ok).toBe(true);
  });
});

describe('unmapped encoding', () => {
  const E = '$.entries[1]';
  it('rejects a line that cannot be a token sequence', () => {
    for (const bad of ['', ' Key value', 'Key  value', 'Key value ', 'Key = value', 'Key\tvalue', 'Key\nvalue']) {
      expectRejected(objects((d) => (tank(d).unmapped = [bad])), `${E}.unmapped[0]`, 'not a source line');
    }
  });
  it('accepts a single-token line', () => {
    expect(objects((d) => (tank(d).unmapped = ['End'])).ok).toBe(true);
  });
  it('rejects a block without a header or with a bad one', () => {
    expectRejected(objects((d) => (tank(d).unmapped = [{ block: '', entries: [] }])), `${E}.unmapped[0].block`, 'must not be empty');
    expectRejected(objects((d) => (tank(d).unmapped = [{ block: 'A  B', entries: [] }])), `${E}.unmapped[0].block`, 'block header');
  });
  it('rejects a block with an unknown key and a missing entries list', () => {
    expectRejected(objects((d) => (tank(d).unmapped = [{ block: 'A', entries: [], extra: 1 }])), `${E}.unmapped[0].extra`, 'unknown key');
    expectRejected(objects((d) => (tank(d).unmapped = [{ block: 'A' }])), `${E}.unmapped[0].entries`, 'missing required key');
  });
  it('checks nested blocks to any depth, with the path of the bad entry', () => {
    expectRejected(
      objects((d) => (tank(d).components[1].unmapped[0].entries[1].entries[0] = 'bad = line')),
      `${E}.components[1].unmapped[0].entries[1].entries[0]`,
      'not a source line',
    );
  });
  it('rejects a number or null among the entries', () => {
    expect(objects((d) => (tank(d).unmapped = [3])).ok).toBe(false);
    expect(objects((d) => (tank(d).unmapped = [null])).ok).toBe(false);
  });
});

describe('validateRulesFile other kinds', () => {
  const run = (kind: RulesKindV0, mutate: (e: Doc) => void): ValidationResult<unknown> =>
    check(validateRulesFile, () => rulesFile(kind), (d) => mutate(d.entries[0]));

  it('weapon: autoReload, preAttackType and bonuses are checked', () => {
    expectRejected(run('weapons', (e) => (e.autoReload = 'RETURN_TO_BASE')), '$.entries[0].autoReload');
    expectRejected(run('weapons', (e) => (e.preAttackType = 'perClipp')), '$.entries[0].preAttackType');
    expectRejected(run('weapons', (e) => delete e.bonuses[0].percent), '$.entries[0].bonuses[0].percent', 'missing required key');
    expectRejected(run('weapons', (e) => (e.delayBetweenShotsMs.max = 1.5)), '$.entries[0].delayBetweenShotsMs.max', 'integer');
  });
  it('armor: damage types must be sorted and numeric', () => {
    expectRejected(run('armors', (e) => (e.damagePercent = { smallArms: 25, crush: 100 })), '$.entries[0].damagePercent', 'sorted');
    expectRejected(run('armors', (e) => (e.damagePercent.crush = '100')), '$.entries[0].damagePercent["crush"]', 'finite number');
  });
  it('locomotor: a missing field is reported', () => {
    expectRejected(run('locomotors', (e) => delete e.turnRateDamagedDegPerSec), '$.entries[0].turnRateDamagedDegPerSec', 'missing required key');
  });
  it('upgrade: type enum and builtin boolean', () => {
    expectRejected(run('upgrades', (e) => (e.type = 'PLAYER')), '$.entries[0].type');
    expectRejected(run('upgrades', (e) => (e.builtin = 'no')), '$.entries[0].builtin', 'boolean');
  });
  it('science and special power: nullable reference fields accept null and reject a number', () => {
    expect(run('specialPowers', (e) => (e.requiredScience = null)).ok).toBe(true);
    expectRejected(run('specialPowers', (e) => (e.requiredScience = 3)), '$.entries[0].requiredScience');
    expectRejected(run('sciences', (e) => (e.prerequisites = [1])), '$.entries[0].prerequisites[0]');
  });
  it('command set: slots must be positive and strictly ascending', () => {
    expectRejected(run('commandSets', (e) => (e.slots[0].slot = 0)), '$.entries[0].slots[0].slot', 'must be >= 1');
    expectRejected(run('commandSets', (e) => (e.slots[1].slot = 1)), '$.entries[0].slots[1].slot', 'strictly ascending');
    expectRejected(run('commandSets', (e) => (e.slots[0].slot = 1.5)), '$.entries[0].slots[0].slot', 'integer');
  });
  it('command: weapon slot is nullable but must be a slot name', () => {
    expect(run('commands', (e) => (e.weaponSlot = 'secondary')).ok).toBe(true);
    expectRejected(run('commands', (e) => (e.weaponSlot = 'SECONDARY')), '$.entries[0].weaponSlot');
  });
  it('object creation list: only id and unmapped', () => {
    expectRejected(run('objectCreationLists', (e) => (e.nuggets = [])), '$.entries[0].nuggets', 'unknown key');
  });
  it('faction: startMoney is an integer and playable a boolean', () => {
    expectRejected(run('factions', (e) => (e.startMoney = 1e3 + 0.5)), '$.entries[0].startMoney', 'integer');
    expectRejected(run('factions', (e) => (e.playable = 1)), '$.entries[0].playable', 'boolean');
  });
});

describe('validateSkinUnmapped', () => {
  it('accepts a valid file', () => {
    expect(validateSkinUnmapped(skinUnmapped())).toMatchObject({ ok: true, errors: [] });
  });
  it('rejects a document that is not an object', () => {
    for (const bad of [undefined, null, []]) expect(validateSkinUnmapped(bad).ok, String(bad)).toBe(false);
  });
  it('rejects a wrong schema and an unknown kind', () => {
    expectRejected(check(validateSkinUnmapped, skinUnmapped, (d) => (d.schema = 'gen.skin-unmapped/1')), '$.schema');
    expectRejected(check(validateSkinUnmapped, skinUnmapped, (d) => (d.entries[0].kind = 'object')), '$.entries[0].kind');
  });
  it('rejects entries out of kind-then-id order and duplicate pairs', () => {
    expectRejected(check(validateSkinUnmapped, skinUnmapped, (d) => d.entries.reverse()), '$.entries[1]', 'sorted by kind');
    expectRejected(check(validateSkinUnmapped, skinUnmapped, (d) => (d.entries[1].id = 'zh.Tank')), '$.entries[1]', 'duplicate entry');
    expectRejected(check(validateSkinUnmapped, skinUnmapped, (d) => { d.entries[0].id = 'zh.TankB'; d.entries[1].id = 'zh.Tank'; }), '$.entries[1]', 'sorted');
  });
  it('checks the verbatim lines', () => {
    expectRejected(check(validateSkinUnmapped, skinUnmapped, (d) => (d.entries[0].entries[0] = 'A = b')), '$.entries[0].entries[0]', 'not a source line');
  });
});

describe('validateProvenance', () => {
  it('accepts a valid file', () => {
    expect(validateProvenance(provenance())).toMatchObject({ ok: true, errors: [] });
  });
  it('rejects a line span that ends before it starts, and line 0', () => {
    expectRejected(check(validateProvenance, provenance, (d) => (d.entries[0].endLine = 5)), '$.entries[0].endLine', 'must be >= line');
    expectRejected(check(validateProvenance, provenance, (d) => (d.entries[0].line = 0)), '$.entries[0].line', 'must be >= 1');
    expectRejected(check(validateProvenance, provenance, (d) => { d.entries[0].line = 0; d.entries[0].endLine = 0; d.entries[0].copiedFrom = 'DefaultUpgrade'; }), '$.entries[0].line', 'must be >= 1');
    expect(check(validateProvenance, provenance, (d) => { d.entries[0].line = 0; d.entries[0].endLine = 0; d.entries[0].copiedFrom = 'builtin'; }).ok).toBe(true);
    expectRejected(check(validateProvenance, provenance, (d) => { d.entries[0].line = -1; d.entries[0].endLine = 0; d.entries[0].copiedFrom = 'builtin'; }), '$.entries[0].line', '>= 0');
  });
  it('rejects a missing copiedFrom key but accepts null', () => {
    expectRejected(check(validateProvenance, provenance, (d) => delete d.entries[0].copiedFrom), '$.entries[0].copiedFrom', 'missing required key');
    expect(check(validateProvenance, provenance, (d) => (d.entries[0].copiedFrom = null)).ok).toBe(true);
  });
  it('rejects unsorted entries and repeated component tags', () => {
    expectRejected(check(validateProvenance, provenance, (d) => d.entries.reverse()), '$.entries[1]', 'sorted by kind');
    expectRejected(check(validateProvenance, provenance, (d) => d.entries[0].components.push(clone(d.entries[0].components[0]))), '$.entries[0].components', 'duplicate component key');
  });
  it('rejects a redefinition site without a line', () => {
    expectRejected(check(validateProvenance, provenance, (d) => delete d.entries[1].redefinedAt[0].line), '$.entries[1].redefinedAt[0].line', 'missing required key');
  });
});

describe('validateRulesReport', () => {
  it('accepts a valid report', () => {
    expect(validateRulesReport(rulesReport())).toMatchObject({ ok: true, errors: [] });
  });
  it('rejects a document that is not an object', () => {
    for (const bad of [undefined, null, 'x']) expect(validateRulesReport(bad).ok, String(bad)).toBe(false);
  });
  it('rejects a non-numeric total and a negative store count', () => {
    expectRejected(check(validateRulesReport, rulesReport, (d) => (d.totals.objects = '2')), '$.totals["objects"]', 'finite number');
    expectRejected(check(validateRulesReport, rulesReport, (d) => (d.byStore[0].native = -1)), '$.byStore[0].native', 'must be >= 0');
  });
  it('rejects a missing generator and an unknown kind in an unresolved reference', () => {
    expectRejected(check(validateRulesReport, rulesReport, (d) => delete d.generator), '$.generator', 'missing required key');
    expectRejected(check(validateRulesReport, rulesReport, (d) => (d.unresolvedRefs[0].kind = 'object')), '$.unresolvedRefs[0].kind');
  });
  it('rejects an unaccounted line without a key', () => {
    expectRejected(check(validateRulesReport, rulesReport, (d) => delete d.unaccounted[0].key), '$.unaccounted[0].key', 'missing required key');
  });
  it('rejects a diagnostic without a code', () => {
    expectRejected(check(validateRulesReport, rulesReport, (d) => (d.diagnostics[0].code = '')), '$.diagnostics[0].code', 'must not be empty');
  });
});
