// Synthetic sample documents for the validator tests. Built in code, no game data.
import type { ImportReportV0, PackManifestV0, SkinBindingsV0, UnitsFileV0, VisualStatesV0 } from '../src/schema';
import type {
  ArmorEntryV0, CommandEntryV0, CommandSetEntryV0, FactionEntryV0, GameDataEntryV0, LocomotorEntryV0, ObjectCreationListEntryV0, ObjectEntryV0,
  ProvenanceFileV0, RulesFileV0, RulesKindV0, RulesReportV0, ScienceEntryV0, SkinUnmappedFileV0, SpecialPowerEntryV0, UpgradeEntryV0, WeaponEntryV0,
} from '../src/rules';

export const clone = <T>(v: T): T => structuredClone(v);

export function manifest(): PackManifestV0 {
  return {
    schema: 'gen.pack/0', id: 'zh-skin', kind: 'skin', version: '0.1.0',
    dependencies: [{ id: 'zh-rules', version: '0.1.0' }],
    generator: { name: 'gen-importer', version: '0.1.0' },
  };
}

export function units(): UnitsFileV0 {
  return {
    schema: 'gen.units/0',
    factions: [
      { id: 'zh.FactionAmerica', label: 'USA', faction: 'usa', isBase: true, playable: true },
      { id: 'zh.FactionAmericaLaserGeneral', label: null, faction: 'usa', isBase: false, playable: true },
    ],
    units: [
      { id: 'zh.AmericaTankCrusader', label: 'Crusader', faction: 'usa', general: 'zh.FactionAmerica', category: 'vehicle', kinds: ['vehicle', 'selectable'], variations: [] },
      { id: 'zh.Lazr_AmericaTankCrusader', label: null, faction: 'usa', general: 'zh.FactionAmericaLaserGeneral', category: 'vehicle', kinds: [], variations: ['zh.AmericaTankCrusader'] },
    ],
  };
}

export function bindings(): SkinBindingsV0 {
  return {
    schema: 'gen.skin-bindings/0',
    bindings: {
      'zh.AmericaTankCrusader': { visualStates: 'visual-states/zh.AmericaTankCrusader.json' },
    },
  };
}

export function visualStates(): VisualStatesV0 {
  const body = {
    model: 'models/avleopard.glb',
    animations: [{ asset: 'anims/a.glb', clip: 'h.a', idle: false, distanceCovered: 0 }],
    animationMode: 'loop' as const, animationFlags: [], speedRange: [1, 1] as [number, number],
    hiddenNodes: ['AVLEOPARD.BARREL', 'AVLEOPARD.TURRET'],
    turrets: [{ slot: 'main' as const, yawNode: 'TURRET', pitchNode: null, artYawDeg: 0, artPitchDeg: 0 }],
  };
  return {
    schema: 'gen.visual-states/0', id: 'zh.AmericaTankCrusader', warnings: ['missing-model:AVLeopard_X'],
    parts: [
      {
        key: 'ModuleTag_01', renderer: 'model', attachTo: null, teamColor: true, ignoreConditions: [], defaultState: 0,
        states: [
          { conditions: [[]], ...body, transitionKey: null, finishKey: null },
          { conditions: [['reallyDamaged'], ['rubble', 'night']], ...body, model: null, animations: [], hiddenNodes: [], transitionKey: 'a', finishKey: 'b' },
        ],
        transitions: [{ fromKey: 'a', toKey: 'b', ...body }],
      },
      {
        key: 'ModuleTag_02', renderer: 'model', note: 'gunner', attachTo: { part: 'ModuleTag_01', bone: 'TURRET' }, teamColor: false,
        ignoreConditions: [], defaultState: 0,
        states: [{ conditions: [[]], ...body, hiddenNodes: [], transitionKey: null, finishKey: null }],
        transitions: [],
      },
      { key: 'ModuleTag_03', renderer: 'none', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, states: [], transitions: [] },
    ],
  };
}

export function importReport(): ImportReportV0 {
  return {
    schema: 'gen.import-report/0', generator: { name: 'gen-importer', version: '0.1.0' }, profile: 'stock',
    archives: [{ file: 'W3DZH.big', dir: 'zh', entries: 4400 }], excluded: [{ file: '!Mod.big', reason: 'mod-prefix' }],
    totals: { modelFiles: 2, modelFailed: 0 },
    files: [{ path: 'art/w3d/x.w3d', archive: 'W3DZH.big', kind: 'model', status: 'partial', outputs: ['models/x.glb'], diagnostics: [{ severity: 'warning', code: 'no-hlod', message: 'm' }] }],
    objects: [{ id: 'zh.X', status: 'ok', diagnostics: [] }],
  };
}

// ── ruleset v0 (rules.ts) ─────────────────────────────────────────────────────

export const bodyConfig = (): Record<string, number> => ({ maxHealth: 480, initialHealth: 480, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 });

export const physicsConfig = (): Record<string, number | boolean | string | null> => ({
  mass: 5, shockResistance: 0, shockMaxYaw: 0.05, shockMaxPitch: 0.025, shockMaxRoll: 0.025, forwardFrictionPerSec: 4.5, lateralFrictionPerSec: 4.5,
  zFrictionPerSec: 24, aerodynamicFrictionPerSec: 0, centerOfMassOffset: 0, allowBouncing: false, allowCollideForce: true, killWhenRestingOnGround: false,
  minFallHeightForDamage: 40, fallHeightDamageFactor: 1, pitchRollYawFactor: 2, vehicleCrashesIntoBuildingWeapon: null, vehicleCrashesIntoNonBuildingWeapon: null,
});

export function objectEntry(): ObjectEntryV0 {
  return {
    id: 'zh.Tank', label: 'Tank', faction: 'usa', general: 'zh.Faction', category: 'vehicle', kinds: ['selectable', 'vehicle'],
    cost: { money: 900, buildTimeSec: 10, refund: 0 }, buildable: 'yes',
    prerequisites: [{ anyOfObjects: ['zh.WarFactory', 'zh.AirField'] }, { science: 'zh.Rank3' }],
    buildVariations: ['zh.TankB'], commandSet: 'zh.TankCommands',
    vision: { range: 150, shroudClearRange: 150, revealToAllRange: -1 }, energy: { production: 0, bonus: 0 }, transportSlots: 3,
    crush: { crusherLevel: 2, crushableLevel: 255 },
    experience: { value: [20, 20, 40, 60], required: [0, 100, 200, 400], trainable: true },
    geometry: { shape: 'box', majorRadius: 20, minorRadius: 10, height: 12, small: false },
    armorSets: [{ key: '', conditions: [], armor: 'zh.TankArmor' }, { key: 'playerUpgrade', conditions: ['playerUpgrade'], armor: null }],
    weaponSets: [
      { key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'zh.TankGun' }], shareReloadTime: false, lockSharedAcrossSets: false, unmapped: ['AutoChooseSources PRIMARY NONE'] },
    ],
    locomotorSets: [{ set: 'normal', refs: ['zh.TankLoco'] }],
    components: [
      { key: 'ModuleTag_01', type: 'body.active', config: bodyConfig(), unmapped: [] },
      { key: 'ModuleTag_02', type: 'physics', config: physicsConfig(), unmapped: [{ block: 'Behavior PhysicsBehavior ModuleTag_02', entries: ['Mystery 5.0', { block: 'Nested X', entries: ['A b'] }] }] },
    ],
    unmapped: ['FenceWidth 0.0'],
  };
}

export function weaponEntry(): WeaponEntryV0 {
  return {
    id: 'zh.TankGun',
    damage: { primary: 60, primaryRadius: 5, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' },
    range: 150, minRange: 0, projectile: null, projectileSpeed: 999999, delayBetweenShotsMs: { min: 100, max: 200 }, clipSize: 0,
    clipReloadMs: 0, autoReload: 'yes', preAttackDelayMs: 0, preAttackType: 'perShot', radiusDamageAffects: ['allies', 'enemies'],
    targets: ['ground'], bonuses: [{ condition: 'playerUpgrade', field: 'damage', percent: 125 }],
    scatter: { radius: 3, vsInfantry: 0, targetScalar: 0, targets: [{ x: 0.5, y: -1 }] }, targetPitch: { minDeg: -180, maxDeg: 180 },
    projectileCollidesWith: ['structures'], shotsPerBarrel: 1, autoReloadWhenIdleMs: 0, acceptableAimDeltaDeg: 0, damageDealtAtSelfPosition: false,
    radiusDamageAngleDeg: 180, leechRange: false, continuousFire: { oneShots: 2147483647, twoShots: 2147483647, coastMs: 0 },
    minProjectileSpeed: 999999, scaleProjectileSpeed: false, shockWave: { amount: 0, radius: 0, taperOff: 0 }, requestAssistRange: 0, unmapped: [],
  };
}

export function armorEntry(): ArmorEntryV0 {
  return { id: 'zh.TankArmor', damagePercent: { crush: 100, explosion: 100, smallArms: 25 } };
}

export function locomotorEntry(): LocomotorEntryV0 {
  return {
    id: 'zh.TankLoco', surfaces: ['ground'], speed: 30, speedDamaged: 30, minSpeed: 0, minTurnSpeed: 99999, acceleration: 100, accelerationDamaged: 100,
    braking: 100, lift: 0, liftDamaged: 0, turnRateDegPerSec: 180, turnRateDamagedDegPerSec: 180, preferredHeight: 0, appearance: 'treads',
    zAxis: 'noZMotiveForce',
    preferredHeightDamping: 1, circlingRadius: 0, extra2DFrictionPerSec: 0, speedLimitZ: 999999, maxThrustAngleDeg: 0, groupMovementPriority: 'middle',
    allowAirborneMotiveForce: false, apply2DFrictionWhenAirborne: false, airborneTargetingHeight: 2147483647, worksWhenDead: false, stickToGround: false,
    canMoveBackwards: false, downhillOnly: false, turnPivotOffset: 0, closeEnoughDist: 1, closeEnoughDist3D: false, slideIntoPlaceTimeMs: 0,
    wanderWidthFactor: 0, wanderLengthFactor: 1, wanderAboutPointRadius: 0, rudderCorrectionDeg: 0, rudderCorrectionRate: 0, elevatorCorrectionDeg: 0,
    elevatorCorrectionRate: 0,
    presentation: {
      accelerationPitchLimitDeg: 0, decelerationPitchLimitDeg: 0, bounceAmountDegPerSec: 0, pitchStiffness: 0.1, rollStiffness: 0.1, pitchDamping: 0.9,
      rollDamping: 0.9, thrustRoll: 0, thrustWobbleRate: 0, thrustMinWobble: 0, thrustMaxWobble: 0, pitchInDirectionOfZVelFactor: 0,
      forwardVelocityPitchFactor: 0, lateralVelocityRollFactor: 0, forwardAccelerationPitchFactor: 0, lateralAccelerationRollFactor: 0,
      uniformAxialDamping: 1, hasSuspension: false, frontWheelTurnAngleDeg: 0, maximumWheelExtension: 0, maximumWheelCompression: 0,
    },
    unmapped: [],
  };
}

export const gameDataEntry = (): GameDataEntryV0 => ({
  id: 'zh.GameData', gravity: -64, unitDamagedThreshold: 0.7, unitReallyDamagedThreshold: 0.35, partitionCellSize: 40,
  movementPenaltyDamageState: 'reallyDamaged', baseRegenHealthPercentPerSecond: 0.3, baseRegenDelayMs: 3000, defaultStartingCash: 10000,
  defaultStructureRubbleHeight: 10, healthBonusPercent: { regular: 100, veteran: 120, elite: 130, heroic: 150 },
  weaponBonuses: [{ condition: 'veteran', field: 'damage', percent: 110 }],
  ai: {
    guardInnerModifierAi: 1.1, guardOuterModifierAi: 1.333, guardInnerModifierHuman: 1.8, guardOuterModifierHuman: 2.2, guardChaseUnitsDurationMs: 10000,
    guardEnemyScanRateMs: 500, guardEnemyReturnScanRateMs: 1000, alertRangeModifier: 1.1, aggressiveRangeModifier: 1.5, attackPriorityDistanceModifier: 100,
    forceIdleMs: 67, attackUsesLineOfSight: true, attackIgnoreInsignificantBuildings: true, enableRepulsors: true, repulsedDistance: 150, wallHeight: 43,
    maxRetaliationDistance: 200, retaliationFriendsRadius: 120, infantryPathfindDiameter: 6, vehiclePathfindDiameter: 6, minInfantryForGroup: 3,
    minVehiclesForGroup: 3, minDistanceForGroup: 100, distanceRequiresGroup: 500,
  },
  unmapped: ['SupplyCenterSafeRadius 300'],
});

export const upgradeEntry = (): UpgradeEntryV0 => ({ id: 'zh.Up', label: null, type: 'player', cost: { money: 500, buildTimeSec: 5 }, builtin: false, unmapped: [] });
export const scienceEntry = (): ScienceEntryV0 => ({ id: 'zh.Rank3', label: 'Rank 3', prerequisites: ['zh.Rank1'], purchaseCost: 1, grantable: true, unmapped: [] });
export const specialPowerEntry = (): SpecialPowerEntryV0 => ({ id: 'zh.Power', power: 'daisyCutter', reloadMs: 240000, requiredScience: 'zh.Rank3', publicTimer: true, sharedSyncedTimer: false, unmapped: [] });
export const commandSetEntry = (): CommandSetEntryV0 => ({ id: 'zh.TankCommands', slots: [{ slot: 1, command: 'zh.Stop' }, { slot: 3, command: 'zh.Guard' }], unmapped: [] });
export const commandEntry = (): CommandEntryV0 => ({ id: 'zh.Stop', action: 'stop', object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: ['okForMultiSelect'], unmapped: [] });
export const oclEntry = (): ObjectCreationListEntryV0 => ({ id: 'zh.Ocl', unmapped: [{ block: 'CreateObject', entries: ['ObjectNames Crate'] }] });
export const factionEntry = (): FactionEntryV0 => ({
  id: 'zh.Faction', label: 'USA', side: 'america', baseSide: 'usa', playable: true, startMoney: 10000, startingBuilding: 'zh.CommandCenter',
  startingUnits: ['zh.Dozer'], intrinsicSciences: ['zh.Rank1'], unmapped: [],
});

/** A valid file of each kind, with one entry (objects: two, to exercise ordering). */
export function rulesFile(kind: RulesKindV0): RulesFileV0 {
  const entries: Record<RulesKindV0, unknown[]> = {
    objects: [{ ...objectEntry(), id: 'zh.Alpha' }, objectEntry()],
    weapons: [weaponEntry()], armors: [armorEntry()], locomotors: [locomotorEntry()], upgrades: [upgradeEntry()], sciences: [scienceEntry()],
    specialPowers: [specialPowerEntry()], commandSets: [commandSetEntry()], commands: [commandEntry()], objectCreationLists: [oclEntry()],
    factions: [factionEntry()], gameData: [gameDataEntry()],
  };
  return { schema: 'gen.rules/1', kind, entries: entries[kind] as RulesFileV0['entries'] };
}

export function skinUnmapped(): SkinUnmappedFileV0 {
  return {
    schema: 'gen.skin-unmapped/0',
    entries: [
      { kind: 'objects', id: 'zh.Tank', entries: ['VoiceSelect NoSound', { block: 'Draw W3DModelDraw ModuleTag_Draw', entries: ['DefaultConditionState'] }] },
      { kind: 'objects', id: 'zh.TankB', entries: [] },
      { kind: 'weapons', id: 'zh.TankGun', entries: ['FireSound TankFire'] },
    ],
  };
}

export function provenance(): ProvenanceFileV0 {
  return {
    schema: 'gen.provenance/0',
    entries: [
      {
        kind: 'objects', id: 'zh.Tank', file: 'data/ini/object/tank.ini', line: 10, endLine: 80, copiedFrom: 'DefaultThingTemplate',
        redefinedAt: [], components: [{ key: 'ModuleTag_01', file: 'data/ini/object/tank.ini', line: 20, sourceType: 'ActiveBody' }],
      },
      { kind: 'weapons', id: 'zh.TankGun', file: 'data/ini/weapon.ini', line: 5, endLine: 20, copiedFrom: null, redefinedAt: [{ file: 'data/ini/weapon.ini', line: 900 }], components: [] },
    ],
  };
}

export function rulesReport(): RulesReportV0 {
  return {
    schema: 'gen.rules-report/0',
    generator: { name: 'gen-importer', version: '0.1.0' },
    totals: { objects: 2, propertiesTotal: 100, propertiesUnaccounted: 0 },
    byStore: [{ store: 'weapon', total: 20, native: 12, unmapped: 4, skin: 3, superseded: 1 }],
    unaccounted: [{ file: 'data/ini/weapon.ini', line: 12, key: 'Bogus' }],
    unresolvedRefs: [{ kind: 'objects', id: 'zh.Tank', field: 'buildVariations', target: 'Missing' }],
    diagnostics: [{ severity: 'warning', code: 'ref-unresolved', message: 'no object named "Missing"' }],
  };
}
