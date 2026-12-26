// Production, exits, dozer / supply truck / Chinook AI, docks, create modules, power and radar (Milestone 5 plan 6.4 to 6.8).
// Field lists and defaults are the module data classes of EA's source: ProductionUpdate.cpp, ProductionExitUpdate/*.h,
// DozerAIUpdate.cpp, SupplyTruckAIUpdate.h, ChinookAIUpdate.cpp, DockUpdate.cpp (+ the three dock subclasses),
// GrantUpgradeCreate.cpp, PowerPlantUpdate.h, OverchargeBehavior.cpp, RadarUpdate.h.
import type {
  AiChinookConfig, AiDozerConfig, AiSupplyTruckConfig, DockGeometry, DockRepairConfig, DockSupplyCenterConfig, DockSupplyWarehouseConfig,
  OnCreateGrantUpgradeConfig, OnCreateSupplyCenterConfig, OnCreateSupplyWarehouseConfig, OverchargeConfig, PowerPlantConfig, ProductionConfig,
  ProductionExitDefaultConfig, ProductionExitQueueConfig, ProductionExitSupplyCenterConfig, RadarConfig,
} from '@threat-command/packs/sim';
import { coord3 } from '../coords';
import { DISABLED_TYPES, OBJECT_STATUS } from '../names';
import { flagNames } from '../reader';
import { ref } from '../refs';
import { scanInt } from '../tokens';
import { aiCommon } from './ai';
import type { Scope } from './scope';
import { boneOf, boneSeries, upgradeRef } from './shared';

const ZERO = { x: 0, y: 0, z: 0 };

export function mapProduction(s: Scope): ProductionConfig {
  const r = s.r;
  const quantityModifiers: ProductionConfig['quantityModifiers'] = [];
  for (const f of s.cur.takeAll('QuantityModifier')) {
    // parseAppendQuantityModifier: NAME [COUNT], the count defaults to 1
    const object = ref('object', f.values[0], s.ctx, s.w, 'quantityModifiers.object');
    if (object !== null) quantityModifiers.push({ object, quantity: f.values[1] === undefined ? 1 : (scanInt(f.values[1]) ?? 1) });
  }
  return {
    maxQueueEntries: r.int('MaxQueueEntries', 9),
    numDoorAnimations: r.int('NumDoorAnimations', 0),
    doorOpeningTimeMs: r.uint('DoorOpeningTime', 0),
    doorWaitOpenTimeMs: r.uint('DoorWaitOpenTime', 0),
    doorCloseTimeMs: r.uint('DoorCloseTime', 0),
    constructionCompleteDurationMs: r.uint('ConstructionCompleteDuration', 0),
    quantityModifiers,
    disabledTypesToProcess: flagNames(DISABLED_TYPES, s.cur.takeAll('DisabledTypesToProcess'), ['DISABLED_HELD'], s.ctx, s.w, 'DisabledTypesToProcess'),
  };
}

export function mapProductionExitDefault(s: Scope): ProductionExitDefaultConfig {
  return {
    unitCreatePoint: coord3(s.cur.take('UnitCreatePoint'), ZERO, s.ctx, s.w),
    naturalRallyPoint: coord3(s.cur.take('NaturalRallyPoint'), ZERO, s.ctx, s.w),
    useSpawnRallyPoint: s.r.bool('UseSpawnRallyPoint', false),
  };
}

export function mapProductionExitQueue(s: Scope): ProductionExitQueueConfig {
  return {
    unitCreatePoint: coord3(s.cur.take('UnitCreatePoint'), ZERO, s.ctx, s.w),
    naturalRallyPoint: coord3(s.cur.take('NaturalRallyPoint'), ZERO, s.ctx, s.w),
    exitDelayMs: s.r.uint('ExitDelay', 0),
    initialBurst: s.r.uint('InitialBurst', 0),
    allowAirborneCreation: s.r.bool('AllowAirborneCreation', false),
  };
}

export function mapProductionExitSupplyCenter(s: Scope): ProductionExitSupplyCenterConfig {
  return {
    unitCreatePoint: coord3(s.cur.take('UnitCreatePoint'), ZERO, s.ctx, s.w),
    naturalRallyPoint: coord3(s.cur.take('NaturalRallyPoint'), ZERO, s.ctx, s.w),
    grantTemporaryStealthMs: s.r.uint('GrantTemporaryStealth', 0),
  };
}

// ── AI ───────────────────────────────────────────────────────────────────────────────────

export function mapAiDozer(s: Scope): AiDozerConfig {
  const common = aiCommon(s);
  return {
    ...common,
    repairHealthPercentPerSecond: s.r.real('RepairHealthPercentPerSecond', 0),
    boredTimeMs: s.r.real('BoredTime', 0),
    boredRange: s.r.real('BoredRange', 0),
  };
}

export function mapAiSupplyTruck(s: Scope): AiSupplyTruckConfig {
  const common = aiCommon(s);
  return {
    ...common,
    maxBoxes: s.r.int('MaxBoxes', 0),
    supplyCenterActionDelayMs: s.r.uint('SupplyCenterActionDelay', 0),
    supplyWarehouseActionDelayMs: s.r.uint('SupplyWarehouseActionDelay', 0),
    supplyWarehouseScanDistance: s.r.real('SupplyWarehouseScanDistance', 100),
  };
}

/** ChinookAIUpdate.cpp:1671 tests `Upgrade_AmericaSupplyLines` by name; the name is data here (plan 2.3). */
export const CHINOOK_BOOST_UPGRADE = 'Upgrade_AmericaSupplyLines';

export function mapAiChinook(s: Scope): AiChinookConfig {
  const truck = mapAiSupplyTruck(s);
  const boost = s.r.int('UpgradedSupplyBoost', 0);
  return {
    ...truck,
    upgradedSupplyBoost: boost,
    upgradedSupplyBoostUpgrade: s.ctx.ids.has('upgrade', CHINOOK_BOOST_UPGRADE) ? upgradeRef(s, CHINOOK_BOOST_UPGRADE, 'upgradedSupplyBoostUpgrade') : null,
  };
}

// ── docks ────────────────────────────────────────────────────────────────────────────────

/**
 * `DockUpdate::loadDockPositions`: bones `DockStart`, `DockAction`, `DockEnd` and, unless the dock is dynamic
 * (NumberApproachPositions -1), `DockWaiting01 .. 0N`, in the object's own space. `null` when no bone lookup is available.
 */
function dockGeometry(s: Scope, numberApproachPositions: number): DockGeometry | null {
  if (!s.ctx.bones) return null;
  return {
    start: boneOf(s, 'DockStart'),
    action: boneOf(s, 'DockAction'),
    end: boneOf(s, 'DockEnd'),
    waiting: numberApproachPositions > 0 ? boneSeries(s, 'DockWaiting', numberApproachPositions) : [],
  };
}

function dockCommon(s: Scope): { numberApproachPositions: number; allowsPassthrough: boolean; geometry: DockGeometry | null } {
  const numberApproachPositions = s.r.int('NumberApproachPositions', 0);
  return {
    numberApproachPositions,
    allowsPassthrough: s.r.bool('AllowsPassthrough', true),
    geometry: dockGeometry(s, numberApproachPositions),
  };
}

export function mapDockSupplyCenter(s: Scope): DockSupplyCenterConfig {
  return { ...dockCommon(s), grantTemporaryStealthMs: s.r.uint('GrantTemporaryStealth', 0) };
}

export function mapDockSupplyWarehouse(s: Scope): DockSupplyWarehouseConfig {
  return { ...dockCommon(s), startingBoxes: s.r.int('StartingBoxes', 1), deleteWhenEmpty: s.r.bool('DeleteWhenEmpty', false) };
}

export function mapDockRepair(s: Scope): DockRepairConfig {
  // TimeForFullHeal is a duration in frames (a real); the constructor value is 1 frame
  return { ...dockCommon(s), timeForFullHealMs: s.r.real('TimeForFullHeal', 33) };
}

// ── create modules ───────────────────────────────────────────────────────────────────────

export const mapOnCreateSupplyCenter = (_s: Scope): OnCreateSupplyCenterConfig => ({});
export const mapOnCreateSupplyWarehouse = (_s: Scope): OnCreateSupplyWarehouseConfig => ({});

export function mapOnCreateGrantUpgrade(s: Scope): OnCreateGrantUpgradeConfig {
  const upgradeToGrant = upgradeRef(s, s.r.word('UpgradeToGrant'), 'upgradeToGrant');
  const status = flagNames(OBJECT_STATUS, s.cur.takeAll('ExemptStatus'), [], s.ctx, s.w, 'ExemptStatus').filter((n) => n !== 'none');
  return { upgradeToGrant: upgradeToGrant ?? '', exemptStatus: status };
}

// ── power and radar ──────────────────────────────────────────────────────────────────────

export const mapPowerPlant = (s: Scope): PowerPlantConfig => ({ rodsExtendTimeMs: s.r.uint('RodsExtendTime', 0) });
export const mapOvercharge = (s: Scope): OverchargeConfig => ({
  healthPercentToDrainPerSecond: s.r.real('HealthPercentToDrainPerSecond', 0),
  notAllowedWhenHealthBelowPercent: s.r.real('NotAllowedWhenHealthBelowPercent', 0),
});
export const mapRadar = (s: Scope): RadarConfig => ({ radarExtendTimeMs: s.r.real('RadarExtendTime', 0) });
