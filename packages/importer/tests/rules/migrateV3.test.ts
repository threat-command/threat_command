// `migrate-rules --to 3`, the pure part (Milestone 6): what a gen.rules/2 pack becomes from its own rows, without game data, and what the result says it could not do.
import { describe, expect, it } from 'vitest';
import type { GameDataEntryV2, ObjectEntryV2, RulesFileV2, SkirmishAiEntryV3 } from '@threat-command/packs';
import { DEFAULT_AI_DATA_V3, DEFAULT_VISION_V3, RULES_KINDS_V2, RULES_KINDS_V3, validateRulesFileV3 } from '@threat-command/packs';
import { migrateRulesV2ToV3 } from '../../src/rules/migrateV3';

const gameData = (): GameDataEntryV2 => ({
  id: 'zh.GameData', gravity: -64, unitDamagedThreshold: 0.7, unitReallyDamagedThreshold: 0.35, partitionCellSize: 40, movementPenaltyDamageState: 'reallyDamaged',
  baseRegenHealthPercentPerSecond: 0.3, baseRegenDelayMs: 3000, defaultStartingCash: 10000, defaultStructureRubbleHeight: 8,
  healthBonusPercent: { regular: 100, veteran: 120, elite: 130, heroic: 150 }, weaponBonuses: [],
  ai: {
    guardInnerModifierAi: 1.1, guardOuterModifierAi: 1.333, guardInnerModifierHuman: 1.8, guardOuterModifierHuman: 2.2, guardChaseUnitsDurationMs: 10000, guardEnemyScanRateMs: 500,
    guardEnemyReturnScanRateMs: 1000, alertRangeModifier: 1.1, aggressiveRangeModifier: 1.5, attackPriorityDistanceModifier: 100, forceIdleMs: 1000, attackUsesLineOfSight: true,
    attackIgnoreInsignificantBuildings: true, enableRepulsors: true, repulsedDistance: 20, wallHeight: 10, maxRetaliationDistance: 300, retaliationFriendsRadius: 150,
    infantryPathfindDiameter: 6, vehiclePathfindDiameter: 6, minInfantryForGroup: 3, minVehiclesForGroup: 3, minDistanceForGroup: 100, distanceRequiresGroup: 200,
  },
  valuePerSupplyBox: 75, buildSpeed: 1, minDistFromEdgeOfMapForBuild: 30, supplyBuildBorder: 20, allowedHeightVariationForBuilding: 10, minLowEnergyProductionSpeed: 0.5,
  maxLowEnergyProductionSpeed: 0.8, lowEnergyPenaltyModifier: 1, multipleFactory: 1, refundPercent: 50, sellPercentage: 50, ranks: [], unmapped: [],
});

const object = (id: string, components: ObjectEntryV2['components']): ObjectEntryV2 => ({
  id, label: null, faction: 'usa', general: null, category: 'structure', kinds: [], cost: { money: 0, buildTimeSec: 0, refund: 0 }, buildable: 'no', prerequisites: [], buildVariations: [],
  commandSet: null, vision: { range: 0, shroudClearRange: 0, revealToAllRange: 0 }, energy: { production: 0, bonus: 0 }, transportSlots: 0, crush: { crusherLevel: 0, crushableLevel: 0 },
  experience: { value: [0, 0, 0, 0], required: [0, 0, 0, 0], trainable: false }, geometry: { shape: 'box', majorRadius: 1, minorRadius: 1, height: 1, small: false },
  armorSets: [], weaponSets: [], locomotorSets: [], components, unmapped: [],
  buildCompletion: 'placedByPlayer', isForbidden: false, isPrerequisite: false, isBridge: false, factoryExitWidth: 0, factoryExtraBibWidth: 0, maxSimultaneousOfType: 0,
  maxSimultaneousBySuperweaponRule: false, maxSimultaneousLinkKey: null, fence: null, skillPointValue: null, enterGuard: false, hijackGuard: false,
});

function pack(components: ObjectEntryV2['components'] = []): Map<string, RulesFileV2> {
  const files = new Map<string, RulesFileV2>();
  for (const kind of RULES_KINDS_V2) files.set(kind, { schema: 'gen.rules/2', kind, entries: [] });
  files.set('gameData', { schema: 'gen.rules/2', kind: 'gameData', entries: [gameData()] });
  files.set('objects', { schema: 'gen.rules/2', kind: 'objects', entries: [object('zh.A', components)] });
  return files;
}

describe('migrateRulesV2ToV3 without game data', () => {
  it('writes all fourteen kinds at schema 3, each valid when no Milestone 6 module is left unmapped', () => {
    const r = migrateRulesV2ToV3({ rules: pack() });
    expect([...r.files.keys()].sort()).toEqual([...RULES_KINDS_V3].sort());
    for (const [kind, file] of r.files) {
      expect(file.schema).toBe('gen.rules/3');
      const v = validateRulesFileV3(file);
      expect(v.ok, `${kind}: ${JSON.stringify(v.errors.slice(0, 3))}`).toBe(true);
    }
    expect(r.unmappedComponents).toBe(0);
  });

  it('gameData gains the stock AIData and vision values; skirmishAi is an empty file; the diagnostics say what is missing', () => {
    const r = migrateRulesV2ToV3({ rules: pack() });
    const gd = r.files.get('gameData')?.entries[0] as unknown as { aiData: unknown; vision: unknown; gravity: number };
    expect(gd.aiData).toEqual(DEFAULT_AI_DATA_V3);
    expect(gd.vision).toEqual(DEFAULT_VISION_V3);
    expect(gd.gravity).toBe(-64);
    expect(r.files.get('skirmishAi')?.entries).toEqual([]);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['migrate-v3-no-data']);
    expect(r.diagnostics[0]?.severity).toBe('warning');
  });

  it('maps the components of Milestone 6 types that a v2 pack holds with an empty config, from the lines left in their unmapped rows', () => {
    const comps = [
      { key: 'a', type: 'flammable', config: {}, unmapped: [{ block: 'Behavior FlammableUpdate ModuleTag_F', entries: ['AflameDuration 5000', 'AflameDamageAmount 3', 'AflameDamageDelay 500'] }] },
      { key: 'b', type: 'stealth', config: {}, unmapped: [{ block: 'Behavior StealthUpdate ModuleTag_S', entries: ['InnateStealth No', 'StealthDelay 2000'] }] },
      { key: 'c', type: 'some.other', config: {}, unmapped: [] }, // not an M6 type: left alone
      { key: 'd', type: 'squish', config: {}, unmapped: [] },
    ];
    const r = migrateRulesV2ToV3({ rules: pack(comps) });
    expect(r.unmappedComponents).toBe(0);
    const out = (r.files.get('objects')?.entries[0] as unknown as ObjectEntryV2).components;
    expect(out.find((c) => c.key === 'a')).toMatchObject({ config: { aflameDurationMs: 5000, aflameDamageAmount: 3, aflameDamageDelayMs: 500, flameDamageLimit: 20 }, unmapped: [] });
    expect(out.find((c) => c.key === 'b')).toMatchObject({ config: { innateStealth: false, stealthDelayMs: 2000 }, unmapped: [] });
    expect(out.find((c) => c.key === 'c')).toEqual(comps[2]);
    expect(validateRulesFileV3(r.files.get('objects')).ok).toBe(true);
  });

  it('refuses a pack with a kind missing', () => {
    const files = pack();
    files.delete('crates');
    expect(() => migrateRulesV2ToV3({ rules: files })).toThrow(/no crates.json/);
  });
});

describe('migrateRulesV2ToV3 with what the install supplies', () => {
  const ai: SkirmishAiEntryV3 = {
    id: 'zh.FactionChina', sideInfo: { gatherers: { easy: 2, normal: 2, hard: 2 }, baseDefense: null, skillSets: [] }, buildList: [], teams: [], scripts: [], objectLists: [],
    attackPrioritySets: [], unsupported: [], unmapped: [],
  };

  it('carries the skirmishAi entries (sorted by id) through, reads aiData and vision from the gameData rows, consumes the SideInfo rows, and stops warning', () => {
    const files = pack();
    const gd = files.get('gameData')!.entries[0] as GameDataEntryV2;
    gd.unmapped = [
      'FogAlpha 100',
      { block: 'AIData', entries: ['TeamSeconds 12', 'SkirmishGroupFudgeDistance 5.0', { block: 'SideInfo China', entries: ['ResourceGatherersEasy 2'] }, { block: 'SkirmishBuildList China', entries: [] }] },
    ];
    const r = migrateRulesV2ToV3({ rules: files, fromInstall: { skirmishAi: [ai, { ...ai, id: 'zh.FactionAmerica' }] } });
    const out = r.files.get('gameData')?.entries[0] as unknown as { aiData: { teamSeconds: number }; vision: { fogAlpha: number }; unmapped: unknown[] };
    expect(out.aiData.teamSeconds).toBe(12);
    expect(out.vision.fogAlpha).toBe(100);
    // the fog key and the side blocks left the leftovers; the AIData key nobody maps stays
    expect(out.unmapped).toEqual([{ block: 'AIData', entries: ['SkirmishGroupFudgeDistance 5.0'] }]);
    expect(r.files.get('skirmishAi')?.entries.map((e) => e.id)).toEqual(['zh.FactionAmerica', 'zh.FactionChina']);
    expect(r.diagnostics).toEqual([]);
    expect(validateRulesFileV3(r.files.get('skirmishAi')).ok).toBe(true);
    expect(validateRulesFileV3(r.files.get('gameData')).ok).toBe(true);
  });
});
