// Name hygiene (plan section 8.1): no Zero Hour spelling leaks into a native field. Walks every native field of
// entries built from enum-heavy INI text and checks that no string looks like an INI constant (SNAKE_CASE or
// ALL_CAPS) and no native object key starts with an upper-case letter. Ids (zh.<name>), component keys (opaque
// module tags), display labels and `unmapped` are exempt.
import { describe, expect, it } from 'vitest';
import type { EntryKind } from '../../../src/rules/contracts';
import * as N from '../../../src/rules/map/names';
import { FIXTURES, OPTS } from './fixtures';
import { runMapper } from './helpers';

/** Fields exempt from the string rule: free text, opaque module tags and verbatim source. */
const EXEMPT_STRING_FIELDS = new Set(['label', 'key']);

interface Finding { path: string; problem: string }

function walk(value: unknown, path: string, out: Finding[], field: string | null): void {
  if (field === 'unmapped') return;
  if (typeof value === 'string') {
    if (field !== null && EXEMPT_STRING_FIELDS.has(field)) return;
    if (value.startsWith('zh.')) return;
    if (/^[A-Z0-9_]{2,}$/.test(value)) out.push({ path, problem: `"${value}" looks like an INI constant` });
    else if (value.includes('_')) out.push({ path, problem: `"${value}" contains an underscore` });
    return;
  }
  if (Array.isArray(value)) { value.forEach((v, i) => walk(v, `${path}[${i}]`, out, field)); return; }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (/^[A-Z]/.test(k)) out.push({ path: `${path}.${k}`, problem: `key "${k}" starts with an upper-case letter` });
      walk(v, `${path}.${k}`, out, k);
    }
  }
}

describe('name hygiene of native fields', () => {
  for (const [kind, text] of FIXTURES) {
    it(`${kind}: no INI constant, underscore or capitalised key outside ids, component keys, labels and unmapped`, () => {
      const r = runMapper(kind, text, OPTS);
      expect(r.diags.filter((d) => d.severity === 'error'), 'the fixture itself is clean').toEqual([]);
      const findings: Finding[] = [];
      walk(r.entry, '$', findings, null);
      expect(findings).toEqual([]);
    });
  }

  it('the fixtures exercise the hard cases: the walk really sees the translated names', () => {
    const o = runMapper<{ armorSets: { conditions: string[] }[]; weaponSets: { conditions: string[] }[]; kinds: string[]; locomotorSets: { set: string }[] }>('object', FIXTURES[0]![1], OPTS).entry;
    expect(o.armorSets[0]!.conditions).toEqual(['crateUpgradeOne', 'secondLife', 'weakVersusBaseDefenses']);
    expect(o.weaponSets[0]!.conditions).toEqual(['crateUpgradeTwo', 'mineClearingDetail', 'vehicleHijack', 'weaponRider2']);
    expect(o.kinds).toEqual(['canAttack', 'commandCenter', 'stealthGarrison', 'mpCountForVictory', 'fsBaseDefense', 'autoRallyPoint']);
    expect(o.locomotorSets.map((s) => s.set)).toEqual(['normalUpgraded', 'freefall']);
  });

  it('every enum or flag value in a native field belongs to its name table (a closed vocabulary)', () => {
    const outside: string[] = [];
    const inTable = (what: string, values: readonly string[], table: { engineNames: readonly string[] }, extra: readonly string[] = []): void => {
      for (const v of values) if (!table.engineNames.includes(v) && !extra.includes(v)) outside.push(`${what}: ${v}`);
    };
    const get = <E>(kind: EntryKind) => runMapper<E>(kind, FIXTURES.find((f) => f[0] === kind)![1], OPTS).entry;

    const o = get<{
      kinds: string[]; category: string; buildable: string; geometry: { shape: string }; armorSets: { conditions: string[] }[];
      weaponSets: { conditions: string[]; weapons: { slot: string }[] }[]; locomotorSets: { set: string }[];
    }>('object');
    inTable('kinds', o.kinds, N.KIND_OF);
    inTable('category', [o.category], N.EDITOR_SORTING, ['aircraft']);
    inTable('buildable', [o.buildable], N.BUILDABLE);
    inTable('geometry.shape', [o.geometry.shape], N.GEOMETRY);
    for (const s of o.armorSets) inTable('armorSets.conditions', s.conditions, N.ARMOR_SET_CONDITIONS);
    for (const s of o.weaponSets) { inTable('weaponSets.conditions', s.conditions, N.WEAPON_SET_CONDITIONS); inTable('weaponSets.slot', s.weapons.map((w) => w.slot), N.WEAPON_SLOTS); }
    inTable('locomotorSets.set', o.locomotorSets.map((s) => s.set), N.LOCOMOTOR_SETS);

    const w = get<{
      damage: { type: string; deathType: string }; autoReload: string; preAttackType: string; radiusDamageAffects: string[]; targets: string[];
      bonuses: { condition: string; field: string }[];
    }>('weapon');
    inTable('damage.type', [w.damage.type], N.DAMAGE_TYPES);
    inTable('damage.deathType', [w.damage.deathType], N.DEATH_TYPES);
    inTable('autoReload', [w.autoReload], N.WEAPON_RELOAD);
    inTable('preAttackType', [w.preAttackType], N.WEAPON_PREFIRE);
    inTable('radiusDamageAffects', w.radiusDamageAffects, N.WEAPON_AFFECTS);
    inTable('targets', w.targets, N.WEAPON_ANTI);
    inTable('bonuses.condition', w.bonuses.map((b) => b.condition), N.WEAPON_BONUS_CONDITIONS);
    inTable('bonuses.field', w.bonuses.map((b) => b.field), N.WEAPON_BONUS_FIELDS);

    inTable('armor.damagePercent', Object.keys(get<{ damagePercent: object }>('armor').damagePercent), N.DAMAGE_TYPES);
    const l = get<{ surfaces: string[]; appearance: string; zAxis: string }>('locomotor');
    inTable('surfaces', l.surfaces, N.LOCOMOTOR_SURFACES);
    inTable('appearance', [l.appearance], N.LOCOMOTOR_APPEARANCES);
    inTable('zAxis', [l.zAxis], N.LOCOMOTOR_Z_BEHAVIORS);
    inTable('upgrade.type', [get<{ type: string }>('upgrade').type], N.UPGRADE_TYPES);
    inTable('specialPower.power', [get<{ power: string }>('specialPower').power], N.SPECIAL_POWERS);
    const c = get<{ action: string; options: string[]; weaponSlot: string }>('command');
    inTable('command.action', [c.action], N.GUI_COMMANDS);
    inTable('command.options', c.options, N.COMMAND_OPTIONS);
    inTable('command.weaponSlot', [c.weaponSlot], N.WEAPON_SLOTS);

    expect(outside).toEqual([]);
  });

  it('the checker flags the leaks it is meant to catch', () => {
    const found: Finding[] = [];
    walk({ a: 'CRATEUPGRADE_ONE', b: ['small_arms'], C: 1, d: { e: 'ARMOR_PIERCING' }, label: 'A_B', key: 'ModuleTag_01', ref: 'zh.A_B', unmapped: ['X_Y'] }, '$', found, null);
    expect(found.map((f) => f.path).sort()).toEqual(['$.C', '$.a', '$.b[0]', '$.d.e']);
  });
});
