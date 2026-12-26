// `migrate-rules --to 6` (two-paths TP3): the schema literal, `gameData.hooks` derived from the pack's own ids, and the AI plans' command-button names resolved to ids. The byte-for-byte
// equality with a fresh import on the real install is `tests/realdata/hooks.real.test.ts`; here the rules are checked on a small synthetic pack.
import { describe, expect, it } from 'vitest';
import type { RulesFileV5 } from '@threat-command/packs';
import { RULES_KINDS_V5, validateRulesFile } from '@threat-command/packs';
import { ZERO_HOUR_HOOK_NAMES, deriveHooks } from '../../src/rules/hooks';
import { BUTTON_ARG_POSITIONS, migrateRulesV5ToV6 } from '../../src/rules/migrateV6';

const gameData = () => ({
  id: 'zh.GameData', gravity: -64, unitDamagedThreshold: 0.5, unitReallyDamagedThreshold: 0.25, partitionCellSize: 40, movementPenaltyDamageState: 'reallyDamaged',
  baseRegenHealthPercentPerSecond: 0.3, baseRegenDelayMs: 3000, defaultStartingCash: 10000, defaultStructureRubbleHeight: 8,
  healthBonusPercent: { veteran: 120, elite: 130, heroic: 150 }, weaponBonuses: [], ai: {}, valuePerSupplyBox: 75, buildSpeed: 1, minDistFromEdgeOfMapForBuild: 30, supplyBuildBorder: 20,
  allowedHeightVariationForBuilding: 10, minLowEnergyProductionSpeed: 0.5, maxLowEnergyProductionSpeed: 0.8, lowEnergyPenaltyModifier: 1, multipleFactory: 1, refundPercent: 50,
  sellPercentage: 50, ranks: [], aiData: {}, vision: {}, maxTunnelCapacity: 10, unmapped: [],
});

const step = (kind: string, args: unknown[]) => ({ kind, args });

function packOf(upgrades: string[], objects: string[], commands: string[], skirmishAi: unknown[] = []): Map<string, RulesFileV5> {
  const files = new Map<string, RulesFileV5>();
  for (const kind of RULES_KINDS_V5) files.set(kind, { schema: 'gen.rules/5', kind, entries: [] });
  const put = (kind: string, entries: unknown[]): void => { files.set(kind, { schema: 'gen.rules/5', kind, entries } as never); };
  put('gameData', [gameData()]);
  put('upgrades', upgrades.map((id) => ({ id })));
  put('objects', objects.map((id) => ({ id, components: [] })));
  put('commands', commands.map((id) => ({ id })));
  put('skirmishAi', skirmishAi);
  return files;
}

describe('deriveHooks', () => {
  it('names the id of each Zero Hour slot the pack defines and nothing else', () => {
    const hooks = deriveHooks(['zh.Upgrade_Veterancy_VETERAN', 'zh.Upgrade_Nationalism', 'zh.Upgrade_Other'], ['zh.GenericBridge', 'zh.Tank']);
    expect(hooks).toEqual({
      veteranUpgrade: 'zh.Upgrade_Veterancy_VETERAN', eliteUpgrade: null, heroicUpgrade: null, nationalismUpgrade: 'zh.Upgrade_Nationalism', fanaticismUpgrade: null,
      workerSupplyBoostUpgrade: null, bridgeTemplate: 'zh.GenericBridge',
    });
  });

  it('a pack of another prefix is found by its unique suffix; two candidates are ambiguous and give null', () => {
    expect(deriveHooks(['pk.Upgrade_Fanaticism'], []).fanaticismUpgrade).toBe('pk.Upgrade_Fanaticism');
    expect(deriveHooks(['a.Upgrade_Fanaticism', 'b.Upgrade_Fanaticism'], []).fanaticismUpgrade).toBeNull();
  });

  it('an upgrade name is not looked for among objects, nor the bridge among upgrades', () => {
    const hooks = deriveHooks(['zh.GenericBridge'], ['zh.Upgrade_Nationalism']);
    expect(hooks.bridgeTemplate).toBeNull();
    expect(hooks.nationalismUpgrade).toBeNull();
  });

  it('covers all seven slots', () => {
    expect(Object.keys(ZERO_HOUR_HOOK_NAMES).sort()).toEqual([
      'bridgeTemplate', 'eliteUpgrade', 'fanaticismUpgrade', 'heroicUpgrade', 'nationalismUpgrade', 'veteranUpgrade', 'workerSupplyBoostUpgrade',
    ]);
  });
});

describe('migrateRulesV5ToV6', () => {
  it('moves every file to gen.rules/6, valid, and fills the game data hooks from the pack', () => {
    const r = migrateRulesV5ToV6(packOf(['zh.Upgrade_GLAWorkerShoes'], ['zh.GenericBridge'], []));
    expect([...r.files.keys()].sort()).toEqual([...RULES_KINDS_V5].sort());
    for (const f of r.files.values()) expect(f.schema).toBe('gen.rules/6');
    const gd = r.files.get('gameData')!.entries[0] as unknown as { hooks: Record<string, string | null>; unmapped: unknown[] };
    expect(gd.hooks.workerSupplyBoostUpgrade).toBe('zh.Upgrade_GLAWorkerShoes');
    expect(gd.hooks.bridgeTemplate).toBe('zh.GenericBridge');
    expect(gd.hooks.veteranUpgrade).toBeNull();
    expect(Object.keys(gd).slice(-2)).toEqual(['unmapped', 'hooks']);
    expect(validateRulesFile(r.files.get('gameData')).errors.filter((e) => e.path.includes('hooks'))).toEqual([]);
  });

  it('knows which argument of which action is a command button, from the vocabulary rows', () => {
    expect([...BUTTON_ARG_POSITIONS].sort(([a], [b]) => (a < b ? -1 : 1))).toEqual([
      ['skirmishWaitForCommandButtonAvailableAll', [2]],
      ['teamAllUseCommandButtonOnNearestObjectType', [1]],
      ['teamHuntWithCommandButton', [1]],
      ['teamPartialUseCommandButton', [2]],
      ['teamUseCommandButtonAbility', [1]],
    ]);
  });

  it('resolves a button argument of a nested step to the command id, and leaves a name the pack lacks and every other string alone', () => {
    const plan = [{
      id: 'zh.FactionX',
      scripts: [{
        name: 's', if: [], then: [
          step('teamUseCommandButtonAbility', [{ team: 'this' }, 'Command_Known']),
          step('teamUseCommandButtonAbility', [{ team: 'this' }, 'Command_Missing']),
          step('teamPartialUseCommandButton', [{ team: 'this' }, 0.5, 'Command_Known']),
          step('teamHuntWithCommandButton', [{ team: 'this' }, 'Command_Known']),
          step('teamAttackArea', [{ team: 'this' }, 'Command_Known']),
        ],
        otherwise: [step('teamUseCommandButtonAbility', [{ team: 'this' }, 'Command_Known'])],
      }],
    }];
    const r = migrateRulesV5ToV6(packOf([], [], ['zh.Command_Known'], plan));
    const out = (r.files.get('skirmishAi')!.entries[0] as unknown as { scripts: { then: { args: unknown[] }[]; otherwise: { args: unknown[] }[] }[] }).scripts[0]!;
    expect(out.then.map((s) => s.args[s.args.length - 1])).toEqual(['zh.Command_Known', 'Command_Missing', 'zh.Command_Known', 'zh.Command_Known', 'Command_Known']);
    expect(out.otherwise[0]!.args[1]).toBe('zh.Command_Known');
    expect(r.buttonsResolved).toBe(4);
    expect(r.buttonsUnresolved).toBe(1);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['migrate-v6-buttons']);
  });
});
