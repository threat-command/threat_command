// Component config shapes of the GLA component set, ruleset schema gen.rules/5 (docs/plans/milestone-gla.md sections 4 and 6).
// Phase 0 (orchestrator) writes the types and the descriptors for every module type of the plan's section 4 that has no factory yet; WP-D refines a field when its mapper
// meets the INI (a refinement is a note in the merge, and the descriptor, the type and docs/formats/ruleset-v5.md move together). Same conventions as simComponentsV4.ts: engine
// names, the INI's own units in the field names (`Ms`, `PerSec`, `Deg`, `Percent`), every field always present, references are `zh.<name>` strings. Nothing here is converted to
// ticks; the sim's content compiler does that.
//
// What is a field and what is skin: a key the SIMULATION reads is a field (delays, ranges, damage, weapon and object references, kind filters). A key that only draws or sounds
// (FX lists, particle systems, voice lines, decals, message labels) is not in the config; the importer files it in the skin (`zh-skin/unmapped.json`) as every earlier schema does.
// The field lists were read from the keys the stock install's modules carry (a v4 pack keeps them in `unmapped`) and from the EA module's data class
// (`.ref/.../GameLogic/Object/**`).
//
// One type, `container.transport`, already existed with a smaller config; its v5 config ADDS eight optional keys (the GLA vehicles carry them, the USA and China ones may
// omit them), so a transport written at gen.rules/4 stays valid. `body.undead` is a `body.*` type: the body fields plus `secondLifeMaxHealth`.
// Pure: type-only imports.

import type { ComponentConfigValidation, Desc, WeaponSlotName } from './simComponents.ts';
import { validateWithDescriptor } from './simComponents.ts';
import type { AiCommonConfigV2, ContainCoreConfig, DieFilterConfigV2, Point3, UpgradeMuxConfig } from './simComponentsV2.ts';
import { aiCommon, containCore, dieFilter, mux, point3 } from './simComponentsV2.ts';
import type { BodyConfig } from './simComponents.ts';

/**
 * Engine type names added by the GLA milestone (plan section 4), the keys of the sim registry next to `SIM_COMPONENT_TYPES_V4` and earlier. `container.transport` is listed
 * too: its v5 config supersedes the earlier one (the eight optional keys, section 6 item 2). `infiltrate.supplyDropzone` (EA `SabotageSupplyDropzoneCrateCollide`) is not
 * here: no object of the four GLA sides' closure uses it.
 */
export const SIM_COMPONENT_TYPES_V5 = [
  // WP-A: workers, holes and the GLA base
  'ai.worker', 'death.rebuildHole', 'rebuildHole', 'upgrade.replaceObject', 'crate.salvage', 'power.cashBounty', 'productionExit.spawnPoint', 'demoTrap', 'grantStealth',
  // WP-B: containers, riders and transports
  'container.tunnel', 'container.riderChange', 'body.undead', 'slowDeath.battleBus', 'mobMemberSlaved', 'spawnAfterCooldown', 'container.transport',
  // WP-C: deception and infiltration
  'hijacker', 'infiltrate.hijack', 'infiltrate.carBomb', 'infiltrate.powerPlant', 'infiltrate.supplyCenter', 'infiltrate.militaryFactory', 'infiltrate.commandCenter',
  'infiltrate.superweapon', 'infiltrate.internetCenter', 'infiltrate.fakeBuilding',
] as const;

export type SimComponentTypeV5 = (typeof SIM_COMPONENT_TYPES_V5)[number];

export function isSimComponentTypeV5(type: string): type is SimComponentTypeV5 {
  return (SIM_COMPONENT_TYPES_V5 as readonly string[]).includes(type);
}

// ── shared pieces ──────────────────────────────────────────────────────────

/** `CrateCollideModuleData` (`CrateCollide.cpp:80-90`): who may trigger a crate collide. The three `infiltrate.*` and `crate.salvage` modules all carry it. */
export interface CrateCollideConfigV5 {
  forbidOwnerPlayer: boolean;
  buildingPickup: boolean;
  humanOnly: boolean;
  /** `PickupScience`: a science id; only a player who owns it may trigger the crate. */
  pickupScience: string | null;
  requiredKindOf: string[];
  forbiddenKindOf: string[];
}

/** `SalvageCrateCollide` (`SalvageCrateCollide.cpp:120-230`). The chances are the INI's percents as written (100 = always). */
export interface CrateSalvageConfig extends CrateCollideConfigV5 {
  weaponChancePercent: number;
  levelChancePercent: number;
  moneyChancePercent: number;
  minMoney: number;
  maxMoney: number;
}

/** `WorkerAIUpdate`: the dozer fields (`ai.dozer`) and the supply-truck fields (`ai.supplyTruck`) of one object, plus the boost. */
export interface AiWorkerConfig extends AiCommonConfigV2 {
  repairHealthPercentPerSecond: number;
  boredTimeMs: number;
  boredRange: number;
  maxBoxes: number;
  supplyCenterActionDelayMs: number;
  supplyWarehouseActionDelayMs: number;
  supplyWarehouseScanDistance: number;
  /** `UpgradedSupplyBoost`: money added per delivery once the player owns the upgrade the sim's supply code names (`ai.supplyTruck` rule). */
  upgradedSupplyBoost: number;
}

/** `RebuildHoleExposeDie` (`RebuildHoleExposeDie.cpp`): which hole a dying structure leaves, and its health. */
export interface DeathRebuildHoleConfig extends DieFilterConfigV2 {
  /** `HoleName`: an object id (`zh.GLAHoleBarracks`). */
  holeName: string;
  holeMaxHealth: number;
}

/** `RebuildHoleBehavior` (`RebuildHoleBehavior.cpp`): lives on the hole. */
export interface RebuildHoleConfig {
  /** `WorkerObjectName`: an object id. */
  workerObjectName: string;
  workerRespawnDelayMs: number;
  /** `HoleHealthRegen%PerSecond`: the INI's percent as written (0.5 = 0.5 %). */
  holeHealthRegenPercentPerSecond: number;
}

/** `ReplaceObjectUpgrade` (`ReplaceObjectUpgrade.cpp`): the fake building becomes `replaceObject`. */
export interface UpgradeReplaceObjectConfig extends UpgradeMuxConfig {
  replaceObject: string;
}

/** `CashBountyPower` (`CashBountyPower.cpp`): `Bounty` as the INI's percent (5 = 5 %). */
export interface PowerCashBountyConfig {
  specialPower: string | null;
  bountyPercent: number;
}

/** `SpawnPointProductionExitUpdate`: object-local positions of the `SpawnPoint*` bones, read from the model by the importer. */
export interface ProductionExitSpawnPointConfig {
  spawnPointBoneName: string;
  spawnPoints: Point3[];
}

/** `DemoTrapUpdate` (`DemoTrapUpdate.cpp:70-79`). */
export interface DemoTrapConfig {
  defaultProximityMode: boolean;
  detonationWeaponSlot: WeaponSlotName;
  proximityModeWeaponSlot: WeaponSlotName;
  manualModeWeaponSlot: WeaponSlotName;
  triggerDetonationRange: number;
  /** `IgnoreTargetTypes`: engine kind names. */
  ignoreTargetTypes: string[];
  scanRateMs: number;
  autoDetonationWithFriendsInvolved: boolean;
  /** `DetonationWeapon`: a weapon id, or null (the primary slot's weapon is used). */
  detonationWeapon: string | null;
  detonateWhenKilled: boolean;
}

/** `GrantStealthBehavior` (`GrantStealthBehavior.cpp`): the GPS Scrambler's growing radius. */
export interface GrantStealthConfig {
  startRadius: number;
  finalRadius: number;
  radiusGrowRate: number;
  /** `KindOf`: the kinds the radius grants stealth to. */
  kindOf: string[];
}

/** `TunnelContain`: the OpenContain keys plus the heal time. The capacity is the player's (`gameData.maxTunnelCapacity`), not `containMax`. */
export interface ContainTunnelConfig extends ContainCoreConfig {
  timeForFullHealMs: number;
}

/** The eight `TransportContain` keys the GLA vehicles add (section 6 item 2). */
export interface TransportKeysV5 {
  goAggressiveOnExit: boolean;
  delayExitInAir: boolean;
  weaponBonusPassedToPassengers: boolean;
  scatterNearbyOnExit: boolean;
  orientLikeContainerOnExit: boolean;
  keepContainerVelocityOnExit: boolean;
  exitPitchRateDegPerSec: number;
  destroyRidersWhoAreNotFreeToExit: boolean;
}

/** `TransportContain` at gen.rules/5: the earlier config plus the eight keys, each optional (an absent key reads as false / 0). */
export interface ContainTransportConfigV5 extends ContainCoreConfig, Partial<TransportKeysV5> {
  /** 2050 (the Fray Ark): when the transport is destroyed its riders come out alive at their health, each on its own free spot clear of the wreck. Zero Hour content never sets it. */
  throwRidersClearOnDeath?: boolean;
  initialPayload: { object: string; count: number } | null;
  armedRidersUpgradeMyWeaponSet: boolean;
  healthRegenPercentPerSec: number;
}

/** One `RiderN` row of a `RiderChangeContain` (`RiderChangeContain.cpp`): the template that rides, and what its presence sets. */
export interface RiderRow {
  /** 1..8 (`Rider1` .. `Rider8`). */
  index: number;
  /** An object id. */
  template: string;
  /** The model condition (`RIDER1`) as the engine names it (`rider1`). */
  modelCondition: string;
  /** The weapon-set flag (`WEAPON_RIDER1`), engine name (`weaponRider1`). */
  weaponSetFlag: string;
  /** The object status (`STATUS_RIDER1`), engine name (`rider1`). */
  status: string;
  /** A command set id, or null (the object keeps its own). */
  commandSet: string | null;
  /** The locomotor set the rider's presence selects (`SET_NORMAL` / `SET_SLUGGISH`). */
  locomotorSet: 'normal' | 'sluggish';
}

/** `RiderChangeContain`: a transport (`ContainMax` 1 is the `Slots` key) with riders that change the object. */
export interface ContainRiderChangeConfig extends ContainCoreConfig, TransportKeysV5 {
  initialPayload: { object: string; count: number } | null;
  armedRidersUpgradeMyWeaponSet: boolean;
  healthRegenPercentPerSec: number;
  riders: RiderRow[];
  scuttleDelayMs: number;
  /** `ScuttleStatus`: an object status name (stock: `toppled`). */
  scuttleStatus: string;
}

/** `UndeadBody`: the body fields plus the second life. */
export interface BodyUndeadConfig extends BodyConfig {
  secondLifeMaxHealth: number;
}

/** `BattleBusSlowDeathBehavior` (`BattleBusSlowDeathBehavior.cpp`): a slow death with an undeath phase. */
export interface SlowDeathBattleBusConfig extends DieFilterConfigV2 {
  probabilityModifier: number;
  modifierBonusPerOverkillPercent: number;
  destructionDelayMs: number;
  destructionDelayVarianceMs: number;
  throwForce: number;
  /** `PercentDamageToPassengers`: the INI's percent as written (50 = 50 %). */
  percentDamageToPassengers: number;
  emptyHulkDestructionDelayMs: number;
  oclStartUndeath: string | null;
  oclHitGround: string | null;
  oclFinal: string | null;
}

/**
 * `MobMemberSlavedUpdate` (`MobMemberSlavedUpdate.cpp`). `catchUpCrisisBailTimeMs` carries EA's plain count (stock 30, member updates) written in the duration unit by the importer
 * (a count of 30 -> 1,000 ms -> 30 ticks), so after unit conversion the sim reads the count back as `catchUpCrisisBailTimeTicks`.
 */
export interface MobMemberSlavedConfig {
  mustCatchUpRadius: number;
  noNeedToCatchUpRadius: number;
  squirrelliness: number;
  catchUpCrisisBailTimeMs: number;
}

/** `FireOCLAfterWeaponCooldownUpdate` (`FireOCLAfterWeaponCooldownUpdate.cpp`). */
export interface SpawnAfterCooldownConfig extends UpgradeMuxConfig {
  weaponSlot: WeaponSlotName;
  ocl: string | null;
  minShotsToCreateOcl: number;
  oclLifetimePerSecondMs: number;
  oclLifetimeMaxCapMs: number;
}

/** `HijackerUpdate`: the parachute object the hijacker uses when ejected from an airborne vehicle. */
export interface HijackerConfig { parachuteName: string | null }

export type InfiltrateHijackConfig = CrateCollideConfigV5;
export type InfiltrateCarBombConfig = CrateCollideConfigV5;
/** `SabotagePowerPlantCrateCollide`: the window the power is off for. */
export interface InfiltratePowerPlantConfig extends CrateCollideConfigV5 { sabotagePowerDurationMs: number }
/** `SabotageSupplyCenterCrateCollide`: the cash taken. */
export interface InfiltrateSupplyCenterConfig extends CrateCollideConfigV5 { stealCashAmount: number }
/** `SabotageMilitaryFactoryCrateCollide`: how long production is paused. */
export interface InfiltrateMilitaryFactoryConfig extends CrateCollideConfigV5 { sabotageDurationMs: number }
export type InfiltrateCommandCenterConfig = CrateCollideConfigV5;
export type InfiltrateSuperweaponConfig = CrateCollideConfigV5;
/** `SabotageInternetCenterCrateCollide`. */
export interface InfiltrateInternetCenterConfig extends CrateCollideConfigV5 { sabotageDurationMs: number }
export type InfiltrateFakeBuildingConfig = CrateCollideConfigV5;

export interface SimComponentConfigMapV5 {
  'ai.worker': AiWorkerConfig;
  'death.rebuildHole': DeathRebuildHoleConfig;
  'rebuildHole': RebuildHoleConfig;
  'upgrade.replaceObject': UpgradeReplaceObjectConfig;
  'crate.salvage': CrateSalvageConfig;
  'power.cashBounty': PowerCashBountyConfig;
  'productionExit.spawnPoint': ProductionExitSpawnPointConfig;
  'demoTrap': DemoTrapConfig;
  'grantStealth': GrantStealthConfig;
  'container.tunnel': ContainTunnelConfig;
  'container.riderChange': ContainRiderChangeConfig;
  'body.undead': BodyUndeadConfig;
  'slowDeath.battleBus': SlowDeathBattleBusConfig;
  'mobMemberSlaved': MobMemberSlavedConfig;
  'spawnAfterCooldown': SpawnAfterCooldownConfig;
  'container.transport': ContainTransportConfigV5;
  'hijacker': HijackerConfig;
  'infiltrate.hijack': InfiltrateHijackConfig;
  'infiltrate.carBomb': InfiltrateCarBombConfig;
  'infiltrate.powerPlant': InfiltratePowerPlantConfig;
  'infiltrate.supplyCenter': InfiltrateSupplyCenterConfig;
  'infiltrate.militaryFactory': InfiltrateMilitaryFactoryConfig;
  'infiltrate.commandCenter': InfiltrateCommandCenterConfig;
  'infiltrate.superweapon': InfiltrateSuperweaponConfig;
  'infiltrate.internetCenter': InfiltrateInternetCenterConfig;
  'infiltrate.fakeBuilding': InfiltrateFakeBuildingConfig;
}

// ── descriptors ──────────────────────────────────────────────────────────────

const num: Desc = { k: 'num' };
const bool: Desc = { k: 'bool' };
const str: Desc = { k: 'str' };
const strs: Desc = { k: 'arr', of: str };
const nstr: Desc = { k: 'nullable', of: str };
const arr = (of: Desc): Desc => ({ k: 'arr', of });
const oneOf = (...values: string[]): Desc => ({ k: 'enum', values });
const obj = (props: { readonly [key: string]: Desc }, optional?: readonly string[]): Desc => ({ k: 'obj', props, ...(optional === undefined ? {} : { optional }) });
/** `base` plus more properties and optionally more optional names; the base's own optional names carry over (the shared `extend` drops them). */
const extend = (base: Desc, props: { readonly [key: string]: Desc }, optional?: readonly string[]): Desc => {
  if (base.k !== 'obj') throw new Error('extend: not an object descriptor');
  return obj({ ...base.props, ...props }, [...(base.optional ?? []), ...(optional ?? [])]);
};

const slotName = oneOf('primary', 'secondary', 'tertiary');
const bodyDesc = obj({ maxHealth: num, initialHealth: num, subdualDamageCap: num, subdualHealRateMs: num, subdualHealAmount: num });
const crateCommon = obj({
  forbidOwnerPlayer: bool, buildingPickup: bool, humanOnly: bool, pickupScience: nstr, requiredKindOf: strs, forbiddenKindOf: strs,
});
const payload = obj({ object: str, count: num });
const transportKeyProps = {
  goAggressiveOnExit: bool, delayExitInAir: bool, weaponBonusPassedToPassengers: bool, scatterNearbyOnExit: bool, orientLikeContainerOnExit: bool,
  keepContainerVelocityOnExit: bool, exitPitchRateDegPerSec: num, destroyRidersWhoAreNotFreeToExit: bool,
} as const;
const transportBase = extend(containCore, { initialPayload: { k: 'nullable', of: payload }, armedRidersUpgradeMyWeaponSet: bool, healthRegenPercentPerSec: num });
const riderRow = obj({
  index: num, template: str, modelCondition: str, weaponSetFlag: str, status: str, commandSet: nstr, locomotorSet: oneOf('normal', 'sluggish'),
});
const truck = {
  maxBoxes: num, supplyCenterActionDelayMs: num, supplyWarehouseActionDelayMs: num, supplyWarehouseScanDistance: num, upgradedSupplyBoost: num,
} as const;

export const COMPONENT_CONFIG_DESCRIPTORS_V5: { readonly [T in SimComponentTypeV5]: Desc } = {
  'ai.worker': extend(aiCommon, { repairHealthPercentPerSecond: num, boredTimeMs: num, boredRange: num, ...truck }),
  'death.rebuildHole': extend(dieFilter, { holeName: str, holeMaxHealth: num }),
  'rebuildHole': obj({ workerObjectName: str, workerRespawnDelayMs: num, holeHealthRegenPercentPerSecond: num }),
  'upgrade.replaceObject': extend(mux, { replaceObject: str }),
  'crate.salvage': extend(crateCommon, { weaponChancePercent: num, levelChancePercent: num, moneyChancePercent: num, minMoney: num, maxMoney: num }),
  'power.cashBounty': obj({ specialPower: nstr, bountyPercent: num }),
  'productionExit.spawnPoint': obj({ spawnPointBoneName: str, spawnPoints: arr(point3) }),
  'demoTrap': obj({
    defaultProximityMode: bool, detonationWeaponSlot: slotName, proximityModeWeaponSlot: slotName, manualModeWeaponSlot: slotName, triggerDetonationRange: num,
    ignoreTargetTypes: strs, scanRateMs: num, autoDetonationWithFriendsInvolved: bool, detonationWeapon: nstr, detonateWhenKilled: bool,
  }),
  'grantStealth': obj({ startRadius: num, finalRadius: num, radiusGrowRate: num, kindOf: strs }),
  'container.tunnel': extend(containCore, { timeForFullHealMs: num }),
  'container.riderChange': extend(transportBase, { ...transportKeyProps, riders: arr(riderRow), scuttleDelayMs: num, scuttleStatus: str }),
  'body.undead': extend(bodyDesc, { secondLifeMaxHealth: num }),
  'slowDeath.battleBus': extend(dieFilter, {
    probabilityModifier: num, modifierBonusPerOverkillPercent: num, destructionDelayMs: num, destructionDelayVarianceMs: num, throwForce: num,
    percentDamageToPassengers: num, emptyHulkDestructionDelayMs: num, oclStartUndeath: nstr, oclHitGround: nstr, oclFinal: nstr,
  }),
  'mobMemberSlaved': obj({ mustCatchUpRadius: num, noNeedToCatchUpRadius: num, squirrelliness: num, catchUpCrisisBailTimeMs: num }),
  'spawnAfterCooldown': extend(mux, { weaponSlot: slotName, ocl: nstr, minShotsToCreateOcl: num, oclLifetimePerSecondMs: num, oclLifetimeMaxCapMs: num }),
  'container.transport': extend(transportBase, { ...transportKeyProps, throwRidersClearOnDeath: bool }, [...Object.keys(transportKeyProps), 'throwRidersClearOnDeath']),
  'hijacker': obj({ parachuteName: nstr }),
  'infiltrate.hijack': crateCommon,
  'infiltrate.carBomb': crateCommon,
  'infiltrate.powerPlant': extend(crateCommon, { sabotagePowerDurationMs: num }),
  'infiltrate.supplyCenter': extend(crateCommon, { stealCashAmount: num }),
  'infiltrate.militaryFactory': extend(crateCommon, { sabotageDurationMs: num }),
  'infiltrate.commandCenter': crateCommon,
  'infiltrate.superweapon': crateCommon,
  'infiltrate.internetCenter': extend(crateCommon, { sabotageDurationMs: num }),
  'infiltrate.fakeBuilding': crateCommon,
};

/** Checks the config of a GLA component type against its descriptor. */
export function validateComponentConfigV5(type: string, config: unknown): ComponentConfigValidation {
  if (!isSimComponentTypeV5(type)) return { ok: false, errors: [{ path: '', message: `not a gen.rules/5 component type: ${type}` }] };
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return { ok: false, errors: [{ path: '', message: 'expected an object' }] };
  }
  return validateWithDescriptor(COMPONENT_CONFIG_DESCRIPTORS_V5[type], config);
}
