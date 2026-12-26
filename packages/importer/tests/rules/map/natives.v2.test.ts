// gen.rules/2 natives outside the component configs (Milestone 5 plan 7 items 2, 4 and 5): object natives, the economy keys and
// ranks of gameData, the `crates` kind and the object creation list steps. Hand-written blocks, literal expectations.
import { parseIni } from '@threat-command/formats';
import { describe, expect, it } from 'vitest';
import type { CrateEntryV2, GameDataEntryV2, ObjectCreationListEntryV2, ObjectEntryV2 } from '@threat-command/packs';
import { MODULE_MAP } from '../../../src/rules/moduleMap';
import { MAPPERS } from '../../../src/rules/map/index';
import { createTestCursor, entryFrom, makeCtx, runMapper } from './helpers';

const IDS = { object: ['Tank', 'Crate1'], weapon: ['Gun'], science: ['SCIENCE_Rank1', 'SCIENCE_GLA'] };

describe('object natives (gen.rules/2)', () => {
  const obj = (body: string) => runMapper<ObjectEntryV2>('object', `Object O\n${body}\nEnd\n`, { rulesSchema: 2, modules: MODULE_MAP });

  it('constructor values when absent: rally-point completion, no limits, no fence, no skill points', () => {
    const { entry } = obj('');
    expect([entry.buildCompletion, entry.isForbidden, entry.isPrerequisite, entry.isBridge, entry.factoryExitWidth, entry.factoryExtraBibWidth]).toEqual(['appearsAtRallyPoint', false, false, false, 0, 0]);
    expect([entry.maxSimultaneousOfType, entry.maxSimultaneousBySuperweaponRule, entry.maxSimultaneousLinkKey, entry.fence, entry.skillPointValue, entry.enterGuard, entry.hijackGuard])
      .toEqual([0, false, null, null, null, false, false]);
  });

  it('every key of the plan: exit lanes, limits with a link key, fence, skill points, guards', () => {
    const { entry, unaccounted } = obj(`BuildCompletion = PLACED_BY_PLAYER
      IsForbidden = Yes
      IsPrerequisite = Yes
      IsBridge = Yes
      FactoryExitWidth = 63
      FactoryExtraBibWidth = 5.5
      MaxSimultaneousOfType = 1
      MaxSimultaneousLinkKey = Superweapon
      FenceWidth = 19
      FenceXOffset = 2
      SkillPointValue = 10 20 30 40
      EnterGuard = Yes
      HijackGuard = Yes`);
    expect(entry).toMatchObject({
      buildCompletion: 'placedByPlayer', isForbidden: true, isPrerequisite: true, isBridge: true, factoryExitWidth: 63, factoryExtraBibWidth: 5.5,
      maxSimultaneousOfType: 1, maxSimultaneousBySuperweaponRule: false, maxSimultaneousLinkKey: 'Superweapon', fence: { width: 19, xOffset: 2 },
      skillPointValue: [10, 20, 30, 40], enterGuard: true, hijackGuard: true,
    });
    expect(entry.unmapped).toEqual([]);
    expect(unaccounted).toEqual([]);
  });

  it('MaxSimultaneousOfType = DeterminedBySuperweaponRestriction stores 0 and sets the flag, as the game does', () => {
    const { entry } = obj('MaxSimultaneousOfType = DeterminedBySuperweaponRestriction');
    expect([entry.maxSimultaneousOfType, entry.maxSimultaneousBySuperweaponRule]).toEqual([0, true]);
  });

  it('a limit outside 0..65535 and a short SkillPointValue are errors that keep the defaults', () => {
    const r = obj('MaxSimultaneousOfType = 70000\nSkillPointValue = 1 2 3');
    expect(r.entry.maxSimultaneousOfType).toBe(0);
    expect(r.entry.skillPointValue).toBeNull();
    expect(r.diags.filter((d) => d.severity === 'error').map((d) => d.code)).toEqual(['bad-value', 'bad-value']);
  });

  it('a fence with only an offset is still a fence (width 0); the natives sit between the sets and the components', () => {
    const { entry } = obj('FenceXOffset = 3');
    expect(entry.fence).toEqual({ width: 0, xOffset: 3 });
    const keys = Object.keys(entry);
    expect(keys.indexOf('locomotorSets')).toBeLessThan(keys.indexOf('buildCompletion'));
    expect(keys.indexOf('hijackGuard')).toBeLessThan(keys.indexOf('components'));
    expect(keys.slice(-2)).toEqual(['components', 'unmapped']);
  });

  it('schema 1 leaves the keys in unmapped, as before', () => {
    const r = runMapper<{ unmapped: string[]; buildCompletion?: unknown }>('object', 'Object O\nFactoryExitWidth = 63\nEnd\n', { rulesSchema: 1, modules: MODULE_MAP });
    expect(r.entry.unmapped).toEqual(['FactoryExitWidth 63']);
    expect(r.entry.buildCompletion).toBeUndefined();
  });
});

describe('gameData economy and ranks', () => {
  const gd = (body: string) => runMapper<GameDataEntryV2>('gameData', `GameData\n${body}\nEnd\n`, { rulesSchema: 2 });

  it('the stock economy keys, in the INI units (percents stay percents)', () => {
    const { entry, unaccounted } = gd(`ValuePerSupplyBox = 75
      BuildSpeed = 1.0
      MinDistFromEdgeOfMapForBuild = 30.0
      SupplyBuildBorder = 20.0
      AllowedHeightVariationForBuilding = 10.0
      MinLowEnergyProductionSpeed = 0.5
      MaxLowEnergyProductionSpeed = 0.8
      LowEnergyPenaltyModifier = 1.0
      MultipleFactory = 0.8
      RefundPercent = 50.0%
      SellPercentage = 50%`);
    expect(entry).toMatchObject({
      valuePerSupplyBox: 75, buildSpeed: 1, minDistFromEdgeOfMapForBuild: 30, supplyBuildBorder: 20, allowedHeightVariationForBuilding: 10,
      minLowEnergyProductionSpeed: 0.5, maxLowEnergyProductionSpeed: 0.8, lowEnergyPenaltyModifier: 1, multipleFactory: 0.8, refundPercent: 50, sellPercentage: 50, ranks: [],
    });
    expect(entry.unmapped).toEqual([]);
    expect(unaccounted).toEqual([]);
  });

  it("GlobalData's constructor values when a key is absent (100 per box, selling returns everything)", () => {
    const { entry } = gd('');
    expect([entry.valuePerSupplyBox, entry.buildSpeed, entry.sellPercentage, entry.refundPercent, entry.multipleFactory]).toEqual([100, 0, 100, 0, 0]);
  });

  it('schema 1 keeps the economy keys in unmapped and has no ranks', () => {
    const r = runMapper<{ unmapped: string[]; ranks?: unknown }>('gameData', 'GameData\nBuildSpeed = 1.0\nEnd\n', { rulesSchema: 1 });
    expect(r.entry.unmapped).toEqual(['BuildSpeed 1.0']);
    expect(r.entry.ranks).toBeUndefined();
  });

  /** `Rank N` blocks are top-level blocks of Rank.ini that the loader attaches to the GameData entry as nested blocks. */
  function withRanks(rankIni: string) {
    const entry = entryFrom('gameData', 'GameData\nEnd\n');
    const doc = parseIni(rankIni, 'data/ini/rank.ini');
    const full = { ...entry, blocks: doc.blocks.map((b) => ({ node: b, file: 'data/ini/rank.ini' })) };
    const c = makeCtx({ ids: IDS, rulesSchema: 2 });
    const t = createTestCursor(full, c.ctx.modules);
    const mapped = MAPPERS.gameData(t.cursor, c.ctx);
    return { entry: mapped.entry as GameDataEntryV2, skin: mapped.skin, diags: c.diags, unaccounted: t.unaccounted() };
  }

  it('Rank.ini blocks become ranks[]: skill points, granted sciences, purchase points; RankName goes to the skin', () => {
    const r = withRanks([
      'Rank 1', '  RankName = INI:RankLevel1', '  SkillPointsNeeded = 0', '  SciencesGranted = SCIENCE_Rank1', '  SciencePurchasePointsGranted = 1', 'End',
      'Rank 2', '  SkillPointsNeeded = 800', '  SciencesGranted = SCIENCE_Rank1 SCIENCE_GLA', '  SciencePurchasePointsGranted = 3', 'End',
    ].join('\n') + '\n');
    expect(r.entry.ranks).toEqual([
      { level: 1, skillPointsNeeded: 0, sciencesGranted: ['zh.SCIENCE_Rank1'], sciencePurchasePointsGranted: 1 },
      { level: 2, skillPointsNeeded: 800, sciencesGranted: ['zh.SCIENCE_Rank1', 'zh.SCIENCE_GLA'], sciencePurchasePointsGranted: 3 },
    ]);
    expect(r.skin).toEqual([{ block: 'Rank 1', entries: ['RankName INI:RankLevel1'] }]);
    expect(r.entry.unmapped).toEqual([]);
    expect(r.unaccounted).toEqual([]);
    expect(r.diags).toEqual([]);
  });

  it('ranks out of order are an error (EA: "Ranks must increase monotonically"); the list stays numbered 1, 2, ...', () => {
    const r = withRanks('Rank 2\n  SkillPointsNeeded = 5\nEnd\n');
    expect(r.entry.ranks.map((x) => x.level)).toEqual([1]);
    expect(r.diags.filter((d) => d.severity === 'error').map((d) => d.code)).toEqual(['bad-value']);
  });

  it('a rank key nobody maps stays verbatim under the rank\'s header', () => {
    const r = withRanks('Rank 1\n  Mystery = 1\nEnd\n');
    expect(r.entry.unmapped).toEqual([{ block: 'Rank 1', entries: ['Mystery 1'] }]);
  });
});

describe('CrateData', () => {
  const crate = (body: string) => runMapper<CrateEntryV2>('crateData', `CrateData C\n${body}\nEnd\n`, { rulesSchema: 2, ids: IDS });

  it('the EliteTankCrateData shape: chance, victim veterancy and a weighted list', () => {
    const { entry, unaccounted } = crate('CreationChance = .75\nVeterancyLevel = ELITE\nCrateObject = Crate1 .75\nCrateObject = Tank .25');
    expect(entry).toEqual({
      id: 'zh.C', creationChance: 0.75, veterancyLevel: 'elite', killedByType: [], killerScience: null, ownedByMaker: false,
      crates: [{ object: 'zh.Crate1', weight: 0.75 }, { object: 'zh.Tank', weight: 0.25 }], unmapped: [],
    });
    expect(unaccounted).toEqual([]);
  });

  it('the salvage shape: killer kind, killer science, owner flag', () => {
    const { entry } = crate('CreationChance = 1.0\nKilledByType = SALVAGER\nKillerScience = SCIENCE_GLA\nOwnedByMaker = Yes\nCrateObject = Crate1 1.0');
    expect(entry).toMatchObject({ creationChance: 1, veterancyLevel: null, killedByType: ['salvager'], killerScience: 'zh.SCIENCE_GLA', ownedByMaker: true });
  });

  it('CreationChance defaults to 0 (the only mandatory condition); a bad weight is an error that drops the entry', () => {
    const r = crate('CrateObject = Crate1 lots');
    expect(r.entry.creationChance).toBe(0);
    expect(r.entry.crates).toEqual([]);
    expect(r.diags.filter((d) => d.severity === 'error').map((d) => d.code)).toEqual(['bad-value']);
  });
});

describe('object creation list steps', () => {
  const ocl = (body: string) => runMapper<ObjectCreationListEntryV2>('objectCreationList', `ObjectCreationList OCL_T\n${body}\nEnd\n`, { rulesSchema: 2, ids: IDS });

  it('CreateObject: every key the sim reads, with the game\'s constructor values for the rest', () => {
    const { entry, unaccounted } = ocl(`CreateObject
      ObjectNames = Tank
      Count = 3
      Disposition = SEND_IT_FLYING
      DispositionIntensity = 2.5
      Offset = X:1 Y:-2 Z:3
      MinHealth = 10%
      MaxHealth = 50%
      MinLifetime = 1000
      MaxLifetime = 2000
      ContainInsideSourceObject = Yes
      InheritsVeterancy = Yes
      SkipIfSignificantlyAirborne = Yes
      RequiresLivePlayer = Yes
      PreserveLayer = No
      InvulnerableTime = 3000
      SpreadFormation = Yes
      MinForceMagnitude = 5
      MaxForceMagnitude = 8
      MinForcePitch = 20
      MaxForcePitch = 60
      SpinRate = 90
      OrientInForceDirection = Yes
      MinDistanceAFormation = 1
      MinDistanceBFormation = 2
      MaxDistanceFormation = 9
      IgnorePrimaryObstacle = Yes
      DiesOnBadLand = Yes
    End`);
    expect(entry.steps).toEqual([{
      kind: 'createObject', objects: ['zh.Tank'], count: 3, disposition: ['sendItFlying'], dispositionIntensity: 2.5, offset: { x: 1, y: -2, z: 3 },
      minHealthPercent: 10, maxHealthPercent: 50, minLifetimeMs: 1000, maxLifetimeMs: 2000, containInsideSourceObject: true, inheritsVeterancy: true,
      skipIfSignificantlyAirborne: true, requiresLivePlayer: true, preserveLayer: false, invulnerableTimeMs: 3000, spreadFormation: true,
      force: { minMagnitude: 5, maxMagnitude: 8, minPitchDeg: 20, maxPitchDeg: 60 }, spinRateDegPerSec: 90, yawRateDegPerSec: -1, rollRateDegPerSec: -1, pitchRateDegPerSec: -1,
      orientInForceDirection: true, formation: { minDistanceA: 1, minDistanceB: 2, maxDistance: 9 }, putInContainer: null, ignorePrimaryObstacle: true, diesOnBadLand: true,
    }]);
    expect(entry.unmapped).toEqual([]);
    expect(unaccounted).toEqual([]);
  });

  it('CreateObject defaults: one object, aligned to the ground, full health, layer preserved', () => {
    const { entry } = ocl('CreateObject\nObjectNames = Tank\nEnd');
    expect(entry.steps[0]).toMatchObject({
      count: 1, disposition: ['onGroundAligned'], dispositionIntensity: 0, offset: { x: 0, y: 0, z: 0 }, minHealthPercent: 100, maxHealthPercent: 100,
      preserveLayer: true, containInsideSourceObject: false, spinRateDegPerSec: -1,
    });
  });

  it('ObjectNames keeps the 1st, 3rd, 5th ... token (EA reads and drops every second one); dead names are dropped with a warning', () => {
    const r = ocl('CreateObject\nObjectNames = Tank Crate1 Tank Gone\nEnd');
    expect((r.entry.steps[0] as { objects: string[] }).objects).toEqual(['zh.Tank', 'zh.Tank']);
    const dead = ocl('CreateObject\nObjectNames = Gone\nEnd');
    expect((dead.entry.steps[0] as { objects: string[] }).objects).toEqual([]);
    expect(dead.diags.map((d) => d.code)).toEqual(['dead-ref']);
    expect(dead.unresolved).toEqual([]);
  });

  it('Disposition is a bit list that a plain list replaces and +/- modifies', () => {
    expect((ocl('CreateObject\nObjectNames = Tank\nDisposition = LIKE_EXISTING INHERIT_VELOCITY\nEnd').entry.steps[0] as { disposition: string[] }).disposition).toEqual(['likeExisting', 'inheritVelocity']);
    expect((ocl('CreateObject\nObjectNames = Tank\nDisposition = +SEND_IT_UP\nEnd').entry.steps[0] as { disposition: string[] }).disposition).toEqual(['onGroundAligned', 'sendItUp']);
  });

  it('FireWeapon, ApplyRandomForce and Attack; steps keep source order', () => {
    const { entry } = ocl(`FireWeapon
      Weapon = Gun
    End
    ApplyRandomForce
      SpinRate = 120
      MinForceMagnitude = 60
      MaxForceMagnitude = 100
      MinForcePitch = 70
      MaxForcePitch = 90
    End
    Attack
      WeaponSlot = SECONDARY
      NumberOfShots = 9
      DeliveryDecalRadius = 200
    End`);
    expect(entry.steps).toEqual([
      { kind: 'fireWeapon', weapon: 'zh.Gun' },
      { kind: 'applyRandomForce', spinRate: 120, minForce: 60, maxForce: 100, minPitchDeg: 70, maxPitchDeg: 90 },
      { kind: 'attack', numberOfShots: 9, weaponSlot: 'secondary', deliveryDecalRadius: 200 },
    ]);
  });

  it('debris goes whole to the skin, a payload delivery stays in unmapped, presentation keys of a step go to the skin, in source order', () => {
    const r = ocl(`CreateDebris
      ModelNames = Chunk
      Mass = 30
    End
    DeliverPayload
      Transport = Plane
    End
    CreateObject
      ObjectNames = Tank
      ParticleSystem = Smoke
      FadeIn = Yes
      ExtraBounciness = 0.5
    End
    Attack
      DeliveryDecal
        Texture = T
      End
    End`);
    expect(r.entry.steps.map((s) => s.kind)).toEqual(['createObject', 'attack']);
    expect(r.entry.unmapped).toEqual([{ block: 'DeliverPayload', entries: ['Transport Plane'] }, { block: 'CreateObject', entries: ['ExtraBounciness 0.5'] }]);
    expect(r.skin).toEqual([
      { block: 'CreateDebris', entries: ['ModelNames Chunk', 'Mass 30'] },
      { block: 'CreateObject', entries: ['ParticleSystem Smoke', 'FadeIn Yes'] },
      { block: 'Attack', entries: [{ block: 'DeliveryDecal', entries: ['Texture T'] }] },
    ]);
    expect(r.unaccounted).toEqual([]);
  });

  it('schema 1 keeps every nugget in unmapped, debris included', () => {
    const r = runMapper<{ unmapped: unknown[] }>('objectCreationList', 'ObjectCreationList X\nCreateDebris\nMass = 1\nEnd\nEnd\n', { rulesSchema: 1 });
    expect(r.entry.unmapped).toEqual([{ block: 'CreateDebris', entries: ['Mass 1'] }]);
    expect(r.skin).toEqual([]);
  });
});
