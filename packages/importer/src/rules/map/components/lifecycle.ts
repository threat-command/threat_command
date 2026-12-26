// death.spawn, death.dropCrate, death.removeUpgrade, spawn, the three crate collides, autoHeal and baseRegenerate
// (Milestone 5 plan 6.3, 6.11): CreateObjectDie.cpp, CreateCrateDie.h, UpgradeDie.h, SpawnBehavior.h, CrateCollide.cpp and its
// three subclasses, AutoHealBehavior.h, BaseRenerateUpdate.cpp.
import type {
  AutoHealConfig, BaseRegenerateConfig, CrateCommonConfig, CrateMoneyConfig, CrateUnitConfig, CrateVeterancyConfig, DeathDropCrateConfig,
  DeathRemoveUpgradeConfig, DeathSpawnConfig, SpawnConfig,
} from '@threat-command/packs/sim';
import { KIND_OF } from '../names';
import { flagNames, report } from '../reader';
import { ref, refList } from '../refs';
import { scanReal } from '../tokens';
import type { Scope } from './scope';
import { mux, upgradeRef } from './shared';

export function mapDeathSpawn(s: Scope): DeathSpawnConfig {
  const filter = s.dieFilter();
  return { ...filter, ocl: s.oclKey('CreationList'), transferPreviousHealth: s.r.bool('TransferPreviousHealth', false) };
}

export function mapDeathDropCrate(s: Scope): DeathDropCrateConfig {
  const filter = s.dieFilter();
  // parseCrateData: every `CrateData NAME` line adds one crate template; the die tries each independently
  const names = s.cur.takeAll('CrateData').map((f) => f.values[0]).filter((t): t is string => t !== undefined);
  return { ...filter, crateData: refList('crateData', names, s.ctx, s.w, 'crateData') };
}

export function mapDeathRemoveUpgrade(s: Scope): DeathRemoveUpgradeConfig {
  const filter = s.dieFilter();
  return { ...filter, upgradeName: upgradeRef(s, s.r.word('UpgradeToRemove'), 'upgradeToRemove') };
}

export function mapSpawn(s: Scope): SpawnConfig {
  const r = s.r;
  const templates = refList('object', s.tokens('SpawnTemplateName'), s.ctx, s.w, 'spawnTemplates');
  return {
    slavesHaveFreeWill: r.bool('SlavesHaveFreeWill', false),
    spawnedRequireSpawner: r.bool('SpawnedRequireSpawner', false),
    spawnNumber: r.int('SpawnNumber', 0),
    spawnReplaceDelayMs: r.uint('SpawnReplaceDelay', 0),
    spawnTemplates: templates,
    oneShot: r.bool('OneShot', false),
    canReclaimOrphans: r.bool('CanReclaimOrphans', false),
    aggregateHealth: r.bool('AggregateHealth', false),
    exitByBudding: r.bool('ExitByBudding', false),
    initialBurst: r.int('InitialBurst', 0),
  };
}

// ── crates ───────────────────────────────────────────────────────────────────────────────

export function crateCommon(s: Scope): CrateCommonConfig {
  return {
    forbidOwnerPlayer: s.r.bool('ForbidOwnerPlayer', false),
    buildingPickup: s.r.bool('BuildingPickup', false),
    humanOnly: s.r.bool('HumanOnly', false),
    pickupScience: ref('science', s.r.word('PickupScience'), s.ctx, s.w, 'pickupScience'),
    requiredKindOf: flagNames(KIND_OF, s.cur.takeAll('RequiredKindOf'), [], s.ctx, s.w, 'RequiredKindOf'),
    forbiddenKindOf: flagNames(KIND_OF, s.cur.takeAll('ForbiddenKindOf'), [], s.ctx, s.w, 'ForbiddenKindOf'),
  };
}

/** `UpgradedBoost UpgradeType:NAME Boost:N` (parseUpgradePair), one line per upgrade. */
function upgradedBoost(s: Scope): CrateMoneyConfig['upgradedBoost'] {
  const out: CrateMoneyConfig['upgradedBoost'] = [];
  for (const f of s.cur.takeAll('UpgradedBoost')) {
    const m = /^UpgradeType:\s*(\S+)\s+Boost:\s*(\S+)$/i.exec(f.values.join(' '));
    const amount = m ? scanReal(m[2]) : undefined;
    const upgrade = m ? upgradeRef(s, m[1], 'upgradedBoost.upgrade') : null;
    if (upgrade === null || amount === undefined) report(s.ctx, s.w, 'error', 'bad-value', `UpgradedBoost = ${f.values.join(' ')} is not UpgradeType:NAME Boost:N`);
    else out.push({ upgrade, amount });
  }
  return out;
}

export function mapCrateMoney(s: Scope): CrateMoneyConfig {
  const common = crateCommon(s);
  return { ...common, moneyProvided: s.r.uint('MoneyProvided', 0), upgradedBoost: upgradedBoost(s) };
}

export function mapCrateVeterancy(s: Scope): CrateVeterancyConfig {
  const common = crateCommon(s);
  return {
    ...common,
    addsOwnerVeterancy: s.r.bool('AddsOwnerVeterancy', false),
    isPilot: s.r.bool('IsPilot', false),
    effectRange: s.r.uint('EffectRange', 0),
  };
}

export function mapCrateUnit(s: Scope): CrateUnitConfig {
  const common = crateCommon(s);
  return { ...common, unitName: ref('object', s.r.word('UnitName'), s.ctx, s.w, 'unitName'), unitCount: s.r.uint('UnitCount', 0) };
}

// ── healing ──────────────────────────────────────────────────────────────────────────────

/** AutoHealBehaviorModuleData's HealingDelay default is UINT_MAX frames ("never"), written in milliseconds like NEVER_MS in ai.ts. */
const NEVER_MS = Math.round((4294967295 * 1000) / 30);

export function mapAutoHeal(s: Scope): AutoHealConfig {
  const m = mux(s);
  const r = s.r;
  return {
    ...m,
    singleBurst: r.bool('SingleBurst', false),
    healingAmount: r.int('HealingAmount', 0),
    healingDelayMs: r.uint('HealingDelay', NEVER_MS),
    startHealingDelayMs: r.uint('StartHealingDelay', 0),
    radius: r.real('Radius', 0),
    affectsWholePlayer: r.bool('AffectsWholePlayer', false),
    skipSelfForHealing: r.bool('SkipSelfForHealing', false),
    // `KindOf` defaults to every kind: an empty list means "no filter"
    requiredKindOf: flagNames(KIND_OF, s.cur.takeAll('KindOf'), [], s.ctx, s.w, 'KindOf'),
    forbiddenKindOf: flagNames(KIND_OF, s.cur.takeAll('ForbiddenKindOf'), [], s.ctx, s.w, 'ForbiddenKindOf'),
    initiallyActive: r.bool('StartsActive', false),
  };
}

export const mapBaseRegenerate = (_s: Scope): BaseRegenerateConfig => ({});
