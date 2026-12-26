// Values typed BY HAND from reading solar.io's stock INI text (Data\INI\Object\*.ini, Weapon.ini, Locomotor.ini, Armor.ini,
// Upgrade.ini, Science.ini, SpecialPower.ini), not produced by any code. They are individual numbers for fidelity
// tests, like the reference-unit tests of Milestone 1; they are not a dump of the data. Each is checked against the
// ruleset and, where the oracle reads that kind, against the oracle too, so a misunderstanding both share still fails.
//
// [ruleset kind, source name, path inside the ruleset entry, expected value]
export type Spot = readonly [kind: string, name: string, path: string, expected: unknown];

export const SPOTS: readonly Spot[] = [
  // Crusader (americavehicle.ini): BuildCost 900, BuildTime 10.0, VisionRange 150, ShroudClearingRange 300
  ['objects', 'AmericaTankCrusader', 'cost.money', 900],
  ['objects', 'AmericaTankCrusader', 'cost.buildTimeSec', 10],
  ['objects', 'AmericaTankCrusader', 'vision.range', 150],
  ['objects', 'AmericaTankCrusader', 'vision.shroudClearRange', 300],
  // Paladin: 1100, 12.0
  ['objects', 'AmericaTankPaladin', 'cost.money', 1100],
  ['objects', 'AmericaTankPaladin', 'cost.buildTimeSec', 12],
  // Overlord (chinavehicle.ini): 2000, 20.0, ShroudClearingRange 200
  ['objects', 'ChinaTankOverlord', 'cost.money', 2000],
  ['objects', 'ChinaTankOverlord', 'cost.buildTimeSec', 20],
  ['objects', 'ChinaTankOverlord', 'vision.shroudClearRange', 200],
  // Ranger (americainfantry.ini): VisionRange 100, ShroudClearingRange 400, BuildCost 225, BuildTime 5.0
  ['objects', 'AmericaInfantryRanger', 'vision.range', 100],
  ['objects', 'AmericaInfantryRanger', 'vision.shroudClearRange', 400],
  ['objects', 'AmericaInfantryRanger', 'cost.money', 225],
  ['objects', 'AmericaInfantryRanger', 'cost.buildTimeSec', 5],
  // Technical chassis one (glavehicle.ini): VisionRange 150; chassis two is its reskin
  ['objects', 'GLAVehicleTechnicalChassisOne', 'vision.range', 150],
  ['objects', 'GLAVehicleTechnicalChassisTwo', 'vision.range', 150],
  // Dozer: BuildCost 1000, BuildTime 5.0, VisionRange 200
  ['objects', 'AmericaVehicleDozer', 'cost.money', 1000],
  ['objects', 'AmericaVehicleDozer', 'cost.buildTimeSec', 5],
  ['objects', 'AmericaVehicleDozer', 'vision.range', 200],
  // weapons (weapon.ini)
  ['weapons', 'CrusaderTankGun', 'damage.primary', 60],
  ['weapons', 'CrusaderTankGun', 'range', 150],
  ['weapons', 'CrusaderTankGun', 'projectileSpeed', 400],
  ['weapons', 'CrusaderTankGun', 'delayBetweenShotsMs.min', 2000],
  ['weapons', 'PaladinTankGun', 'projectileSpeed', 300],
  ['weapons', 'OverlordTankGun', 'damage.primary', 80],
  ['weapons', 'OverlordTankGun', 'damage.secondary', 20],
  ['weapons', 'OverlordTankGun', 'damage.secondaryRadius', 10],
  ['weapons', 'OverlordTankGun', 'range', 175],
  ['weapons', 'OverlordTankGun', 'delayBetweenShotsMs.max', 300],
  ['weapons', 'OverlordTankGun', 'clipSize', 2],
  ['weapons', 'OverlordTankGun', 'clipReloadMs', 2000],
  ['weapons', 'RangerAdvancedCombatRifle', 'damage.primary', 5],
  ['weapons', 'RangerAdvancedCombatRifle', 'clipSize', 3],
  ['weapons', 'RangerAdvancedCombatRifle', 'clipReloadMs', 700],
  ['weapons', 'TechnicalMachineGunWeapon', 'delayBetweenShotsMs.min', 200],
  ['weapons', 'DozerMineDisarmingWeapon', 'clipReloadMs', 4000],
  ['weapons', 'DozerMineDisarmingWeapon', 'projectileSpeed', 999999], // no WeaponSpeed line: EA's "effectively instant"
  // locomotors (locomotor.ini)
  ['locomotors', 'CrusaderLocomotor', 'speed', 30],
  ['locomotors', 'CrusaderLocomotor', 'speedDamaged', 25],
  ['locomotors', 'CrusaderLocomotor', 'acceleration', 1000],
  ['locomotors', 'OverlordLocomotor', 'speed', 20],
  ['locomotors', 'OverlordLocomotor', 'turnRateDegPerSec', 60],
  ['locomotors', 'OverlordLocomotor', 'acceleration', 15],
  ['locomotors', 'BasicHumanLocomotor', 'turnRateDegPerSec', 500],
  ['locomotors', 'BasicHumanLocomotor', 'accelerationDamaged', 50],
  ['locomotors', 'TechnicalLocomotor', 'speed', 90],
  ['locomotors', 'TechnicalLocomotor', 'speedDamaged', 80],
  ['locomotors', 'AmericaVehicleDozerLocomotor', 'turnRateDamagedDegPerSec', 60],
  ['locomotors', 'AmericaVehicleDozerLocomotor', 'accelerationDamaged', 8],
  // armours (armor.ini): unlisted types stay at 100; ComancheArmor starts with DEFAULT 100% and then overrides
  ['armors', 'TankArmor', 'damagePercent.crush', 50],
  ['armors', 'TankArmor', 'damagePercent.smallArms', 25],
  ['armors', 'TankArmor', 'damagePercent.gattling', 10],
  ['armors', 'TankArmor', 'damagePercent.laser', 0],
  ['armors', 'TankArmor', 'damagePercent.explosion', 100],
  ['armors', 'HumanArmor', 'damagePercent.crush', 200],
  ['armors', 'HumanArmor', 'damagePercent.flame', 150],
  ['armors', 'HumanArmor', 'damagePercent.smallArms', 100],
  ['armors', 'DozerArmor', 'damagePercent.landMine', 0],
  ['armors', 'ComancheArmor', 'damagePercent.smallArms', 120],
  ['armors', 'ComancheArmor', 'damagePercent.explosion', 130],
  ['armors', 'ComancheArmor', 'damagePercent.water', 100],
  // upgrades (upgrade.ini)
  ['upgrades', 'Upgrade_AmericaChemicalSuits', 'cost.money', 1000],
  ['upgrades', 'Upgrade_AmericaChemicalSuits', 'cost.buildTimeSec', 60],
  ['upgrades', 'Upgrade_AmericaCompositeArmor', 'cost.money', 2000],
  ['upgrades', 'Upgrade_GLAAnthraxBeta', 'cost.money', 2500],
  ['upgrades', 'Upgrade_GLAAnthraxBeta', 'cost.buildTimeSec', 30],
  // a science (science.ini) and a special power (specialpower.ini); the oracle does not read these kinds
  ['sciences', 'SCIENCE_PaladinTank', 'purchaseCost', 1],
  ['sciences', 'SCIENCE_PaladinTank', 'grantable', true],
  ['specialPowers', 'SuperweaponParticleUplinkCannon', 'reloadMs', 240000],
  ['specialPowers', 'SuperweaponParticleUplinkCannon', 'publicTimer', true],
];

/** The ActiveBody of an object by hand: [name, MaxHealth, InitialHealth] */
export const BODY_SPOTS: ReadonlyArray<readonly [string, number, number]> = [
  ['AmericaTankCrusader', 480, 480],
  ['AmericaTankPaladin', 500, 500],
  ['ChinaTankOverlord', 1100, 1100],
  ['AmericaInfantryRanger', 180, 180],
  ['GLAVehicleTechnicalChassisOne', 180, 180],
  ['AmericaVehicleDozer', 250, 250],
];
