// `migrate-rules --to 5` (GLA milestone plan section 6 item 5): the schema literal, `gameData.maxTunnelCapacity` read from the game data's leftovers, the 24 empty-config GLA components mapped
// from their `unmapped` lines, the two partial types gaining their keys, the weapon key moving out of `unmapped`, and the AI file replaced. The byte-for-byte equality with a fresh import
// on the real install is `tests/realdata/gla.real.test.ts`; here the same equality is checked per component type on a synthetic block: a module mapped at schema 4 (empty config, every
// line in `unmapped`) and migrated must equal the same module mapped at schema 5.
import { describe, expect, it } from 'vitest';
import type { RulesFileV4, RulesFileV5 } from '@threat-command/packs';
import { RULES_KINDS_V4 } from '@threat-command/packs';
import { SIM_COMPONENT_TYPES_V5 } from '@threat-command/packs/sim';
import type { BoneLookup } from '../../src/rules/contracts';
import { MODULE_MAP } from '../../src/rules/moduleMap';
import { gameDataV5Fields, migrateRulesV4ToV5 } from '../../src/rules/migrateV5';
import { runMapper } from './map/helpers';

const gameData = (unmapped: unknown[]) => ({
  id: 'zh.GameData', gravity: -64, unitDamagedThreshold: 0.5, unitReallyDamagedThreshold: 0.25, partitionCellSize: 40, movementPenaltyDamageState: 'reallyDamaged',
  baseRegenHealthPercentPerSecond: 0.3, baseRegenDelayMs: 3000, defaultStartingCash: 10000, defaultStructureRubbleHeight: 8,
  healthBonusPercent: { veteran: 120, elite: 130, heroic: 150 }, weaponBonuses: [], ai: {}, valuePerSupplyBox: 75, buildSpeed: 1, minDistFromEdgeOfMapForBuild: 30, supplyBuildBorder: 20,
  allowedHeightVariationForBuilding: 10, minLowEnergyProductionSpeed: 0.5, maxLowEnergyProductionSpeed: 0.8, lowEnergyPenaltyModifier: 1, multipleFactory: 1, refundPercent: 50,
  sellPercentage: 50, ranks: [{ level: 1, skillPointsNeeded: 0, sciencesGranted: [], sciencePurchasePointsGranted: 1 }], aiData: {}, vision: {}, unmapped,
});

function packOf(unmapped: unknown[], components: unknown[], weapons: unknown[] = []): Map<string, RulesFileV4> {
  const files = new Map<string, RulesFileV4>();
  for (const kind of RULES_KINDS_V4) files.set(kind, { schema: 'gen.rules/4', kind, entries: [] });
  files.set('gameData', { schema: 'gen.rules/4', kind: 'gameData', entries: [gameData(unmapped)] } as never);
  files.set('objects', { schema: 'gen.rules/4', kind: 'objects', entries: [{ id: 'zh.Thing', components }] } as never);
  files.set('weapons', { schema: 'gen.rules/4', kind: 'weapons', entries: weapons } as never);
  return files;
}
const comp = (key: string, type: string, config: object = {}, unmapped: unknown[] = []) => ({ key, type, config, unmapped });
const compsOf = (r: ReturnType<typeof migrateRulesV4ToV5>) => (r.files.get('objects')!.entries[0] as unknown as { components: { key: string; type: string; config: Record<string, unknown>; unmapped: unknown[] }[] }).components;

describe('gameDataV5Fields', () => {
  it('reads MaxTunnelCapacity and removes the row; any other row stays', () => {
    expect(gameDataV5Fields(['Foo 1', 'MaxTunnelCapacity 7', 'Bar 2'])).toEqual({ maxTunnelCapacity: 7, unmapped: ['Foo 1', 'Bar 2'] });
  });

  it('an absent or malformed row is the stock 10 and leaves the leftovers alone', () => {
    expect(gameDataV5Fields(['Foo 1'])).toEqual({ maxTunnelCapacity: 10, unmapped: ['Foo 1'] });
    expect(gameDataV5Fields(['MaxTunnelCapacity many'])).toEqual({ maxTunnelCapacity: 10, unmapped: ['MaxTunnelCapacity many'] });
    expect(gameDataV5Fields(['MaxTunnelCapacity -3'])).toEqual({ maxTunnelCapacity: 10, unmapped: ['MaxTunnelCapacity -3'] });
  });
});

describe('migrateRulesV4ToV5', () => {
  it('moves every file to gen.rules/5 and gives the game data its tunnel capacity, written before `unmapped`', () => {
    const r = migrateRulesV4ToV5({ rules: packOf(['MaxTunnelCapacity 12'], []) });
    expect([...r.files.keys()].sort()).toEqual([...RULES_KINDS_V4].sort());
    for (const f of r.files.values()) expect(f.schema).toBe('gen.rules/5');
    const gd = r.files.get('gameData')!.entries[0] as unknown as { maxTunnelCapacity: number; unmapped: unknown[] };
    expect(gd.maxTunnelCapacity).toBe(12);
    expect(gd.unmapped).toEqual([]);
    expect(Object.keys(gd).slice(-2)).toEqual(['maxTunnelCapacity', 'unmapped']);
    expect(r.pendingComponents).toBe(0);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['migrate-v5-no-data']);
  });

  it('maps an empty-config GLA component from its unmapped lines, and leaves the other components and the leftovers alone', () => {
    const r = migrateRulesV4ToV5({
      rules: packOf([], [
        comp('a', 'container.tunnel', {}, [{ block: 'Behavior TunnelContain ModuleTag_a', entries: ['TimeForFullHeal 5000', 'EnterSound Enter'] }]),
        comp('f', 'ai.basic', { moodCheckRateMs: 1000 }, ['X 1']),
      ]),
    });
    const [tunnel, other] = compsOf(r);
    expect(tunnel!.config).toMatchObject({ timeForFullHealMs: 5000, containMax: 0x7fffffff, allowInsideKindOf: ['infantry'] });
    expect(tunnel!.unmapped).toEqual([{ block: 'Behavior TunnelContain ModuleTag_a', entries: ['EnterSound Enter'] }]);
    expect(other).toEqual(comp('f', 'ai.basic', { moodCheckRateMs: 1000 }, ['X 1']));
    expect(r.pendingComponents).toBe(0);
  });

  it('container.transport and body.undead gain their keys from the leftovers', () => {
    const r = migrateRulesV4ToV5({
      rules: packOf([], [
        comp('t', 'container.transport', { containMax: 3 }, [{ block: 'Behavior TransportContain ModuleTag_t', entries: ['GoAggressiveOnExit Yes', 'ExitPitchRate 30', 'EnterSound E'] }]),
        comp('p', 'container.transport', { containMax: 3 }, [{ block: 'Behavior TransportContain ModuleTag_p', entries: ['ScatterNearbyOnExit No'] }]),
        comp('u', 'body.undead', { maxHealth: 400 }, [{ block: 'Body UndeadBody ModuleTag_u', entries: ['SecondLifeMaxHealth 650.0'] }]),
      ]),
    });
    const [t, p, u] = compsOf(r);
    expect(t!.config).toEqual({ containMax: 3, goAggressiveOnExit: true, scatterNearbyOnExit: true, exitPitchRateDegPerSec: 30 });
    expect(t!.unmapped).toEqual([{ block: 'Behavior TransportContain ModuleTag_t', entries: ['EnterSound E'] }]);
    expect(p!.config).toEqual({ containMax: 3 });
    expect(p!.unmapped).toEqual([]);
    expect(u!.config).toEqual({ maxHealth: 400, secondLifeMaxHealth: 650 });
    expect(u!.unmapped).toEqual([]);
  });

  it('a weapon\'s AllowAttackGarrisonedBldgs moves out of unmapped into the native key, before `unmapped`', () => {
    const weapon = (id: string, unmapped: unknown[]) => ({ id, range: 100, unmapped });
    const r = migrateRulesV4ToV5({ rules: packOf([], [], [weapon('zh.A', ['AllowAttackGarrisonedBldgs Yes', 'Other 1']), weapon('zh.B', ['Other 2'])]) });
    const [a, b] = r.files.get('weapons')!.entries as unknown as Record<string, unknown>[];
    expect(a).toEqual({ id: 'zh.A', range: 100, allowAttackGarrisonedBldgs: true, unmapped: ['Other 1'] });
    expect(Object.keys(a!)).toEqual(['id', 'range', 'allowAttackGarrisonedBldgs', 'unmapped']);
    expect(b).toEqual({ id: 'zh.B', range: 100, unmapped: ['Other 2'] });
  });

  it('the skirmish AI file of a fresh compile replaces the v4 one; without it the v4 AI stays', () => {
    const rules = packOf([], []);
    rules.set('skirmishAi', { schema: 'gen.rules/4', kind: 'skirmishAi', entries: [{ id: 'old' }] } as never);
    const fresh = { schema: 'gen.rules/5', kind: 'skirmishAi', entries: [{ id: 'fresh' }] } as unknown as RulesFileV5;
    expect(migrateRulesV4ToV5({ rules, skirmishAi: fresh }).files.get('skirmishAi')).toBe(fresh);
    expect((migrateRulesV4ToV5({ rules }).files.get('skirmishAi')!.entries[0] as { id: string }).id).toBe('old');
  });
});

// ── migrated equals fresh, per component type ───────────────────────────────────────────────────────────────────────────────
const IDS = {
  object: ['GLAHoleBarracks', 'GLAInfantryWorker', 'Chem_GLABarracks', 'Rebel', 'Terrorist', 'AmericaParachute'],
  upgrade: ['Upgrade_A', 'Upgrade_B'],
  weapon: ['DemoBlast'],
  science: ['SCIENCE_GLA'],
  specialPower: ['SP_Cash'],
  commandSet: ['BikeSet'],
  objectCreationList: ['OCL_Poison', 'OCL_Start', 'OCL_Final'],
};
const BONES: BoneLookup = (model) => (model === 'stash' ? new Map([['spawnpoint01', { x: 1, y: 2, z: 3 }], ['spawnpoint02', { x: 4, y: 5, z: 6 }]]) : undefined);
const DRAW = 'Draw = W3DModelDraw ModuleTag_Draw\nDefaultConditionState\nModel = Stash\nEnd\nEnd\n';

/** A rich block for each of the 26 types: every key the mapper reads, and one it does not. */
const BLOCKS: Record<string, string> = {
  'ai.worker': 'RepairHealthPercentPerSecond = 2%\nBoredTime = 5000\nBoredRange = 150\nMaxBoxes = 1\nUpgradedSupplyBoost = 25\nSupplyCenterActionDelay = 150\nSupplyWarehouseScanDistance = 700\nSuppliesDepletedVoice = V\nAutoAcquireEnemiesWhenIdle = Yes',
  'death.rebuildHole': 'HoleName = GLAHoleBarracks\nHoleMaxHealth = 500.0',
  'rebuildHole': 'WorkerObjectName = GLAInfantryWorker\nWorkerRespawnDelay = 20000\nHoleHealthRegen%PerSecond = 0.5%',
  'upgrade.replaceObject': 'ReplaceObject = Chem_GLABarracks\nTriggeredBy = Upgrade_A',
  'crate.salvage': 'ForbiddenKindOf = PROJECTILE\nPickupScience = SCIENCE_GLA\nWeaponChance = 100%\nLevelChance = 25%\nMoneyChance = 75%\nMinMoney = 25\nMaxMoney = 75',
  'power.cashBounty': 'SpecialPowerTemplate = SP_Cash\nBounty = 10%',
  'productionExit.spawnPoint': 'SpawnPointBoneName = SpawnPoint',
  'demoTrap': 'DefaultProximityMode = Yes\nDetonationWeaponSlot = PRIMARY\nProximityModeWeaponSlot = SECONDARY\nManualModeWeaponSlot = TERTIARY\nTriggerDetonationRange = 40.0\nIgnoreTargetTypes = PROJECTILE UNATTACKABLE\nDetonateWhenKilled = Yes',
  'grantStealth': 'StartRadius = 20.0\nFinalRadius = 100.0\nRadiusGrowRate = 10.0\nKindOf = VEHICLE INFANTRY\nRadiusParticleSystemName = Glow',
  'container.tunnel': 'TimeForFullHeal = 5000\nEnterSound = E',
  'container.riderChange': 'Slots = 1\nScatterNearbyOnExit = No\nGoAggressiveOnExit = Yes\nInitialPayload = Rebel 1\nRider2 = Rebel RIDER2 WEAPON_RIDER2 STATUS_RIDER2 BikeSet SET_NORMAL\nRider5 = Terrorist RIDER5 WEAPON_RIDER5 STATUS_RIDER5 BikeSet SET_SLUGGISH\nScuttleDelay = 1500\nScuttleStatus = TOPPLED',
  'body.undead': 'MaxHealth = 400\nInitialHealth = 400\nSecondLifeMaxHealth = 650.0',
  'slowDeath.battleBus': 'ProbabilityModifier = 5\nFXStartUndeath = FX_S\nOCLStartUndeath = OCL_Start\nThrowForce = 100.0\nPercentDamageToPassengers = 50%\nEmptyHulkDestructionDelay = 1000\nOCL = FINAL OCL_Final',
  'mobMemberSlaved': 'MustCatchUpRadius = 70\nNoNeedToCatchUpRadius = 25\nSquirrelliness = 0.05\nCatchUpCrisisBailTime = 30',
  'spawnAfterCooldown': 'WeaponSlot = SECONDARY\nOCL = OCL_Poison\nMinShotsToCreateOCL = 4\nOCLLifetimePerSecond = 10000\nOCLLifetimeMaxCap = 180000\nTriggeredBy = Upgrade_A',
  'container.transport': 'Slots = 5\nGoAggressiveOnExit = Yes\nDelayExitInAir = Yes\nExitPitchRate = 30\nEnterSound = E',
  'hijacker': 'ParachuteName = AmericaParachute',
  'infiltrate.hijack': 'RequiredKindOf = VEHICLE',
  'infiltrate.carBomb': 'RequiredKindOf = VEHICLE\nFXList = FX_Car',
  'infiltrate.powerPlant': 'BuildingPickup = Yes\nSabotagePowerDuration = 30000',
  'infiltrate.supplyCenter': 'BuildingPickup = Yes\nStealCashAmount = 1000',
  'infiltrate.militaryFactory': 'BuildingPickup = Yes\nSabotageDuration = 30000',
  'infiltrate.commandCenter': 'BuildingPickup = Yes',
  'infiltrate.superweapon': 'BuildingPickup = Yes',
  'infiltrate.internetCenter': 'BuildingPickup = Yes\nSabotageDuration = 15000',
  'infiltrate.fakeBuilding': 'BuildingPickup = Yes',
};

describe('a module mapped at schema 4 and migrated equals the same module mapped at schema 5', () => {
  it('has a block for each of the 26 types', () => {
    expect(Object.keys(BLOCKS).sort()).toEqual([...SIM_COMPONENT_TYPES_V5].sort());
  });

  for (const type of SIM_COMPONENT_TYPES_V5) {
    it(type, () => {
      const r = MODULE_MAP.find((m) => m.type === type)!;
      const text = `Object T\n${DRAW}${r.slot === 'body' ? 'Body' : 'Behavior'} = ${r.zh} ModuleTag_T\n${BLOCKS[type]}\nEnd\nEnd\n`;
      const at = (rulesSchema: 4 | 5) => runMapper<{ components: { key: string; type: string; config: Record<string, unknown>; unmapped: unknown[] }[] }>('object', text, { modules: MODULE_MAP, ids: IDS, rulesSchema, bones: BONES });
      const v4 = at(4).entry.components.filter((c) => c.type === type);
      const v5 = at(5).entry.components.filter((c) => c.type === type);
      expect(v4).toHaveLength(1);
      expect(v5).toHaveLength(1);
      // the geometry of the migration: the models each object draws
      const files = packOf([], v4);
      const objects = files.get('objects')!;
      (objects.entries[0] as { id: string }).id = 'zh.T';
      // the ids the references resolve against: the pack defines them (the migration looks them up in the files, a fresh import in the source)
      const FILE: Record<string, string> = { object: 'objects', upgrade: 'upgrades', weapon: 'weapons', science: 'sciences', specialPower: 'specialPowers', commandSet: 'commandSets', objectCreationList: 'objectCreationLists' };
      for (const [kind, names] of Object.entries(IDS)) for (const n of names) (files.get(FILE[kind]! as never)!.entries as unknown[]).push(kind === 'object' ? { id: `zh.${n}`, components: [] } : { id: `zh.${n}`, unmapped: [] });
      const migrated = migrateRulesV4ToV5({ rules: files, geometry: { bones: BONES, modelsOf: () => ['stash'] } });
      const got = compsOf(migrated);
      expect(JSON.stringify(got)).toBe(JSON.stringify(v5));
      expect(migrated.pendingComponents).toBe(0);
    });
  }
});
