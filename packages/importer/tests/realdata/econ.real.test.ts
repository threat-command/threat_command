// Milestone 5 plan section 7 item 7 (WP-C acceptance 3): every new native and component config number of the gen.rules/2
// ruleset built from solar.io's stock install equals an independent reading of the raw INI (oracle/econOracle.ts: parseIni and
// readW3d only). Local only; reads the install READ ONLY. Each group asserts how many values it compared, so a loop over
// nothing cannot pass, and one test pins hand-typed values read by eye from the INI.
import type { ComponentV0, CrateEntryV2, GameDataEntryV2, ObjectEntryV2, RulesFileV2 } from '@threat-command/packs';
import { stableJson, validateRulesFile } from '@threat-command/packs';
import type { IniBlock } from '@threat-command/formats';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runMigrate } from '../../src/cli';
import { fsDirectory, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { importPacks, loadText } from '../../src/pipeline/importPacks';
import { buildRuleset } from '../../src/rules/buildRuleset';
import { boneModelsByObject, loadBones } from '../../src/rules/bones';
import { moduleRow } from '../../src/rules/moduleMap';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { openGameData } from '../../src/source/openGameData';
import type { GameData } from '../../src/contracts';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import { lastField } from './oracle/iniOracle';
import { int, modelBones, real, readEconOracle, restModel, word, yes } from './oracle/econOracle';
import type { EconOracle } from './oracle/econOracle';

defineRealGuard();

/** A list compared as a set: the ruleset lists kinds in the engine's table order, the INI in the order written, and the case differs. */
class SetOf {
  constructor(readonly values: readonly string[]) {}
}

class Compare {
  count = 0;
  readonly bad: string[] = [];
  eq(what: string, actual: unknown, expected: unknown): void {
    this.count++;
    if (expected instanceof SetOf) {
      const a = (actual as string[]).map((s) => s.toLowerCase().replace(/_/g, '')).sort();
      const e = expected.values.map((s) => s.toLowerCase().replace(/_/g, '')).sort();
      if (JSON.stringify(a) !== JSON.stringify(e)) this.bad.push(`${what}: ruleset ${JSON.stringify(actual)}, oracle ${JSON.stringify(expected.values)}`);
      return;
    }
    if (JSON.stringify(actual) !== JSON.stringify(expected)) this.bad.push(`${what}: ruleset ${JSON.stringify(actual)}, oracle ${JSON.stringify(expected)}`);
  }
  near(what: string, actual: number | undefined, expected: number, tol = 0.001): void {
    this.count++;
    if (actual === undefined || Math.abs(actual - expected) > tol) this.bad.push(`${what}: ruleset ${actual}, oracle ${expected}`);
  }
  done(): void {
    expect(this.bad.slice(0, 12)).toEqual([]);
  }
}

const POINT = /X:\s*(\S+)\s+Y:\s*(\S+)\s+Z:\s*(\S+)/i;
const point = (b: IniBlock, key: string): { x: number; y: number; z: number } => {
  const f = lastField(b, key);
  const m = f ? POINT.exec(f.values.join(' ')) : null;
  return m ? { x: parseFloat(m[1]!), y: parseFloat(m[2]!), z: parseFloat(m[3]!) } : { x: 0, y: 0, z: 0 };
};
const lcList = (b: IniBlock, key: string): string[] => (lastField(b, key)?.values ?? []).map((s) => s.toLowerCase());
/** an EA snake-case token compared as lower case without underscores ("ADD_CURRENT_HEALTH_TOO" is the engine's "addCurrentHealthToo"-like name; only equality of the squashed forms matters) */
const squash = (s: string): string => s.toLowerCase().replace(/_/g, '');
const NEVER_MS = Math.round((4294967295 * 1000) / 30);

describeReal('real data: Milestone 5 values against an independent reading of the INI', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let data: GameData;
  let oracle: EconOracle;
  const files = new Map<string, RulesFileV2>();
  const texts = new Map<string, string>();
  const dec = new TextDecoder();

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    data = await openGameData(zh, base, { profile: 'stock' });
    oracle = await readEconOracle(data.vfs);
    await importPacks(data, {
      profile: 'stock',
      deflate: zlibDeflate,
      only: 'rules',
      rules: { schema: 2 }, // these gates are the Milestone 2/4/5 ones: gen.rules/2; gen.rules/3 is m6.real.test.ts
      writer: {
        async write(path, bytes) {
          const m = /^zh-rules\/rules\/([a-zA-Z]+)\.json$/.exec(path);
          if (m) files.set(m[1]!, JSON.parse(dec.decode(bytes)) as RulesFileV2);
          if (/^(zh-rules\/(rules\/[a-zA-Z]+|provenance)\.json|zh-skin\/unmapped\.json)$/.test(path)) texts.set(path, dec.decode(bytes));
        },
      },
    });
  }, 300_000);
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  const objects = (): ObjectEntryV2[] => files.get('objects')!.entries as unknown as ObjectEntryV2[];
  const byId = new Map<string, ObjectEntryV2>();
  const object = (id: string): ObjectEntryV2 => {
    if (byId.size === 0) for (const o of objects()) byId.set(o.id, o);
    return byId.get(id)!;
  };

  it('GEN-C-E0: thirteen files at schema 2, every one valid, and the object count', () => {
    expect([...files.keys()].sort()).toEqual(['armors', 'commandSets', 'commands', 'crates', 'factions', 'gameData', 'locomotors', 'objectCreationLists', 'objects', 'sciences', 'specialPowers', 'upgrades', 'weapons']);
    for (const [kind, f] of files) {
      expect(f.schema, kind).toBe('gen.rules/2');
      expect(validateRulesFile(f), kind).toMatchObject({ ok: true, errors: [] });
    }
    expect(objects()).toHaveLength(2114);
  });

  it('GEN-C-E1: the 11 economy keys of GameData', () => {
    const gd = files.get('gameData')!.entries[0] as unknown as GameDataEntryV2;
    const g = (k: string, def: number): number => real(oracle.gameData.get(k.toLowerCase()), def);
    const c = new Compare();
    c.eq('valuePerSupplyBox', gd.valuePerSupplyBox, int(oracle.gameData.get('valuepersupplybox'), 100));
    for (const [field, key] of [
      ['buildSpeed', 'BuildSpeed'], ['minDistFromEdgeOfMapForBuild', 'MinDistFromEdgeOfMapForBuild'], ['supplyBuildBorder', 'SupplyBuildBorder'],
      ['allowedHeightVariationForBuilding', 'AllowedHeightVariationForBuilding'], ['minLowEnergyProductionSpeed', 'MinLowEnergyProductionSpeed'],
      ['maxLowEnergyProductionSpeed', 'MaxLowEnergyProductionSpeed'], ['lowEnergyPenaltyModifier', 'LowEnergyPenaltyModifier'], ['multipleFactory', 'MultipleFactory'],
    ] as const) c.eq(field, gd[field], g(key, 0));
    c.eq('refundPercent', gd.refundPercent, g('RefundPercent', 0));
    c.eq('sellPercentage', gd.sellPercentage, g('SellPercentage', 100));
    c.done();
    expect(c.count).toBe(11);
  });

  it('GEN-C-E2: the 5 ranks of Rank.ini', () => {
    const gd = files.get('gameData')!.entries[0] as unknown as GameDataEntryV2;
    expect(oracle.ranks).toHaveLength(5);
    expect(gd.ranks).toHaveLength(5);
    const c = new Compare();
    oracle.ranks.forEach((r, i) => {
      const x = gd.ranks[i]!;
      c.eq(`rank ${r.level} level`, x.level, r.level);
      c.eq(`rank ${r.level} skillPointsNeeded`, x.skillPointsNeeded, r.skillPointsNeeded);
      c.eq(`rank ${r.level} sciencesGranted`, x.sciencesGranted, r.sciences.map((s) => `zh.${s}`));
      c.eq(`rank ${r.level} sciencePurchasePointsGranted`, x.sciencePurchasePointsGranted, r.purchasePoints);
    });
    c.done();
    expect(c.count).toBe(20);
    // the sciences the ranks grant exist as sciences
    const sciences = new Set((files.get('sciences')!.entries as { id: string }[]).map((s) => s.id));
    for (const x of gd.ranks) for (const s of x.sciencesGranted) expect(sciences.has(s), s).toBe(true);
  });

  it('GEN-C-E3: every CrateData: chance, victim veterancy, killer kinds and science, owner flag, the weighted list', () => {
    const crates = files.get('crates')!.entries as unknown as CrateEntryV2[];
    expect(crates).toHaveLength(9);
    expect(oracle.crates.size).toBe(9);
    const c = new Compare();
    let weights = 0;
    for (const x of crates) {
      const o = oracle.crates.get(x.id.slice(3))!;
      c.eq(`${x.id} creationChance`, x.creationChance, o.creationChance);
      c.eq(`${x.id} veterancyLevel`, x.veterancyLevel === null ? null : x.veterancyLevel.toLowerCase(), o.veterancy);
      c.eq(`${x.id} killedByType`, x.killedByType.map(squash), o.killedBy.map(squash));
      c.eq(`${x.id} killerScience`, x.killerScience, o.killerScience === null ? null : `zh.${o.killerScience}`);
      c.eq(`${x.id} ownedByMaker`, x.ownedByMaker, o.owned);
      c.eq(`${x.id} crates`, x.crates, o.objects.map((e) => ({ object: `zh.${e.name}`, weight: e.weight })));
      weights += o.objects.length;
    }
    c.done();
    expect(c.count).toBe(9 * 6);
    expect(weights).toBe(crates.reduce((n, x) => n + x.crates.length, 0));
    expect(weights).toBe(11);
  });

  it('GEN-C-E4: the object natives of all 2,114 objects (reskins from the parent, the rest from DefaultThingTemplate)', () => {
    const c = new Compare();
    let fences = 0;
    let exits = 0;
    let limits = 0;
    for (const [name, o] of oracle.objects) {
      const e = object(`zh.${name}`);
      c.eq(`${name} buildCompletion`, squash(e.buildCompletion), squash(word(o.key('BuildCompletion')) ?? 'APPEARS_AT_RALLY_POINT'));
      c.eq(`${name} isForbidden`, e.isForbidden, yes(o.key('IsForbidden'), false));
      c.eq(`${name} isPrerequisite`, e.isPrerequisite, yes(o.key('IsPrerequisite'), false));
      c.eq(`${name} isBridge`, e.isBridge, yes(o.key('IsBridge'), false));
      c.eq(`${name} factoryExitWidth`, e.factoryExitWidth, real(o.key('FactoryExitWidth'), 0));
      c.eq(`${name} factoryExtraBibWidth`, e.factoryExtraBibWidth, real(o.key('FactoryExtraBibWidth'), 0));
      const maxToken = word(o.key('MaxSimultaneousOfType'));
      const bySuper = maxToken !== undefined && maxToken.toLowerCase() === 'determinedbysuperweaponrestriction';
      c.eq(`${name} maxSimultaneousOfType`, e.maxSimultaneousOfType, maxToken === undefined || bySuper ? 0 : parseInt(maxToken, 10));
      c.eq(`${name} maxSimultaneousBySuperweaponRule`, e.maxSimultaneousBySuperweaponRule, bySuper);
      c.eq(`${name} maxSimultaneousLinkKey`, e.maxSimultaneousLinkKey, word(o.key('MaxSimultaneousLinkKey')) ?? null);
      const fw = o.key('FenceWidth');
      const fx = o.key('FenceXOffset');
      c.eq(`${name} fence`, e.fence, fw === undefined && fx === undefined ? null : { width: real(fw, 0), xOffset: real(fx, 0) });
      const sp = o.key('SkillPointValue');
      c.eq(`${name} skillPointValue`, e.skillPointValue, sp === undefined ? null : sp.values.slice(0, 4).map((v) => parseInt(v, 10)));
      c.eq(`${name} enterGuard`, e.enterGuard, yes(o.key('EnterGuard'), false));
      c.eq(`${name} hijackGuard`, e.hijackGuard, yes(o.key('HijackGuard'), false));
      if (e.fence !== null) fences++;
      if (e.factoryExitWidth > 0) exits++;
      if (e.maxSimultaneousOfType > 0 || e.maxSimultaneousBySuperweaponRule) limits++;
    }
    c.done();
    expect(c.count).toBe(2114 * 13);
    // the counts the plan states (section 7 item 2)
    expect([fences, exits, limits]).toEqual([56, 63, 53]);
  });

  /** One group: for every module of EA type `ea` that a non-reskin object declares, the component with that tag must equal `expected`. */
  function group(ea: string, engine: string, expected: (m: IniBlock, objectName: string) => Record<string, unknown>, c: Compare): number {
    let rows = 0;
    for (const [name, o] of oracle.objects) {
      if (o.reskin) continue;
      for (const m of o.modules()) {
        if (m.type !== ea) continue;
        const comp = object(`zh.${name}`).components.find((x: ComponentV0) => x.key === m.tag);
        if (!comp || comp.type !== engine) {
          // a later definition of the same tag replaced it (ReplaceModule) or the module was removed: count it, do not compare
          continue;
        }
        rows++;
        const want = expected(m.block, name);
        for (const [k, v] of Object.entries(want)) c.eq(`${name} ${m.tag} ${engine}.${k}`, (comp.config as Record<string, unknown>)[k], v);
      }
    }
    return rows;
  }

  it('GEN-C-E5: production and the three exits', () => {
    const c = new Compare();
    const prod = group('ProductionUpdate', 'production', (b) => ({
      maxQueueEntries: int(lastField(b, 'MaxQueueEntries'), 9),
      numDoorAnimations: int(lastField(b, 'NumDoorAnimations'), 0),
      doorOpeningTimeMs: int(lastField(b, 'DoorOpeningTime'), 0),
      doorWaitOpenTimeMs: int(lastField(b, 'DoorWaitOpenTime'), 0),
      doorCloseTimeMs: int(lastField(b, 'DoorCloseTime'), 0),
      constructionCompleteDurationMs: int(lastField(b, 'ConstructionCompleteDuration'), 0),
      quantityModifiers: b.entries.filter((e) => e.kind === 'field' && e.key.toLowerCase() === 'quantitymodifier')
        .map((e) => ({ object: `zh.${(e as { values: string[] }).values[0]}`, quantity: (e as { values: string[] }).values[1] === undefined ? 1 : parseInt((e as { values: string[] }).values[1]!, 10) })),
      disabledTypesToProcess: lastField(b, 'DisabledTypesToProcess') === undefined ? ['held'] : lastField(b, 'DisabledTypesToProcess')!.values.map((t) => t.toLowerCase().replace(/^disabled_/, '').replace(/_(.)/g, (_, ch: string) => ch.toUpperCase())),
    }), c);
    const def = group('DefaultProductionExitUpdate', 'productionExit.default', (b) => ({
      unitCreatePoint: point(b, 'UnitCreatePoint'), naturalRallyPoint: point(b, 'NaturalRallyPoint'), useSpawnRallyPoint: yes(lastField(b, 'UseSpawnRallyPoint'), false),
    }), c);
    const queue = group('QueueProductionExitUpdate', 'productionExit.queue', (b) => ({
      unitCreatePoint: point(b, 'UnitCreatePoint'), naturalRallyPoint: point(b, 'NaturalRallyPoint'), exitDelayMs: int(lastField(b, 'ExitDelay'), 0),
      initialBurst: int(lastField(b, 'InitialBurst'), 0), allowAirborneCreation: yes(lastField(b, 'AllowAirborneCreation'), false),
    }), c);
    const sc = group('SupplyCenterProductionExitUpdate', 'productionExit.supplyCenter', (b) => ({
      unitCreatePoint: point(b, 'UnitCreatePoint'), naturalRallyPoint: point(b, 'NaturalRallyPoint'), grantTemporaryStealthMs: int(lastField(b, 'GrantTemporaryStealth'), 0),
    }), c);
    c.done();
    expect([prod, def, queue, sc]).toEqual([245, 42, 11, 15]);
    expect(c.count).toBe(2186);
  });

  it('GEN-C-E6: dozer repair and bored values, supply truck and Chinook fields, warehouse boxes, docks, power, radar and overcharge', () => {
    const c = new Compare();
    const rows = {
      dozer: group('DozerAIUpdate', 'ai.dozer', (b) => ({ repairHealthPercentPerSecond: real(lastField(b, 'RepairHealthPercentPerSecond'), 0), boredTimeMs: real(lastField(b, 'BoredTime'), 0), boredRange: real(lastField(b, 'BoredRange'), 0) }), c),
      truck: group('SupplyTruckAIUpdate', 'ai.supplyTruck', (b) => ({
        maxBoxes: int(lastField(b, 'MaxBoxes'), 0), supplyCenterActionDelayMs: int(lastField(b, 'SupplyCenterActionDelay'), 0),
        supplyWarehouseActionDelayMs: int(lastField(b, 'SupplyWarehouseActionDelay'), 0), supplyWarehouseScanDistance: real(lastField(b, 'SupplyWarehouseScanDistance'), 100),
      }), c),
      chinook: group('ChinookAIUpdate', 'ai.chinook', (b) => ({
        maxBoxes: int(lastField(b, 'MaxBoxes'), 0), supplyCenterActionDelayMs: int(lastField(b, 'SupplyCenterActionDelay'), 0),
        supplyWarehouseActionDelayMs: int(lastField(b, 'SupplyWarehouseActionDelay'), 0), supplyWarehouseScanDistance: real(lastField(b, 'SupplyWarehouseScanDistance'), 100),
        upgradedSupplyBoost: int(lastField(b, 'UpgradedSupplyBoost'), 0), upgradedSupplyBoostUpgrade: 'zh.Upgrade_AmericaSupplyLines',
      }), c),
      center: group('SupplyCenterDockUpdate', 'dock.supplyCenter', (b) => ({
        numberApproachPositions: int(lastField(b, 'NumberApproachPositions'), 0), allowsPassthrough: yes(lastField(b, 'AllowsPassthrough'), true), grantTemporaryStealthMs: int(lastField(b, 'GrantTemporaryStealth'), 0),
      }), c),
      warehouse: group('SupplyWarehouseDockUpdate', 'dock.supplyWarehouse', (b) => ({
        numberApproachPositions: int(lastField(b, 'NumberApproachPositions'), 0), allowsPassthrough: yes(lastField(b, 'AllowsPassthrough'), true),
        startingBoxes: int(lastField(b, 'StartingBoxes'), 1), deleteWhenEmpty: yes(lastField(b, 'DeleteWhenEmpty'), false),
      }), c),
      repair: group('RepairDockUpdate', 'dock.repair', (b) => ({
        numberApproachPositions: int(lastField(b, 'NumberApproachPositions'), 0), allowsPassthrough: yes(lastField(b, 'AllowsPassthrough'), true), timeForFullHealMs: real(lastField(b, 'TimeForFullHeal'), 33),
      }), c),
      power: group('PowerPlantUpdate', 'powerPlant', (b) => ({ rodsExtendTimeMs: int(lastField(b, 'RodsExtendTime'), 0) }), c),
      radar: group('RadarUpdate', 'radar', (b) => ({ radarExtendTimeMs: real(lastField(b, 'RadarExtendTime'), 0) }), c),
      overcharge: group('OverchargeBehavior', 'overcharge', (b) => ({
        healthPercentToDrainPerSecond: real(lastField(b, 'HealthPercentToDrainPerSecond'), 0), notAllowedWhenHealthBelowPercent: real(lastField(b, 'NotAllowedWhenHealthBelowPercent'), 0),
      }), c),
    };
    c.done();
    expect(rows).toEqual({ dozer: 10, truck: 6, chinook: 11, center: 15, warehouse: 5, repair: 17, power: 9, radar: 9, overcharge: 4 });
    expect(c.count).toBe(262);
  });

  it('GEN-C-E7: containers (slots, delays, exit paths, damage to passengers) and auto-heal', () => {
    const c = new Compare();
    const core = (b: IniBlock): Record<string, unknown> => ({
      containMax: int(lastField(b, 'Slots'), 0), exitDelayMs: int(lastField(b, 'ExitDelay'), 0), numberOfExitPaths: int(lastField(b, 'NumberOfExitPaths'), 1),
      damagePercentToUnits: real(lastField(b, 'DamagePercentToUnits'), 0), passengersAllowedToFire: yes(lastField(b, 'PassengersAllowedToFire'), false),
      passengersInTurret: yes(lastField(b, 'PassengersInTurret'), false), burnedDeathToUnits: yes(lastField(b, 'BurnedDeathToUnits'), true),
      allowInsideKindOf: new SetOf(lastField(b, 'AllowInsideKindOf') === undefined ? ['infantry'] : lcList(b, 'AllowInsideKindOf')),
    });
    const fix = (cfg: Record<string, unknown>): Record<string, unknown> => cfg;
    void fix;
    const rows = {
      transport: group('TransportContain', 'container.transport', (b) => ({ ...core(b), healthRegenPercentPerSec: real(lastField(b, 'HealthRegen%PerSec'), 0) }), c),
      overlord: group('OverlordContain', 'container.overlord', core, c),
      helix: group('HelixContain', 'container.helix', core, c),
      heal: group('AutoHealBehavior', 'autoHeal', (b) => ({
        healingAmount: int(lastField(b, 'HealingAmount'), 0), healingDelayMs: lastField(b, 'HealingDelay') === undefined ? NEVER_MS : int(lastField(b, 'HealingDelay'), 0),
        startHealingDelayMs: int(lastField(b, 'StartHealingDelay'), 0), radius: real(lastField(b, 'Radius'), 0), affectsWholePlayer: yes(lastField(b, 'AffectsWholePlayer'), false),
        skipSelfForHealing: yes(lastField(b, 'SkipSelfForHealing'), false), singleBurst: yes(lastField(b, 'SingleBurst'), false), initiallyActive: yes(lastField(b, 'StartsActive'), false),
        triggeredBy: (lastField(b, 'TriggeredBy')?.values ?? []).map((u) => `zh.${u}`),
      }), c),
      regen: group('BaseRegenerateUpdate', 'baseRegenerate', () => ({}), c),
    };
    c.done();
    expect(rows).toEqual({ transport: 73, overlord: 10, helix: 13, heal: 89, regen: 55 });
    expect(c.count).toBe(1642);
  });

  it('GEN-C-E8: upgrades, spawn, create modules, death and crate modules', () => {
    const c = new Compare();
    const refs = (b: IniBlock, key: string): string[] => (lastField(b, key)?.values ?? []).map((u) => `zh.${u}`);
    const mux = (b: IniBlock): Record<string, unknown> => ({ triggeredBy: refs(b, 'TriggeredBy'), conflictsWith: refs(b, 'ConflictsWith'), removesUpgrades: refs(b, 'RemovesUpgrades'), requiresAllTriggers: yes(lastField(b, 'RequiresAllTriggers'), false) });
    const rows = {
      armor: group('ArmorUpgrade', 'upgrade.armorSet', mux, c),
      weaponSet: group('WeaponSetUpgrade', 'upgrade.weaponSet', mux, c),
      commandSet: group('CommandSetUpgrade', 'upgrade.commandSet', (b) => ({ ...mux(b), commandSet: word(lastField(b, 'CommandSet')) ? `zh.${word(lastField(b, 'CommandSet'))}` : null }), c),
      maxHealth: group('MaxHealthUpgrade', 'upgrade.maxHealth', (b) => ({ ...mux(b), addMaxHealth: real(lastField(b, 'AddMaxHealth'), 0) }), c),
      xp: group('ExperienceScalarUpgrade', 'upgrade.experienceScalar', (b) => ({ ...mux(b), addXPScalar: real(lastField(b, 'AddXPScalar'), 0) }), c),
      spawnUpgrade: group('ObjectCreationUpgrade', 'upgrade.spawn', (b) => ({ ...mux(b), ocl: word(lastField(b, 'UpgradeObject')) ? `zh.${word(lastField(b, 'UpgradeObject'))}` : null }), c),
      radarUpgrade: group('RadarUpgrade', 'upgrade.radar', (b) => ({ ...mux(b), disableProof: yes(lastField(b, 'DisableProof'), false) }), c),
      spawn: group('SpawnBehavior', 'spawn', (b) => ({
        spawnNumber: int(lastField(b, 'SpawnNumber'), 0), spawnReplaceDelayMs: int(lastField(b, 'SpawnReplaceDelay'), 0), oneShot: yes(lastField(b, 'OneShot'), false),
        canReclaimOrphans: yes(lastField(b, 'CanReclaimOrphans'), false), initialBurst: int(lastField(b, 'InitialBurst'), 0), slavesHaveFreeWill: yes(lastField(b, 'SlavesHaveFreeWill'), false),
        spawnTemplates: b.entries.filter((e) => e.kind === 'field' && e.key.toLowerCase() === 'spawntemplatename').flatMap((e) => (e as { values: string[] }).values).map((t) => `zh.${t}`),
      }), c),
      grant: group('GrantUpgradeCreate', 'onCreate.grantUpgrade', (b) => ({ upgradeToGrant: `zh.${word(lastField(b, 'UpgradeToGrant')) ?? ''}`.replace(/^zh\.$/, '') }), c),
      dropCrate: group('CreateCrateDie', 'death.dropCrate', (b) => ({ crateData: b.entries.filter((e) => e.kind === 'field' && e.key.toLowerCase() === 'cratedata').map((e) => `zh.${(e as { values: string[] }).values[0]}`) }), c),
      removeUpgrade: group('UpgradeDie', 'death.removeUpgrade', (b) => ({ upgradeName: word(lastField(b, 'UpgradeToRemove')) ? `zh.${word(lastField(b, 'UpgradeToRemove'))}` : null }), c),
      createObject: group('CreateObjectDie', 'death.spawn', (b) => ({ transferPreviousHealth: yes(lastField(b, 'TransferPreviousHealth'), false) }), c),
      money: group('MoneyCrateCollide', 'crate.money', (b) => ({ moneyProvided: int(lastField(b, 'MoneyProvided'), 0) }), c),
      vet: group('VeterancyCrateCollide', 'crate.veterancy', (b) => ({ effectRange: int(lastField(b, 'EffectRange'), 0), isPilot: yes(lastField(b, 'IsPilot'), false), addsOwnerVeterancy: yes(lastField(b, 'AddsOwnerVeterancy'), false) }), c),
      unit: group('UnitCrateCollide', 'crate.unit', (b) => ({ unitCount: int(lastField(b, 'UnitCount'), 0) }), c),
    };
    c.done();
    expect(rows).toEqual({
      armor: 154, weaponSet: 119, commandSet: 120, maxHealth: 52, xp: 87, spawnUpgrade: 132, radarUpgrade: 15, spawn: 35, grant: 23, dropCrate: 172,
      removeUpgrade: 13, createObject: 566, money: 7, vet: 7, unit: 1,
    });
    expect(c.count).toBe(4170);
  });

  it('GEN-C-E9: dock and exit geometry equals the bones of the default model read independently from the W3D (+- 0.001)', async () => {
    const c = new Compare();
    let docks = 0;
    let withBones = 0;
    let waiting = 0;
    for (const [name, o] of oracle.objects) {
      if (o.reskin) continue;
      const mods = o.modules();
      const dockMods = mods.filter((m) => ['SupplyCenterDockUpdate', 'SupplyWarehouseDockUpdate', 'RepairDockUpdate'].includes(m.type));
      if (dockMods.length === 0) continue;
      const models = mods.filter((m) => m.type.startsWith('W3D')).map(restModel).filter((m): m is string => m !== undefined);
      for (const d of dockMods) {
        const comp = object(`zh.${name}`).components.find((x) => x.key === d.tag);
        if (!comp) continue;
        docks++;
        const cfg = comp.config as { numberApproachPositions: number; geometry: { start: { x: number; y: number; z: number } | null; action: typeof cfg.geometry.start; end: typeof cfg.geometry.start; waiting: { x: number; y: number; z: number }[] } };
        // first model that has the bone, as Drawable::getPristineBonePositions
        const find = async (bone: string): Promise<[number, number, number] | undefined> => {
          for (const m of models) {
            const p = (await modelBones(data.vfs, m))?.get(bone);
            if (p) return p;
          }
          return undefined;
        };
        for (const [field, bone] of [['start', 'dockstart'], ['action', 'dockaction'], ['end', 'dockend']] as const) {
          const want = await find(bone);
          const got = cfg.geometry[field];
          if (want === undefined) c.eq(`${name} ${field}`, got, null);
          else {
            withBones++;
            c.near(`${name} ${field}.x`, got?.x, want[0]);
            c.near(`${name} ${field}.y`, got?.y, want[1]);
            c.near(`${name} ${field}.z`, got?.z, want[2]);
          }
        }
        const wantWaiting: [number, number, number][] = [];
        if (cfg.numberApproachPositions > 0) {
          for (let i = 1; i <= cfg.numberApproachPositions; i++) {
            const p = await find(`dockwaiting${String(i).padStart(2, '0')}`);
            if (!p) break;
            wantWaiting.push(p);
          }
        }
        c.eq(`${name} waiting count`, cfg.geometry.waiting.length, wantWaiting.length);
        wantWaiting.forEach((p, i) => {
          waiting++;
          c.near(`${name} waiting[${i}].x`, cfg.geometry.waiting[i]?.x, p[0]);
          c.near(`${name} waiting[${i}].y`, cfg.geometry.waiting[i]?.y, p[1]);
          c.near(`${name} waiting[${i}].z`, cfg.geometry.waiting[i]?.z, p[2]);
        });
      }
    }
    c.done();
    expect([docks, withBones, waiting]).toEqual([37, 42, 90]);
    expect(c.count).toBe(502);
  });

  it('GEN-C-E11: threat-command migrate-rules --to 2 on a gen.rules/1 build of the install equals the fresh gen.rules/2 import, file for file, byte for byte', async () => {
    const dirs: string[] = [];
    try {
      const inDir = mkdtempSync(join(tmpdir(), 'gen-econ-v1-'));
      const outDir = mkdtempSync(join(tmpdir(), 'gen-econ-v2-'));
      dirs.push(inDir, outDir);
      const source = await loadRulesSource(data.vfs, moduleRow);
      const v1 = buildRuleset(source, { text: await loadText(data.vfs, data.language), modules: moduleRow, generator: { name: 'gen-importer', version: 'econ-test' }, schema: 1 });
      expect([...v1.files.keys()]).not.toContain('crates');
      mkdirSync(join(inDir, 'zh-rules', 'rules'), { recursive: true });
      mkdirSync(join(inDir, 'zh-skin'), { recursive: true });
      for (const [kind, file] of v1.files) writeFileSync(join(inDir, 'zh-rules', 'rules', `${kind}.json`), stableJson(file));
      writeFileSync(join(inDir, 'zh-rules', 'provenance.json'), stableJson(v1.provenance));
      writeFileSync(join(inDir, 'zh-skin', 'unmapped.json'), stableJson(v1.skinUnmapped));
      // a v1 pack really is different: the M5 components keep config {} and the economy keys sit in gameData.unmapped
      const v1depot = (v1.files.get('objects')!.entries as unknown as ObjectEntryV2[]).find((o) => o.id === 'zh.AmericaSupplyCenter')!;
      expect(v1depot.components.find((x) => x.type === 'dock.supplyCenter')!.config).toEqual({});

      const log: string[] = [];
      expect(await runMigrate({ in: inDir, out: outDir, data: ZH!, base: BASE!, profile: 'stock', language: null, to: 2 }, (l) => log.push(l))).toBe(0);
      expect(log.some((l) => /no --data/.test(l))).toBe(false);
      // the fresh import's zh-skin/unmapped.json is what is left after the skin UI step (cameos and labels move to zh-skin/ui/*, a
      // product the migration does not write); the migration's equal is the same build before that step
      const preUi = buildRuleset(source, {
        text: await loadText(data.vfs, data.language), modules: moduleRow, generator: { name: 'gen-importer', version: 'econ-test' }, schema: 2,
        bones: await loadBones(data.vfs, data.language, [...boneModelsByObject(source, moduleRow).values()].flat()),
      });
      let compared = 0;
      for (const [path, text] of texts) {
        const want = path === 'zh-skin/unmapped.json' ? stableJson(preUi.skinUnmapped) : text;
        expect(readFileSync(join(outDir, path), 'utf8') === want, `${path} migrated equals fresh`).toBe(true);
        compared++;
      }
      expect(compared).toBe(13 + 2);
    } finally {
      for (const d of dirs) rmSync(d, { recursive: true, force: true });
    }
  }, 300_000);

  it('GEN-C-E12: without --data the migration differs from the fresh import only in geometry, ranks and crates, and says so', async () => {
    const inDir = mkdtempSync(join(tmpdir(), 'gen-econ-v1-'));
    const outDir = mkdtempSync(join(tmpdir(), 'gen-econ-v2-'));
    try {
      const source = await loadRulesSource(data.vfs, moduleRow);
      const v1 = buildRuleset(source, { text: await loadText(data.vfs, data.language), modules: moduleRow, generator: { name: 'gen-importer', version: 'econ-test' }, schema: 1 });
      mkdirSync(join(inDir, 'zh-rules', 'rules'), { recursive: true });
      mkdirSync(join(inDir, 'zh-skin'), { recursive: true });
      for (const [kind, file] of v1.files) writeFileSync(join(inDir, 'zh-rules', 'rules', `${kind}.json`), stableJson(file));
      writeFileSync(join(inDir, 'zh-rules', 'provenance.json'), stableJson(v1.provenance));
      writeFileSync(join(inDir, 'zh-skin', 'unmapped.json'), stableJson(v1.skinUnmapped));
      const log: string[] = [];
      expect(await runMigrate({ in: inDir, out: outDir, data: null, base: null, profile: 'stock', language: null, to: 2 }, (l) => log.push(l))).toBe(0);
      expect(log.filter((l) => l.startsWith('warning')).length).toBeGreaterThanOrEqual(2);
      const read = (kind: string): RulesFileV2 => JSON.parse(readFileSync(join(outDir, 'zh-rules', 'rules', `${kind}.json`), 'utf8')) as RulesFileV2;
      for (const kind of ['weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands', 'factions', 'objectCreationLists']) {
        expect(stableJson(read(kind)) === texts.get(`zh-rules/rules/${kind}.json`), kind).toBe(true);
      }
      expect(read('crates').entries).toEqual([]);
      expect((read('gameData').entries[0] as unknown as GameDataEntryV2).ranks).toEqual([]);
      // objects: identical once the geometry is blanked on both sides
      const blank = (f: RulesFileV2): string => JSON.stringify(f, (k, v) => (k === 'geometry' && v !== null && typeof v === 'object' && 'waiting' in v ? null : k === 'exitBone' ? null : k === 'exitPaths' ? [] : v));
      expect(blank(read('objects')) === blank(files.get('objects')!)).toBe(true);
    } finally {
      rmSync(inDir, { recursive: true, force: true });
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 300_000);

  it('GEN-C-E9b: a transport\'s exit paths and exit bone equal the bones read independently from the W3D (+- 0.001)', async () => {
    const c = new Compare();
    let containers = 0;
    let paths = 0;
    let pathBones = 0;
    let exitBones = 0;
    for (const [name, o] of oracle.objects) {
      if (o.reskin) continue;
      const mods = o.modules();
      const models = mods.filter((m) => m.type.startsWith('W3D')).map(restModel).filter((m): m is string => m !== undefined);
      const find = async (bone: string): Promise<[number, number, number] | undefined> => {
        for (const m of models) {
          const p = (await modelBones(data.vfs, m))?.get(bone);
          if (p) return p;
        }
        return undefined;
      };
      for (const m of mods.filter((x) => ['TransportContain', 'OverlordContain', 'HelixContain'].includes(x.type))) {
        const comp = object(`zh.${name}`).components.find((x) => x.key === m.tag);
        if (!comp) continue;
        containers++;
        const cfg = comp.config as { numberOfExitPaths: number; exitBone: { x: number; y: number; z: number } | null; exitPaths: { start: { x: number; y: number; z: number } | null; end: { x: number; y: number; z: number } | null }[] };
        const n = int(lastField(m.block, 'NumberOfExitPaths'), 1);
        c.eq(`${name} exitPaths length`, cfg.exitPaths.length, n);
        for (let i = 1; i <= n; i++) {
          const suffix = n > 1 ? String(i).padStart(2, '0') : '';
          for (const [field, bone] of [['start', `exitstart${suffix}`], ['end', `exitend${suffix}`]] as const) {
            paths++;
            const want = await find(bone);
            const got = cfg.exitPaths[i - 1]?.[field] ?? null;
            if (want === undefined) c.eq(`${name} exitPaths[${i - 1}].${field}`, got, null);
            else {
              pathBones++;
              c.near(`${name} exitPaths[${i - 1}].${field}.x`, got?.x, want[0]);
              c.near(`${name} exitPaths[${i - 1}].${field}.y`, got?.y, want[1]);
              c.near(`${name} exitPaths[${i - 1}].${field}.z`, got?.z, want[2]);
            }
          }
        }
        const boneName = word(lastField(m.block, 'ExitBone'));
        if (boneName === undefined) c.eq(`${name} exitBone`, cfg.exitBone, null);
        else {
          const want = await find(boneName.toLowerCase());
          if (want === undefined) c.eq(`${name} exitBone`, cfg.exitBone, null);
          else {
            exitBones++;
            c.near(`${name} exitBone.x`, cfg.exitBone?.x, want[0]);
            c.near(`${name} exitBone.y`, cfg.exitBone?.y, want[1]);
            c.near(`${name} exitBone.z`, cfg.exitBone?.z, want[2]);
          }
        }
      }
    }
    c.done();
    expect([containers, paths, pathBones, exitBones]).toEqual([96, 278, 164, 19]);
    expect(c.count).toBe(836);
  });

  it('GEN-C-E10: hand-typed spot values, read from the raw INI by eye', () => {
    const cfg = (id: string, type: string): Record<string, unknown> => object(id).components.find((x) => x.type === type)!.config as Record<string, unknown>;
    // USA supply center: nine approach positions, the first at the bone read from ABSupplyCT
    const usa = cfg('zh.AmericaSupplyCenter', 'dock.supplyCenter') as { numberApproachPositions: number; geometry: { waiting: { x: number; y: number }[]; action: { x: number } } };
    expect(usa.numberApproachPositions).toBe(9);
    expect(usa.geometry.waiting).toHaveLength(9);
    expect(usa.geometry.waiting[0]!.x).toBeCloseTo(67.609, 2);
    expect(usa.geometry.waiting[0]!.y).toBeCloseTo(-16.578, 2);
    expect(usa.geometry.action.x).toBeCloseTo(20.198, 2);
    // China supply center and the supply dock have no dock bones: a dynamic queue
    expect(cfg('zh.ChinaSupplyCenter', 'dock.supplyCenter')).toMatchObject({ numberApproachPositions: -1, geometry: { start: null, action: null, end: null, waiting: [] } });
    expect(cfg('zh.SupplyDock', 'dock.supplyWarehouse')).toMatchObject({ startingBoxes: 400, deleteWhenEmpty: false, numberApproachPositions: -1 });
    expect(cfg('zh.SupplyPileSmall', 'dock.supplyWarehouse')).toMatchObject({ startingBoxes: 50, deleteWhenEmpty: true });
    // trucks and the Chinook: the values the plan's truck-loop and Chinook-loop scenarios depend on
    expect(cfg('zh.ChinaVehicleSupplyTruck', 'ai.supplyTruck')).toMatchObject({ maxBoxes: 4, supplyCenterActionDelayMs: 400, supplyWarehouseActionDelayMs: 1000, supplyWarehouseScanDistance: 700 });
    expect(cfg('zh.AmericaVehicleChinook', 'ai.chinook')).toMatchObject({ maxBoxes: 8, supplyCenterActionDelayMs: 2900, supplyWarehouseActionDelayMs: 1200, upgradedSupplyBoost: 60, upgradedSupplyBoostUpgrade: 'zh.Upgrade_AmericaSupplyLines' });
    expect(cfg('zh.AmericaVehicleDozer', 'ai.dozer')).toMatchObject({ repairHealthPercentPerSecond: 2, boredTimeMs: 5000, boredRange: 150 });
    // the barracks pair: two Red Guards per queue entry, exited 300 ms apart
    expect(cfg('zh.ChinaBarracks', 'production')).toMatchObject({ quantityModifiers: [{ object: 'zh.ChinaInfantryRedguard', quantity: 2 }] });
    expect(cfg('zh.ChinaBarracks', 'productionExit.queue')).toMatchObject({ exitDelayMs: 300 });
    // power, radar, overcharge
    expect(cfg('zh.AmericaPowerPlant', 'powerPlant')).toEqual({ rodsExtendTimeMs: 600 });
    expect(cfg('zh.AmericaCommandCenter', 'radar')).toEqual({ radarExtendTimeMs: 4000 });
    expect(cfg('zh.ChinaPowerPlant', 'overcharge')).toEqual({ healthPercentToDrainPerSecond: 3, notAllowedWhenHealthBelowPercent: 0 });
    // the Chinook carries eight, exits one per 100 ms; the Overlord has one rider slot
    expect(cfg('zh.AmericaVehicleChinook', 'container.transport')).toMatchObject({ containMax: 8, exitDelayMs: 100 });
    expect(cfg('zh.ChinaTankOverlord', 'container.overlord')).toMatchObject({ containMax: 1 });
    // the elite and heroic auto-heal of a tank crew and the base regeneration of a barracks
    const heals = object('zh.AmericaTankCrusader').components.filter((x) => x.type === 'autoHeal');
    expect(heals.length).toBeGreaterThan(0);
    expect(object('zh.AmericaBarracks').components.some((x) => x.type === 'baseRegenerate')).toBe(true);
    // the GameData economy
    const gd = files.get('gameData')!.entries[0] as unknown as GameDataEntryV2;
    expect(gd).toMatchObject({ valuePerSupplyBox: 75, buildSpeed: 1, minDistFromEdgeOfMapForBuild: 30, supplyBuildBorder: 20, minLowEnergyProductionSpeed: 0.5, maxLowEnergyProductionSpeed: 0.8, sellPercentage: 50 });
    expect(gd.ranks.map((r) => r.skillPointsNeeded)).toEqual([0, 800, 1500, 2500, 5000]);
    expect(gd.ranks.map((r) => r.sciencePurchasePointsGranted)).toEqual([1, 1, 1, 1, 3]);
    const elite = (files.get('crates')!.entries as unknown as CrateEntryV2[]).find((x) => x.id === 'zh.EliteTankCrateData')!;
    expect(elite).toMatchObject({ creationChance: 0.75, veterancyLevel: 'elite', crates: [{ object: 'zh.1000DollarCrate', weight: 0.75 }, { object: 'zh.SmallLevelUpCrate', weight: 0.25 }] });
  });
});
