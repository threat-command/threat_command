// The gen.rules/5 mappers of the GLA milestone's work package A (plan section 4 and 6.1): workers, rebuild holes, fake buildings, salvage, Cash Bounty, the spawn-point exit, the
// Demo Trap and the GPS Scrambler. Defaults are the EA module-data constructors' (`.ref/.../GameLogic/Object/**`), a percent is the INI's number as written (the descriptors in
// `simComponentsV5.ts` say which), a time stays in the unit the INI writes. A key no field takes is left in the component's `unmapped` (FX, sounds, particle systems).
import type {
  AiWorkerConfig, CrateSalvageConfig, DemoTrapConfig, DeathRebuildHoleConfig, GrantStealthConfig, PowerCashBountyConfig, ProductionExitSpawnPointConfig,
  RebuildHoleConfig, UpgradeReplaceObjectConfig,
} from '@threat-command/packs/sim';
import { KIND_OF, WEAPON_SLOTS } from '../names';
import { flagNames } from '../reader';
import { ref } from '../refs';
import { aiCommon } from './ai';
import { crateCommon } from './lifecycle';
import type { Scope } from './scope';
import { boneSeries, mux } from './shared';

/** `WorkerAIUpdate` (WorkerAIUpdate.h:82-92): the dozer keys, the supply-truck keys and `UpgradedSupplyBoost`, over the AIUpdate keys. */
export function mapAiWorker(s: Scope): AiWorkerConfig {
  const common = aiCommon(s);
  const r = s.r;
  return {
    ...common,
    repairHealthPercentPerSecond: r.real('RepairHealthPercentPerSecond', 0),
    boredTimeMs: r.real('BoredTime', 0),
    boredRange: r.real('BoredRange', 0),
    maxBoxes: r.int('MaxBoxes', 0),
    supplyCenterActionDelayMs: r.uint('SupplyCenterActionDelay', 0),
    supplyWarehouseActionDelayMs: r.uint('SupplyWarehouseActionDelay', 0),
    supplyWarehouseScanDistance: r.real('SupplyWarehouseScanDistance', 100),
    upgradedSupplyBoost: r.int('UpgradedSupplyBoost', 0),
  };
}

/** `RebuildHoleExposeDie` (RebuildHoleExposeDie.cpp:57-75). `TransferAttackers` (default true; no stock module writes it) stays in `unmapped`. */
export function mapDeathRebuildHole(s: Scope): DeathRebuildHoleConfig {
  const filter = s.dieFilter();
  return { ...filter, holeName: ref('object', s.r.word('HoleName'), s.ctx, s.w, 'holeName') ?? '', holeMaxHealth: s.r.real('HoleMaxHealth', 0) };
}

/** `RebuildHoleBehavior` (RebuildHoleBehavior.cpp:53-73): the regeneration default is 0.1 as a fraction, so 10 (percent as written). */
export function mapRebuildHole(s: Scope): RebuildHoleConfig {
  return {
    workerObjectName: ref('object', s.r.word('WorkerObjectName'), s.ctx, s.w, 'workerObjectName') ?? '',
    workerRespawnDelayMs: s.r.uint('WorkerRespawnDelay', 0),
    holeHealthRegenPercentPerSecond: s.r.real('HoleHealthRegen%PerSecond', 10),
  };
}

/** `ReplaceObjectUpgrade` (ReplaceObjectUpgrade.cpp:50): the upgrade mux and the object that replaces this one. */
export function mapUpgradeReplaceObject(s: Scope): UpgradeReplaceObjectConfig {
  const m = mux(s);
  return { ...m, replaceObject: ref('object', s.r.word('ReplaceObject'), s.ctx, s.w, 'replaceObject') ?? '' };
}

/** `SalvageCrateCollide` (SalvageCrateCollide.h:56-60): the chances are percents as written (100 is always). */
export function mapCrateSalvage(s: Scope): CrateSalvageConfig {
  const common = crateCommon(s);
  const r = s.r;
  return {
    ...common,
    weaponChancePercent: r.real('WeaponChance', 100),
    levelChancePercent: r.real('LevelChance', 25),
    moneyChancePercent: r.real('MoneyChance', 75),
    minMoney: r.int('MinMoney', 25),
    maxMoney: r.int('MaxMoney', 75),
  };
}

/** `CashBountyPower` (CashBountyPower.cpp:74-80): `Bounty` as the INI's percent. */
export function mapPowerCashBounty(s: Scope): PowerCashBountyConfig {
  return {
    specialPower: ref('specialPower', s.r.word('SpecialPowerTemplate'), s.ctx, s.w, 'specialPower'),
    bountyPercent: s.r.real('Bounty', 0),
  };
}

/** `SpawnPointProductionExitUpdate` (MAX_SPAWN_POINTS 10): `SpawnPoint01 ..` bones of the object's models, object-local; none without a bone lookup. */
export function mapProductionExitSpawnPoint(s: Scope): ProductionExitSpawnPointConfig {
  const name = s.r.word('SpawnPointBoneName') ?? '';
  return { spawnPointBoneName: name, spawnPoints: name === '' ? [] : boneSeries(s, name, 10) };
}

/** `DemoTrapUpdate` (DemoTrapUpdate.cpp:57-69). `ScanRate` is a duration in ms. */
export function mapDemoTrap(s: Scope): DemoTrapConfig {
  const r = s.r;
  const slot = (key: string): DemoTrapConfig['detonationWeaponSlot'] => r.name(key, WEAPON_SLOTS, 'primary') as DemoTrapConfig['detonationWeaponSlot'];
  return {
    defaultProximityMode: r.bool('DefaultProximityMode', false),
    detonationWeaponSlot: slot('DetonationWeaponSlot'),
    proximityModeWeaponSlot: slot('ProximityModeWeaponSlot'),
    manualModeWeaponSlot: slot('ManualModeWeaponSlot'),
    triggerDetonationRange: r.real('TriggerDetonationRange', 0),
    ignoreTargetTypes: flagNames(KIND_OF, s.cur.takeAll('IgnoreTargetTypes'), [], s.ctx, s.w, 'IgnoreTargetTypes'),
    scanRateMs: r.uint('ScanRate', 0),
    autoDetonationWithFriendsInvolved: r.bool('AutoDetonationWithFriendsInvolved', false),
    detonationWeapon: s.weaponRef(s.r.word('DetonationWeapon'), 'detonationWeapon'),
    detonateWhenKilled: r.bool('DetonateWhenKilled', false),
  };
}

/** `GrantStealthBehavior` (GrantStealthBehavior.h:59-64). */
export function mapGrantStealth(s: Scope): GrantStealthConfig {
  const r = s.r;
  return {
    startRadius: r.real('StartRadius', 0),
    finalRadius: r.real('FinalRadius', 200),
    radiusGrowRate: r.real('RadiusGrowRate', 10),
    kindOf: flagNames(KIND_OF, s.cur.takeAll('KindOf'), [], s.ctx, s.w, 'KindOf'),
  };
}
