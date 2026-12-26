// Component config shapes of the Milestone 5 component set, ruleset schema gen.rules/2 (plan sections 5, 6, 7).
// Phase 0 (orchestrator) writes the types and the descriptors for every M5 component type; WP-C refines a field when its
// mapper meets the INI (a refinement is a note in the merge, and the descriptor, type and docs/formats/ruleset.md move
// together). Same conventions as simComponents.ts (gen.rules/1): engine names, the INI's own units in the field names
// (`Ms`, `PerSec`, `Deg`, `Percent`), every field always present, references are `zh.<name>` strings, FX names are plain
// strings that are not checked. Nothing here is converted to ticks; the sim's content compiler does that.
// Pure: type-only imports.

import type { ComponentConfigValidation, Desc, TurretConfig } from './simComponents.ts';
import { validateWithDescriptor } from './simComponents.ts';

/** Engine type names of the M5 component set, the keys of the sim registry next to the M4 `SIM_COMPONENT_TYPES`. */
export const SIM_COMPONENT_TYPES_V2 = [
  'production', 'productionExit.default', 'productionExit.queue', 'productionExit.supplyCenter',
  'ai.dozer', 'ai.supplyTruck', 'ai.chinook',
  'dock.supplyCenter', 'dock.supplyWarehouse', 'dock.repair',
  'onCreate.supplyCenter', 'onCreate.supplyWarehouse', 'onCreate.grantUpgrade',
  'powerPlant', 'overcharge', 'radar',
  // the 15 upgrade module types reachable for USA + China (plan 3.6)
  'upgrade.armorSet', 'upgrade.weaponSet', 'upgrade.commandSet', 'upgrade.maxHealth', 'upgrade.locomotorSet',
  'upgrade.experienceScalar', 'upgrade.weaponBonus', 'upgrade.spawn', 'upgrade.modelCondition', 'upgrade.subObjects',
  'upgrade.unpausePower', 'upgrade.passengersFire', 'upgrade.grantScience', 'upgrade.radar', 'upgrade.powerPlant',
  'container.transport', 'container.overlord', 'container.helix',
  'death.spawn', 'death.dropCrate', 'death.removeUpgrade', 'spawn',
  'crate.money', 'crate.veterancy', 'crate.unit',
  'autoHeal', 'baseRegenerate',
] as const;

export type SimComponentTypeV2 = (typeof SIM_COMPONENT_TYPES_V2)[number];

export function isSimComponentTypeV2(type: string): type is SimComponentTypeV2 {
  return (SIM_COMPONENT_TYPES_V2 as readonly string[]).includes(type);
}

// ── shared pieces ───────────────────────────────────────────────────────────────────────

export interface Point3 { x: number; y: number; z: number }

/** `UpgradeMuxData` (plan 3.6): the trigger/conflict/removal fields every upgrade module carries. Upgrade ids are `zh.Upgrade_...`. */
export interface UpgradeMuxConfig {
  triggeredBy: string[];
  conflictsWith: string[];
  removesUpgrades: string[];
  requiresAllTriggers: boolean;
}

/** Same filter shape as `DieFilterConfig` in simComponents.ts (death modules). */
export interface DieFilterConfigV2 {
  deathTypes: string[];
  veterancyLevels: ('regular' | 'veteran' | 'elite' | 'heroic')[];
  exemptStatus: string[];
  requiredStatus: string[];
}

/** `AIUpdateInterface` fields, as `AiCommonConfig` in simComponents.ts. */
export interface AiCommonConfigV2 {
  autoAcquire: { whenIdle: boolean; stealthed: boolean; notWhileAttacking: boolean; attackBuildings: boolean };
  moodCheckRateMs: number;
  forbidPlayerCommands: boolean;
  turretsLinked: boolean;
  turrets: TurretConfig[];
}

// ── production ─────────────────────────────────────────────────────────────────────────

/** `ProductionUpdate` (plan 3.2, 6.4). Door times are 0 and `numDoorAnimations` 0 for factories without doors. */
export interface ProductionConfig {
  maxQueueEntries: number;
  numDoorAnimations: number;
  doorOpeningTimeMs: number;
  doorWaitOpenTimeMs: number;
  doorCloseTimeMs: number;
  constructionCompleteDurationMs: number;
  /** `QuantityModifier Object N`: producing `object` yields `quantity` units per queue entry (China barracks Red Guard x 2). */
  quantityModifiers: { object: string; quantity: number }[];
  /** 2050 only: the named per-player factor (`playerFactor`) that scales how long this producer's units take to build (the Forge Crawler's `crawler.train`; 0.75 = a quarter faster). Absent in Zero Hour. */
  trainFactor?: string;
  /** `DisabledTypesToProcess`: engine disabled names (default: `held`). */
  disabledTypesToProcess: string[];
  /** 2050: the factory's build rate (absent: 1); 1.25 builds in four fifths of the time. */
  buildRate?: number;
  /** 2050 Rapid Print Surge: marks a producer whose front unit entry advances four frames a tick while its owner's `printSurgeUntil` runs. Absent in Zero Hour and for every producer that does not print. */
  printSurge?: boolean;
}

export interface ProductionExitDefaultConfig {
  /** Object-local; transformed by the producer. */
  unitCreatePoint: Point3;
  naturalRallyPoint: Point3;
  useSpawnRallyPoint: boolean;
}
export interface ProductionExitQueueConfig {
  unitCreatePoint: Point3;
  naturalRallyPoint: Point3;
  exitDelayMs: number;
  initialBurst: number;
  allowAirborneCreation: boolean;
}
export interface ProductionExitSupplyCenterConfig {
  unitCreatePoint: Point3;
  naturalRallyPoint: Point3;
  grantTemporaryStealthMs: number;
}

// ── AI: dozer, supply truck, Chinook ─────────────────────────────────────────────────────

export interface AiDozerConfig extends AiCommonConfigV2 {
  /** `RepairHealthPercentPerSecond` (stock 2). */
  repairHealthPercentPerSecond: number;
  boredTimeMs: number;
  boredRange: number;
}
export interface AiSupplyTruckConfig extends AiCommonConfigV2 {
  maxBoxes: number;
  supplyCenterActionDelayMs: number;
  supplyWarehouseActionDelayMs: number;
  supplyWarehouseScanDistance: number;
}
/** The truck fields plus the hard-coded `Upgrade_AmericaSupplyLines` of `ChinookAIUpdate.cpp:1671` as a config field (plan 2.3). */
export interface AiChinookConfig extends AiSupplyTruckConfig {
  upgradedSupplyBoost: number;
  upgradedSupplyBoostUpgrade: string | null;
}

// ── docks ────────────────────────────────────────────────────────────────────────────────

/** Model bones of the dock's default state, object-local (decision M5-D2). `null` geometry = dynamic docking, as EA with no bones. */
export interface DockGeometry {
  start: Point3 | null;
  action: Point3 | null;
  end: Point3 | null;
  waiting: Point3[];
}
export interface DockCommonConfig {
  /** `NumberApproachPositions`; -1 is a dynamic queue. */
  numberApproachPositions: number;
  allowsPassthrough: boolean;
  geometry: DockGeometry | null;
}
export interface DockSupplyCenterConfig extends DockCommonConfig { grantTemporaryStealthMs: number }
export interface DockSupplyWarehouseConfig extends DockCommonConfig { startingBoxes: number; deleteWhenEmpty: boolean }
export interface DockRepairConfig extends DockCommonConfig { timeForFullHealMs: number }

export type OnCreateSupplyCenterConfig = Record<string, never>;
export type OnCreateSupplyWarehouseConfig = Record<string, never>;
export interface OnCreateGrantUpgradeConfig { upgradeToGrant: string; exemptStatus: string[] }

// ── power and radar ───────────────────────────────────────────────────────────────────────

export interface PowerPlantConfig { rodsExtendTimeMs: number }
export interface OverchargeConfig { healthPercentToDrainPerSecond: number; notAllowedWhenHealthBelowPercent: number }
export interface RadarConfig { radarExtendTimeMs: number }

// ── the 15 upgrade modules ────────────────────────────────────────────────────────────────

export type UpgradeArmorSetConfig = UpgradeMuxConfig;
export type UpgradeWeaponSetConfig = UpgradeMuxConfig;
export type UpgradeLocomotorSetConfig = UpgradeMuxConfig;
/** `condition`: a 2050 trait card's own weapon-bonus condition (a row of `gameData.weaponBonuses`); absent, the weapon condition is `playerUpgrade`. */
export interface UpgradeWeaponBonusConfig extends UpgradeMuxConfig { condition?: string }
export type UpgradePassengersFireConfig = UpgradeMuxConfig;
export type UpgradePowerPlantConfig = UpgradeMuxConfig;
export interface UpgradeCommandSetConfig extends UpgradeMuxConfig { commandSet: string | null; commandSetAlt: string | null; triggerAlt: string | null }
export interface UpgradeMaxHealthConfig extends UpgradeMuxConfig { addMaxHealth: number; changeType: 'sameCurrent' | 'preserveRatio' | 'addCurrent' }
export interface UpgradeExperienceScalarConfig extends UpgradeMuxConfig { addXPScalar: number }
/** `ObjectCreationUpgrade`: runs `ocl` at the object when the upgrade fires. */
export interface UpgradeSpawnConfig extends UpgradeMuxConfig { ocl: string | null }
export interface UpgradeModelConditionConfig extends UpgradeMuxConfig { conditionFlag: string }
export interface UpgradeSubObjectsConfig extends UpgradeMuxConfig { showSubObjects: string[]; hideSubObjects: string[] }
export interface UpgradeUnpausePowerConfig extends UpgradeMuxConfig { specialPower: string | null }
export interface UpgradeGrantScienceConfig extends UpgradeMuxConfig { grantScience: string | null }
export interface UpgradeRadarConfig extends UpgradeMuxConfig {
  disableProof: boolean;
  /** Engine extension (Null Directive pilot P4; Zero Hour never sets it): the facility stops counting for its owner while the object is disabled (a hacked headquarters switches the radar off). */
  offWhileDisabled?: boolean;
}

// ── containers (plan 6.10) ────────────────────────────────────────────────────────────────

/** `OpenContain` core fields shared by the three container types. */
export interface ContainCoreConfig {
  /** `ContainMax`: capacity in transport slots. */
  containMax: number;
  allowInsideKindOf: string[];
  forbidInsideKindOf: string[];
  allowAlliesInside: boolean;
  allowEnemiesInside: boolean;
  allowNeutralInside: boolean;
  /** The INI's percent as written: 100 is all of a rider's max health (the sim divides by 100). */
  damagePercentToUnits: number;
  burnedDeathToUnits: boolean;
  exitDelayMs: number;
  numberOfExitPaths: number;
  passengersAllowedToFire: boolean;
  passengersInTurret: boolean;
  doorOpenTimeMs: number;
  /** Object-local exit point from the container's bone read, or null (the container's position). */
  exitBone: Point3 | null;
  /**
   * Refinement (WP-C): the exit paths of `OpenContain::exitObjectViaDoor`, one `{start, end}` pair per `numberOfExitPaths` from the
   * bones `ExitStart` / `ExitEnd` (`ExitStart01 ..` when there are several), object-local; a bone the model lacks is `null` (the
   * object's own position). `[]` for zero paths, and without a bone lookup.
   */
  exitPaths: { start: Point3 | null; end: Point3 | null }[];
}
export interface ContainTransportConfig extends ContainCoreConfig {
  initialPayload: { object: string; count: number } | null;
  armedRidersUpgradeMyWeaponSet: boolean;
  healthRegenPercentPerSec: number;
}
/** Refinement (WP-C): `experienceSinkForRider` (`ExperienceSinkForRider`, default Yes) is read by the Overlord's rider rules. */
export interface ContainOverlordConfig extends ContainCoreConfig { payloadTemplateName: string | null; experienceSinkForRider: boolean }
export interface ContainHelixConfig extends ContainTransportConfig { payloadTemplateName: string | null }

// ── death, spawn, crates, healing ─────────────────────────────────────────────────────────

export interface DeathSpawnConfig extends DieFilterConfigV2 { ocl: string | null; transferPreviousHealth: boolean }
export interface DeathDropCrateConfig extends DieFilterConfigV2 { crateData: string[] }
export interface DeathRemoveUpgradeConfig extends DieFilterConfigV2 { upgradeName: string | null }
/** `SpawnBehavior` (plan 6.3): the one-shot mode is the M5 subset; the slaved, replace-delay and reclaim modes stay for M6. */
export interface SpawnConfig {
  /** Refinements (WP-C): `SlavesHaveFreeWill` and `SpawnedRequireSpawner` decide the one-shot free harvester's behaviour. */
  slavesHaveFreeWill: boolean;
  spawnedRequireSpawner: boolean;
  spawnNumber: number;
  spawnReplaceDelayMs: number;
  spawnTemplates: string[];
  oneShot: boolean;
  canReclaimOrphans: boolean;
  aggregateHealth: boolean;
  exitByBudding: boolean;
  initialBurst: number;
  /** M8 hook (WP-C `ocl/spawnSlaves.ts`): an owned upgrade adds `add` to `spawnNumber`. Absent on stock data. */
  spawnCountUpgrades?: { upgrade: string; add: number }[];
}
export interface CrateCommonConfig {
  forbidOwnerPlayer: boolean;
  buildingPickup: boolean;
  humanOnly: boolean;
  pickupScience: string | null;
  requiredKindOf: string[];
  forbiddenKindOf: string[];
}
/** `landedDelayMs` (2050 only; absent on Zero Hour data): the crate falls, lies still for this long, then the building it lies on takes it (a landed crate nothing can take is removed). */
export interface CrateMoneyConfig extends CrateCommonConfig { moneyProvided: number; upgradedBoost: { upgrade: string; amount: number }[]; landedDelayMs?: number }
/** Refinement (WP-C): `AddsOwnerVeterancy` is a Bool in EA (VeterancyCrateCollide.h), not a count. */
export interface CrateVeterancyConfig extends CrateCommonConfig { addsOwnerVeterancy: boolean; isPilot: boolean; effectRange: number }
export interface CrateUnitConfig extends CrateCommonConfig { unitName: string | null; unitCount: number }
export interface AutoHealConfig extends UpgradeMuxConfig {
  /** Refinement (WP-C): `SingleBurst`, heal once instead of every `healingDelayMs`. */
  singleBurst: boolean;
  healingAmount: number;
  healingDelayMs: number;
  startHealingDelayMs: number;
  radius: number;
  affectsWholePlayer: boolean;
  skipSelfForHealing: boolean;
  requiredKindOf: string[];
  forbiddenKindOf: string[];
  initiallyActive: boolean;
}
/** `BaseRenerateUpdate` (EA's spelling): no module fields, the rate and delay are `gameData`. */
export type BaseRegenerateConfig = Record<string, never>;

export interface SimComponentConfigMapV2 {
  'production': ProductionConfig;
  'productionExit.default': ProductionExitDefaultConfig;
  'productionExit.queue': ProductionExitQueueConfig;
  'productionExit.supplyCenter': ProductionExitSupplyCenterConfig;
  'ai.dozer': AiDozerConfig;
  'ai.supplyTruck': AiSupplyTruckConfig;
  'ai.chinook': AiChinookConfig;
  'dock.supplyCenter': DockSupplyCenterConfig;
  'dock.supplyWarehouse': DockSupplyWarehouseConfig;
  'dock.repair': DockRepairConfig;
  'onCreate.supplyCenter': OnCreateSupplyCenterConfig;
  'onCreate.supplyWarehouse': OnCreateSupplyWarehouseConfig;
  'onCreate.grantUpgrade': OnCreateGrantUpgradeConfig;
  'powerPlant': PowerPlantConfig;
  'overcharge': OverchargeConfig;
  'radar': RadarConfig;
  'upgrade.armorSet': UpgradeArmorSetConfig;
  'upgrade.weaponSet': UpgradeWeaponSetConfig;
  'upgrade.commandSet': UpgradeCommandSetConfig;
  'upgrade.maxHealth': UpgradeMaxHealthConfig;
  'upgrade.locomotorSet': UpgradeLocomotorSetConfig;
  'upgrade.experienceScalar': UpgradeExperienceScalarConfig;
  'upgrade.weaponBonus': UpgradeWeaponBonusConfig;
  'upgrade.spawn': UpgradeSpawnConfig;
  'upgrade.modelCondition': UpgradeModelConditionConfig;
  'upgrade.subObjects': UpgradeSubObjectsConfig;
  'upgrade.unpausePower': UpgradeUnpausePowerConfig;
  'upgrade.passengersFire': UpgradePassengersFireConfig;
  'upgrade.grantScience': UpgradeGrantScienceConfig;
  'upgrade.radar': UpgradeRadarConfig;
  'upgrade.powerPlant': UpgradePowerPlantConfig;
  'container.transport': ContainTransportConfig;
  'container.overlord': ContainOverlordConfig;
  'container.helix': ContainHelixConfig;
  'death.spawn': DeathSpawnConfig;
  'death.dropCrate': DeathDropCrateConfig;
  'death.removeUpgrade': DeathRemoveUpgradeConfig;
  'spawn': SpawnConfig;
  'crate.money': CrateMoneyConfig;
  'crate.veterancy': CrateVeterancyConfig;
  'crate.unit': CrateUnitConfig;
  'autoHeal': AutoHealConfig;
  'baseRegenerate': BaseRegenerateConfig;
}

// ── descriptors: one table feeds the validator and the JSON Schema ────────────────────────

const num: Desc = { k: 'num' };
const bool: Desc = { k: 'bool' };
const str: Desc = { k: 'str' };
const strs: Desc = { k: 'arr', of: str };
const nstr: Desc = { k: 'nullable', of: str };
const oneOf = (...values: string[]): Desc => ({ k: 'enum', values });
const obj = (props: { readonly [key: string]: Desc }, optional?: readonly string[]): Desc => ({ k: 'obj', props, ...(optional === undefined ? {} : { optional }) });
const arr = (of: Desc): Desc => ({ k: 'arr', of });
const nullable = (of: Desc): Desc => ({ k: 'nullable', of });
export const extend = (base: Desc, props: { readonly [key: string]: Desc }, optional?: readonly string[]): Desc => {
  if (base.k !== 'obj') throw new Error('extend: not an object descriptor');
  return obj({ ...base.props, ...props }, optional);
};

export const point3 = obj({ x: num, y: num, z: num });
export const mux = obj({ triggeredBy: strs, conflictsWith: strs, removesUpgrades: strs, requiresAllTriggers: bool });
export const dieFilter = obj({
  deathTypes: strs,
  veterancyLevels: arr(oneOf('regular', 'veteran', 'elite', 'heroic')),
  exemptStatus: strs,
  requiredStatus: strs,
});
const turret = obj({
  slot: oneOf('main', 'alt'),
  turnRateDegPerSec: num, pitchRateDegPerSec: num, naturalYawDeg: num, naturalPitchDeg: num, firePitchDeg: num,
  minPhysicalPitchDeg: num, groundUnitPitchDeg: num,
  controlledSlots: arr(oneOf('primary', 'secondary', 'tertiary')),
  fireAngleSweepDeg: obj({ primary: num, secondary: num, tertiary: num }),
  sweepSpeedModifier: obj({ primary: num, secondary: num, tertiary: num }),
  allowsPitch: bool, recenterMs: num,
  idleScan: obj({ minAngleDeg: num, maxAngleDeg: num, minIntervalMs: num, maxIntervalMs: num }),
  initiallyDisabled: bool, firesWhileTurning: bool,
});
export const aiCommon = obj({
  autoAcquire: obj({ whenIdle: bool, stealthed: bool, notWhileAttacking: bool, attackBuildings: bool }),
  moodCheckRateMs: num, forbidPlayerCommands: bool, turretsLinked: bool, turrets: arr(turret),
});
const dockGeometry = nullable(obj({ start: nullable(point3), action: nullable(point3), end: nullable(point3), waiting: arr(point3) }));
const dockCommon = obj({ numberApproachPositions: num, allowsPassthrough: bool, geometry: dockGeometry });
export const containCore = obj({
  containMax: num, allowInsideKindOf: strs, forbidInsideKindOf: strs, allowAlliesInside: bool, allowEnemiesInside: bool,
  allowNeutralInside: bool, damagePercentToUnits: num, burnedDeathToUnits: bool, exitDelayMs: num, numberOfExitPaths: num,
  passengersAllowedToFire: bool, passengersInTurret: bool, doorOpenTimeMs: num, exitBone: nullable(point3),
  exitPaths: arr(obj({ start: nullable(point3), end: nullable(point3) })),
});
const containTransport = extend(containCore, {
  initialPayload: nullable(obj({ object: str, count: num })), armedRidersUpgradeMyWeaponSet: bool, healthRegenPercentPerSec: num,
});
const crateCommon = obj({
  forbidOwnerPlayer: bool, buildingPickup: bool, humanOnly: bool, pickupScience: nstr, requiredKindOf: strs, forbiddenKindOf: strs,
});
const truck = extend(aiCommon, { maxBoxes: num, supplyCenterActionDelayMs: num, supplyWarehouseActionDelayMs: num, supplyWarehouseScanDistance: num });

/** The descriptor of each M5 component type's config. */
export const COMPONENT_CONFIG_DESCRIPTORS_V2: { readonly [T in SimComponentTypeV2]: Desc } = {
  'production': obj({
    maxQueueEntries: num, numDoorAnimations: num, doorOpeningTimeMs: num, doorWaitOpenTimeMs: num, doorCloseTimeMs: num,
    constructionCompleteDurationMs: num, quantityModifiers: arr(obj({ object: str, quantity: num })), disabledTypesToProcess: strs, buildRate: num, trainFactor: str, printSurge: bool,
  }, ['buildRate', 'trainFactor', 'printSurge']),
  'productionExit.default': obj({ unitCreatePoint: point3, naturalRallyPoint: point3, useSpawnRallyPoint: bool }),
  'productionExit.queue': obj({ unitCreatePoint: point3, naturalRallyPoint: point3, exitDelayMs: num, initialBurst: num, allowAirborneCreation: bool }),
  'productionExit.supplyCenter': obj({ unitCreatePoint: point3, naturalRallyPoint: point3, grantTemporaryStealthMs: num }),
  'ai.dozer': extend(aiCommon, { repairHealthPercentPerSecond: num, boredTimeMs: num, boredRange: num }),
  'ai.supplyTruck': truck,
  'ai.chinook': extend(truck, { upgradedSupplyBoost: num, upgradedSupplyBoostUpgrade: nstr }),
  'dock.supplyCenter': extend(dockCommon, { grantTemporaryStealthMs: num }),
  'dock.supplyWarehouse': extend(dockCommon, { startingBoxes: num, deleteWhenEmpty: bool }),
  'dock.repair': extend(dockCommon, { timeForFullHealMs: num }),
  'onCreate.supplyCenter': obj({}),
  'onCreate.supplyWarehouse': obj({}),
  'onCreate.grantUpgrade': obj({ upgradeToGrant: str, exemptStatus: strs }),
  'powerPlant': obj({ rodsExtendTimeMs: num }),
  'overcharge': obj({ healthPercentToDrainPerSecond: num, notAllowedWhenHealthBelowPercent: num }),
  'radar': obj({ radarExtendTimeMs: num }),
  'upgrade.armorSet': mux,
  'upgrade.weaponSet': mux,
  'upgrade.commandSet': extend(mux, { commandSet: nstr, commandSetAlt: nstr, triggerAlt: nstr }),
  'upgrade.maxHealth': extend(mux, { addMaxHealth: num, changeType: oneOf('sameCurrent', 'preserveRatio', 'addCurrent') }),
  'upgrade.locomotorSet': mux,
  'upgrade.experienceScalar': extend(mux, { addXPScalar: num }),
  'upgrade.weaponBonus': extend(mux, { condition: str }, ['condition']),
  'upgrade.spawn': extend(mux, { ocl: nstr }),
  'upgrade.modelCondition': extend(mux, { conditionFlag: str }),
  'upgrade.subObjects': extend(mux, { showSubObjects: strs, hideSubObjects: strs }),
  'upgrade.unpausePower': extend(mux, { specialPower: nstr }),
  'upgrade.passengersFire': mux,
  'upgrade.grantScience': extend(mux, { grantScience: nstr }),
  'upgrade.radar': extend(mux, { disableProof: bool, offWhileDisabled: bool }, ['offWhileDisabled']),
  'upgrade.powerPlant': mux,
  'container.transport': containTransport,
  'container.overlord': extend(containCore, { payloadTemplateName: nstr, experienceSinkForRider: bool }),
  'container.helix': extend(containTransport, { payloadTemplateName: nstr }),
  'death.spawn': extend(dieFilter, { ocl: nstr, transferPreviousHealth: bool }),
  'death.dropCrate': extend(dieFilter, { crateData: strs }),
  'death.removeUpgrade': extend(dieFilter, { upgradeName: nstr }),
  'spawn': obj({
    slavesHaveFreeWill: bool, spawnedRequireSpawner: bool, spawnNumber: num, spawnReplaceDelayMs: num, spawnTemplates: strs, oneShot: bool, canReclaimOrphans: bool, aggregateHealth: bool,
    exitByBudding: bool, initialBurst: num,
    spawnCountUpgrades: arr(obj({ upgrade: str, add: num })),
  }, ['spawnCountUpgrades']),
  'crate.money': extend(crateCommon, { moneyProvided: num, upgradedBoost: arr(obj({ upgrade: str, amount: num })), landedDelayMs: num }, ['landedDelayMs']),
  'crate.veterancy': extend(crateCommon, { addsOwnerVeterancy: bool, isPilot: bool, effectRange: num }),
  'crate.unit': extend(crateCommon, { unitName: nstr, unitCount: num }),
  'autoHeal': extend(mux, {
    singleBurst: bool, healingAmount: num, healingDelayMs: num, startHealingDelayMs: num, radius: num, affectsWholePlayer: bool, skipSelfForHealing: bool,
    requiredKindOf: strs, forbiddenKindOf: strs, initiallyActive: bool,
  }),
  'baseRegenerate': obj({}),
};

/**
 * Validates one M5 component config against its type (exact: all fields present, right types, no extras). A type outside the
 * M5 set is `ok: false` here; use `validateComponentConfig` (simComponents.ts) for the M4 set.
 */
export function validateComponentConfigV2(type: string, config: unknown): ComponentConfigValidation {
  if (!isSimComponentTypeV2(type)) return { ok: false, errors: [{ path: '', message: `not a gen.rules/2 component type: ${type}` }] };
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return { ok: false, errors: [{ path: '', message: 'expected an object' }] };
  }
  return validateWithDescriptor(COMPONENT_CONFIG_DESCRIPTORS_V2[type], config);
}
