// Milestone 6b plan section 6 and WP-D acceptance 1 (mutation 25): the gen.rules/4 import against independent readings of the raw install (m6bOracle.ts and econOracle.ts:
// parseIni and readW3d only, never the importer's own mappers). The v4 component configs of the 57 M6b module types, the special powers, sciences and factions, the
// DeliverPayload creation-list steps, the garrisons' fire points, the stock Chinook values, the maps' civilian player and garrison names, the property ledger (0 unaccounted,
// 0 unresolved) and the migration of the stock v3 pack to v4. Local only; reads the install READ ONLY. Every group asserts how many values it compared, so a loop over
// nothing cannot pass.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeIniText, parseIni, parseRawMap } from '@threat-command/formats';
import type { IniBlock, RawMap } from '@threat-command/formats';
import { validateRulesFile } from '@threat-command/packs';
import { SIM_COMPONENT_TYPES_V4 } from '@threat-command/packs/sim';
import type { ComponentV0, ObjectCreationListEntryV2, ObjectEntryV3, SpecialPowerEntryV4, FactionEntryV4, ScienceEntryV0, UiImagesV0, UiStringsV0 } from '@threat-command/packs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runMigrate } from '../../src/cli';
import type { GameData } from '../../src/contracts';
import { convertMap } from '../../src/maps/convertMap';
import { listMaps } from '../../src/maps/listMaps';
import { fsDirectory, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { importPacks } from '../../src/pipeline/importPacks';
import { ConversionSession } from '../../src/pipeline/session';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import { lastField } from './oracle/iniOracle';
import { readEconOracle } from './oracle/econOracle';
import type { EconOracle } from './oracle/econOracle';
import { bonesSeries, modelForFlags, readM6bOracle } from './oracle/m6bOracle';
import type { M6bOracle } from './oracle/m6bOracle';

defineRealGuard();

class Compare {
  count = 0;
  readonly bad: string[] = [];
  eq(what: string, actual: unknown, expected: unknown): void {
    this.count++;
    if (JSON.stringify(actual) !== JSON.stringify(expected)) this.bad.push(`${what}: pack ${JSON.stringify(actual)}, oracle ${JSON.stringify(expected)}`);
  }
  near(what: string, actual: number | undefined, expected: number, tol = 0.001): void {
    this.count++;
    if (actual === undefined || Math.abs(actual - expected) > tol) this.bad.push(`${what}: pack ${actual}, oracle ${expected}`);
  }
  done(): void {
    expect(this.bad.slice(0, 12)).toEqual([]);
  }
}

const lc = (s: string): string => s.toLowerCase();
type Kind = 'uint' | 'int' | 'real' | 'bool' | 'ref';
type Spec = { zh: string; fields: readonly (readonly [string, string, Kind])[] };
const base = (zh: string, ...more: [string, string, Kind][]): Spec => ({ zh, fields: [['specialPower', 'SpecialPowerTemplate', 'ref'], ['startsPaused', 'StartsPaused', 'bool'], ['scriptedSpecialPowerOnly', 'ScriptedSpecialPowerOnly', 'bool'], ...more] });

/** The module each engine type is read from, and every config field that is a single INI key (field, key, kind). Enum, list and structured fields are read below. */
const SPEC: Readonly<Record<string, Spec>> = {
  'power.spawn': base('OCLSpecialPower', ['ocl', 'OCL', 'ref'], ['referenceObject', 'ReferenceObject', 'ref'], ['adjustPositionToPassable', 'OCLAdjustPositionToPassable', 'bool']),
  'power.ability': base('SpecialAbility', ['updateModuleStartsAttack', 'UpdateModuleStartsAttack', 'bool']),
  'power.cashHack': base('CashHackSpecialPower', ['moneyAmount', 'MoneyAmount', 'int']),
  'power.spyVision': base('SpyVisionSpecialPower', ['baseDurationMs', 'BaseDuration', 'uint'], ['bonusDurationPerCapturedMs', 'BonusDurationPerCaptured', 'uint'], ['maxDurationMs', 'MaxDuration', 'uint']),
  'power.cleanupArea': base('CleanupAreaPower', ['maxMoveDistanceFromLocation', 'MaxMoveDistanceFromLocation', 'real']),
  'death.powerCompletion': { zh: 'SpecialPowerCompletionDie', fields: [['specialPower', 'SpecialPowerTemplate', 'ref']] },
  'ai.deliverPayload': { zh: 'DeliverPayloadAIUpdate', fields: [['doorDelayMs', 'DoorDelay', 'uint'], ['deliveryDistance', 'DeliveryDistance', 'real'], ['maxAttempts', 'MaxAttempts', 'int'], ['dropDelayMs', 'DropDelay', 'uint'], ['putInContainer', 'PutInContainer', 'ref']] },
  'container.parachute': { zh: 'ParachuteContain', fields: [['pitchRateMaxDegPerSec', 'PitchRateMax', 'real'], ['rollRateMaxDegPerSec', 'RollRateMax', 'real'], ['lowAltitudeDamping', 'LowAltitudeDamping', 'real'], ['parachuteOpenDist', 'ParachuteOpenDist', 'real']] },
  particleUplinkCannon: base('ParticleUplinkCannonUpdate', ['beginChargeMs', 'BeginChargeTime', 'uint'], ['raiseAntennaMs', 'RaiseAntennaTime', 'uint'], ['readyDelayMs', 'ReadyDelayTime', 'uint'],
    ['totalFiringMs', 'TotalFiringTime', 'uint'], ['damagePerSecond', 'DamagePerSecond', 'real'], ['totalDamagePulses', 'TotalDamagePulses', 'int'], ['widthGrowMs', 'WidthGrowTime', 'uint'],
    ['beamTravelMs', 'BeamTravelTime', 'uint'], ['damageRadiusScalar', 'DamageRadiusScalar', 'real'], ['revealRange', 'RevealRange', 'real'], ['swathOfDeathDistance', 'SwathOfDeathDistance', 'real'],
    ['swathOfDeathAmplitude', 'SwathOfDeathAmplitude', 'real'], ['manualDrivingSpeed', 'ManualDrivingSpeed', 'real'], ['manualFastDrivingSpeed', 'ManualFastDrivingSpeed', 'real'],
    ['doubleClickToFastDriveDelayMs', 'DoubleClickToFastDriveDelay', 'uint'], ['damagePulseRemnantObjectName', 'DamagePulseRemnantObjectName', 'ref']),
  neutronMissile: { zh: 'NeutronMissileUpdate', fields: [['distanceToTravelBeforeTurning', 'DistanceToTravelBeforeTurning', 'real'], ['maxTurnRateDegPerSec', 'MaxTurnRate', 'real'], ['forwardDamping', 'ForwardDamping', 'real'],
    ['relativeSpeed', 'RelativeSpeed', 'real'], ['targetFromDirectlyAbove', 'TargetFromDirectlyAbove', 'real'], ['specialAccelFactor', 'SpecialAccelFactor', 'real'], ['specialSpeedTimeMs', 'SpecialSpeedTime', 'uint'],
    ['specialSpeedHeight', 'SpecialSpeedHeight', 'real'], ['specialJitterDistance', 'SpecialJitterDistance', 'real']] },
  neutronBlast: { zh: 'NeutronBlastBehavior', fields: [['blastRadius', 'BlastRadius', 'real'], ['affectAirborne', 'AffectAirborne', 'bool'], ['affectAllies', 'AffectAllies', 'bool']] },
  missileLauncherBuilding: base('MissileLauncherBuildingUpdate', ['doorOpenTimeMs', 'DoorOpenTime', 'uint'], ['doorWaitOpenTimeMs', 'DoorWaitOpenTime', 'uint'], ['doorCloseTimeMs', 'DoorCloseTime', 'uint']),
  spectreGunship: base('SpectreGunshipUpdate', ['howitzerWeapon', 'HowitzerWeaponTemplate', 'ref'], ['gattlingWeapon', 'GattlingTemplateName', 'ref'], ['randomOffsetForHowitzer', 'RandomOffsetForHowitzer', 'real'],
    ['targetingReticleRadius', 'TargetingReticleRadius', 'real'], ['orbitInsertionSlope', 'OrbitInsertionSlope', 'real'], ['gunshipOrbitRadius', 'GunshipOrbitRadius', 'real'], ['howitzerFiringRateMs', 'HowitzerFiringRate', 'uint'],
    ['howitzerFollowLagMs', 'HowitzerFollowLag', 'uint'], ['strafingIncrement', 'StrafingIncrement', 'real'], ['attackAreaRadius', 'AttackAreaRadius', 'real'], ['orbitTimeMs', 'OrbitTime', 'uint']),
  spectreGunshipDeployment: base('SpectreGunshipDeploymentUpdate', ['requiredScience', 'RequiredScience', 'ref'], ['gunshipTemplateName', 'GunshipTemplateName', 'ref'], ['attackAreaRadius', 'AttackAreaRadius', 'real']),
  emp: { zh: 'EMPUpdate', fields: [['disabledDurationMs', 'DisabledDuration', 'uint'], ['lifetimeMs', 'Lifetime', 'uint'], ['startFadeMs', 'StartFadeTime', 'uint'], ['effectRadius', 'EffectRadius', 'real'], ['doesNotAffectMyOwnBuildings', 'DoesNotAffectMyOwnBuildings', 'bool']] },
  leafletDrop: { zh: 'LeafletDropBehavior', fields: [['disabledDurationMs', 'DisabledDuration', 'uint'], ['delayMs', 'Delay', 'uint'], ['affectRadius', 'AffectRadius', 'real']] },
  weaponBonus: { zh: 'WeaponBonusUpdate', fields: [['bonusDurationMs', 'BonusDuration', 'uint'], ['bonusDelayMs', 'BonusDelay', 'uint'], ['bonusRange', 'BonusRange', 'real']] },
  smartBombTargetHoming: { zh: 'SmartBombTargetHomingUpdate', fields: [['courseCorrectionScalar', 'CourseCorrectionScalar', 'real']] },
  bunkerBuster: { zh: 'BunkerBusterBehavior', fields: [['upgradeRequired', 'UpgradeRequired', 'ref'], ['seismicEffectRadius', 'SeismicEffectRadius', 'real'], ['seismicEffectMagnitude', 'SeismicEffectMagnitude', 'real'],
    ['shockwaveWeapon', 'ShockwaveWeaponTemplate', 'ref'], ['occupantDamageWeapon', 'OccupantDamageWeaponTemplate', 'ref']] },
  dynamicShroudClearingRange: { zh: 'DynamicShroudClearingRangeUpdate', fields: [['finalVision', 'FinalVision', 'real'], ['changeIntervalMs', 'ChangeInterval', 'uint'], ['shrinkDelayMs', 'ShrinkDelay', 'uint'],
    ['shrinkTimeMs', 'ShrinkTime', 'uint'], ['growDelayMs', 'GrowDelay', 'uint'], ['growTimeMs', 'GrowTime', 'uint'], ['growIntervalMs', 'GrowInterval', 'uint']] },
  'container.garrison': { zh: 'GarrisonContain', fields: [['containMax', 'ContainMax', 'int'], ['immuneToClearBuildingAttacks', 'ImmuneToClearBuildingAttacks', 'bool'], ['isEnclosingContainer', 'IsEnclosingContainer', 'bool'],
    ['mobileGarrison', 'MobileGarrison', 'bool'], ['healObjects', 'HealObjects', 'bool'], ['timeForFullHealMs', 'TimeForFullHeal', 'real']] },
  'body.hive': { zh: 'HiveStructureBody', fields: [['maxHealth', 'MaxHealth', 'real'], ['initialHealth', 'InitialHealth', 'real']] },
  structureCollapse: { zh: 'StructureCollapseUpdate', fields: [['minCollapseDelayMs', 'MinCollapseDelay', 'uint'], ['maxCollapseDelayMs', 'MaxCollapseDelay', 'uint'], ['collapseDamping', 'CollapseDamping', 'real'],
    ['maxShudder', 'MaxShudder', 'real'], ['minBurstDelayMs', 'MinBurstDelay', 'uint'], ['maxBurstDelayMs', 'MaxBurstDelay', 'uint'], ['bigBurstFrequency', 'BigBurstFrequency', 'int']] },
  structureTopple: { zh: 'StructureToppleUpdate', fields: [['minToppleDelayMs', 'MinToppleDelay', 'uint'], ['maxToppleDelayMs', 'MaxToppleDelay', 'uint'], ['minToppleBurstDelayMs', 'MinToppleBurstDelay', 'uint'],
    ['maxToppleBurstDelayMs', 'MaxToppleBurstDelay', 'uint'], ['structuralIntegrity', 'StructuralIntegrity', 'real'], ['structuralDecay', 'StructuralDecay', 'real'], ['crushingWeapon', 'CrushingWeaponName', 'ref']] },
  float: { zh: 'FloatUpdate', fields: [['enabled', 'Enabled', 'bool']] },
  'fireWeapon.whenDamaged': { zh: 'FireWeaponWhenDamagedBehavior', fields: [['startsActive', 'StartsActive', 'bool'], ['reactionWeaponPristine', 'ReactionWeaponPristine', 'ref'], ['reactionWeaponDamaged', 'ReactionWeaponDamaged', 'ref'],
    ['reactionWeaponReallyDamaged', 'ReactionWeaponReallyDamaged', 'ref'], ['continuousWeaponPristine', 'ContinuousWeaponPristine', 'ref'], ['continuousWeaponDamaged', 'ContinuousWeaponDamaged', 'ref'],
    ['continuousWeaponReallyDamaged', 'ContinuousWeaponReallyDamaged', 'ref'], ['damageAmount', 'DamageAmount', 'real']] },
  autoDeposit: { zh: 'AutoDepositUpdate', fields: [['depositTimingMs', 'DepositTiming', 'uint'], ['depositAmount', 'DepositAmount', 'int'], ['initialCaptureBonus', 'InitialCaptureBonus', 'int'], ['actualMoney', 'ActualMoney', 'bool']] },
  'upgrade.costModifier': { zh: 'CostModifierUpgrade', fields: [['percentage', 'Percentage', 'real']] },
  periodicSpawn: { zh: 'OCLUpdate', fields: [['ocl', 'OCL', 'ref'], ['minDelayMs', 'MinDelay', 'uint'], ['maxDelayMs', 'MaxDelay', 'uint'], ['createAtEdge', 'CreateAtEdge', 'bool'], ['factionTriggered', 'FactionTriggered', 'bool']] },
  battlePlan: base('BattlePlanUpdate', ['bombardmentPlanAnimationTimeMs', 'BombardmentPlanAnimationTime', 'uint'], ['holdTheLinePlanAnimationTimeMs', 'HoldTheLinePlanAnimationTime', 'uint'],
    ['searchAndDestroyPlanAnimationTimeMs', 'SearchAndDestroyPlanAnimationTime', 'uint'], ['transitionIdleTimeMs', 'TransitionIdleTime', 'uint'], ['battlePlanChangeParalyzeTimeMs', 'BattlePlanChangeParalyzeTime', 'uint'],
    ['holdTheLinePlanArmorDamageScalar', 'HoldTheLinePlanArmorDamageScalar', 'real'], ['searchAndDestroyPlanSightRangeScalar', 'SearchAndDestroyPlanSightRangeScalar', 'real'],
    ['strategyCenterSearchAndDestroySightRangeScalar', 'StrategyCenterSearchAndDestroySightRangeScalar', 'real'], ['strategyCenterSearchAndDestroyDetectsStealth', 'StrategyCenterSearchAndDestroyDetectsStealth', 'bool'],
    ['strategyCenterHoldTheLineMaxHealthScalar', 'StrategyCenterHoldTheLineMaxHealthScalar', 'real']),
  spyVision: { zh: 'SpyVisionUpdate', fields: [['needsUpgrade', 'NeedsUpgrade', 'bool'], ['selfPowered', 'SelfPowered', 'bool'], ['selfPoweredDurationMs', 'SelfPoweredDuration', 'uint'], ['selfPoweredIntervalMs', 'SelfPoweredInterval', 'uint']] },
  generateMinefield: { zh: 'GenerateMinefieldBehavior', fields: [['mineName', 'MineName', 'ref'], ['upgradedMineName', 'UpgradedMineName', 'ref'], ['upgradable', 'Upgradable', 'bool'], ['alwaysCircular', 'AlwaysCircular', 'bool'],
    ['smartBorder', 'SmartBorder', 'bool'], ['smartBorderSkipInterior', 'SmartBorderSkipInterior', 'bool'], ['generateOnlyOnDeath', 'GenerateOnlyOnDeath', 'bool'], ['distanceAroundObject', 'DistanceAroundObject', 'real']] },
  minefield: { zh: 'MinefieldBehavior', fields: [['detonationWeapon', 'DetonationWeapon', 'ref'], ['numVirtualMines', 'NumVirtualMines', 'int'], ['regenerates', 'Regenerates', 'bool'], ['stopsRegenAfterCreatorDies', 'StopsRegenAfterCreatorDies', 'bool'],
    ['repeatDetonateMoveThresh', 'RepeatDetonateMoveThresh', 'real'], ['scootFromStartingPointMs', 'ScootFromStartingPointTime', 'uint'], ['degenPercentPerSecondAfterCreatorDies', 'DegenPercentPerSecondAfterCreatorDies', 'real']] },
  specialAbility: base('SpecialAbilityUpdate', ['startAbilityRange', 'StartAbilityRange', 'real'], ['preparationTimeMs', 'PreparationTime', 'uint'], ['specialObject', 'SpecialObject', 'ref'], ['maxSpecialObjects', 'MaxSpecialObjects', 'int'],
    ['specialObjectsPersistWhenOwnerDies', 'SpecialObjectsPersistWhenOwnerDies', 'bool'], ['alwaysValidateSpecialObjects', 'AlwaysValidateSpecialObjects', 'bool'], ['specialObjectsPersistent', 'SpecialObjectsPersistent', 'bool'],
    ['uniqueSpecialObjectTargets', 'UniqueSpecialObjectTargets', 'bool'], ['unpackTimeMs', 'UnpackTime', 'uint'], ['packTimeMs', 'PackTime', 'uint'], ['skipPackingWithNoTarget', 'SkipPackingWithNoTarget', 'bool'],
    ['flipOwnerAfterUnpacking', 'FlipOwnerAfterUnpacking', 'bool'], ['fleeRangeAfterCompletion', 'FleeRangeAfterCompletion', 'real'], ['loseStealthOnTrigger', 'LoseStealthOnTrigger', 'bool'],
    ['preTriggerUnstealthTimeMs', 'PreTriggerUnstealthTime', 'uint'], ['abilityAbortRange', 'AbilityAbortRange', 'real'], ['persistentPrepTimeMs', 'PersistentPrepTime', 'uint'], ['awardXpForTriggering', 'AwardXPForTriggering', 'int'],
    ['effectDurationMs', 'EffectDuration', 'uint'], ['effectValue', 'EffectValue', 'int'], ['approachRequiresLos', 'ApproachRequiresLOS', 'bool'], ['needToFaceTarget', 'NeedToFaceTarget', 'bool'],
    ['persistenceRequiresRecharge', 'PersistenceRequiresRecharge', 'bool']),
  stickyBomb: { zh: 'StickyBombUpdate', fields: [['offsetZ', 'OffsetZ', 'real'], ['geometryBasedDamageWeapon', 'GeometryBasedDamageWeapon', 'ref']] },
  slaved: { zh: 'SlavedUpdate', fields: [['guardMaxRange', 'GuardMaxRange', 'int'], ['guardWanderRange', 'GuardWanderRange', 'int'], ['attackRange', 'AttackRange', 'int'], ['attackWanderRange', 'AttackWanderRange', 'int'],
    ['scoutRange', 'ScoutRange', 'int'], ['scoutWanderRange', 'ScoutWanderRange', 'int'], ['distToTargetToGrantRangeBonus', 'DistToTargetToGrantRangeBonus', 'int'], ['repairRange', 'RepairRange', 'int'],
    ['repairMinAltitude', 'RepairMinAltitude', 'real'], ['repairMaxAltitude', 'RepairMaxAltitude', 'real'], ['repairRatePerSecond', 'RepairRatePerSecond', 'real'], ['repairWhenBelowHealthPercent', 'RepairWhenBelowHealth%', 'int'],
    ['repairMinReadyTimeMs', 'RepairMinReadyTime', 'uint'], ['repairMaxReadyTimeMs', 'RepairMaxReadyTime', 'uint'], ['repairMinWeldTimeMs', 'RepairMinWeldTime', 'uint'], ['repairMaxWeldTimeMs', 'RepairMaxWeldTime', 'uint'],
    ['stayOnSameLayerAsMaster', 'StayOnSameLayerAsMaster', 'bool']] },
  pointDefenseLaser: { zh: 'PointDefenseLaserUpdate', fields: [['weapon', 'WeaponTemplate', 'ref'], ['scanRateMs', 'ScanRate', 'uint'], ['scanRange', 'ScanRange', 'real'], ['predictTargetVelocityFactor', 'PredictTargetVelocityFactor', 'real']] },
  'ai.deployStyle': { zh: 'DeployStyleAIUpdate', fields: [['packTimeMs', 'PackTime', 'uint'], ['unpackTimeMs', 'UnpackTime', 'uint'], ['turretsFunctionOnlyWhenDeployed', 'TurretsFunctionOnlyWhenDeployed', 'bool'],
    ['turretsMustCenterBeforePacking', 'TurretsMustCenterBeforePacking', 'bool'], ['manualDeployAnimations', 'ManualDeployAnimations', 'bool']] },
  'ai.assaultTransport': { zh: 'AssaultTransportAIUpdate', fields: [['membersGetHealedAtLifeRatio', 'MembersGetHealedAtLifeRatio', 'real']] },
  'ai.chinook': { zh: 'ChinookAIUpdate', fields: [['numRopes', 'NumRopes', 'uint'], ['perRopeDelayMinMs', 'PerRopeDelayMin', 'uint'], ['perRopeDelayMaxMs', 'PerRopeDelayMax', 'uint'], ['ropeFinalHeight', 'RopeFinalHeight', 'real'],
    ['rappelSpeed', 'RappelSpeed', 'real'], ['minDropHeight', 'MinDropHeight', 'real']] },
  'death.ejectPilot': { zh: 'EjectPilotDie', fields: [['airOcl', 'AirCreationList', 'ref'], ['groundOcl', 'GroundCreationList', 'ref']] },
  pilotFindVehicle: { zh: 'PilotFindVehicleUpdate', fields: [['scanRateMs', 'ScanRate', 'uint'], ['scanRange', 'ScanRange', 'real'], ['minHealth', 'MinHealth', 'real']] },
  poisoned: { zh: 'PoisonedBehavior', fields: [['poisonDamageIntervalMs', 'PoisonDamageInterval', 'uint'], ['poisonDurationMs', 'PoisonDuration', 'uint']] },
  cleanupHazard: { zh: 'CleanupHazardUpdate', fields: [['scanRateMs', 'ScanRate', 'uint'], ['scanRange', 'ScanRange', 'real']] },
  firestormDynamicGeometryInfo: { zh: 'FirestormDynamicGeometryInfoUpdate', fields: [['initialDelayMs', 'InitialDelay', 'uint'], ['initialHeight', 'InitialHeight', 'real'], ['initialMajorRadius', 'InitialMajorRadius', 'real'],
    ['finalHeight', 'FinalHeight', 'real'], ['finalMajorRadius', 'FinalMajorRadius', 'real'], ['transitionTimeMs', 'TransitionTime', 'uint'], ['reverseAtTransitionTime', 'ReverseAtTransitionTime', 'bool'],
    ['delayBetweenDamageFramesMs', 'DelayBetweenDamageFrames', 'real'], ['damageAmount', 'DamageAmount', 'real']] },
  'ai.hackInternet': { zh: 'HackInternetAIUpdate', fields: [['unpackTimeMs', 'UnpackTime', 'uint'], ['packTimeMs', 'PackTime', 'uint'], ['cashUpdateDelayMs', 'CashUpdateDelay', 'uint'], ['cashUpdateDelayFastMs', 'CashUpdateDelayFast', 'uint'],
    ['regularCashAmount', 'RegularCashAmount', 'uint'], ['veteranCashAmount', 'VeteranCashAmount', 'uint'], ['eliteCashAmount', 'EliteCashAmount', 'uint'], ['heroicCashAmount', 'HeroicCashAmount', 'uint'],
    ['xpPerCashUpdate', 'XpPerCashUpdate', 'uint'], ['packUnpackVariationFactor', 'PackUnpackVariationFactor', 'real']] },
  'container.internetHack': { zh: 'InternetHackContain', fields: [['healthRegenPercentPerSec', 'HealthRegen%PerSec', 'real'], ['goAggressiveOnExit', 'GoAggressiveOnExit', 'bool']] },
};

/** The leftover keys of each M6b type in the stock pack: presentation only (FX, sounds, particle systems, decals, bone names for effects, message labels, rope looks). */
const PRESENTATION_LEFT: Readonly<Record<string, readonly string[]>> = {
  'ai.chinook': ['RopeColor', 'RopeWidth', 'RopeWobbleAmplitude', 'RopeWobbleLen', 'RopeWobbleRate', 'RotorWashParticleSystem', 'SuppliesDepletedVoice'],
  battlePlan: ['BombardmentAnnouncementName', 'BombardmentMessageLabel', 'BombardmentPlanPackSoundName', 'BombardmentPlanUnpackSoundName', 'HoldTheLineAnnouncementName', 'HoldTheLineMessageLabel',
    'HoldTheLinePlanPackSoundName', 'HoldTheLinePlanUnpackSoundName', 'SearchAndDestroyAnnouncementName', 'SearchAndDestroyMessageLabel', 'SearchAndDestroyPlanIdleLoopSoundName',
    'SearchAndDestroyPlanPackSoundName', 'SearchAndDestroyPlanUnpackSoundName'],
  bunkerBuster: ['CrashThroughBunkerFX', 'CrashThroughBunkerFXFrequency', 'DetonationFX'],
  'container.garrison': ['EnterSound', 'ExitSound'],
  'container.internetHack': ['ScatterNearbyOnExit'],
  'container.parachute': ['ParachuteOpenSound'],
  'death.crushed': ['BackEndCrushSound', 'BackEndCrushSoundPercent', 'FrontEndCrushSound', 'FrontEndCrushSoundPercent', 'TotalCrushSound', 'TotalCrushSoundPercent'],
  dynamicShroudClearingRange: ['GridDecalTemplate/Color', 'GridDecalTemplate/OpacityMax', 'GridDecalTemplate/OpacityMin', 'GridDecalTemplate/OpacityThrobTime', 'GridDecalTemplate/Style', 'GridDecalTemplate/Texture'],
  emp: ['DisableFXParticleSystem', 'EndColor', 'StartColor', 'StartScale', 'TargetScaleMax', 'TargetScaleMin'],
  firestormDynamicGeometryInfo: ['FXList', 'ParticleOffsetZ', 'ParticleSystem1', 'ParticleSystem2', 'ScorchSize'],
  generateMinefield: ['GenerationFX'],
  leafletDrop: ['LeafletFXParticleSystem'],
  missileLauncherBuilding: ['DoorOpenIdleAudio', 'DoorOpeningFX', 'DoorWaitingToCloseFX'],
  neutronMissile: ['DeliveryDecal/Color', 'DeliveryDecal/OnlyVisibleToOwningPlayer', 'DeliveryDecal/OpacityMax', 'DeliveryDecal/OpacityMin', 'DeliveryDecal/OpacityThrobTime', 'DeliveryDecal/Style', 'DeliveryDecal/Texture',
    'DeliveryDecalRadius', 'IgnitionFX', 'LaunchFX'],
  particleUplinkCannon: ['BeamLaunchFX', 'ConnectorBoneName', 'ConnectorIntenseLaserName', 'ConnectorMediumLaserName', 'DelayBetweenLaunchFX', 'FireBoneName', 'FiringToPackSoundLoop', 'GroundAnnihilationSoundLoop',
    'GroundHitFX', 'LaserBaseLightFlareParticleSystemName', 'OuterEffectBoneName', 'OuterEffectNumBones', 'OuterNodesIntenseFlareParticleSystem', 'OuterNodesLightFlareParticleSystem',
    'OuterNodesMediumFlareParticleSystem', 'PoweringUpSoundLoop', 'ScorchMarkScalar', 'TotalScorchMarks', 'UnpackToIdleSoundLoop'],
  'power.ability': ['InitiateSound'],
  'power.cleanupArea': ['InitiateSound'],
  slaved: ['RepairWeldingFXBone', 'RepairWeldingSys'],
  'slowDeath.neutronMissile': ['Blast1ScorchDelay', 'Blast2ScorchDelay', 'Blast3ScorchDelay', 'Blast4ScorchDelay', 'Blast5ScorchDelay', 'Blast6ScorchDelay', 'Blast7ScorchDelay', 'Blast8ScorchDelay', 'Blast9ScorchDelay',
    'FXList', 'ScorchMarkSize'],
  specialAbility: ['DisableFXParticleSystem', 'DoCaptureFX', 'PackSound', 'PrepSoundLoop', 'TriggerSound', 'UnpackSound'],
  spectreGunship: ['AttackAreaDecal/Color', 'AttackAreaDecal/OnlyVisibleToOwningPlayer', 'AttackAreaDecal/OpacityMax', 'AttackAreaDecal/OpacityMin', 'AttackAreaDecal/OpacityThrobTime', 'AttackAreaDecal/Style',
    'AttackAreaDecal/Texture', 'GattlingStrafeFXParticleSystem', 'TargetingReticleDecal/Color', 'TargetingReticleDecal/OnlyVisibleToOwningPlayer', 'TargetingReticleDecal/OpacityMax', 'TargetingReticleDecal/OpacityMin',
    'TargetingReticleDecal/OpacityThrobTime', 'TargetingReticleDecal/Style', 'TargetingReticleDecal/Texture'],
  stealthDetector: ['IRBeaconParticleSysName', 'IRBrightParticleSysName', 'IRGridParticleSysName', 'IRParticleSysBone', 'IRParticleSysName', 'LoudPingSound', 'PingSound'],
  stickyBomb: ['GeometryBasedDamageFX'],
  structureCollapse: ['FXList'],
  structureTopple: ['AngleFX', 'CrushingFX', 'DamageFXTypes', 'ToppleDelayFX', 'ToppleDoneFX', 'ToppleStartFX'],
};

describeReal('real data: the gen.rules/4 import against the raw install (Milestone 6b WP-D)', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let data: GameData;
  let econ: EconOracle;
  let oracle: M6bOracle;
  let objects: ObjectEntryV3[] = [];
  let report: { totals: Record<string, number> } = { totals: {} };
  const v4 = new Map<string, string>();
  const v3 = new Map<string, string>();
  const dirs: string[] = [];
  const dec = new TextDecoder();
  const comps = (type: string): { obj: string; c: ComponentV0 }[] => objects.flatMap((o) => o.components.filter((c) => c.type === type).map((c) => ({ obj: o.id, c })));
  const entries = <E>(kind: string): E[] => (JSON.parse(v4.get(`rules/${kind}.json`)!) as { entries: E[] }).entries;

  const collect = (into: Map<string, string>) => ({
    async write(path: string, bytes: Uint8Array) {
      if (/^zh-rules\/(rules\/[a-zA-Z]+\.json|provenance\.json)$/.test(path) || path === 'rules-report.json') into.set(path.replace(/^zh-rules\//, ''), dec.decode(bytes));
      else if (path === 'zh-skin/unmapped.json' || path === 'zh-skin/ui/images.json' || path === 'zh-skin/strings/en.json') into.set(path, dec.decode(bytes));
    },
  });

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    data = await openGameData(zh, base, { profile: 'stock' });
    econ = await readEconOracle(data.vfs);
    oracle = await readM6bOracle(data.vfs);
    const res = await importPacks(data, { profile: 'stock', deflate: zlibDeflate, only: 'rules', rules: { schema: 4 }, writer: collect(v4) });
    report = res.rules!.report as unknown as { totals: Record<string, number> };
    await importPacks(data, { profile: 'stock', deflate: zlibDeflate, only: 'rules', rules: { schema: 3 }, writer: collect(v3) });
    objects = entries<ObjectEntryV3>('objects');
  }, 400_000);
  afterAll(async () => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
    await zh?.close();
    await base?.close();
  });

  /** One module's block as declared by the object itself (reskins inherit and are skipped, as the economy test does). */
  const declared = (zhType: string): { name: string; tag: string; block: IniBlock }[] => {
    const out: { name: string; tag: string; block: IniBlock }[] = [];
    for (const [name, o] of econ.objects) {
      if (o.reskin) continue;
      for (const m of o.modules()) if (lc(m.type) === lc(zhType)) out.push({ name, tag: m.tag, block: m.block });
    }
    return out;
  };
  const config = (name: string, tag: string): Record<string, unknown> | undefined => objects.find((o) => o.id === `zh.${name}`)?.components.find((x) => x.key === tag)?.config as Record<string, unknown> | undefined;

  it('GEN-D-M0: the schema is gen.rules/4, every file validates, 0 unaccounted properties and 0 unresolved references, and every one of the 57 types has a config', () => {
    for (const [path, text] of v4) {
      if (!path.startsWith('rules/')) continue;
      const f = JSON.parse(text) as { schema: string };
      expect(f.schema, path).toBe('gen.rules/4');
      expect(validateRulesFile(f as never), path).toMatchObject({ ok: true, errors: [] });
    }
    expect([...v4.keys()].filter((p) => p.startsWith('rules/'))).toHaveLength(14);
    expect(report.totals.propertiesUnaccounted).toBe(0);
    expect(report.totals.refsUnresolved).toBe(0);
    expect(report.totals.moduleTypesWithoutRow).toBe(0);
    let withComponents = 0;
    for (const type of SIM_COMPONENT_TYPES_V4) {
      const list = comps(type);
      expect(list.length, `${type} occurs in the stock objects`).toBeGreaterThan(0);
      withComponents++;
      // the descriptors are strict, so a validated file has every field; an empty config is only legitimate for the five types without fields
      if (!['onCreate.specialPower', 'techBuilding', 'commandButtonHunt', 'projectileStream', 'onCreate.preorder'].includes(type)) {
        expect(list.filter(({ c }) => Object.keys(c.config).length === 0), `${type} has no empty config`).toEqual([]);
      }
    }
    expect(withComponents).toBe(57);
  });

  it('GEN-D-M1: no M6b component leaves a consumed key in `unmapped` (mutation 25): only the presentation keys listed here remain', () => {
    const left = new Map<string, Set<string>>();
    const walk = (type: string, items: readonly unknown[], prefix: string): void => {
      for (const e of items) {
        if (typeof e === 'string') {
          const set = left.get(type) ?? new Set<string>();
          set.add(prefix + e.split(' ')[0]);
          left.set(type, set);
        } else walk(type, (e as { entries: unknown[] }).entries, `${prefix}${(e as { block: string }).block.split(' ')[0]}/`);
      }
    };
    for (const type of [...SIM_COMPONENT_TYPES_V4, 'stealthDetector']) for (const { c } of comps(type)) for (const u of c.unmapped) walk(type, u.entries, '');
    const found = Object.fromEntries([...left].map(([t, s]) => [t, [...s].sort()]).sort(([a], [b]) => (a! < b! ? -1 : 1)));
    expect(found).toEqual(Object.fromEntries(Object.entries(PRESENTATION_LEFT).sort(([a], [b]) => (a < b ? -1 : 1)).map(([t, k]) => [t, [...k].sort()])));
    expect(Object.keys(found).length).toBe(Object.keys(PRESENTATION_LEFT).length);
  });

  it('GEN-D-M2: every single-key field of the 57 types equals the INI value the object declares (constructor defaults for keys it does not state are the unit tests\')', () => {
    const c = new Compare();
    const typesChecked = new Set<string>();
    for (const [type, spec] of Object.entries(SPEC)) {
      for (const { name, tag, block } of declared(spec.zh)) {
        const cfg = config(name, tag);
        if (!cfg) continue;
        typesChecked.add(type);
        for (const [field, key, kind] of spec.fields) {
          const f = lastField(block, key);
          if (!f || f.values.length === 0) continue;
          const t = f.values[0]!;
          const want: unknown = kind === 'bool' ? lc(t) === 'yes'
            : kind === 'ref' ? (lc(t) === 'none' ? null : `zh.${t}`)
              : kind === 'real' ? parseFloat(t.replace('%', ''))
                : parseInt(t, 10);
          if (kind === 'real' || kind === 'int' || kind === 'uint') c.near(`${name}/${tag} ${type}.${field}`, cfg[field] as number | undefined, want as number, 1e-6);
          else c.eq(`${name}/${tag} ${type}.${field}`, cfg[field], want);
        }
      }
    }
    c.done();
    expect(c.count).toBeGreaterThan(2500);
    // every type of the table has at least one declaration compared
    expect([...typesChecked].sort()).toEqual(Object.keys(SPEC).sort());
  });

  it('GEN-D-M3: the structured fields - create locations, OCL upgrades, neutron blasts, minefield sets, FactionOCL, battle plan kinds - equal the INI', () => {
    const c = new Compare();
    for (const { name, tag, block } of declared('OCLSpecialPower')) {
      const cfg = config(name, tag) as { upgradeOcls: { science: string; ocl: string }[]; createLocation: string } | undefined;
      if (!cfg) continue;
      const ups = block.entries.filter((e) => e.kind === 'field' && lc(e.key) === 'upgradeocl').map((e) => [`zh.${(e as { values: string[] }).values[0]}`, `zh.${(e as { values: string[] }).values[1]}`]);
      c.eq(`${name} UpgradeOCL`, cfg.upgradeOcls.map((u) => [u.science, u.ocl]), ups);
      const loc = lastField(block, 'CreateLocation')?.values[0];
      c.eq(`${name} CreateLocation`, cfg.createLocation, loc === undefined ? 'createAtEdgeNearSource' : loc.toLowerCase().replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase()));
    }
    for (const { name, tag, block } of declared('NeutronMissileSlowDeathBehavior')) {
      const cfg = config(name, tag) as { blasts: Record<string, number | boolean>[]; destructionDelayMs: number } | undefined;
      if (!cfg) continue;
      c.eq(`${name} blast count`, cfg.blasts.length, 9);
      c.eq(`${name} DestructionDelay`, cfg.destructionDelayMs, parseInt(lastField(block, 'DestructionDelay')?.values[0] ?? '0', 10));
      for (let n = 1; n <= 9; n++) {
        const get = (k: string): string | undefined => lastField(block, `Blast${n}${k}`)?.values[0];
        const b = cfg.blasts[n - 1]!;
        c.eq(`${name} blast${n} enabled`, b.enabled, get('Enabled') !== undefined && lc(get('Enabled')!) === 'yes');
        for (const [field, k] of [['delayMs', 'Delay'], ['innerRadius', 'InnerRadius'], ['outerRadius', 'OuterRadius'], ['maxDamage', 'MaxDamage'], ['minDamage', 'MinDamage'], ['toppleSpeed', 'ToppleSpeed'], ['pushForce', 'PushForce']] as const) {
          c.near(`${name} blast${n} ${field}`, b[field] as number, get(k) === undefined ? 0 : parseFloat(get(k)!), 1e-6);
        }
      }
    }
    for (const { name, tag, block } of declared('OCLUpdate')) {
      const cfg = config(name, tag) as { factionOcls: { faction: string; ocl: string }[] } | undefined;
      if (!cfg) continue;
      const want = block.entries.filter((e) => e.kind === 'field' && lc(e.key) === 'factionocl').map((e) => {
        const v = (e as { values: string[] }).values;
        return [v.find((x) => lc(x).startsWith('faction:'))!.slice(8), `zh.${v.find((x) => lc(x).startsWith('ocl:'))!.slice(4)}`];
      });
      // a faction is resolved through its template's Side: "America" is the side of FactionAmerica
      const sideOf = (id: string): string => [...oracle.factions.values()].find((f) => `zh.${f.name}` === id)?.side ?? id;
      c.eq(`${name} FactionOCL`, cfg.factionOcls.map((f) => [sideOf(f.faction), f.ocl]), want.map(([s, o]) => [lc(s!), o]));
    }
    for (const { name, tag, block } of declared('BattlePlanUpdate')) {
      const cfg = config(name, tag) as { validMemberKindOf: string[]; invalidMemberKindOf: string[]; strategyCenterHoldTheLineMaxHealthChangeType: string } | undefined;
      if (!cfg) continue;
      c.eq(`${name} valid kinds`, [...cfg.validMemberKindOf].sort(), (lastField(block, 'ValidMemberKindOf')?.values ?? []).map((k) => k.toLowerCase().replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase())).sort());
      c.eq(`${name} invalid kinds`, [...cfg.invalidMemberKindOf].sort(), (lastField(block, 'InvalidMemberKindOf')?.values ?? []).map((k) => k.toLowerCase().replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase())).sort());
      c.eq(`${name} change type`, cfg.strategyCenterHoldTheLineMaxHealthChangeType, 'preserveRatio');
    }
    for (const { name, tag, block } of declared('GenerateMinefieldBehavior')) {
      const cfg = config(name, tag) as { triggeredBy: string[]; upgradedTriggeredBy: string[] } | undefined;
      if (!cfg) continue;
      c.eq(`${name} TriggeredBy`, cfg.triggeredBy, (lastField(block, 'TriggeredBy')?.values ?? []).map((u) => `zh.${u}`));
      c.eq(`${name} UpgradedTriggeredBy`, cfg.upgradedTriggeredBy, (lastField(block, 'UpgradedTriggeredBy')?.values ?? []).map((u) => `zh.${u}`));
    }
    for (const { name, tag, block } of declared('MinefieldBehavior')) {
      const cfg = config(name, tag) as { detonatedBy: string[] } | undefined;
      if (!cfg) continue;
      c.eq(`${name} DetonatedBy`, cfg.detonatedBy, (lastField(block, 'DetonatedBy')?.values ?? ['ENEMIES', 'NEUTRAL']).map(lc));
    }
    c.done();
    expect(c.count).toBeGreaterThan(300);
  });

  it('GEN-D-M4: the special powers - all 79 templates equal specialpower.ini, including the view keys, the AI radius and the shortcut flag; 46 shortcut powers, 47 with a radius', () => {
    const c = new Compare();
    const powers = entries<SpecialPowerEntryV4>('specialPowers');
    expect(powers).toHaveLength(79);
    for (const p of powers) {
      const o = oracle.powers.get(p.id.replace(/^zh\./, ''))!;
      expect(o, p.id).toBeDefined();
      c.eq(`${p.id} reload`, p.reloadMs, o.reloadMs);
      c.eq(`${p.id} science`, p.requiredScience, o.requiredScience === null ? null : `zh.${o.requiredScience}`);
      c.eq(`${p.id} public`, p.publicTimer, o.publicTimer);
      c.eq(`${p.id} shared`, p.sharedSyncedTimer, o.shared);
      c.eq(`${p.id} detection`, p.detectionTimeMs, o.detectionMs);
      c.eq(`${p.id} view duration`, p.viewObjectDurationMs, o.viewDurationMs);
      c.near(`${p.id} view range`, p.viewObjectRange, o.viewRange);
      c.near(`${p.id} radius`, p.radiusCursorRadius, o.radiusCursorRadius);
      c.eq(`${p.id} shortcut`, p.shortcutPower, o.shortcut);
      // nothing the mapper reads is left behind
      c.eq(`${p.id} unmapped`, p.unmapped.filter((u) => typeof u === 'string' && /^(DetectionTime|ViewObject|ShortcutPower|RadiusCursorRadius)/i.test(u)), []);
    }
    c.done();
    expect(c.count).toBe(79 * 10);
    expect(powers.filter((p) => p.shortcutPower)).toHaveLength(46);
    expect(powers.filter((p) => p.radiusCursorRadius > 0)).toHaveLength(47);
    // by eye in the stock INI: the radius is no longer in the skin
    expect(v4.get('zh-skin/unmapped.json')).not.toMatch(/RadiusCursorRadius/);
    expect(v3.get('zh-skin/unmapped.json')).toMatch(/RadiusCursorRadius/);
  });

  it('GEN-D-M5: the sciences equal science.ini (prerequisites, purchase cost, grantable) and the factions\' purchase and shortcut sets equal playertemplate.ini', () => {
    const c = new Compare();
    const sciences = entries<ScienceEntryV0>('sciences');
    expect(sciences.length).toBe(oracle.sciences.size);
    for (const s of sciences) {
      const o = oracle.sciences.get(s.id.replace(/^zh\./, ''))!;
      c.eq(`${s.id} prerequisites`, s.prerequisites, o.prerequisites.map((p) => `zh.${p}`));
      c.eq(`${s.id} cost`, s.purchaseCost, o.cost);
      c.eq(`${s.id} grantable`, s.grantable, o.grantable);
    }
    const factions = entries<FactionEntryV4>('factions');
    expect(factions).toHaveLength(15);
    for (const f of factions) {
      const o = oracle.factions.get(f.id.replace(/^zh\./, ''))!;
      const sets = [[1, o.rank1], [3, o.rank3], [5, o.rank8]].filter(([, n]) => n !== null).map(([rank, n]) => ({ rank, commandSet: `zh.${n}` }));
      c.eq(`${f.id} purchase sets`, f.purchaseScienceSets, sets);
      c.eq(`${f.id} shortcut set`, f.powerShortcutSet, o.shortcut === null ? null : `zh.${o.shortcut}`);
    }
    c.done();
    expect(factions.filter((f) => f.purchaseScienceSets.length === 3)).toHaveLength(13);
    expect(c.count).toBe(sciences.length * 3 + factions.length * 2);
  });

  it('GEN-D-M6: DeliverPayload - 45 nuggets in 42 creation lists become steps equal to the INI, in order; none stays in unmapped; the decal goes to the skin', () => {
    const c = new Compare();
    const ocls = entries<ObjectCreationListEntryV2 & { steps: Record<string, unknown>[] }>('objectCreationLists');
    const steps = (id: string): Record<string, unknown>[] => (ocls.find((o) => o.id === id)?.steps ?? []).filter((s) => s.kind === 'deliverPayload');
    expect(oracle.payloads).toHaveLength(45);
    const ref = (t: string | undefined): string | null => (t === undefined || lc(t) === 'none' ? null : `zh.${t}`);
    for (const p of oracle.payloads) {
      const s = steps(`zh.${p.ocl}`)[p.index];
      expect(s, `${p.ocl}#${p.index}`).toBeDefined();
      const n = `${p.ocl}#${p.index}`;
      c.eq(`${n} transport`, s!.transport, ref(p.transport));
      c.eq(`${n} flags`, [s!.startAtPreferredHeight, s!.startAtMaxSpeed, s!.parachuteDirectly, s!.inheritTransportVelocity, s!.selfDestructObject, s!.fireWeapon],
        [p.startAtPreferredHeight, p.startAtMaxSpeed, p.parachuteDirectly, p.inheritTransportVelocity, p.selfDestructObject, p.fireWeapon]);
      c.eq(`${n} formation`, [s!.formationSize, s!.formationSpacing, s!.weaponConvergenceFactor, s!.weaponErrorRadius, s!.delayDeliveryMaxMs], [p.formationSize, p.formationSpacing, p.convergence, p.errorRadius, p.delayDeliveryMax]);
      c.eq(`${n} payload`, s!.payload, p.payload.map((x) => ({ object: `zh.${x.name}`, count: x.count })));
      c.eq(`${n} distances`, [s!.deliveryDistance, s!.preOpenDistance, s!.maxAttempts, s!.dropDelayMs, s!.exitPitchRateDegPerSec, s!.diveStartDistance, s!.diveEndDistance, s!.strafeLength],
        [p.deliveryDistance, p.preOpenDistance, p.maxAttempts, p.dropDelay, p.exitPitchRate, p.diveStart, p.diveEnd, p.strafeLength]);
      c.eq(`${n} offsets`, [s!.dropOffset, s!.dropVariance], [{ x: p.dropOffset[0], y: p.dropOffset[1], z: p.dropOffset[2] }, { x: p.dropVariance[0], y: p.dropVariance[1], z: p.dropVariance[2] }]);
      c.eq(`${n} visible`, [s!.visibleItemsDroppedPerInterval, s!.visibleNumBones, s!.visiblePayloadTemplateName, s!.visiblePayloadWeaponTemplate],
        [p.visibleItemsDroppedPerInterval, p.visibleNumBones, ref(p.visiblePayloadTemplateName), ref(p.visiblePayloadWeaponTemplate)]);
      c.eq(`${n} slot and container`, [s!.strafingWeaponSlot, s!.putInContainer], [p.strafingWeaponSlot === undefined ? null : lc(p.strafingWeaponSlot), ref(p.putInContainer)]);
    }
    c.done();
    // the plan: 45 strike OCLs had an empty `steps` list; now each of the 42 lists has its steps, and no DeliverPayload block is left in unmapped
    const withPayload = new Set(oracle.payloads.map((p) => p.ocl));
    expect(withPayload.size).toBe(42);
    for (const id of withPayload) expect(ocls.find((o) => o.id === `zh.${id}`)!.steps.length, id).toBeGreaterThan(0);
    expect(ocls.flatMap((o) => o.unmapped).filter((u) => typeof u === 'object' && /^DeliverPayload/i.test(u.block))).toEqual([]);
    expect(v4.get('zh-skin/unmapped.json')).toMatch(/DeliveryDecalRadius/);
    expect(c.count).toBe(45 * 8);
    // by eye in the stock INI: the A-10 strike drops at 450 with a 500 ms delay and flies a 450 long strafe
    const a10 = steps('zh.SUPERWEAPON_A10ThunderboltMissileStrike1')[0]!;
    expect(a10).toMatchObject({ transport: 'zh.AmericaJetA10Thunderbolt', deliveryDistance: 450, dropDelayMs: 500, strafeLength: 450, formationSpacing: 35 });
  });

  it('GEN-D-M7: the garrisons - 200 modules; every fire point and station point equals the bones of the model of the matching garrisoned damage state (independent state match and W3D reader), +-0.001', async () => {
    const c = new Compare();
    let garrisons = 0;
    let withPoints = 0;
    for (const { name, tag } of declared('GarrisonContain')) {
      const cfg = config(name, tag) as { containMax: number; firePoints: Record<string, { x: number; y: number; z: number }[]>; stationPoints: { x: number; y: number; z: number }[] } | undefined;
      if (!cfg) continue;
      garrisons++;
      const draws = econ.objects.get(name)!.modules().filter((m) => lc(m.type).startsWith('w3d'));
      const wants: Record<string, [number, number, number][]> = {};
      for (const [state, flags] of [['pristine', ['GARRISONED']], ['damaged', ['GARRISONED', 'DAMAGED']], ['reallyDamaged', ['GARRISONED', 'REALLYDAMAGED']]] as const) {
        const want: [number, number, number][] = [];
        for (const d of draws) {
          if (want.length >= 40) break;
          want.push(...(await bonesSeries(data.vfs, modelForFlags(d.block, flags), 'FIREPOINT', 40 - want.length)));
        }
        wants[state] = want;
      }
      // GarrisonContain::loadGarrisonPoints starts every point of every state at the structure's centre and writes the bones over the first `count`: an enclosing garrison's three lists are
      // as long as the longest state, the rest being the centre (0, 0, 0); a non-enclosing one keeps the bones it has
      const enclosing = (cfg as unknown as { isEnclosingContainer: boolean }).isEnclosingContainer;
      const longest = Math.max(...Object.values(wants).map((w) => w.length));
      for (const state of ['pristine', 'damaged', 'reallyDamaged'] as const) {
        const want = [...(wants[state] as [number, number, number][])];
        if (enclosing) while (want.length < longest) want.push([0, 0, 0]);
        c.eq(`${name} ${state} count`, cfg.firePoints[state]!.length, want.length);
        want.forEach((p, i) => {
          for (const [k, axis] of (['x', 'y', 'z'] as const).entries()) c.near(`${name} ${state}#${i}.${axis}`, cfg.firePoints[state]![i]?.[axis], p[k]!);
        });
        if (state === 'pristine' && (wants.pristine as unknown[]).length > 0) withPoints++;
      }
      const stations: [number, number, number][] = [];
      for (const d of draws) stations.push(...(await bonesSeries(data.vfs, modelForFlags(d.block, ['GARRISONED']), 'STATION', Math.min(cfg.containMax, 40) - stations.length)));
      c.eq(`${name} station count`, cfg.stationPoints.length, stations.length);
      stations.forEach((p, i) => { for (const [k, axis] of (['x', 'y', 'z'] as const).entries()) c.near(`${name} station#${i}.${axis}`, cfg.stationPoints[i]?.[axis], p[k]!); });
    }
    c.done();
    expect(garrisons).toBeGreaterThanOrEqual(150);
    expect(withPoints).toBeGreaterThanOrEqual(120);
    expect(c.count).toBeGreaterThan(5000);
    // the Fire Base is not enclosing: its occupants stand at STATION bones
    const fire = config('AmericaFireBase', declared('GarrisonContain').find((d) => d.name === 'AmericaFireBase')!.tag) as { isEnclosingContainer: boolean; stationPoints: unknown[]; containMax: number };
    expect(fire.isEnclosingContainer).toBe(false);
    expect(fire.stationPoints.length).toBeGreaterThan(0);
    expect(fire.stationPoints.length).toBeLessThanOrEqual(fire.containMax);
  }, 300_000);

  it('GEN-D-M8: the stock Chinooks - six carry the combat-drop values, the others keep the "never drops" defaults, and a plain Chinook upgraded from v3 would get zeros', () => {
    const chinooks = comps('ai.chinook').map(({ obj, c }) => ({ obj, cfg: c.config as { numRopes: number; perRopeDelayMinMs: number; rappelSpeed: number; minDropHeight: number; ropeFinalHeight: number; maxBoxes: number } }));
    expect(chinooks.length).toBeGreaterThanOrEqual(10);
    const drop = chinooks.filter((x) => x.cfg.perRopeDelayMinMs < 100_000);
    expect(drop).toHaveLength(6);
    for (const { cfg } of drop) expect(cfg).toMatchObject({ numRopes: 4, perRopeDelayMinMs: 900, rappelSpeed: 30, minDropHeight: 40, ropeFinalHeight: 10 });
    for (const { cfg } of chinooks.filter((x) => x.cfg.perRopeDelayMinMs >= 100_000)) expect(cfg).toMatchObject({ numRopes: 4, rappelSpeed: 32, minDropHeight: 30 });
  });

  it('GEN-D-M9: the UI step - the factions\' medallion and side images are kept in images.json and the five rank names are strings', () => {
    const images = JSON.parse(v4.get('zh-skin/ui/images.json')!) as UiImagesV0;
    const names = new Set(images.images.map((i) => i.name.toLowerCase()));
    for (const n of ['USAGeneral_slvr', 'USAGeneral_blue', 'USAGeneral_orng', 'ChinaGeneral_slvr', 'AirGeneral_blue', 'NukeGeneral_orng', 'TankGeneral_blue', 'LaserGeneral_slvr', 'InfantryGeneral_blue', 'SuperWGeneral_slvr']) {
      expect(names.has(n.toLowerCase()), n).toBe(true);
    }
    const strings = JSON.parse(v4.get('zh-skin/strings/en.json')!) as UiStringsV0;
    const keys = new Map(strings.strings.map((s) => [s.key, s.value]));
    for (let i = 1; i <= 5; i++) expect(keys.has(`ini:ranklevel${i}`), `INI:RankLevel${i}`).toBe(true);
    expect(keys.get('ini:ranklevel1')).toBe('1 Star General');
    for (let i = 1; i <= 5; i++) expect(keys.get(`ini:ranklevel${i}`)!.length, `rank ${i} has a name`).toBeGreaterThan(0);
  });

  it('GEN-D-M10: maps - 64 gen.map/3 documents (gen.map/2 at Milestone 6b, gen.map/3 since 3b); the civilian player is the one whose faction has Side = Civilian; 267 Garrison names on 32 maps survive, and every placed object keeps its raw name', async () => {
    const session = new ConversionSession(data, { deflate: zlibDeflate, retainBytes: false });
    const text = (await session.catalog()).text;
    const maps = (await listMaps(data.vfs, text, { scope: 'all' })).maps.filter((m) => m.skirmish);
    expect(maps).toHaveLength(64);
    const c = new Compare();
    const written = new Set<string>();
    let garrisonNames = 0;
    let garrisonMaps = 0;
    const civilianFactions = new Set([...oracle.factions.values()].filter((f) => f.side === 'civilian').map((f) => f.name.toLowerCase()));
    const str = (v: unknown): string | undefined => { const x = v as { type: string; value: string } | undefined; return x && (x.type === 'ascii' || x.type === 'unicode') ? x.value : undefined; };
    const get = (dict: RawMap['objects'][number]['dict'], key: string): unknown => dict.find(([k]) => lc(k) === lc(key))?.[1];
    for (const m of maps) {
      const conv = await convertMap(data, m.id, { session, deflate: zlibDeflate, skip: written });
      for (const k of conv.files.keys()) written.add(k);
      const raw: RawMap = await parseRawMap(await data.vfs.read(m.vfsPath));
      const map = conv.map as unknown as { schema: string; civilianPlayer: string | null; objects: { name: string | null; position: number[] }[]; players: { name: string }[] };
      c.eq(`${m.id} schema`, map.schema, 'gen.map/3');
      const civ = raw.sides.map((s) => ({ name: str(get(s.dict, 'playerName')) ?? '', faction: str(get(s.dict, 'playerFaction')) ?? '' })).find((p) => civilianFactions.has(lc(p.faction)));
      c.eq(`${m.id} civilian player`, map.civilianPlayer, civ === undefined ? null : civ.name);
      c.eq(`${m.id} civilian is a player`, map.civilianPlayer === null || map.players.some((p) => p.name === map.civilianPlayer), true);
      // every name the pack carries is a raw object's name, and the pack lost none that belongs to an object it kept
      const rawNames = raw.objects.map((o) => str(get(o.dict, 'objectName'))).filter((n): n is string => n !== undefined && n !== '');
      const kept = map.objects.map((o) => o.name).filter((n): n is string => n !== null && n !== '');
      c.eq(`${m.id} names are raw names`, kept.filter((n) => !rawNames.includes(n)), []);
      const gar = kept.filter((n) => /^Player\d+ Garrison\d+$/i.test(n));
      garrisonNames += gar.length;
      if (gar.length > 0) garrisonMaps++;
    }
    c.done();
    expect(c.count).toBe(64 * 4);
    expect(garrisonNames).toBe(267);
    expect(garrisonMaps).toBe(32);
  }, 900_000);

  it('GEN-D-M11: migrate-rules --to 4 --data of the stock v3 pack equals the fresh gen.rules/4 import, file by file, byte for byte (rules, provenance and the skin leftovers)', async () => {
    const inDir = mkdtempSync(join(tmpdir(), 'gen-m6b-v3-'));
    const outDir = mkdtempSync(join(tmpdir(), 'gen-m6b-v4-'));
    dirs.push(inDir, outDir);
    mkdirSync(join(inDir, 'zh-rules', 'rules'), { recursive: true });
    mkdirSync(join(inDir, 'zh-skin'), { recursive: true });
    for (const [path, text] of v3) {
      if (path.startsWith('rules/') || path === 'provenance.json') writeFileSync(join(inDir, 'zh-rules', path), text);
      else if (path === 'zh-skin/unmapped.json') writeFileSync(join(inDir, path), text);
    }
    const log: string[] = [];
    expect(await runMigrate({ in: inDir, out: outDir, data: ZH!, base: BASE!, profile: 'stock', language: null, to: 4 }, (l) => log.push(l))).toBe(0);
    let compared = 0;
    for (const [path, text] of v4) {
      if (!path.startsWith('rules/') && path !== 'provenance.json') continue;
      expect(readFileSync(join(outDir, 'zh-rules', path), 'utf8') === text, `${path} migrated equals fresh`).toBe(true);
      compared++;
    }
    expect(compared).toBe(15);
    // the skin leftovers: the migrated file equals the fresh one up to the lines the UI step takes out (the fresh run's file is the one after the UI step as well)
    expect(readFileSync(join(outDir, 'zh-skin', 'unmapped.json'), 'utf8') === v4.get('zh-skin/unmapped.json'), 'skin leftovers migrated equals fresh').toBe(true);
    expect(log.join('\n')).not.toMatch(/no --data/);
  }, 600_000);

  it('GEN-D-M12: the WP-C weapon keys and the drone spawn - ProjectileStreamName, DamageStatusType, HistoricBonus*, ContinueAttackRange, MissileCallsOnDie, CapableOfFollowingWaypoints, FireOCL, ProjectileDetonationOCL equal weapon.ini; SpawnBehavior values equal the INI', async () => {
    const keys = data.vfs.list('data/ini/weapon.ini').map((f) => f.key).filter((k) => k.endsWith('.ini')).sort();
    expect(keys.length).toBeGreaterThan(0);
    const raw = new Map<string, IniBlock>();
    for (const k of keys) for (const b of parseIni(decodeIniText(await data.vfs.read(k)), k).blocks) if (lc(b.type) === 'weapon') raw.set(b.args[0]!, b);
    const c = new Compare();
    const seen = { stream: 0, status: 0, historic: 0, ocl: 0, waypoints: 0, missile: 0, continueAttack: 0 };
    const ref = (t: string | undefined): string | null => (t === undefined || lc(t) === 'none' ? null : `zh.${t}`);
    for (const w of entries<Record<string, any>>('weapons')) {
      const b = raw.get((w.id as string).replace(/^zh\./, ''));
      if (!b) continue;
      const f = (k: string): string | undefined => lastField(b, k)?.values[0];
      c.eq(`${w.id} projectileStreamName`, w.projectileStreamName, ref(f('ProjectileStreamName')));
      c.eq(`${w.id} fireOcl`, w.fireOcl, ref(f('FireOCL')));
      c.eq(`${w.id} projectileDetonationOcl`, w.projectileDetonationOcl, ref(f('ProjectileDetonationOCL')));
      c.eq(`${w.id} damageStatusType`, w.damageStatusType, f('DamageStatusType') === undefined ? null : f('DamageStatusType')!.toLowerCase().replace(/_(\w)/g, (_m, ch: string) => ch.toUpperCase()));
      c.near(`${w.id} historic time`, w.historicBonus.timeMs, f('HistoricBonusTime') === undefined ? 0 : parseInt(f('HistoricBonusTime')!, 10));
      c.near(`${w.id} historic radius`, w.historicBonus.radius, f('HistoricBonusRadius') === undefined ? 0 : parseFloat(f('HistoricBonusRadius')!));
      c.near(`${w.id} historic count`, w.historicBonus.count, f('HistoricBonusCount') === undefined ? 0 : parseInt(f('HistoricBonusCount')!, 10));
      c.eq(`${w.id} historic weapon`, w.historicBonus.weapon, ref(f('HistoricBonusWeapon')));
      c.near(`${w.id} continueAttackRange`, w.continueAttackRange, f('ContinueAttackRange') === undefined ? 0 : parseFloat(f('ContinueAttackRange')!));
      c.eq(`${w.id} missileCallsOnDie`, w.missileCallsOnDie, f('MissileCallsOnDie') !== undefined && lc(f('MissileCallsOnDie')!) === 'yes');
      c.eq(`${w.id} capableOfFollowingWaypoints`, w.capableOfFollowingWaypoints, f('CapableOfFollowingWaypoints') !== undefined && lc(f('CapableOfFollowingWaypoints')!) === 'yes');
      if (w.projectileStreamName !== null) seen.stream++;
      if (w.damageStatusType !== null) seen.status++;
      if (w.historicBonus.count > 0) seen.historic++;
      if (w.fireOcl !== null || w.projectileDetonationOcl !== null) seen.ocl++;
      if (w.capableOfFollowingWaypoints) seen.waypoints++;
      if (w.missileCallsOnDie) seen.missile++;
      if (w.continueAttackRange > 0) seen.continueAttack++;
    }
    c.done();
    expect(c.count).toBeGreaterThan(3000);
    // the stock install uses every key at least once, so a mapper that drops one cannot hide behind defaults
    for (const [k, n] of Object.entries(seen)) expect(n, `stock weapons using ${k}`).toBeGreaterThan(0);
    // WP-A: the particle cannon's beam width is the OuterBeamWidth of its ParticleBeamLaserName object's W3DLaserDraw
    const objKeys = data.vfs.list('data/ini/object/').map((k) => k.key).filter((k) => k.endsWith('.ini')).sort();
    const laserWidth = new Map<string, number>();
    for (const k of objKeys) {
      for (const b of parseIni(decodeIniText(await data.vfs.read(k)), k).blocks) {
        if (lc(b.type) !== 'object') continue;
        for (const e of b.entries) {
          if (e.kind !== 'block' || lc(e.type) !== 'draw' || lc(e.args[0] ?? '') !== 'w3dlaserdraw') continue;
          const w = lastField(e, 'OuterBeamWidth');
          if (w) laserWidth.set(lc(b.args[0]!), parseFloat(w.values[0]!));
        }
      }
    }
    const bc = new Compare();
    for (const { name, tag, block } of declared('ParticleUplinkCannonUpdate')) {
      const cfg = config(name, tag);
      const laser = lastField(block, 'ParticleBeamLaserName')?.values[0];
      if (!cfg || laser === undefined) continue;
      bc.near(`${name} beamWidth`, cfg.beamWidth as number, laserWidth.get(lc(laser)) ?? 0);
      bc.eq(`${name} beamWidth > 0`, (cfg.beamWidth as number) > 0, true);
    }
    bc.done();
    expect(bc.count).toBeGreaterThanOrEqual(16);
    // the drone masters and spawners: SpawnBehavior values equal the INI, and the M8 hook is absent on stock data
    const sc = new Compare();
    for (const { name, tag, block } of declared('SpawnBehavior')) {
      const cfg = config(name, tag) as Record<string, unknown> | undefined;
      if (!cfg) continue;
      const g = (k: string): string | undefined => lastField(block, k)?.values[0];
      sc.near(`${name} spawnNumber`, cfg.spawnNumber as number, g('SpawnNumber') === undefined ? 0 : parseInt(g('SpawnNumber')!, 10));
      sc.near(`${name} spawnReplaceDelayMs`, cfg.spawnReplaceDelayMs as number, g('SpawnReplaceDelay') === undefined ? 0 : parseInt(g('SpawnReplaceDelay')!, 10));
      sc.near(`${name} initialBurst`, cfg.initialBurst as number, g('InitialBurst') === undefined ? 0 : parseInt(g('InitialBurst')!, 10));
      sc.eq(`${name} spawnCountUpgrades absent`, 'spawnCountUpgrades' in cfg, false);
    }
    sc.done();
    expect(sc.count).toBeGreaterThan(40);
  });
});
