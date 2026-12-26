// The live-field registry (M7 phase 0, plan 7.3): the whitelist of fields an `overlay.apply` may change in a running game.
// WP-A adds one pickup test per row to tests/content/live.test.ts; these tests pin the table itself.
import { describe, expect, it } from 'vitest';
import { FIELDS, RULES_KINDS_V3 } from '@threat-command/packs';
import { LIVE_FIELDS, classifyClone, classifyLiveField, classifyLivePath } from '../../src';

describe('live fields', () => {
  it('lists the 38 rows of plan 7.3, the 2 of plan 5.11 of Milestone 6b and the GLA milestone row gameData.maxTunnelCapacity, each (kind, pattern) once', () => {
    expect(LIVE_FIELDS).toHaveLength(41);
    expect(new Set(LIVE_FIELDS.map((r) => `${r.kind}|${r.pattern}`)).size).toBe(41);
    const per = (kind: string): number => LIVE_FIELDS.filter((r) => r.kind === kind).length;
    expect([per('weapons'), per('armors'), per('locomotors'), per('objects'), per('sciences'), per('specialPowers'), per('gameData')]).toEqual([16, 1, 10, 11, 1, 1, 1]);
    expect(LIVE_FIELDS.every((r) => RULES_KINDS_V3.includes(r.kind as never) && r.pickup.length > 0)).toBe(true);
  });

  it('every row names a field the ruleset has', () => {
    const shapes: Record<string, string> = { weapons: 'weaponEntry', locomotors: 'locomotorEntry', objects: 'objectEntryV3', sciences: 'scienceEntry', specialPowers: 'specialPowerEntryV4', gameData: 'gameDataEntryV5' };
    const topLevel = (kind: string): string[] => Object.keys(FIELDS[shapes[kind] as keyof typeof FIELDS] ?? {});
    for (const row of LIVE_FIELDS) {
      if (row.kind === 'armors') continue; // damagePercent.* is a record keyed by damage type
      const first = row.pattern.split('.')[0]?.replace('[]', '') as string;
      expect(topLevel(row.kind), `${row.kind} ${row.pattern}`).toContain(first);
    }
  });

  it('plan 7.3 policies: weapons, armours, locomotors, cost, vision and experience are live; body health is newObjects', () => {
    const live: [string, string][] = [
      ['weapons', 'damage.primary'], ['weapons', 'damage.secondaryRadius'], ['weapons', 'range'], ['weapons', 'minRange'], ['weapons', 'delayBetweenShotsMs.min'],
      ['weapons', 'delayBetweenShotsMs.max'], ['weapons', 'clipSize'], ['weapons', 'clipReloadMs'], ['weapons', 'autoReloadWhenIdleMs'], ['weapons', 'preAttackDelayMs'],
      ['weapons', 'projectileSpeed'], ['weapons', 'scatter.radius'], ['weapons', 'scatter.vsInfantry'], ['weapons', 'bonuses[].percent'],
      ['armors', 'damagePercent.armorPiercing'], ['armors', 'damagePercent.flame'],
      ['locomotors', 'speed'], ['locomotors', 'speedDamaged'], ['locomotors', 'minSpeed'], ['locomotors', 'acceleration'], ['locomotors', 'accelerationDamaged'], ['locomotors', 'braking'],
      ['locomotors', 'turnRateDegPerSec'], ['locomotors', 'turnRateDamagedDegPerSec'], ['locomotors', 'lift'], ['locomotors', 'liftDamaged'],
      ['objects', 'cost.money'], ['objects', 'cost.buildTimeSec'], ['objects', 'vision.range'], ['objects', 'vision.shroudClearRange'], ['objects', 'experience.value'], ['objects', 'experience.required'],
      ['objects', 'weaponSets[].weapons[].ref'], ['objects', 'armorSets[].armor'], ['objects', 'locomotorSets[].refs'],
    ];
    for (const [kind, pattern] of live) expect(classifyLiveField(kind, pattern), `${kind} ${pattern}`).toBe('live');
    for (const pattern of ['components[].config.maxHealth', 'components[].config.initialHealth']) expect(classifyLiveField('objects', pattern), pattern).toBe('newObjects');
    // Milestone 6b: the kernel reads the science and power definitions when it needs them
    expect(classifyLiveField('sciences', 'purchaseCost')).toBe('live');
    expect(classifyLiveField('specialPowers', 'reloadMs')).toBe('live');
  });

  it('everything not listed is restart, among them the plan\'s own examples', () => {
    for (const [kind, pattern] of [
      ['objects', 'geometry.majorRadius'], ['objects', 'kinds'], ['objects', 'transportSlots'], ['objects', 'crush.crushableLevel'], ['objects', 'energy.production'], ['objects', 'weaponSets'],
      ['objects', 'weaponSets[].weapons'], ['objects', 'components'], ['objects', 'components[].config.turrets[].turnRateDegPerSec'], ['objects', 'cost.refund'], ['objects', 'id'],
      ['weapons', 'projectile'], ['weapons', 'damage.type'], ['weapons', 'targets'], ['weapons', 'bonuses'], ['locomotors', 'surfaces'], ['locomotors', 'appearance'],
      ['armors', 'damagePercent'], ['armors', 'damagePercent.a.b'], ['upgrades', 'cost.money'], ['gameData', 'gravity'], ['sciences', 'prerequisites'], ['sciences', 'grantable'], ['specialPowers', 'requiredScience'], ['specialPowers', 'sharedSyncedTimer'], ['specialPowers', 'radiusCursorRadius'], ['weapons', 'speed'], ['objects', 'range'],
    ] as const) expect(classifyLiveField(kind, pattern), `${kind} ${pattern}`).toBe('restart');
  });

  it('the body rows cover body components only', () => {
    expect(classifyLiveField('objects', 'components[].config.maxHealth', 'body.active')).toBe('newObjects');
    expect(classifyLiveField('objects', 'components[].config.maxHealth', 'body.structure')).toBe('newObjects');
    expect(classifyLiveField('objects', 'components[].config.maxHealth', 'ai.basic')).toBe('restart');
    expect(classifyLiveField('objects', 'components[].config.maxHealth')).toBe('newObjects'); // type unknown to the caller (the catalogue): the pattern decides
    expect(classifyLiveField('objects', 'cost.money', 'ai.basic')).toBe('live'); // componentType only matters for component paths
  });

  it('classifyLivePath parses a path as written; a path that does not parse is restart', () => {
    expect(classifyLivePath('objects', 'weaponSets[key=].weapons[slot=primary].ref')).toBe('live');
    expect(classifyLivePath('objects', 'components[key=ModuleTag_02].config.maxHealth', 'body.active')).toBe('newObjects');
    expect(classifyLivePath('objects', 'components[key=ModuleTag_02].config.maxHealth', 'ai.basic')).toBe('restart');
    expect(classifyLivePath('weapons', 'bonuses[condition=veteran,field=damage].percent')).toBe('live');
    expect(classifyLivePath('weapons', 'bonuses[condition=veteran,field=damage]')).toBe('restart');
    expect(classifyLivePath('weapons', 'damage.')).toBe('restart');
    expect(classifyLivePath('weapons', '')).toBe('restart');
  });

  it('a clone is live for weapons, armours and locomotors, restart for objects and the rest', () => {
    expect(['weapons', 'armors', 'locomotors', 'objects', 'upgrades'].map(classifyClone)).toEqual(['live', 'live', 'live', 'restart', 'restart']);
  });
});
