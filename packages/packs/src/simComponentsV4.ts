// Component config shapes of the Milestone 6b component set, ruleset schema gen.rules/4 (docs/plans/milestone-6b.md sections 4, 5 and 6).
// Phase 0 (orchestrator) writes the types and the descriptors for every module type of the plan's section 4 that has no factory yet; WP-D refines a
// field when its mapper meets the INI (a refinement is a note in the merge, and the descriptor, the type and docs/formats/ruleset.md move together).
// Same conventions as simComponentsV3.ts: engine names, the INI's own units in the field names (`Ms`, `PerSec`, `Deg`, `Percent`), every field
// always present, references are `zh.<name>` strings. Nothing here is converted to ticks; the sim's content compiler does that.
//
// What is a field and what is skin: a key the SIMULATION reads is a field (delays, ranges, damage, weapon and object references, kind filters). A key
// that only draws or sounds (FX lists, particle systems, bone names for effects, decals, sounds, message labels, rope looks) is not in the config; the
// importer files it in the skin (`zh-skin/unmapped.json`) as every earlier schema does. The field lists below were read from the keys the stock
// install's modules carry (a v3 pack keeps them in `unmapped`) and from the EA module's data class.
//
// Module data below is written from the shape of the EA module it ports (`.ref/.../GameLogic/Object/**`). Pure: type-only imports.

import type { ComponentConfigValidation, Desc } from './simComponents.ts';
import { validateWithDescriptor } from './simComponents.ts';
import type { AiCommonConfigV2, ContainCoreConfig, DieFilterConfigV2, Point3, UpgradeMuxConfig } from './simComponentsV2.ts';
import { aiCommon, containCore, dieFilter, extend, mux, point3 } from './simComponentsV2.ts';
import type { BodyConfig } from './simComponents.ts';

/**
 * Engine type names added by Milestone 6b (plan section 4), the keys of the sim registry next to `SIM_COMPONENT_TYPES_V3` and earlier. A type that already
 * existed with a smaller config (`ai.chinook`, `body.hive`) is listed here too: its v4 config supersedes the earlier one. `stealth` and `stealthDetector`
 * stay as gen.rules/3 mapped them.
 */
export const SIM_COMPONENT_TYPES_V4 = [
  // WP-A: powers, superweapons, airborne delivery
  'power.spawn', 'power.ability', 'power.cashHack', 'power.spyVision', 'power.cleanupArea', 'onCreate.specialPower', 'death.powerCompletion',
  'ai.deliverPayload', 'container.parachute', 'particleUplinkCannon', 'neutronMissile', 'slowDeath.neutronMissile', 'neutronBlast', 'missileLauncherBuilding',
  'spectreGunship', 'spectreGunshipDeployment', 'emp', 'leafletDrop', 'weaponBonus', 'smartBombTargetHoming', 'bunkerBuster',
  // WP-B: vision, containers, map world
  'dynamicShroudClearingRange', 'upgrade.stealth', 'container.garrison', 'body.hive', 'structureCollapse', 'structureTopple', 'death.keep', 'death.crushed',
  'float', 'fireWeapon.whenDamaged', 'techBuilding', 'autoDeposit', 'upgrade.costModifier', 'periodicSpawn', 'battlePlan', 'spyVision', 'generateMinefield', 'minefield',
  // WP-C: unit behaviours
  'specialAbility', 'stickyBomb', 'commandButtonHunt', 'slaved', 'pointDefenseLaser', 'ai.deployStyle', 'ai.assaultTransport', 'ai.chinook', 'death.ejectPilot',
  'pilotFindVehicle', 'poisoned', 'cleanupHazard', 'projectileStream', 'firestormDynamicGeometryInfo', 'ai.wander', 'ai.hackInternet', 'container.internetHack',
  'onCreate.preorder',
] as const;

export type SimComponentTypeV4 = (typeof SIM_COMPONENT_TYPES_V4)[number];

export function isSimComponentTypeV4(type: string): type is SimComponentTypeV4 {
  return (SIM_COMPONENT_TYPES_V4 as readonly string[]).includes(type);
}

// ── shared pieces ───────────────────────────────────────────────────────────────────────

/** `SpecialPowerModuleData` (the base of every `power.*` module and of the update modules a power drives): which template the module serves. */
export interface SpecialPowerModuleConfig {
  /** `SpecialPowerTemplate`: a `specialPowers` entry id (`zh.SuperweaponA10ThunderboltMissileStrike`). */
  specialPower: string | null;
  /** `StartsPaused`: the module's timer waits for `upgrade.unpausePower`. */
  startsPaused: boolean;
  /** `ScriptedSpecialPowerOnly`: only a script (the AI) may fire it; no player button. */
  scriptedSpecialPowerOnly: boolean;
}

export type OclCreateLocation = 'createAtEdgeNearSource' | 'createAtEdgeNearTarget' | 'createAtLocation' | 'useOwnerObject' | 'createAboveLocation' | 'createAtEdgeFarthestFromTarget'
  | 'createAtEdgeFarthestFromSource';
export const OCL_CREATE_LOCATIONS: readonly OclCreateLocation[] = [
  'createAtEdgeNearSource', 'createAtEdgeNearTarget', 'createAtLocation', 'useOwnerObject', 'createAboveLocation', 'createAtEdgeFarthestFromTarget',
  // `TheGunshipCreateLocTypeNames` (SpectreGunshipDeploymentUpdate.cpp:85) also has a farthest-from-source value (added by WP-D, additive)
  'createAtEdgeFarthestFromSource',
];

/**
 * `DeliverPayloadData` (`DeliverPayloadAIUpdate.cpp:60-100`): how a payload aircraft approaches, drops and leaves. The same keys appear in the
 * `DeliverPayload` nugget of an object creation list and in the aircraft's own `DeliverPayloadAIUpdate` module; the OCL step (`rules.ts`
 * `OclDeliverPayloadStepV4`) and the `ai.deliverPayload` config both carry this block.
 */
export interface DeliverPayloadDataConfig {
  /** `DeliveryDistance`: the aircraft drops when within this distance of the target. */
  deliveryDistance: number;
  preOpenDistance: number;
  maxAttempts: number;
  dropDelayMs: number;
  dropOffset: Point3;
  dropVariance: Point3;
  inheritTransportVelocity: boolean;
  exitPitchRateDegPerSec: number;
  parachuteDirectly: boolean;
  visibleItemsDroppedPerInterval: number;
  visibleNumBones: number;
  visiblePayloadTemplateName: string | null;
  visiblePayloadWeaponTemplate: string | null;
  selfDestructObject: boolean;
  /** `FireWeapon`: the payload is the aircraft's own weapon (the A-10 strafe). */
  fireWeapon: boolean;
  diveStartDistance: number;
  diveEndDistance: number;
  strafingWeaponSlot: 'primary' | 'secondary' | 'tertiary' | null;
  strafeLength: number;
  /** `PutInContainer`: the object each payload item rides in (a parachute). */
  putInContainer: string | null;
}

// ── WP-A: powers and superweapons ────────────────────────────────────────────────────────

/** `OCLSpecialPower`: runs an OCL at the target (`UpgradeOCL` replaces the default one when its science is owned). */
export interface PowerSpawnConfig extends SpecialPowerModuleConfig {
  ocl: string | null;
  /** `UpgradeOCL <science> <ocl>`, in file order: the last whose science the owner holds wins (EA `findOCL`). */
  upgradeOcls: { science: string; ocl: string }[];
  createLocation: OclCreateLocation;
  referenceObject: string | null;
  adjustPositionToPassable: boolean;
  /** An addition to EA, optional (Zero Hour's rules never carry it): the power is ready the moment its object is built instead of charging for its reload first (the Fray Mirage's Project). */
  readyAtStart?: boolean;
}
/** `SpecialAbility` (the power half of a `specialAbility` update): hands the target to the object's ability update. */
export interface PowerAbilityConfig extends SpecialPowerModuleConfig { updateModuleStartsAttack: boolean }
export interface PowerCashHackConfig extends SpecialPowerModuleConfig { moneyAmount: number; upgradeMoneyAmounts: { science: string; amount: number }[] }
export interface PowerSpyVisionConfig extends SpecialPowerModuleConfig { baseDurationMs: number; bonusDurationPerCapturedMs: number; maxDurationMs: number }
export interface PowerCleanupAreaConfig extends SpecialPowerModuleConfig { maxMoveDistanceFromLocation: number }
/** `SpecialPowerCreate`: registers the power with the owner when the object is created (the module has no data). */
export type OnCreateSpecialPowerConfig = Record<string, never>;
/** `SpecialPowerCompletionDie`: tells the power its aircraft or missile is done. */
export interface DeathPowerCompletionConfig extends DieFilterConfigV2 {
  specialPower: string | null;
  /**
   * An addition to EA, optional (Zero Hour's rules never carry it): the module is tagged by whatever makes its object for the power (a creation list, a launched projectile, a deployed gunship)
   * and reports the completion once, when the last such object of the firing is gone.
   */
  completeWhenLast?: boolean;
}

export interface AiDeliverPayloadConfig extends AiCommonConfigV2, DeliverPayloadDataConfig { doorDelayMs: number }
export interface ContainParachuteConfig extends ContainCoreConfig {
  pitchRateMaxDegPerSec: number;
  rollRateMaxDegPerSec: number;
  lowAltitudeDamping: number;
  parachuteOpenDist: number;
}

export interface ParticleUplinkCannonConfig extends SpecialPowerModuleConfig {
  beginChargeMs: number;
  raiseAntennaMs: number;
  readyDelayMs: number;
  totalFiringMs: number;
  damagePerSecond: number;
  totalDamagePulses: number;
  widthGrowMs: number;
  beamTravelMs: number;
  damageType: string;
  damageRadiusScalar: number;
  revealRange: number;
  swathOfDeathDistance: number;
  swathOfDeathAmplitude: number;
  manualDrivingSpeed: number;
  manualFastDrivingSpeed: number;
  doubleClickToFastDriveDelayMs: number;
  damagePulseRemnantObjectName: string | null;
  /**
   * WP-A refinement: the full width of the orbital beam, `OuterBeamWidth` of the object `ParticleBeamLaserName` names (EA `LaserUpdate::getCurrentLaserRadius` = template width x the widening scalar;
   * the damage radius is that times `damageRadiusScalar`). A skin value of another object, so the importer reads it across the reference.
   */
  beamWidth: number;
}
export interface NeutronMissileConfig {
  distanceToTravelBeforeTurning: number;
  maxTurnRateDegPerSec: number;
  forwardDamping: number;
  relativeSpeed: number;
  targetFromDirectlyAbove: number;
  specialAccelFactor: number;
  specialSpeedTimeMs: number;
  specialSpeedHeight: number;
  specialJitterDistance: number;
}
/** One of the nine blasts of `NeutronMissileSlowDeathBehavior` (`Blast<n>Enabled` .. `Blast<n>PushForce`). */
export interface NeutronBlastRing {
  enabled: boolean;
  delayMs: number;
  innerRadius: number;
  outerRadius: number;
  maxDamage: number;
  minDamage: number;
  toppleSpeed: number;
  pushForce: number;
}
export interface SlowDeathNeutronMissileConfig extends DieFilterConfigV2 {
  destructionDelayMs: number;
  /** Always nine entries, `Blast1` .. `Blast9`. */
  blasts: NeutronBlastRing[];
  /** `OCL <location> <name>`: created when the blasts end (`MIDPOINT OCL_NukeRadiationField`). */
  ocl: { location: string; ocl: string } | null;
}
export interface NeutronBlastConfig { blastRadius: number; affectAirborne: boolean; affectAllies: boolean }
export interface MissileLauncherBuildingConfig extends SpecialPowerModuleConfig { doorOpenTimeMs: number; doorWaitOpenTimeMs: number; doorCloseTimeMs: number }
export interface SpectreGunshipConfig extends SpecialPowerModuleConfig {
  howitzerWeapon: string | null;
  /** `GattlingTemplateName`: the gattling cannon OBJECT (`zh.SpectreGunshipGattlingCannon`) the gunship carries (an object id despite the field's name). */
  gattlingWeapon: string | null;
  randomOffsetForHowitzer: number;
  targetingReticleRadius: number;
  orbitInsertionSlope: number;
  gunshipOrbitRadius: number;
  howitzerFiringRateMs: number;
  howitzerFollowLagMs: number;
  strafingIncrement: number;
  attackAreaRadius: number;
  orbitTimeMs: number;
}
export interface SpectreGunshipDeploymentConfig extends SpecialPowerModuleConfig {
  requiredScience: string | null;
  gunshipTemplateName: string | null;
  attackAreaRadius: number;
  createLocation: OclCreateLocation;
}
export interface EmpConfig {
  disabledDurationMs: number;
  lifetimeMs: number;
  /** WP-A refinement: `StartFadeTime`, the moment inside the pulse's life at which it disables everything in range (EA `m_tintEnvPlayFrame`; the INI's 300 of a 500 ms pulse). */
  startFadeMs: number;
  effectRadius: number;
  /** `DoesNotAffect` kinds/relations as engine names (`allies`). */
  doesNotAffect: string[];
  doesNotAffectMyOwnBuildings: boolean;
}
export interface LeafletDropConfig { disabledDurationMs: number; delayMs: number; affectRadius: number }
export interface WeaponBonusUpdateConfig {
  requiredAffectKindOf: string[];
  forbiddenAffectKindOf: string[];
  bonusDurationMs: number;
  bonusDelayMs: number;
  bonusRange: number;
  /** The weapon-bonus condition the update sets (`frenzyOne`). */
  bonusConditionType: string;
}
export interface SmartBombTargetHomingConfig { courseCorrectionScalar: number }
export interface BunkerBusterConfig {
  upgradeRequired: string | null;
  seismicEffectRadius: number;
  seismicEffectMagnitude: number;
  shockwaveWeapon: string | null;
  occupantDamageWeapon: string | null;
}

// ── WP-B: vision, containers, the map world ──────────────────────────────────────────────

export interface DynamicShroudClearingRangeConfig {
  finalVision: number;
  changeIntervalMs: number;
  shrinkDelayMs: number;
  shrinkTimeMs: number;
  growDelayMs: number;
  growTimeMs: number;
  growIntervalMs: number;
}
export type UpgradeStealthConfig = UpgradeMuxConfig;
export interface GarrisonFirePoints { pristine: Point3[]; damaged: Point3[]; reallyDamaged: Point3[] }
/** `GarrisonContain`. `firePoints` are the model's `FIREPOINT` bones per damage state, object-local (empty without `--data`). */
export interface ContainGarrisonConfig extends ContainCoreConfig {
  immuneToClearBuildingAttacks: boolean;
  isEnclosingContainer: boolean;
  mobileGarrison: boolean;
  initialRoster: { object: string; count: number } | null;
  healObjects: boolean;
  timeForFullHealMs: number;
  firePoints: GarrisonFirePoints;
  /** `STATION01 ..` bones of the garrisoned pristine model (at most `containMax`): where a non-enclosing garrison's occupants stand (the Fire Base; `GarrisonContain::loadStationGarrisonPoints`). Added by WP-D, additive. */
  /** The `STATION01 ..` bones (WP-D, additive and optional: a config without them is valid; WP-B's garrison reads the fire points). */
  stationPoints?: Point3[];
}
/** `HiveStructureBody`: damage of the listed types goes to the slaves while they exist. */
export interface BodyHiveConfig extends BodyConfig {
  propagateDamageTypesToSlavesWhenExisting: string[];
  swallowDamageTypesIfSlavesNotExisting: string[];
}
export interface StructureCollapseConfig {
  minCollapseDelayMs: number;
  maxCollapseDelayMs: number;
  collapseDamping: number;
  maxShudder: number;
  minBurstDelayMs: number;
  maxBurstDelayMs: number;
  bigBurstFrequency: number;
  /** `OCL <INITIAL|DELAY|BURST|FINAL> <name>`. */
  ocls: { phase: 'initial' | 'delay' | 'burst' | 'final'; ocl: string }[];
}
export interface StructureToppleConfig {
  minToppleDelayMs: number;
  maxToppleDelayMs: number;
  minToppleBurstDelayMs: number;
  maxToppleBurstDelayMs: number;
  structuralIntegrity: number;
  structuralDecay: number;
  crushingWeapon: string | null;
}
export type DeathKeepConfig = DieFilterConfigV2;
export type DeathCrushedConfig = DieFilterConfigV2;
export interface FloatConfig { enabled: boolean }
export interface FireWeaponWhenDamagedConfig extends UpgradeMuxConfig {
  startsActive: boolean;
  reactionWeaponPristine: string | null;
  reactionWeaponDamaged: string | null;
  reactionWeaponReallyDamaged: string | null;
  continuousWeaponPristine: string | null;
  continuousWeaponDamaged: string | null;
  continuousWeaponReallyDamaged: string | null;
  damageTypes: string[];
  damageAmount: number;
}
export type TechBuildingConfig = Record<string, never>;
export interface AutoDepositConfig {
  depositTimingMs: number;
  depositAmount: number;
  initialCaptureBonus: number;
  /** `ActualMoney` (default Yes): the deposit is real money, not a display number. */
  actualMoney: boolean;
  upgradedBoost: { upgrade: string; boost: number }[];
}
export interface UpgradeCostModifierConfig extends UpgradeMuxConfig { effectKindOf: string[]; percentage: number }
export interface PeriodicSpawnConfig {
  ocl: string | null;
  minDelayMs: number;
  maxDelayMs: number;
  createAtEdge: boolean;
  factionTriggered: boolean;
  /** `FactionOCL Faction:<side> OCL:<name>`; `faction` is the id of the faction template whose side is named (the importer resolves it). */
  factionOcls: { faction: string; ocl: string }[];
}
export interface BattlePlanConfig extends SpecialPowerModuleConfig {
  bombardmentPlanAnimationTimeMs: number;
  holdTheLinePlanAnimationTimeMs: number;
  searchAndDestroyPlanAnimationTimeMs: number;
  transitionIdleTimeMs: number;
  validMemberKindOf: string[];
  invalidMemberKindOf: string[];
  battlePlanChangeParalyzeTimeMs: number;
  holdTheLinePlanArmorDamageScalar: number;
  searchAndDestroyPlanSightRangeScalar: number;
  strategyCenterSearchAndDestroySightRangeScalar: number;
  strategyCenterSearchAndDestroyDetectsStealth: boolean;
  strategyCenterHoldTheLineMaxHealthScalar: number;
  strategyCenterHoldTheLineMaxHealthChangeType: 'sameCurrent' | 'preserveRatio' | 'addCurrent';
}
/** `SpyVisionUpdate` (the Chinese satellite hack upgrade). */
export interface SpyVisionConfig extends UpgradeMuxConfig {
  needsUpgrade: boolean;
  selfPowered: boolean;
  spyOnKindOf: string[];
  selfPoweredDurationMs: number;
  selfPoweredIntervalMs: number;
}
export interface GenerateMinefieldConfig extends UpgradeMuxConfig {
  mineName: string | null;
  upgradedMineName: string | null;
  upgradable: boolean;
  upgradedTriggeredBy: string[];
  distanceAroundObject: number;
  minesPerSquareFoot: number;
  randomized: boolean;
  smartBorder: boolean;
  smartBorderSkipInterior: boolean;
  alwaysCircular: boolean;
  generateOnlyOnDeath: boolean;
}
export interface MinefieldConfig {
  detonationWeapon: string | null;
  /** `DetonatedBy`: relations as engine names (`enemies`, `neutral`, `allies`). */
  detonatedBy: string[];
  scootFromStartingPointMs: number;
  repeatDetonateMoveThresh: number;
  numVirtualMines: number;
  regenerates: boolean;
  stopsRegenAfterCreatorDies: boolean;
  degenPercentPerSecondAfterCreatorDies: number;
}

// ── WP-C: unit behaviours ────────────────────────────────────────────────────────────────

export interface SpecialAbilityConfig extends SpecialPowerModuleConfig {
  startAbilityRange: number;
  preparationTimeMs: number;
  specialObject: string | null;
  maxSpecialObjects: number;
  specialObjectsPersistWhenOwnerDies: boolean;
  alwaysValidateSpecialObjects: boolean;
  specialObjectsPersistent: boolean;
  uniqueSpecialObjectTargets: boolean;
  unpackTimeMs: number;
  packTimeMs: number;
  skipPackingWithNoTarget: boolean;
  flipOwnerAfterUnpacking: boolean;
  fleeRangeAfterCompletion: number;
  loseStealthOnTrigger: boolean;
  preTriggerUnstealthTimeMs: number;
  abilityAbortRange: number;
  persistentPrepTimeMs: number;
  specialObjectAttachToBone: string | null;
  awardXpForTriggering: number;
  effectDurationMs: number;
  effectValue: number;
  approachRequiresLos: boolean;
  needToFaceTarget: boolean;
  persistenceRequiresRecharge: boolean;
}
export interface StickyBombConfig { offsetZ: number; geometryBasedDamageWeapon: string | null }
export type CommandButtonHuntConfig = Record<string, never>;
export interface SlavedConfig {
  guardMaxRange: number;
  guardWanderRange: number;
  attackRange: number;
  attackWanderRange: number;
  scoutRange: number;
  scoutWanderRange: number;
  distToTargetToGrantRangeBonus: number;
  repairRange: number;
  repairMinAltitude: number;
  repairMaxAltitude: number;
  repairRatePerSecond: number;
  repairWhenBelowHealthPercent: number;
  repairMinReadyTimeMs: number;
  repairMaxReadyTimeMs: number;
  repairMinWeldTimeMs: number;
  repairMaxWeldTimeMs: number;
  stayOnSameLayerAsMaster: boolean;
  /** 2050 hook (`drones/index.ts`): an armed slave attacks what its master attacks (EA `SpawnBehavior::orderSlavesToAttackTarget`, slaves without free will) instead of only flying to it. Absent on every Zero Hour object. */
  fireAtMasterTarget?: boolean;
  /** 2050 hook (`drones/index.ts`, docs/components/mesh.md): an armed slave attacks only while it stands inside a joined aura (the Mesh); outside it, it flies back to its master. Absent on every Zero Hour object. */
  attackWithinAura?: boolean;
}
export interface PointDefenseLaserConfig {
  weapon: string | null;
  primaryTargetTypes: string[];
  secondaryTargetTypes: string[];
  scanRateMs: number;
  scanRange: number;
  predictTargetVelocityFactor: number;
}
export interface AiDeployStyleConfig extends AiCommonConfigV2 {
  packTimeMs: number;
  unpackTimeMs: number;
  turretsFunctionOnlyWhenDeployed: boolean;
  turretsMustCenterBeforePacking: boolean;
  manualDeployAnimations: boolean;
  /**
   * 2050, optional (Zero Hour's rules never carry it, so a Zero Hour deployer packs and moves exactly as EA's `DeployStyleAIUpdate`): a dug-in guard stays dug in. A guard standing on
   * its post is not trying to move, the skirmish AI's team `guardArea` counts as an idle guard, and a dug-in unit is not pushed aside by `moveOutOfTheWay` (Kiln's Crucibles hold a choke).
   */
  holdGuardPost?: boolean;
}
export interface AiAssaultTransportConfig extends AiCommonConfigV2 { membersGetHealedAtLifeRatio: number }
/** `ChinookAIUpdate`: the supply fields of gen.rules/2 plus the combat drop (`combatDrop`, rappel). */
export interface AiChinookConfigV4 extends AiCommonConfigV2 {
  maxBoxes: number;
  supplyCenterActionDelayMs: number;
  supplyWarehouseActionDelayMs: number;
  supplyWarehouseScanDistance: number;
  upgradedSupplyBoost: number;
  upgradedSupplyBoostUpgrade: string | null;
  numRopes: number;
  perRopeDelayMinMs: number;
  perRopeDelayMaxMs: number;
  ropeFinalHeight: number;
  rappelSpeed: number;
  minDropHeight: number;
}
export interface DeathEjectPilotConfig extends DieFilterConfigV2 { groundOcl: string | null; airOcl: string | null }
export interface PilotFindVehicleConfig { scanRateMs: number; scanRange: number; minHealth: number }
export interface PoisonedConfig { poisonDamageIntervalMs: number; poisonDurationMs: number }
export interface CleanupHazardConfig { weaponSlot: 'primary' | 'secondary' | 'tertiary'; scanRateMs: number; scanRange: number }
export type ProjectileStreamConfig = Record<string, never>;
export interface FirestormDynamicGeometryInfoConfig {
  initialDelayMs: number;
  initialHeight: number;
  initialMajorRadius: number;
  finalHeight: number;
  finalMajorRadius: number;
  transitionTimeMs: number;
  reverseAtTransitionTime: boolean;
  delayBetweenDamageFramesMs: number;
  damageAmount: number;
}
export type AiWanderConfig = AiCommonConfigV2;
export interface AiHackInternetConfig extends AiCommonConfigV2 {
  unpackTimeMs: number;
  packTimeMs: number;
  cashUpdateDelayMs: number;
  cashUpdateDelayFastMs: number;
  regularCashAmount: number;
  veteranCashAmount: number;
  eliteCashAmount: number;
  heroicCashAmount: number;
  xpPerCashUpdate: number;
  packUnpackVariationFactor: number;
}
export interface ContainInternetHackConfig extends ContainCoreConfig { healthRegenPercentPerSec: number; goAggressiveOnExit: boolean }
export type OnCreatePreorderConfig = Record<string, never>;

export interface SimComponentConfigMapV4 {
  'power.spawn': PowerSpawnConfig;
  'power.ability': PowerAbilityConfig;
  'power.cashHack': PowerCashHackConfig;
  'power.spyVision': PowerSpyVisionConfig;
  'power.cleanupArea': PowerCleanupAreaConfig;
  'onCreate.specialPower': OnCreateSpecialPowerConfig;
  'death.powerCompletion': DeathPowerCompletionConfig;
  'ai.deliverPayload': AiDeliverPayloadConfig;
  'container.parachute': ContainParachuteConfig;
  'particleUplinkCannon': ParticleUplinkCannonConfig;
  'neutronMissile': NeutronMissileConfig;
  'slowDeath.neutronMissile': SlowDeathNeutronMissileConfig;
  'neutronBlast': NeutronBlastConfig;
  'missileLauncherBuilding': MissileLauncherBuildingConfig;
  'spectreGunship': SpectreGunshipConfig;
  'spectreGunshipDeployment': SpectreGunshipDeploymentConfig;
  'emp': EmpConfig;
  'leafletDrop': LeafletDropConfig;
  'weaponBonus': WeaponBonusUpdateConfig;
  'smartBombTargetHoming': SmartBombTargetHomingConfig;
  'bunkerBuster': BunkerBusterConfig;
  'dynamicShroudClearingRange': DynamicShroudClearingRangeConfig;
  'upgrade.stealth': UpgradeStealthConfig;
  'container.garrison': ContainGarrisonConfig;
  'body.hive': BodyHiveConfig;
  'structureCollapse': StructureCollapseConfig;
  'structureTopple': StructureToppleConfig;
  'death.keep': DeathKeepConfig;
  'death.crushed': DeathCrushedConfig;
  'float': FloatConfig;
  'fireWeapon.whenDamaged': FireWeaponWhenDamagedConfig;
  'techBuilding': TechBuildingConfig;
  'autoDeposit': AutoDepositConfig;
  'upgrade.costModifier': UpgradeCostModifierConfig;
  'periodicSpawn': PeriodicSpawnConfig;
  'battlePlan': BattlePlanConfig;
  'spyVision': SpyVisionConfig;
  'generateMinefield': GenerateMinefieldConfig;
  'minefield': MinefieldConfig;
  'specialAbility': SpecialAbilityConfig;
  'stickyBomb': StickyBombConfig;
  'commandButtonHunt': CommandButtonHuntConfig;
  'slaved': SlavedConfig;
  'pointDefenseLaser': PointDefenseLaserConfig;
  'ai.deployStyle': AiDeployStyleConfig;
  'ai.assaultTransport': AiAssaultTransportConfig;
  'ai.chinook': AiChinookConfigV4;
  'death.ejectPilot': DeathEjectPilotConfig;
  'pilotFindVehicle': PilotFindVehicleConfig;
  'poisoned': PoisonedConfig;
  'cleanupHazard': CleanupHazardConfig;
  'projectileStream': ProjectileStreamConfig;
  'firestormDynamicGeometryInfo': FirestormDynamicGeometryInfoConfig;
  'ai.wander': AiWanderConfig;
  'ai.hackInternet': AiHackInternetConfig;
  'container.internetHack': ContainInternetHackConfig;
  'onCreate.preorder': OnCreatePreorderConfig;
}

// ── descriptors ─────────────────────────────────────────────────────────────────────────

const num: Desc = { k: 'num' };
const bool: Desc = { k: 'bool' };
const str: Desc = { k: 'str' };
const strs: Desc = { k: 'arr', of: str };
const nstr: Desc = { k: 'nullable', of: str };
const oneOf = (...values: string[]): Desc => ({ k: 'enum', values });
/** The descriptor with `names` made optional (an object descriptor only). */
const withOptional = (d: Desc, names: readonly string[]): Desc => (d.k === 'obj' ? { ...d, optional: names } : d);
const obj = (props: { readonly [key: string]: Desc }): Desc => ({ k: 'obj', props });
const arr = (of: Desc): Desc => ({ k: 'arr', of });
const nullable = (of: Desc): Desc => ({ k: 'nullable', of });

const specialPower = obj({ specialPower: nstr, startsPaused: bool, scriptedSpecialPowerOnly: bool });
const createLocation = oneOf(...OCL_CREATE_LOCATIONS);
const slotName = oneOf('primary', 'secondary', 'tertiary');
const damageStateChange = oneOf('sameCurrent', 'preserveRatio', 'addCurrent');

/** The `DeliverPayloadData` block as descriptor props (shared by the `ai.deliverPayload` config and the OCL step). */
export const DELIVER_PAYLOAD_DATA_PROPS: { readonly [key: string]: Desc } = {
  deliveryDistance: num, preOpenDistance: num, maxAttempts: num, dropDelayMs: num, dropOffset: point3, dropVariance: point3,
  inheritTransportVelocity: bool, exitPitchRateDegPerSec: num, parachuteDirectly: bool, visibleItemsDroppedPerInterval: num, visibleNumBones: num,
  visiblePayloadTemplateName: nstr, visiblePayloadWeaponTemplate: nstr, selfDestructObject: bool, fireWeapon: bool, diveStartDistance: num,
  diveEndDistance: num, strafingWeaponSlot: nullable(slotName), strafeLength: num, putInContainer: nstr,
};

const blastRing = obj({ enabled: bool, delayMs: num, innerRadius: num, outerRadius: num, maxDamage: num, minDamage: num, toppleSpeed: num, pushForce: num });
const bodyDesc = obj({ maxHealth: num, initialHealth: num, subdualDamageCap: num, subdualHealRateMs: num, subdualHealAmount: num });

export const COMPONENT_CONFIG_DESCRIPTORS_V4: { readonly [T in SimComponentTypeV4]: Desc } = {
  'power.spawn': withOptional(extend(specialPower, {
    ocl: nstr, upgradeOcls: arr(obj({ science: str, ocl: str })), createLocation, referenceObject: nstr, adjustPositionToPassable: bool, readyAtStart: bool,
  }), ['readyAtStart']),
  'power.ability': extend(specialPower, { updateModuleStartsAttack: bool }),
  'power.cashHack': extend(specialPower, { moneyAmount: num, upgradeMoneyAmounts: arr(obj({ science: str, amount: num })) }),
  'power.spyVision': extend(specialPower, { baseDurationMs: num, bonusDurationPerCapturedMs: num, maxDurationMs: num }),
  'power.cleanupArea': extend(specialPower, { maxMoveDistanceFromLocation: num }),
  'onCreate.specialPower': obj({}),
  'death.powerCompletion': withOptional(extend(dieFilter, { specialPower: nstr, completeWhenLast: bool }), ['completeWhenLast']),
  'ai.deliverPayload': extend(extend(aiCommon, { doorDelayMs: num }), DELIVER_PAYLOAD_DATA_PROPS),
  'container.parachute': extend(containCore, { pitchRateMaxDegPerSec: num, rollRateMaxDegPerSec: num, lowAltitudeDamping: num, parachuteOpenDist: num }),
  'particleUplinkCannon': extend(specialPower, {
    beginChargeMs: num, raiseAntennaMs: num, readyDelayMs: num, totalFiringMs: num, damagePerSecond: num, totalDamagePulses: num, widthGrowMs: num,
    beamTravelMs: num, damageType: str, damageRadiusScalar: num, revealRange: num, swathOfDeathDistance: num, swathOfDeathAmplitude: num,
    manualDrivingSpeed: num, manualFastDrivingSpeed: num, doubleClickToFastDriveDelayMs: num, damagePulseRemnantObjectName: nstr, beamWidth: num,
  }),
  'neutronMissile': obj({
    distanceToTravelBeforeTurning: num, maxTurnRateDegPerSec: num, forwardDamping: num, relativeSpeed: num, targetFromDirectlyAbove: num,
    specialAccelFactor: num, specialSpeedTimeMs: num, specialSpeedHeight: num, specialJitterDistance: num,
  }),
  'slowDeath.neutronMissile': extend(dieFilter, { destructionDelayMs: num, blasts: arr(blastRing), ocl: nullable(obj({ location: str, ocl: str })) }),
  'neutronBlast': obj({ blastRadius: num, affectAirborne: bool, affectAllies: bool }),
  'missileLauncherBuilding': extend(specialPower, { doorOpenTimeMs: num, doorWaitOpenTimeMs: num, doorCloseTimeMs: num }),
  'spectreGunship': extend(specialPower, {
    howitzerWeapon: nstr, gattlingWeapon: nstr, randomOffsetForHowitzer: num, targetingReticleRadius: num, orbitInsertionSlope: num, gunshipOrbitRadius: num,
    howitzerFiringRateMs: num, howitzerFollowLagMs: num, strafingIncrement: num, attackAreaRadius: num, orbitTimeMs: num,
  }),
  'spectreGunshipDeployment': extend(specialPower, { requiredScience: nstr, gunshipTemplateName: nstr, attackAreaRadius: num, createLocation }),
  'emp': obj({ disabledDurationMs: num, lifetimeMs: num, startFadeMs: num, effectRadius: num, doesNotAffect: strs, doesNotAffectMyOwnBuildings: bool }),
  'leafletDrop': obj({ disabledDurationMs: num, delayMs: num, affectRadius: num }),
  'weaponBonus': obj({
    requiredAffectKindOf: strs, forbiddenAffectKindOf: strs, bonusDurationMs: num, bonusDelayMs: num, bonusRange: num, bonusConditionType: str,
  }),
  'smartBombTargetHoming': obj({ courseCorrectionScalar: num }),
  'bunkerBuster': obj({ upgradeRequired: nstr, seismicEffectRadius: num, seismicEffectMagnitude: num, shockwaveWeapon: nstr, occupantDamageWeapon: nstr }),
  'dynamicShroudClearingRange': obj({
    finalVision: num, changeIntervalMs: num, shrinkDelayMs: num, shrinkTimeMs: num, growDelayMs: num, growTimeMs: num, growIntervalMs: num,
  }),
  'upgrade.stealth': mux,
  'container.garrison': withOptional(extend(containCore, {
    immuneToClearBuildingAttacks: bool, isEnclosingContainer: bool, mobileGarrison: bool, initialRoster: nullable(obj({ object: str, count: num })),
    healObjects: bool, timeForFullHealMs: num,
    firePoints: obj({ pristine: arr(point3), damaged: arr(point3), reallyDamaged: arr(point3) }), stationPoints: arr(point3),
  }), ['stationPoints']),
  'body.hive': extend(bodyDesc, { propagateDamageTypesToSlavesWhenExisting: strs, swallowDamageTypesIfSlavesNotExisting: strs }),
  'structureCollapse': obj({
    minCollapseDelayMs: num, maxCollapseDelayMs: num, collapseDamping: num, maxShudder: num, minBurstDelayMs: num, maxBurstDelayMs: num,
    bigBurstFrequency: num, ocls: arr(obj({ phase: oneOf('initial', 'delay', 'burst', 'final'), ocl: str })),
  }),
  'structureTopple': obj({
    minToppleDelayMs: num, maxToppleDelayMs: num, minToppleBurstDelayMs: num, maxToppleBurstDelayMs: num, structuralIntegrity: num, structuralDecay: num,
    crushingWeapon: nstr,
  }),
  'death.keep': dieFilter,
  'death.crushed': dieFilter,
  'float': obj({ enabled: bool }),
  'fireWeapon.whenDamaged': extend(mux, {
    startsActive: bool, reactionWeaponPristine: nstr, reactionWeaponDamaged: nstr, reactionWeaponReallyDamaged: nstr, continuousWeaponPristine: nstr,
    continuousWeaponDamaged: nstr, continuousWeaponReallyDamaged: nstr, damageTypes: strs, damageAmount: num,
  }),
  'techBuilding': obj({}),
  'autoDeposit': obj({
    depositTimingMs: num, depositAmount: num, initialCaptureBonus: num, actualMoney: bool, upgradedBoost: arr(obj({ upgrade: str, boost: num })),
  }),
  'upgrade.costModifier': extend(mux, { effectKindOf: strs, percentage: num }),
  'periodicSpawn': obj({
    ocl: nstr, minDelayMs: num, maxDelayMs: num, createAtEdge: bool, factionTriggered: bool, factionOcls: arr(obj({ faction: str, ocl: str })),
  }),
  'battlePlan': extend(specialPower, {
    bombardmentPlanAnimationTimeMs: num, holdTheLinePlanAnimationTimeMs: num, searchAndDestroyPlanAnimationTimeMs: num, transitionIdleTimeMs: num,
    validMemberKindOf: strs, invalidMemberKindOf: strs, battlePlanChangeParalyzeTimeMs: num, holdTheLinePlanArmorDamageScalar: num,
    searchAndDestroyPlanSightRangeScalar: num, strategyCenterSearchAndDestroySightRangeScalar: num, strategyCenterSearchAndDestroyDetectsStealth: bool,
    strategyCenterHoldTheLineMaxHealthScalar: num, strategyCenterHoldTheLineMaxHealthChangeType: damageStateChange,
  }),
  'spyVision': extend(mux, { needsUpgrade: bool, selfPowered: bool, spyOnKindOf: strs, selfPoweredDurationMs: num, selfPoweredIntervalMs: num }),
  'generateMinefield': extend(mux, {
    mineName: nstr, upgradedMineName: nstr, upgradable: bool, upgradedTriggeredBy: strs, distanceAroundObject: num, minesPerSquareFoot: num,
    randomized: bool, smartBorder: bool, smartBorderSkipInterior: bool, alwaysCircular: bool, generateOnlyOnDeath: bool,
  }),
  'minefield': obj({
    detonationWeapon: nstr, detonatedBy: strs, scootFromStartingPointMs: num, repeatDetonateMoveThresh: num, numVirtualMines: num, regenerates: bool,
    stopsRegenAfterCreatorDies: bool, degenPercentPerSecondAfterCreatorDies: num,
  }),
  'specialAbility': extend(specialPower, {
    startAbilityRange: num, preparationTimeMs: num, specialObject: nstr, maxSpecialObjects: num, specialObjectsPersistWhenOwnerDies: bool,
    alwaysValidateSpecialObjects: bool, specialObjectsPersistent: bool, uniqueSpecialObjectTargets: bool, unpackTimeMs: num, packTimeMs: num,
    skipPackingWithNoTarget: bool, flipOwnerAfterUnpacking: bool, fleeRangeAfterCompletion: num, loseStealthOnTrigger: bool, preTriggerUnstealthTimeMs: num,
    abilityAbortRange: num, persistentPrepTimeMs: num, specialObjectAttachToBone: nstr, awardXpForTriggering: num, effectDurationMs: num, effectValue: num,
    approachRequiresLos: bool, needToFaceTarget: bool, persistenceRequiresRecharge: bool,
  }),
  'stickyBomb': obj({ offsetZ: num, geometryBasedDamageWeapon: nstr }),
  'commandButtonHunt': obj({}),
  'slaved': withOptional(obj({
    guardMaxRange: num, guardWanderRange: num, attackRange: num, attackWanderRange: num, scoutRange: num, scoutWanderRange: num,
    distToTargetToGrantRangeBonus: num, repairRange: num, repairMinAltitude: num, repairMaxAltitude: num, repairRatePerSecond: num,
    repairWhenBelowHealthPercent: num, repairMinReadyTimeMs: num, repairMaxReadyTimeMs: num, repairMinWeldTimeMs: num, repairMaxWeldTimeMs: num,
    stayOnSameLayerAsMaster: bool, fireAtMasterTarget: bool, attackWithinAura: bool,
  }), ['fireAtMasterTarget', 'attackWithinAura']),
  'pointDefenseLaser': obj({
    weapon: nstr, primaryTargetTypes: strs, secondaryTargetTypes: strs, scanRateMs: num, scanRange: num, predictTargetVelocityFactor: num,
  }),
  'ai.deployStyle': withOptional(extend(aiCommon, {
    packTimeMs: num, unpackTimeMs: num, turretsFunctionOnlyWhenDeployed: bool, turretsMustCenterBeforePacking: bool, manualDeployAnimations: bool, holdGuardPost: bool,
  }), ['holdGuardPost']),
  'ai.assaultTransport': extend(aiCommon, { membersGetHealedAtLifeRatio: num }),
  'ai.chinook': extend(aiCommon, {
    maxBoxes: num, supplyCenterActionDelayMs: num, supplyWarehouseActionDelayMs: num, supplyWarehouseScanDistance: num, upgradedSupplyBoost: num,
    upgradedSupplyBoostUpgrade: nstr, numRopes: num, perRopeDelayMinMs: num, perRopeDelayMaxMs: num, ropeFinalHeight: num, rappelSpeed: num, minDropHeight: num,
  }),
  'death.ejectPilot': extend(dieFilter, { groundOcl: nstr, airOcl: nstr }),
  'pilotFindVehicle': obj({ scanRateMs: num, scanRange: num, minHealth: num }),
  'poisoned': obj({ poisonDamageIntervalMs: num, poisonDurationMs: num }),
  'cleanupHazard': obj({ weaponSlot: slotName, scanRateMs: num, scanRange: num }),
  'projectileStream': obj({}),
  'firestormDynamicGeometryInfo': obj({
    initialDelayMs: num, initialHeight: num, initialMajorRadius: num, finalHeight: num, finalMajorRadius: num, transitionTimeMs: num,
    reverseAtTransitionTime: bool, delayBetweenDamageFramesMs: num, damageAmount: num,
  }),
  'ai.wander': aiCommon,
  'ai.hackInternet': extend(aiCommon, {
    unpackTimeMs: num, packTimeMs: num, cashUpdateDelayMs: num, cashUpdateDelayFastMs: num, regularCashAmount: num, veteranCashAmount: num,
    eliteCashAmount: num, heroicCashAmount: num, xpPerCashUpdate: num, packUnpackVariationFactor: num,
  }),
  'container.internetHack': extend(containCore, { healthRegenPercentPerSec: num, goAggressiveOnExit: bool }),
  'onCreate.preorder': obj({}),
};

/** Checks the config of an M6b component type against its descriptor. */
export function validateComponentConfigV4(type: string, config: unknown): ComponentConfigValidation {
  if (!isSimComponentTypeV4(type)) return { ok: false, errors: [{ path: '', message: `not a gen.rules/4 component type: ${type}` }] };
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return { ok: false, errors: [{ path: '', message: 'expected an object' }] };
  }
  return validateWithDescriptor(COMPONENT_CONFIG_DESCRIPTORS_V4[type], config);
}
