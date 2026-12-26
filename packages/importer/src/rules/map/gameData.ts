// GameData and AIData to the one `zh.GameData` entry (plan section 9.2, item 4). The two stores are singletons the
// game fills by parsing several files in turn; the resolver folds GameData.ini's fields into one effective field list
// and keeps each AIData block as a nested block of the entry. Values stay in the INI's units (the sim's content
// compiler converts). Defaults are GlobalData's constructor values for the globals, and the stock AIData.ini values for
// the AIData keys (the stock install always sets them; the AI constructor values are not used by anything M4 runs).
import type { IniBlock, IniField } from '@threat-command/formats';
import type { GameDataAiDataV3, GameDataEntryV0, GameDataEntryV2, GameDataEntryV3, GameDataVisionV3, RankV2, UnmappedEntryV0 } from '@threat-command/packs';
import type { BlockCursor, EntryCursor, Mapped, MapContext, SkirmishSourceCollector } from '../contracts';
import { restDomain } from './domains';
import { BODY_DAMAGE_STATES } from './names';
import { Reader, report } from './reader';
import type { FieldSource, Where } from './reader';
import { refList } from './refs';
import { scanInt } from './tokens';
import { bonuses } from './weapons';

/** AIData blocks in load order; the last block that has a key wins it. */
export function layered(blocks: readonly BlockCursor[]): FieldSource {
  return {
    take(key: string): IniField | undefined {
      for (let i = blocks.length - 1; i >= 0; i--) {
        const f = blocks[i]!.take(key);
        if (f) return f;
      }
      return undefined;
    },
  };
}

/**
 * The `AIData` skirmish globals (plan 3.1) in the INI's units; the stock values are the defaults (the stock install always sets every key,
 * and `AIData.ini` of the game falls back to constructor values nothing in Milestone 6 reads).
 */
export function mapAiData(a: Reader): GameDataAiDataV3 {
  return {
    structureSeconds: a.real('StructureSeconds', 0),
    teamSeconds: a.real('TeamSeconds', 10),
    wealthy: a.int('Wealthy', 7000),
    poor: a.int('Poor', 2000),
    structuresWealthyRate: a.real('StructuresWealthyRate', 2),
    structuresPoorRate: a.real('StructuresPoorRate', 0.6),
    teamsWealthyRate: a.real('TeamsWealthyRate', 2),
    teamsPoorRate: a.real('TeamsPoorRate', 0.6),
    teamResourcesToStart: a.real('TeamResourcesToStart', 0.1),
    maxRecruitRadius: a.real('MaxRecruitRadius', 500),
    skirmishBaseDefenseExtraDistance: a.real('SkirmishBaseDefenseExtraDistance', 150),
    rotateSkirmishBases: a.bool('RotateSkirmishBases', false),
    supplyCenterSafeRadius: a.real('SupplyCenterSafeRadius', 300),
    rebuildDelaySeconds: a.int('RebuildDelayTimeSeconds', 30),
    dozerBoredRadiusModifier: a.real('AIDozerBoredRadiusModifier', 2),
    crushesInfantry: a.bool('AICrushesInfantry', true),
  };
}

/** `UnlookPersistDuration`, `FogAlpha`, `ShroudAlpha`, `ShroudColor` of GameData.ini; `ShroudColor = R:255 G:255 B:255`. */
export function mapVision(r: Reader, ctx: MapContext, w: Where): GameDataVisionV3 {
  const color: [number, number, number] = [255, 255, 255];
  const f = r.src.take('ShroudColor');
  if (f) {
    const chan = { r: 0, g: 1, b: 2 } as const;
    for (const tok of f.values) {
      const m = /^([RGB]):(\d+)$/i.exec(tok);
      if (m) color[chan[m[1]!.toLowerCase() as 'r' | 'g' | 'b']] = Number(m[2]);
      else report(ctx, w, 'error', 'bad-value', `ShroudColor = ${f.values.join(' ')} is not R:n G:n B:n`);
    }
  }
  return {
    unlookPersistDurationMs: r.uint('UnlookPersistDuration', 5000),
    fogAlpha: r.int('FogAlpha', 127),
    shroudAlpha: r.int('ShroudAlpha', 0),
    shroudColor: color,
  };
}

/** The economy keys of GlobalData (plan 5.6) with the game's constructor values; percent keys stay percents (50, not 0.5). */
export function mapEconomy(src: FieldSource, ctx: MapContext, w: Where): Omit<GameDataEntryV2, keyof GameDataEntryV0 | 'ranks'> {
  const r = new Reader(src, ctx, w);
  return {
    valuePerSupplyBox: r.int('ValuePerSupplyBox', 100),
    buildSpeed: r.real('BuildSpeed', 0),
    minDistFromEdgeOfMapForBuild: r.real('MinDistFromEdgeOfMapForBuild', 0),
    supplyBuildBorder: r.real('SupplyBuildBorder', 0),
    allowedHeightVariationForBuilding: r.real('AllowedHeightVariationForBuilding', 0),
    minLowEnergyProductionSpeed: r.real('MinLowEnergyProductionSpeed', 0),
    maxLowEnergyProductionSpeed: r.real('MaxLowEnergyProductionSpeed', 0),
    lowEnergyPenaltyModifier: r.real('LowEnergyPenaltyModifier', 0),
    multipleFactory: r.real('MultipleFactory', 0),
    refundPercent: r.real('RefundPercent', 0),
    sellPercentage: r.real('SellPercentage', 100),
  };
}

/**
 * `Rank N` blocks (Rank.ini) to `ranks[]`. EA's RankInfoStore wants them numbered 1, 2, 3 ... in order; `RankName` (a label key)
 * goes to the skin, anything else a block does not name stays in `unmapped`.
 */
export function mapRanks(blocks: readonly BlockCursor[], ctx: MapContext, w: Where, rules: UnmappedEntryV0[], skin: UnmappedEntryV0[]): RankV2[] {
  const out: RankV2[] = [];
  for (const b of blocks) {
    const level = scanInt(b.header[1]);
    if (level === undefined || level !== out.length + 1) {
      report(ctx, w, 'error', 'bad-value', `${b.header.join(' ')}: ranks must be numbered 1, 2, 3 ... in order`);
    }
    const r = new Reader(b, ctx, w);
    const needed = r.int('SkillPointsNeeded', 0);
    const sciences = refList('science', b.take('SciencesGranted')?.values ?? [], ctx, w, 'ranks.sciencesGranted');
    const purchase = r.uint('SciencePurchasePointsGranted', 0);
    out.push({ level: out.length + 1, skillPointsNeeded: needed, sciencesGranted: sciences, sciencePurchasePointsGranted: purchase });
    const rest = b.rest((k) => (k.toLowerCase() === 'rankname' ? 'skin' : 'rules'));
    if (rest.rules.length > 0) rules.push({ block: b.header.join(' '), entries: rest.rules });
    if (rest.skin.length > 0) skin.push({ block: b.header.join(' '), entries: rest.skin });
  }
  return out;
}

/**
 * The `SideInfo <side>` and `SkirmishBuildList <side>` blocks of every `AIData` block, as cursors with the line of each block (the raw AIData
 * blocks of the entry are in the same order as the cursors `cur.blocks('AIData')` answers). The builder consumes them and calls `rest` on each.
 */
function collectSkirmishBlocks(cur: EntryCursor, aiCursors: readonly BlockCursor[], into: SkirmishSourceCollector): void {
  const raw = cur.entry.blocks.filter((b) => b.node.type.toLowerCase() === 'aidata');
  aiCursors.forEach((ai, i) => {
    const rawBlock = raw[i];
    if (rawBlock === undefined) return;
    for (const [type, list] of [['SideInfo', into.sideInfo], ['SkirmishBuildList', into.buildLists]] as const) {
      const cursors = ai.blocks(type);
      const nodes = rawBlock.node.entries.filter((e): e is IniBlock => e.kind === 'block' && e.type.toLowerCase() === type.toLowerCase());
      cursors.forEach((cursor, k) => {
        const node = nodes[k];
        list.push({ cursor, file: rawBlock.file, line: node?.line ?? rawBlock.node.line, endLine: node?.endLine ?? rawBlock.node.endLine });
      });
    }
  });
}

export function mapGameData(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'gameData', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);
  const aiBlocks = cur.blocks('AIData');
  const a = new Reader(layered(aiBlocks), ctx, w);

  const base: Omit<GameDataEntryV0, 'unmapped'> = {
    id: `zh.${cur.entry.name}`,
    // GlobalData: Gravity is parsed as an acceleration (stored per frame squared; the constructor value -1 is -900 per s^2)
    gravity: r.real('Gravity', -900),
    unitDamagedThreshold: r.real('UnitDamagedThreshold', 0.5),
    unitReallyDamagedThreshold: r.real('UnitReallyDamagedThreshold', 0.1),
    partitionCellSize: r.real('PartitionCellSize', 0),
    movementPenaltyDamageState: r.name('MovementPenaltyDamageState', BODY_DAMAGE_STATES, 'reallyDamaged'),
    baseRegenHealthPercentPerSecond: r.real('BaseRegenHealthPercentPerSecond', 0),
    baseRegenDelayMs: r.uint('BaseRegenDelay', 0),
    defaultStartingCash: r.int('DefaultStartingCash', 0),
    defaultStructureRubbleHeight: r.real('DefaultStructureRubbleHeight', 1),
    healthBonusPercent: {
      regular: 100,
      veteran: r.real('HealthBonus_Veteran', 100),
      elite: r.real('HealthBonus_Elite', 100),
      heroic: r.real('HealthBonus_Heroic', 100),
    },
    weaponBonuses: bonuses(cur, ctx, w),
    ai: {
      guardInnerModifierAi: a.real('GuardInnerModifierAI', 1.1),
      guardOuterModifierAi: a.real('GuardOuterModifierAI', 1.333),
      guardInnerModifierHuman: a.real('GuardInnerModifierHuman', 1.8),
      guardOuterModifierHuman: a.real('GuardOuterModifierHuman', 2.2),
      guardChaseUnitsDurationMs: a.uint('GuardChaseUnitsDuration', 10000),
      guardEnemyScanRateMs: a.uint('GuardEnemyScanRate', 500),
      guardEnemyReturnScanRateMs: a.uint('GuardEnemyReturnScanRate', 1000),
      alertRangeModifier: a.real('AlertRangeModifier', 1.1),
      aggressiveRangeModifier: a.real('AggressiveRangeModifier', 1.5),
      attackPriorityDistanceModifier: a.real('AttackPriorityDistanceModifier', 100),
      forceIdleMs: a.uint('ForceIdleMSEC', 67),
      attackUsesLineOfSight: a.bool('AttackUsesLineOfSight', true),
      attackIgnoreInsignificantBuildings: a.bool('AttackIgnoreInsignificantBuildings', true),
      enableRepulsors: a.bool('EnableRepulsors', true),
      repulsedDistance: a.real('RepulsedDistance', 150),
      wallHeight: a.real('WallHeight', 43),
      maxRetaliationDistance: a.real('MaxRetaliationDistance', 200),
      retaliationFriendsRadius: a.real('RetaliationFriendsRadius', 120),
      infantryPathfindDiameter: a.int('InfantryPathfindDiameter', 6),
      vehiclePathfindDiameter: a.int('VehiclePathfindDiameter', 6),
      minInfantryForGroup: a.int('MinInfantryForGroup', 3),
      minVehiclesForGroup: a.int('MinVehiclesForGroup', 3),
      minDistanceForGroup: a.real('MinDistanceForGroup', 100),
      distanceRequiresGroup: a.real('DistanceRequiresGroup', 500),
    },
  };
  const v3 = (ctx.rulesSchema ?? 1) >= 3;
  const aiData = v3 ? mapAiData(a) : null;
  const vision = v3 ? mapVision(r, ctx, w) : null;
  // the skirmish AI's per-side blocks go to the skirmishAi builder (rules/map/skirmishAi), which marks each of their lines
  if (v3 && ctx.skirmishSource) collectSkirmishBlocks(cur, aiBlocks, ctx.skirmishSource);
  const economy = (ctx.rulesSchema ?? 1) >= 2 ? mapEconomy(cur, ctx, w) : null;
  const rankBlocks = (ctx.rulesSchema ?? 1) >= 2 ? cur.blocks('Rank') : [];

  // gen.rules/5: the tunnel network's shared capacity (GameData.ini MaxTunnelCapacity, stock 10)
  const tunnel = (ctx.rulesSchema ?? 1) >= 5 ? { maxTunnelCapacity: r.int('MaxTunnelCapacity', 10) } : {};
  const rest = cur.rest(restDomain('gameData'));
  const unmapped: UnmappedEntryV0[] = [...rest.rules];
  const skin: UnmappedEntryV0[] = [...rest.skin];
  for (const b of aiBlocks) {
    const left = b.rest(() => 'rules').rules;
    if (left.length > 0) unmapped.push({ block: b.header.join(' '), entries: left });
  }
  if (economy === null) {
    const v1: GameDataEntryV0 = { ...base, unmapped };
    return { entry: v1, skin };
  }
  const ranks = mapRanks(rankBlocks, ctx, w, unmapped, skin);
  if ((ctx.rulesSchema ?? 1) >= 3) {
    const entry: GameDataEntryV3 = { ...base, ...economy, ranks, aiData: aiData!, vision: vision!, ...tunnel, unmapped };
    return { entry, skin };
  }
  const entry: GameDataEntryV2 = { ...base, ...economy, ranks, unmapped };
  return { entry, skin };
}
