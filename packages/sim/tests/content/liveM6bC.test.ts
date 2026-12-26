// M7 live-field registry, WP-C's component configs (plan 5.11): every config field of the WP-C components is `restart` (the components copy their configs when they are built), and a
// stack that changes one is refused as a whole. The registry is a whitelist, so a missing row IS the classification; this test pins it so a field cannot become live by accident
// (a `live` row needs a pickup test, `tests/content/live.test.ts`).
import { describe, expect, it } from 'vitest';
import { classifyLivePath } from '../../src/content/liveFields';

const FIELDS: Record<string, string[]> = {
  specialAbility: ['startAbilityRange', 'preparationTimeMs', 'unpackTimeMs', 'packTimeMs', 'persistentPrepTimeMs', 'effectDurationMs', 'effectValue', 'awardXpForTriggering', 'maxSpecialObjects', 'fleeRangeAfterCompletion'],
  stickyBomb: ['offsetZ', 'geometryBasedDamageWeapon'],
  slaved: ['guardMaxRange', 'guardWanderRange', 'attackRange', 'attackWanderRange', 'scoutRange', 'distToTargetToGrantRangeBonus', 'repairRatePerSecond', 'repairWhenBelowHealthPercent', 'repairMinReadyTimeMs'],
  spawn: ['spawnNumber', 'spawnReplaceDelayMs', 'initialBurst', 'spawnCountUpgrades'],
  pointDefenseLaser: ['weapon', 'primaryTargetTypes', 'scanRateMs', 'scanRange', 'predictTargetVelocityFactor'],
  'ai.deployStyle': ['packTimeMs', 'unpackTimeMs', 'turretsMustCenterBeforePacking'],
  'ai.assaultTransport': ['membersGetHealedAtLifeRatio'],
  'ai.chinook': ['numRopes', 'perRopeDelayMinMs', 'perRopeDelayMaxMs', 'rappelSpeed', 'minDropHeight'],
  'death.ejectPilot': ['groundOcl', 'airOcl'],
  pilotFindVehicle: ['scanRateMs', 'scanRange', 'minHealth'],
  poisoned: ['poisonDamageIntervalMs', 'poisonDurationMs'],
  cleanupHazard: ['weaponSlot', 'scanRateMs', 'scanRange'],
  firestormDynamicGeometryInfo: ['initialDelayMs', 'initialMajorRadius', 'finalMajorRadius', 'transitionTimeMs', 'delayBetweenDamageFramesMs', 'damageAmount'],
  'ai.hackInternet': ['unpackTimeMs', 'packTimeMs', 'cashUpdateDelayMs', 'regularCashAmount', 'xpPerCashUpdate'],
  'container.internetHack': ['healthRegenPercentPerSec', 'goAggressiveOnExit'],
};

describe('WP-C component configs are restart-only in the live-field registry', () => {
  for (const [type, fields] of Object.entries(FIELDS)) {
    it(`${type}: ${fields.length} fields`, () => {
      expect(fields.length).toBeGreaterThan(0);
      for (const f of fields) expect(classifyLivePath('objects', `components[0].config.${f}`, type), `${type}.${f}`).toBe('restart');
    });
  }
});
