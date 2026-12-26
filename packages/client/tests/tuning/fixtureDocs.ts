// A tiny hand-written `gen.rules/3`-shaped ruleset for the tuning tests (synthetic: the shapes of docs/formats/ruleset.md with made-up
// entries, no game data). Three objects share things the way stock data does: the Crusader's gun is also the light tank's, the tank
// armour is shared, the Humvee has two weapon sets and three slots, and a creation list "fires" the Humvee's missile.

import type { OverlayV1, RulesDocs } from '@threat-command/packs';

const weaponSet = (key: string, weapons: [string, string][]) => ({ key, conditions: key === '' ? [] : [key], weapons: weapons.map(([slot, ref]) => ({ slot, ref })), shareReloadTime: false, lockSharedAcrossSets: false, unmapped: [] });
const body = (hp: number) => ({ key: 'ModuleTag_02', type: 'body.active', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: hp * 2 }, unmapped: [] });
const weapon = (id: string, damage: number, range: number, delay: number, extra: Record<string, unknown> = {}) => ({
  id, damage: { primary: damage, primaryRadius: 5, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range, minRange: 0, projectile: null, projectileSpeed: 400,
  delayBetweenShotsMs: { min: delay, max: delay }, clipSize: 0, clipReloadMs: 0, autoReload: 'yes', preAttackDelayMs: 0, bonuses: [], scatter: { radius: 0, vsInfantry: 10, targetScalar: 0, targets: [] },
  autoReloadWhenIdleMs: 0, unmapped: [], ...extra,
});
const locomotor = (id: string, speed: number) => ({ id, surfaces: ['ground'], speed, speedDamaged: speed - 5, minSpeed: 0, minTurnSpeed: 0, acceleration: 1000, accelerationDamaged: 1000, braking: 1000, lift: 0, liftDamaged: 0, turnRateDegPerSec: 180, turnRateDamagedDegPerSec: 180, unmapped: [] });

export function fixtureDocs(): RulesDocs {
  return {
    objects: {
      schema: 'gen.rules/3',
      entries: [
        {
          id: 'zh.AmericaTankCrusader', label: 'Crusader', faction: 'usa', cost: { money: 900, buildTimeSec: 10, refund: 0 }, vision: { range: 150, shroudClearRange: 300, revealToAllRange: -1 },
          geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 },
          weaponSets: [weaponSet('', [['primary', 'zh.CrusaderTankGun']])],
          armorSets: [{ key: '', conditions: [], armor: 'zh.TankArmor' }],
          locomotorSets: [{ set: 'normal', refs: ['zh.CrusaderLocomotor'] }],
          components: [body(480), { key: 'ModuleTag_04', type: 'physics', config: { mass: 50 }, unmapped: [] }],
        },
        {
          id: 'zh.GLALightTank', label: 'Scorpion', faction: 'gla', cost: { money: 600, buildTimeSec: 8, refund: 0 }, vision: { range: 150, shroudClearRange: 300, revealToAllRange: -1 },
          weaponSets: [weaponSet('', [['primary', 'zh.CrusaderTankGun']])],
          armorSets: [{ key: '', conditions: [], armor: 'zh.TankArmor' }],
          locomotorSets: [{ set: 'normal', refs: ['zh.ScorpionLocomotor'] }],
          components: [body(300)],
        },
        {
          id: 'zh.AmericaVehicleHumvee', label: 'Humvee', faction: 'usa', cost: { money: 700, buildTimeSec: 8, refund: 0 }, vision: { range: 150, shroudClearRange: 300, revealToAllRange: -1 },
          weaponSets: [weaponSet('', [['primary', 'zh.HumveeGun'], ['secondary', 'zh.HumveeMissileWeaponAirDummy']]), weaponSet('playerUpgrade', [['primary', 'zh.HumveeGun'], ['secondary', 'zh.HumveeMissileWeapon']])],
          armorSets: [{ key: '', conditions: [], armor: 'zh.HumveeArmor' }],
          locomotorSets: [{ set: 'normal', refs: ['zh.HumveeLocomotor', 'zh.HumveeWheelsLocomotor'] }, { set: 'panic', refs: ['zh.HumveeLocomotor'] }],
          components: [body(240)],
        },
      ],
    },
    weapons: {
      schema: 'gen.rules/3',
      entries: [
        weapon('zh.CrusaderTankGun', 60, 150, 2000),
        weapon('zh.HumveeGun', 8, 150, 100, { clipSize: 30, clipReloadMs: 1500 }),
        weapon('zh.HumveeMissileWeapon', 30, 300, 1500),
        weapon('zh.HumveeMissileWeaponAirDummy', 0, 300, 1500),
      ],
    },
    armors: {
      schema: 'gen.rules/3',
      entries: [
        { id: 'zh.TankArmor', damagePercent: { armorPiercing: 100, crush: 50, gattling: 10, hazardCleanup: 0, laser: 0, smallArms: 25, unresistable: 100 } },
        { id: 'zh.HumveeArmor', damagePercent: { armorPiercing: 100, smallArms: 50 } },
      ],
    },
    locomotors: {
      schema: 'gen.rules/3',
      entries: [locomotor('zh.CrusaderLocomotor', 30), locomotor('zh.ScorpionLocomotor', 40), locomotor('zh.HumveeLocomotor', 60), locomotor('zh.HumveeWheelsLocomotor', 55)],
    },
    objectCreationLists: {
      schema: 'gen.rules/3',
      entries: [{ id: 'zh.OCL_HumveeMissile', nuggets: [{ type: 'fireWeapon', weapon: 'zh.HumveeMissileWeapon' }] }],
    },
  };
}

export const CRUSADER = 'zh.AmericaTankCrusader';
export const SCORPION = 'zh.GLALightTank';
export const HUMVEE = 'zh.AmericaVehicleHumvee';
export const GUN = 'zh.CrusaderTankGun';
export const GUN_CLONE = 'ov.CrusaderTankGun_MOD_AmericaTankCrusader';

export const overlay = (id: string, patches: OverlayV1['patches'], label = id): OverlayV1 => ({ schema: 'gen.overlay/1', id, label, targets: { pack: 'zh-rules', schema: '^3' }, patches });
