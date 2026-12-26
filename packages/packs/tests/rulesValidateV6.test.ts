// The gen.rules/6 validators (two-paths TP3): the envelope, the 5 -> 6 converter and gameData's required `hooks`.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AI_DATA_V3, DEFAULT_VISION_V3, RULES_SCHEMA_V5, RULES_SCHEMA_V6, emptyGameDataHooksV6, upgradeRulesFileV5, validateRulesFile, validateRulesFileV6,
} from '../src/validateRules';
import { clone, gameDataEntry } from './samples';

type Doc = Record<string, any>;

/** A complete gen.rules/5 gameData entry: the sample plus the keys schemas 2 to 5 added. */
const v5Entry = (): Doc => ({
  ...clone(gameDataEntry()), ranks: [{ level: 1, skillPointsNeeded: 0, sciencesGranted: ['x.R1'], sciencePurchasePointsGranted: 1 }],
  valuePerSupplyBox: 75, buildSpeed: 1, minDistFromEdgeOfMapForBuild: 30, supplyBuildBorder: 20, allowedHeightVariationForBuilding: 10,
  minLowEnergyProductionSpeed: 0.5, maxLowEnergyProductionSpeed: 0.8, lowEnergyPenaltyModifier: 1, multipleFactory: 1, refundPercent: 50, sellPercentage: 50,
  aiData: clone(DEFAULT_AI_DATA_V3), vision: clone(DEFAULT_VISION_V3), maxTunnelCapacity: 10,
});
const v5Doc = (): Doc => ({ schema: RULES_SCHEMA_V5, kind: 'gameData', entries: [v5Entry()] });

describe('gen.rules/6', () => {
  it('names schema 6', () => {
    expect(RULES_SCHEMA_V6).toBe('gen.rules/6');
  });

  it('upgradeRulesFileV5 changes the schema literal and gives a gameData entry empty hooks', () => {
    const up = upgradeRulesFileV5(v5Doc() as never);
    expect(up.schema).toBe('gen.rules/6');
    expect((up.entries[0] as Doc).hooks).toEqual({
      veteranUpgrade: null, eliteUpgrade: null, heroicUpgrade: null, nationalismUpgrade: null, fanaticismUpgrade: null, workerSupplyBoostUpgrade: null, bridgeTemplate: null,
    });
    expect(emptyGameDataHooksV6().bridgeTemplate).toBeNull();
  });

  it('an upgraded gameData file is a valid gen.rules/6 file, through both entry points', () => {
    const up = upgradeRulesFileV5(v5Doc() as never);
    expect(validateRulesFileV6(up).errors).toEqual([]);
    expect(validateRulesFile(up).errors).toEqual([]);
  });

  it('upgradeRulesFileV5 leaves other kinds untouched', () => {
    const up = upgradeRulesFileV5({ schema: RULES_SCHEMA_V5, kind: 'upgrades', entries: [] } as never);
    expect(up.kind).toBe('upgrades');
    expect(up.entries).toEqual([]);
  });

  it('a gameData entry must carry hooks at schema 6', () => {
    const doc = { ...v5Doc(), schema: RULES_SCHEMA_V6 };
    expect(validateRulesFile(doc).errors.map((e) => e.path)).toContain('$.entries[0].hooks');
  });

  it('a hook holds an id or null, and no other slot exists', () => {
    const up = upgradeRulesFileV5(v5Doc() as never) as Doc;
    up.entries[0].hooks.bridgeTemplate = 'pack.Bridge';
    expect(validateRulesFileV6(up).errors).toEqual([]);
    up.entries[0].hooks.bridgeTemplate = 7;
    expect(validateRulesFileV6(up).errors.map((e) => e.path)).toContain('$.entries[0].hooks.bridgeTemplate');
    up.entries[0].hooks.bridgeTemplate = null;
    up.entries[0].hooks.surprise = 'x';
    expect(validateRulesFileV6(up).errors.map((e) => e.path)).toContain('$.entries[0].hooks.surprise');
  });

  it('ranks must still be numbered in order', () => {
    const up = upgradeRulesFileV5(v5Doc() as never) as Doc;
    up.entries[0].ranks[0].level = 2;
    expect(validateRulesFileV6(up).errors.map((e) => e.path)).toContain('$.entries[0].ranks[0].level');
  });
});
