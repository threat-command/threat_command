// Ruleset globals (`gameData` entry) to sim units (plan 5.10). Every field is optional: a missing one takes the stock
// default from `DEFAULT_GAME_DATA`, so a v0 pack (no gameData kind) still compiles. Field names are ruleset units;
// the shape is WP-D's `gen.rules/1` gameData entry (docs/components/content-units.md lists it).

import type { GameData, GameDataHooks, VeterancyLevel } from '../contracts';
import { DEFAULT_GAME_DATA, NO_HOOKS } from '../contracts';
import { msToTicks, percentToMultiplier, perSec2ToPerTick2 } from './units';

/**
 * The `gameData` entry of a `gen.rules/1` pack (docs/formats/ruleset.md, `GameDataEntryV0` in @threat-command/packs), in the INI's
 * units. The importer's output is the source of truth for this shape; every field is optional so a v0 pack (no gameData
 * kind) and hand-written test input still compile. Percent fields hold INI percents (120), not multipliers.
 */
export interface GameDataInput {
  /** Distance per second squared, negative (stock -64). */
  gravity?: number;
  unitDamagedThreshold?: number;
  unitReallyDamagedThreshold?: number;
  partitionCellSize?: number;
  /** Percent of max health per level (stock 100, 120, 130, 150). */
  healthBonusPercent?: Partial<Record<VeterancyLevel, number>>;
  // v1 natives M5 reads: the base-regeneration rate (INI percent per second: 0.3 is 0.3 %) and delay, and the skirmish start cash.
  baseRegenHealthPercentPerSecond?: number;
  baseRegenDelayMs?: number;
  defaultStartingCash?: number;
  /** GLA milestone (gen.rules/5): the passengers all of a player's tunnels hold together (stock 10). */
  maxTunnelCapacity?: number;
  /** gen.rules/6: the engine-named slots, as ruleset ids (absent or null: the slot is empty and its behaviour is off). */
  hooks?: { [K in keyof GameDataHooks]?: string | null };
  // v2 economy keys (plan 5.6). Percent fields hold INI percents (50), the rest are reals.
  valuePerSupplyBox?: number;
  buildSpeed?: number;
  minDistFromEdgeOfMapForBuild?: number;
  supplyBuildBorder?: number;
  allowedHeightVariationForBuilding?: number;
  minLowEnergyProductionSpeed?: number;
  maxLowEnergyProductionSpeed?: number;
  lowEnergyPenaltyModifier?: number;
  zeroPowerFullSpeed?: boolean;
  pausePowersWhenDisabled?: boolean;
  symmetricFootprints?: boolean;
  friendlyFire?: boolean;
  multipleFactory?: number;
  refundPercent?: number;
  sellPercentage?: number;
  ranks?: readonly { level: number; skillPointsNeeded: number; sciencesGranted: readonly string[]; sciencePurchasePointsGranted: number }[];
  /** The global weapon-bonus table: condition (`veteran`, `elite`, `hero`, `garrisoned` ...), field, INI percent. */
  weaponBonuses?: readonly { condition: string; field: string; percent: number }[];
  /** Milestone 6 (gen.rules/3): `AIData.ini` skirmish globals in the INI's units (seconds), and the fog-of-war values. */
  aiData?: {
    structureSeconds?: number; teamSeconds?: number; wealthy?: number; poor?: number;
    structuresWealthyRate?: number; structuresPoorRate?: number; teamsWealthyRate?: number; teamsPoorRate?: number;
    teamResourcesToStart?: number; maxRecruitRadius?: number; skirmishBaseDefenseExtraDistance?: number; rotateSkirmishBases?: boolean;
    supplyCenterSafeRadius?: number; rebuildDelaySeconds?: number; dozerBoredRadiusModifier?: number; crushesInfantry?: boolean; retaskIdleSupplyTrucks?: boolean;
  };
  vision?: { unlookPersistDurationMs?: number; fogAlpha?: number; shroudAlpha?: number; shroudColor?: readonly [number, number, number]; mode?: 'shroud' | 'open'; holeScale?: number; strikeHoleScale?: number };
  ai?: {
    guardInnerModifierHuman?: number;
    guardOuterModifierHuman?: number;
    guardInnerModifierAi?: number;
    guardOuterModifierAi?: number;
    guardChaseUnitsDurationMs?: number;
    guardEnemyScanRateMs?: number;
    guardEnemyReturnScanRateMs?: number;
    forceIdleMs?: number;
    infantryPathfindDiameter?: number;
    vehiclePathfindDiameter?: number;
  };
}

const LEVELS: readonly VeterancyLevel[] = ['regular', 'veteran', 'elite', 'heroic'];
/** The weapon-bonus condition name of each veterancy level. */
const LEVEL_CONDITION: Record<VeterancyLevel, string | null> = { regular: null, veteran: 'veteran', elite: 'elite', heroic: 'hero' };

export function compileGameData(input: GameDataInput | undefined): GameData {
  if (input === undefined) return DEFAULT_GAME_DATA;
  const d = DEFAULT_GAME_DATA;
  const ai = input.ai ?? {};
  const aiData = input.aiData ?? {};
  const vision = input.vision ?? {};
  const health = {} as Record<VeterancyLevel, number>;
  for (const level of LEVELS) {
    const hp = input.healthBonusPercent?.[level];
    health[level] = hp === undefined ? d.veterancyHealthBonus[level] : percentToMultiplier(hp);
  }
  // The whole table is kept (garrison, horde, battle plans ...); the veterancy rows are also exposed per level.
  const table = input.weaponBonuses === undefined ? d.weaponBonuses : input.weaponBonuses.map((b) => ({ condition: b.condition, field: b.field, multiplier: percentToMultiplier(b.percent) }));
  const weapon = {} as Record<VeterancyLevel, { rateOfFire: number; damage: number }>;
  for (const level of LEVELS) {
    const condition = LEVEL_CONDITION[level];
    const row = (field: 'rateOfFire' | 'damage'): number => table.find((b) => b.condition === condition && b.field === field)?.multiplier ?? d.veterancyWeaponBonus[level][field];
    weapon[level] = { rateOfFire: row('rateOfFire'), damage: row('damage') };
  }
  return {
    gravity: input.gravity === undefined ? d.gravity : perSec2ToPerTick2(input.gravity),
    unitDamagedThreshold: input.unitDamagedThreshold ?? d.unitDamagedThreshold,
    unitReallyDamagedThreshold: input.unitReallyDamagedThreshold ?? d.unitReallyDamagedThreshold,
    partitionCellSize: input.partitionCellSize ?? d.partitionCellSize,
    veterancyHealthBonus: health,
    veterancyWeaponBonus: weapon,
    weaponBonuses: table,
    // The mood-check rate is per `ai.basic` config (`moodCheckRateMs`); this is the fallback for a config without one.
    moodAttackCheckRateTicks: d.moodAttackCheckRateTicks,
    forceIdleTicks: ai.forceIdleMs === undefined ? d.forceIdleTicks : msToTicks(ai.forceIdleMs),
    guardInnerModifierHuman: ai.guardInnerModifierHuman ?? d.guardInnerModifierHuman,
    guardOuterModifierHuman: ai.guardOuterModifierHuman ?? d.guardOuterModifierHuman,
    guardInnerModifierAi: ai.guardInnerModifierAi ?? d.guardInnerModifierAi,
    guardOuterModifierAi: ai.guardOuterModifierAi ?? d.guardOuterModifierAi,
    guardChaseTicks: ai.guardChaseUnitsDurationMs === undefined ? d.guardChaseTicks : msToTicks(ai.guardChaseUnitsDurationMs),
    guardEnemyScanTicks: ai.guardEnemyScanRateMs === undefined ? d.guardEnemyScanTicks : msToTicks(ai.guardEnemyScanRateMs),
    guardEnemyReturnScanTicks: ai.guardEnemyReturnScanRateMs === undefined ? d.guardEnemyReturnScanTicks : msToTicks(ai.guardEnemyReturnScanRateMs),
    infantryPathfindDiameter: ai.infantryPathfindDiameter ?? d.infantryPathfindDiameter,
    vehiclePathfindDiameter: ai.vehiclePathfindDiameter ?? d.vehiclePathfindDiameter,
    valuePerSupplyBox: input.valuePerSupplyBox ?? d.valuePerSupplyBox,
    buildSpeed: input.buildSpeed ?? d.buildSpeed,
    minDistFromEdgeOfMapForBuild: input.minDistFromEdgeOfMapForBuild ?? d.minDistFromEdgeOfMapForBuild,
    supplyBuildBorder: input.supplyBuildBorder ?? d.supplyBuildBorder,
    allowedHeightVariationForBuilding: input.allowedHeightVariationForBuilding ?? d.allowedHeightVariationForBuilding,
    minLowEnergyProductionSpeed: input.minLowEnergyProductionSpeed ?? d.minLowEnergyProductionSpeed,
    maxLowEnergyProductionSpeed: input.maxLowEnergyProductionSpeed ?? d.maxLowEnergyProductionSpeed,
    lowEnergyPenaltyModifier: input.lowEnergyPenaltyModifier ?? d.lowEnergyPenaltyModifier,
    zeroPowerFullSpeed: input.zeroPowerFullSpeed ?? d.zeroPowerFullSpeed,
    pausePowersWhenDisabled: input.pausePowersWhenDisabled ?? d.pausePowersWhenDisabled,
    symmetricFootprints: input.symmetricFootprints ?? d.symmetricFootprints,
    friendlyFire: input.friendlyFire ?? d.friendlyFire,
    multipleFactory: input.multipleFactory ?? d.multipleFactory,
    refundPercent: input.refundPercent === undefined ? d.refundPercent : percentToMultiplier(input.refundPercent),
    sellPercentage: input.sellPercentage === undefined ? d.sellPercentage : percentToMultiplier(input.sellPercentage),
    baseRegenFractionPerSecond: input.baseRegenHealthPercentPerSecond === undefined ? d.baseRegenFractionPerSecond : percentToMultiplier(input.baseRegenHealthPercentPerSecond),
    baseRegenDelayTicks: input.baseRegenDelayMs === undefined ? d.baseRegenDelayTicks : msToTicks(input.baseRegenDelayMs),
    defaultStartingCash: input.defaultStartingCash ?? d.defaultStartingCash,
    maxTunnelCapacity: input.maxTunnelCapacity ?? d.maxTunnelCapacity,
    hooks: input.hooks === undefined ? NO_HOOKS : {
      veteranUpgrade: input.hooks.veteranUpgrade ?? null, eliteUpgrade: input.hooks.eliteUpgrade ?? null, heroicUpgrade: input.hooks.heroicUpgrade ?? null,
      nationalismUpgrade: input.hooks.nationalismUpgrade ?? null, fanaticismUpgrade: input.hooks.fanaticismUpgrade ?? null,
      workerSupplyBoostUpgrade: input.hooks.workerSupplyBoostUpgrade ?? null, bridgeTemplate: input.hooks.bridgeTemplate ?? null,
    },
    ai: {
      structureTicks: aiData.structureSeconds === undefined ? d.ai.structureTicks : aiData.structureSeconds * 30,
      teamTicks: aiData.teamSeconds === undefined ? d.ai.teamTicks : aiData.teamSeconds * 30,
      wealthy: aiData.wealthy ?? d.ai.wealthy,
      poor: aiData.poor ?? d.ai.poor,
      structuresWealthyRate: aiData.structuresWealthyRate ?? d.ai.structuresWealthyRate,
      structuresPoorRate: aiData.structuresPoorRate ?? d.ai.structuresPoorRate,
      teamsWealthyRate: aiData.teamsWealthyRate ?? d.ai.teamsWealthyRate,
      teamsPoorRate: aiData.teamsPoorRate ?? d.ai.teamsPoorRate,
      teamResourcesToStart: aiData.teamResourcesToStart ?? d.ai.teamResourcesToStart,
      maxRecruitRadius: aiData.maxRecruitRadius ?? d.ai.maxRecruitRadius,
      baseDefenseExtraDistance: aiData.skirmishBaseDefenseExtraDistance ?? d.ai.baseDefenseExtraDistance,
      rotateBases: aiData.rotateSkirmishBases ?? d.ai.rotateBases,
      supplyCenterSafeRadius: aiData.supplyCenterSafeRadius ?? d.ai.supplyCenterSafeRadius,
      rebuildDelayTicks: aiData.rebuildDelaySeconds === undefined ? d.ai.rebuildDelayTicks : aiData.rebuildDelaySeconds * 30,
      dozerBoredRadiusModifier: aiData.dozerBoredRadiusModifier ?? d.ai.dozerBoredRadiusModifier,
      crushesInfantry: aiData.crushesInfantry ?? d.ai.crushesInfantry,
      ...(aiData.retaskIdleSupplyTrucks === undefined ? {} : { retaskIdleSupplyTrucks: aiData.retaskIdleSupplyTrucks }),
    },
    vision: {
      unlookPersistTicks: vision.unlookPersistDurationMs === undefined ? d.vision.unlookPersistTicks : msToTicks(vision.unlookPersistDurationMs),
      fogAlpha: vision.fogAlpha ?? d.vision.fogAlpha,
      shroudAlpha: vision.shroudAlpha ?? d.vision.shroudAlpha,
      shroudColor: vision.shroudColor === undefined ? d.vision.shroudColor : [vision.shroudColor[0], vision.shroudColor[1], vision.shroudColor[2]],
      // 2050 open map: present only when the ruleset states them, so a Zero Hour world's game data is the object it always was
      ...(vision.mode === undefined ? {} : { mode: vision.mode }),
      ...(vision.holeScale === undefined ? {} : { holeScale: vision.holeScale }),
      ...(vision.strikeHoleScale === undefined ? {} : { strikeHoleScale: vision.strikeHoleScale }),
    },
    ranks: input.ranks === undefined ? d.ranks : input.ranks.map((r) => ({ level: r.level, skillPointsNeeded: r.skillPointsNeeded, sciencesGranted: [...r.sciencesGranted], sciencePurchasePointsGranted: r.sciencePurchasePointsGranted })),
  };
}
