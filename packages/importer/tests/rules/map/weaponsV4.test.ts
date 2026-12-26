// gen.rules/4 weapon keys WP-C's runtime reads (the stream, the status, the historic bonus, the weapon OCLs and flags): a literal mapped entry for a block that sets them all, the
// EA defaults for a block that sets none, schema 3 leaving them alone, and the spawn descriptor's optional `spawnCountUpgrades`.
import { describe, expect, it } from 'vitest';
import { validateComponentConfigV2 } from '@threat-command/packs/sim';
import { runMapper } from './helpers';

const IDS = { object: ['FlameStream', 'Bullet'], weapon: ['BonusW'], objectCreationList: ['OCL_Fire', 'OCL_Boom'] };

const FULL = `Weapon Flamer
PrimaryDamage = 5
AttackRange = 100
ProjectileStreamName = FlameStream
DamageStatusType = FAERIE_FIRE
HistoricBonusTime = 2000
HistoricBonusRadius = 60
HistoricBonusCount = 4
HistoricBonusWeapon = BonusW
ContinueAttackRange = 35
MissileCallsOnDie = Yes
CapableOfFollowingWaypoints = Yes
FireOCL = OCL_Fire
ProjectileDetonationOCL = OCL_Boom
VeterancyFireOCL = HEROIC OCL_Fire
End
`;

const keysOf = (unmapped: unknown): string[] => (unmapped as (string | { block: string })[]).map((u) => (typeof u === 'string' ? u.split(/[\s=]/)[0]! : u.block));

describe('weapon gen.rules/4 keys', () => {
  it('map to literal values, and the consumed keys leave unmapped (the Veterancy variant stays)', () => {
    const r = runMapper<Record<string, unknown>>('weapon', FULL, { ids: IDS, rulesSchema: 4 });
    expect(r.entry).toMatchObject({
      projectileStreamName: 'zh.FlameStream', damageStatusType: 'faerieFire', historicBonus: { timeMs: 2000, radius: 60, count: 4, weapon: 'zh.BonusW' },
      continueAttackRange: 35, missileCallsOnDie: true, capableOfFollowingWaypoints: true, fireOcl: 'zh.OCL_Fire', projectileDetonationOcl: 'zh.OCL_Boom',
    });
    expect(keysOf(r.entry.unmapped)).toEqual(['VeterancyFireOCL']);
    expect(r.unaccounted).toEqual([]);
  });

  it('a block that sets none gets EA\'s constructor defaults: no stream, no status, no bonus, no OCL', () => {
    const r = runMapper<Record<string, unknown>>('weapon', 'Weapon Plain\nPrimaryDamage = 1\nEnd\n', { ids: IDS, rulesSchema: 4 });
    expect(r.entry).toMatchObject({
      projectileStreamName: null, damageStatusType: null, historicBonus: { timeMs: 0, radius: 0, count: 0, weapon: null },
      continueAttackRange: 0, missileCallsOnDie: false, capableOfFollowingWaypoints: false, fireOcl: null, projectileDetonationOcl: null,
    });
  });

  it('schema 3 does not read them: they stay in unmapped for `migrate-rules --to 4`', () => {
    const r = runMapper<Record<string, unknown>>('weapon', FULL, { ids: IDS, rulesSchema: 3 });
    expect(r.entry).not.toHaveProperty('projectileStreamName');
    expect(keysOf(r.entry.unmapped)).toContain('ProjectileStreamName');
  });
});

describe('spawn.spawnCountUpgrades (M8 Drone Operator hook)', () => {
  const base = {
    slavesHaveFreeWill: false, spawnedRequireSpawner: true, spawnNumber: 2, spawnReplaceDelayMs: 0, spawnTemplates: ['zh.Drone'], oneShot: false, canReclaimOrphans: false,
    aggregateHealth: false, exitByBudding: false, initialBurst: 2,
  };
  it('is optional: absent is valid (every stock object), present is checked, anything else in the config is still refused', () => {
    expect(validateComponentConfigV2('spawn', base).ok).toBe(true);
    expect(validateComponentConfigV2('spawn', { ...base, spawnCountUpgrades: [{ upgrade: 'zh.Upgrade_Drone', add: 2 }] }).ok).toBe(true);
    expect(validateComponentConfigV2('spawn', { ...base, spawnCountUpgrades: [{ upgrade: 'zh.Upgrade_Drone' }] }).ok).toBe(false);
    expect(validateComponentConfigV2('spawn', { ...base, surprise: 1 }).ok).toBe(false);
    expect(validateComponentConfigV2('spawn', { ...base, initialBurst: undefined }).ok).toBe(false);
  });
});
