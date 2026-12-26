// M7 live-field registry, WP-A's component configs: every config field of the WP-A components is `restart` (the components copy their configs when they are built), so a stack that
// changes one is refused as a whole. The registry is a whitelist, so a missing row IS the classification; this test pins it so a field cannot become live by accident.
import { describe, expect, it } from 'vitest';
import { classifyLivePath } from '../../src/content/liveFields';

const FIELDS: Record<string, string[]> = {
  'power.spawn': ['upgradeOcls'],
  'power.ability': ['updateModuleStartsAttack'],
  'power.cashHack': ['moneyAmount'],
  'power.spyVision': ['baseDurationTicks', 'maxDurationTicks'],
  'power.cleanupArea': ['maxMoveDistanceFromLocation'],
  'death.powerCompletion': ['specialPower'],
  'ai.deliverPayload': ['doorDelayTicks', 'deliveryDistance', 'dropDelayMs', 'maxAttempts'],
  'container.parachute': ['parachuteOpenDist', 'freeFallDamagePercent'],
  smartBombTargetHoming: ['courseCorrectionScalar'],
  bunkerBuster: ['shockwaveWeapon'],
  weaponBonus: ['bonusConditionType', 'bonusRange'],
  particleUplinkCannon: ['beginChargeTicks', 'beamWidth', 'totalDamagePulses'],
  neutronMissile: ['distanceToTravelBeforeTurning'],
  'slowDeath.neutronMissile': ['blasts'],
  neutronBlast: ['blastRadius'],
  missileLauncherBuilding: ['doorOpenTimeTicks'],
  spectreGunship: ['gunshipOrbitRadius'],
  spectreGunshipDeployment: ['gunshipTemplateName'],
  emp: ['effectRadius', 'startFadeMs'],
  leafletDrop: ['affectRadius'],
};

describe('WP-A component configs are restart-only in the live-field registry', () => {
  for (const [type, fields] of Object.entries(FIELDS)) {
    it(`${type}: ${fields.length} fields`, () => {
      expect(fields.length).toBeGreaterThan(0);
      for (const f of fields) expect(classifyLivePath('objects', `components[0].config.${f}`, type), `${type}.${f}`).toBe('restart');
    });
  }
});
