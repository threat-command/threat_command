// gen.rules/2 component config mappers (Milestone 5 plan 7 item 3, WP-C acceptance 1): every one of the 43 M5 component types has
// a hand-written block here with a literal expected config, and the keys a mapper consumes leave `unmapped` (mutation 22: a
// mapper that leaves `MaxBoxes` in `unmapped` fails the supply truck test below).
import { describe, expect, it } from 'vitest';
import type { ObjectEntryV2 } from '@threat-command/packs';
import { SIM_COMPONENT_TYPES, SIM_COMPONENT_TYPES_V2, validateComponentConfigV2 } from '@threat-command/packs/sim';
import type { BoneLookup } from '../../../src/rules/contracts';
import { COMPONENT_MAPPERS, COMPONENT_MAPPERS_V2, componentMapperForSchema } from '../../../src/rules/map/components/index';
import { MODULE_MAP } from '../../../src/rules/moduleMap';
import { runMapper } from './helpers';

const IDS = {
  object: ['Tank', 'Rifleman', 'Chinook', 'Crate1', 'Hulk'],
  upgrade: ['Upgrade_A', 'Upgrade_B', 'Upgrade_C', 'Upgrade_AmericaSupplyLines'],
  objectCreationList: ['OCL_X'], crateData: ['CrateA', 'CrateB'], science: ['SCIENCE_X'], commandSet: ['CS1', 'CS2'], specialPower: ['SpecialPowerP'],
};
const BONES: BoneLookup = (model) =>
  model === 'dockmodel'
    ? new Map([
      ['dockstart', { x: 1, y: 2, z: 3 }], ['dockaction', { x: 4, y: 5, z: 6 }], ['dockend', { x: 7, y: 8, z: 9 }],
      ['dockwaiting01', { x: 10, y: 11, z: 12 }], ['dockwaiting02', { x: 13, y: 14, z: 15 }],
      ['hatch', { x: -1, y: -2, z: -3 }],
      ['exitstart01', { x: 20, y: 1, z: 0 }], ['exitend01', { x: 40, y: 1, z: 0 }], ['exitstart03', { x: 20, y: 3, z: 0 }], ['exitend03', { x: 40, y: 3, z: 0 }],
    ])
    : undefined;
const DRAW = 'Draw = W3DModelDraw ModuleTag_Draw\nDefaultConditionState\nModel = DockModel\nEnd\nEnd\n';
const run = (body: string, bones: BoneLookup | null = BONES) =>
  runMapper<ObjectEntryV2>('object', `Object T\n${DRAW}${body}\nEnd\n`, { modules: MODULE_MAP, ids: IDS, rulesSchema: 2, ...(bones ? { bones } : {}) });
const one = (body: string, bones: BoneLookup | null = BONES) => {
  const r = run(body, bones);
  const components = r.entry.components.filter((c) => c.type !== 'renderer.model');
  expect(components).toHaveLength(1);
  return { ...r, c: components[0]!, errors: r.diags.filter((d) => d.severity === 'error') };
};

describe('the M5 mapper table', () => {
  it('is exactly the 43 types of simComponentsV2 and shares none with the M4 table', () => {
    expect(Object.keys(COMPONENT_MAPPERS_V2).sort()).toEqual([...SIM_COMPONENT_TYPES_V2].sort());
    for (const t of SIM_COMPONENT_TYPES_V2) expect(Object.keys(COMPONENT_MAPPERS).includes(t), t).toBe(false);
    expect(SIM_COMPONENT_TYPES_V2).toHaveLength(43);
  });
  it('schema 2 adds the M5 set to the M4 set; schema 1 does not know the M5 types', () => {
    for (const t of SIM_COMPONENT_TYPES_V2) {
      expect(componentMapperForSchema(t, 2), t).toBeDefined();
      expect(componentMapperForSchema(t, 1), t).toBeUndefined();
    }
    for (const t of SIM_COMPONENT_TYPES.filter((x) => !x.startsWith('body.'))) expect(componentMapperForSchema(t, 2), t).toBe(componentMapperForSchema(t, 1));
  });
  it('every M5 type is a row of the module map with domain rules', () => {
    for (const t of SIM_COMPONENT_TYPES_V2) {
      const rows = MODULE_MAP.filter((r) => r.type === t);
      expect(rows.length, t).toBe(1);
      expect(rows[0]!.domain, t).toBe('rules');
    }
  });

  for (const type of SIM_COMPONENT_TYPES_V2) {
    it(`${type}: an empty module maps to a complete config (constructor defaults) that validates, leaving nothing behind`, () => {
      const zh = MODULE_MAP.find((r) => r.type === type)!.zh;
      const { c, unaccounted, errors } = one(`Behavior = ${zh} ModuleTag_B\nEnd`);
      expect(c.type).toBe(type);
      expect(validateComponentConfigV2(type, c.config)).toEqual({ ok: true, errors: [] });
      expect(c.unmapped).toEqual([]);
      expect(unaccounted).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

describe('production and exits', () => {
  it('ProductionUpdate: MaxQueueEntries defaults to 9, as in EA ProductionUpdateModuleData (ProductionUpdate.cpp:109), not 1 (playtest: queue limit)', () => {
    const { c } = one('Behavior = ProductionUpdate ModuleTag_P\nEnd');
    expect((c.config as { maxQueueEntries: number }).maxQueueEntries).toBe(9);
  });

  it('ProductionUpdate: doors, quantity modifiers (count defaults to 1), queue size and the processed disabled types', () => {
    const { c } = one(`Behavior = ProductionUpdate ModuleTag_P
      MaxQueueEntries = 5
      NumDoorAnimations = 4
      DoorOpeningTime = 2000
      DoorWaitOpenTime = 3000
      DoorCloseTime = 2500
      ConstructionCompleteDuration = 1000
      QuantityModifier = Rifleman 2
      QuantityModifier = Tank
      DisabledTypesToProcess = DISABLED_HELD DISABLED_UNDERPOWERED
    End`);
    expect(c.config).toEqual({
      maxQueueEntries: 5, numDoorAnimations: 4, doorOpeningTimeMs: 2000, doorWaitOpenTimeMs: 3000, doorCloseTimeMs: 2500, constructionCompleteDurationMs: 1000,
      quantityModifiers: [{ object: 'zh.Rifleman', quantity: 2 }, { object: 'zh.Tank', quantity: 1 }], disabledTypesToProcess: ['held', 'underpowered'],
    });
    expect(c.unmapped).toEqual([]);
  });

  it('the three exits read UnitCreatePoint and NaturalRallyPoint as X:n Y:n Z:n', () => {
    const d = one('Behavior = DefaultProductionExitUpdate ModuleTag_E\nUnitCreatePoint = X:-18.0 Y: 35.0 Z:0.0\nNaturalRallyPoint = X: 60.0 Y: 35.0 Z:0.0\nUseSpawnRallyPoint = Yes\nEnd');
    expect(d.c.config).toEqual({ unitCreatePoint: { x: -18, y: 35, z: 0 }, naturalRallyPoint: { x: 60, y: 35, z: 0 }, useSpawnRallyPoint: true });
    const q = one('Behavior = QueueProductionExitUpdate ModuleTag_E\nUnitCreatePoint = X:0 Y:-25 Z:0\nNaturalRallyPoint = X:36 Y:-25 Z:0\nExitDelay = 300\nInitialBurst = 2\nAllowAirborneCreation = Yes\nEnd');
    expect(q.c.config).toEqual({ unitCreatePoint: { x: 0, y: -25, z: 0 }, naturalRallyPoint: { x: 36, y: -25, z: 0 }, exitDelayMs: 300, initialBurst: 2, allowAirborneCreation: true });
    const s = one('Behavior = SupplyCenterProductionExitUpdate ModuleTag_E\nNaturalRallyPoint = X:44 Y:0 Z:0\nGrantTemporaryStealth = 5000\nEnd');
    expect(s.c.config).toEqual({ unitCreatePoint: { x: 0, y: 0, z: 0 }, naturalRallyPoint: { x: 44, y: 0, z: 0 }, grantTemporaryStealthMs: 5000 });
    expect([d, q, s].map((r) => r.c.unmapped)).toEqual([[], [], []]);
  });

  it('a malformed coordinate is an error and the default is kept', () => {
    const r = one('Behavior = DefaultProductionExitUpdate ModuleTag_E\nUnitCreatePoint = X:1 Y:2\nEnd');
    expect(r.errors.map((e) => e.code)).toEqual(['bad-value']);
    expect((r.c.config as { unitCreatePoint: unknown }).unitCreatePoint).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe('AI: dozer, supply truck, Chinook', () => {
  it('DozerAIUpdate adds the repair rate (a percent), bored time and range to the AIUpdate fields', () => {
    const { c } = one('Behavior = DozerAIUpdate ModuleTag_D\nRepairHealthPercentPerSecond = 2%\nBoredTime = 5000\nBoredRange = 150\nAutoAcquireEnemiesWhenIdle = Yes\nEnd');
    expect(c.config).toMatchObject({ repairHealthPercentPerSecond: 2, boredTimeMs: 5000, boredRange: 150, autoAcquire: { whenIdle: true }, turrets: [] });
    expect(c.unmapped).toEqual([]);
  });

  it('SupplyTruckAIUpdate: MaxBoxes, the two action delays and the scan distance are native (mutation 22); the depleted voice stays verbatim', () => {
    const { c } = one('Behavior = SupplyTruckAIUpdate ModuleTag_S\nMaxBoxes = 4\nSupplyCenterActionDelay = 400\nSupplyWarehouseActionDelay = 1000\nSupplyWarehouseScanDistance = 700\nSuppliesDepletedVoice = V\nEnd');
    expect(c.config).toMatchObject({ maxBoxes: 4, supplyCenterActionDelayMs: 400, supplyWarehouseActionDelayMs: 1000, supplyWarehouseScanDistance: 700 });
    expect(c.unmapped).toEqual([{ block: 'Behavior SupplyTruckAIUpdate ModuleTag_S', entries: ['SuppliesDepletedVoice V'] }]);
  });

  it('SupplyTruckAIUpdate constructor defaults: no boxes, no delays, a scan distance of 100', () => {
    const { c } = one('Behavior = SupplyTruckAIUpdate ModuleTag_S\nEnd');
    expect(c.config).toMatchObject({ maxBoxes: 0, supplyCenterActionDelayMs: 0, supplyWarehouseActionDelayMs: 0, supplyWarehouseScanDistance: 100 });
  });

  it('ChinookAIUpdate: the truck fields, UpgradedSupplyBoost, and the hard-coded supply-lines upgrade as a field; ropes stay verbatim', () => {
    const { c } = one('Behavior = ChinookAIUpdate ModuleTag_C\nMaxBoxes = 8\nSupplyCenterActionDelay = 2900\nSupplyWarehouseActionDelay = 1200\nSupplyWarehouseScanDistance = 700\nUpgradedSupplyBoost = 60\nNumRopes = 4\nEnd');
    expect(c.config).toMatchObject({ maxBoxes: 8, supplyCenterActionDelayMs: 2900, supplyWarehouseActionDelayMs: 1200, upgradedSupplyBoost: 60, upgradedSupplyBoostUpgrade: 'zh.Upgrade_AmericaSupplyLines' });
    expect(c.unmapped).toEqual([{ block: 'Behavior ChinookAIUpdate ModuleTag_C', entries: ['NumRopes 4'] }]);
  });

  it('ChinookAIUpdate names no supply-lines upgrade when the ruleset has none', () => {
    const r = runMapper<ObjectEntryV2>('object', 'Object T\nBehavior = ChinookAIUpdate ModuleTag_C\nUpgradedSupplyBoost = 60\nEnd\nEnd\n', { modules: MODULE_MAP, rulesSchema: 2 });
    expect((r.entry.components[0]!.config as { upgradedSupplyBoostUpgrade: unknown }).upgradedSupplyBoostUpgrade).toBeNull();
  });
});

describe('docks (bones of the default model, plan 3.5 and decision M5-D2)', () => {
  it('SupplyCenterDockUpdate reads DockStart, DockAction, DockEnd and as many DockWaiting bones as NumberApproachPositions', () => {
    const { c } = one('Behavior = SupplyCenterDockUpdate ModuleTag_D\nNumberApproachPositions = 2\nAllowsPassthrough = No\nGrantTemporaryStealth = 100\nEnd');
    expect(c.config).toEqual({
      numberApproachPositions: 2, allowsPassthrough: false, grantTemporaryStealthMs: 100,
      geometry: { start: { x: 1, y: 2, z: 3 }, action: { x: 4, y: 5, z: 6 }, end: { x: 7, y: 8, z: 9 }, waiting: [{ x: 10, y: 11, z: 12 }, { x: 13, y: 14, z: 15 }] },
    });
    expect(c.unmapped).toEqual([]);
  });

  it('a dynamic dock (NumberApproachPositions -1) has no waiting bones; a model without dock bones gives null points, not a null geometry', () => {
    const dynamic = one('Behavior = SupplyWarehouseDockUpdate ModuleTag_D\nNumberApproachPositions = -1\nStartingBoxes = 400\nDeleteWhenEmpty = Yes\nEnd');
    expect(dynamic.c.config).toMatchObject({ numberApproachPositions: -1, startingBoxes: 400, deleteWhenEmpty: true, allowsPassthrough: true });
    expect((dynamic.c.config as { geometry: { waiting: unknown[]; start: unknown } }).geometry.waiting).toEqual([]);
    const bare = runMapper<ObjectEntryV2>('object', 'Object T\nDraw = W3DModelDraw ModuleTag_Draw\nDefaultConditionState\nModel = Bare\nEnd\nEnd\nBehavior = SupplyCenterDockUpdate ModuleTag_D\nNumberApproachPositions = 9\nEnd\nEnd\n',
      { modules: MODULE_MAP, rulesSchema: 2, bones: () => new Map() });
    expect(bare.entry.components.find((x) => x.type === 'dock.supplyCenter')!.config).toMatchObject({ geometry: { start: null, action: null, end: null, waiting: [] } });
  });

  it('without a bone lookup the geometry is null', () => {
    const { c } = one('Behavior = SupplyCenterDockUpdate ModuleTag_D\nNumberApproachPositions = 2\nEnd', null);
    expect((c.config as { geometry: unknown }).geometry).toBeNull();
  });

  it('RepairDockUpdate: TimeForFullHeal (a duration) and the shared dock keys', () => {
    const { c } = one('Behavior = RepairDockUpdate ModuleTag_D\nTimeForFullHeal = 5000\nNumberApproachPositions = 5\nEnd');
    expect(c.config).toMatchObject({ timeForFullHealMs: 5000, numberApproachPositions: 5 });
  });
});

describe('create modules, power and radar', () => {
  it('GrantUpgradeCreate: the upgrade as a reference and the exempt statuses', () => {
    const { c } = one('Behavior = GrantUpgradeCreate ModuleTag_G\nUpgradeToGrant = Upgrade_A\nExemptStatus = UNDER_CONSTRUCTION\nEnd');
    expect(c.config).toEqual({ upgradeToGrant: 'zh.Upgrade_A', exemptStatus: ['underConstruction'] });
  });
  it('PowerPlantUpdate, OverchargeBehavior and RadarUpdate', () => {
    expect(one('Behavior = PowerPlantUpdate ModuleTag_P\nRodsExtendTime = 600\nEnd').c.config).toEqual({ rodsExtendTimeMs: 600 });
    expect(one('Behavior = OverchargeBehavior ModuleTag_O\nHealthPercentToDrainPerSecond = 3%\nNotAllowedWhenHealthBelowPercent = 10%\nEnd').c.config)
      .toEqual({ healthPercentToDrainPerSecond: 3, notAllowedWhenHealthBelowPercent: 10 });
    expect(one('Behavior = RadarUpdate ModuleTag_R\nRadarExtendTime = 4000\nEnd').c.config).toEqual({ radarExtendTimeMs: 4000 });
  });
});

describe('the 15 upgrade modules', () => {
  const MUX = 'TriggeredBy = Upgrade_A Upgrade_B\nConflictsWith = Upgrade_C\nRemovesUpgrades = Upgrade_C\nRequiresAllTriggers = Yes';
  const MUX_CFG = { triggeredBy: ['zh.Upgrade_A', 'zh.Upgrade_B'], conflictsWith: ['zh.Upgrade_C'], removesUpgrades: ['zh.Upgrade_C'], requiresAllTriggers: true };
  const cases: [string, string, string, object][] = [
    ['upgrade.armorSet', 'ArmorUpgrade', '', {}],
    ['upgrade.weaponSet', 'WeaponSetUpgrade', '', {}],
    ['upgrade.locomotorSet', 'LocomotorSetUpgrade', '', {}],
    ['upgrade.weaponBonus', 'WeaponBonusUpgrade', '', {}],
    ['upgrade.passengersFire', 'PassengersFireUpgrade', '', {}],
    ['upgrade.powerPlant', 'PowerPlantUpgrade', '', {}],
    ['upgrade.commandSet', 'CommandSetUpgrade', 'CommandSet = CS1\nCommandSetAlt = CS2\nTriggerAlt = Upgrade_B', { commandSet: 'zh.CS1', commandSetAlt: 'zh.CS2', triggerAlt: 'zh.Upgrade_B' }],
    ['upgrade.maxHealth', 'MaxHealthUpgrade', 'AddMaxHealth = 100.0\nChangeType = ADD_CURRENT_HEALTH_TOO', { addMaxHealth: 100, changeType: 'addCurrent' }],
    ['upgrade.experienceScalar', 'ExperienceScalarUpgrade', 'AddXPScalar = 1.5', { addXPScalar: 1.5 }],
    ['upgrade.spawn', 'ObjectCreationUpgrade', 'UpgradeObject = OCL_X', { ocl: 'zh.OCL_X' }],
    ['upgrade.modelCondition', 'ModelConditionUpgrade', 'ConditionFlag = GARRISONED', { conditionFlag: 'garrisoned' }],
    ['upgrade.subObjects', 'SubObjectsUpgrade', 'ShowSubObjects = BombWing\nShowSubObjects = Rack\nHideSubObjects = Plain', { showSubObjects: ['bombwing', 'rack'], hideSubObjects: ['plain'] }],
    ['upgrade.unpausePower', 'UnpauseSpecialPowerUpgrade', 'SpecialPowerTemplate = SpecialPowerP', { specialPower: 'zh.SpecialPowerP' }],
    ['upgrade.grantScience', 'GrantScienceUpgrade', 'GrantScience = SCIENCE_X', { grantScience: 'zh.SCIENCE_X' }],
    ['upgrade.radar', 'RadarUpgrade', 'DisableProof = Yes', { disableProof: true }],
  ];
  it('has a case for each of the 15 types', () => {
    expect(cases.map((c) => c[0]).sort()).toEqual(SIM_COMPONENT_TYPES_V2.filter((t) => t.startsWith('upgrade.')).sort());
  });
  for (const [type, zh, extra, expected] of cases) {
    it(`${type} (${zh}): the mux fields and its own fields, nothing left over`, () => {
      const { c } = one(`Behavior = ${zh} ModuleTag_U\n${MUX}\n${extra}\nEnd`);
      expect(c.type).toBe(type);
      expect(c.config).toEqual({ ...MUX_CFG, ...expected });
      expect(c.unmapped).toEqual([]);
    });
  }
  it('TriggeredBy is replaced by a later line (parseAsciiStringVector); FXListUpgrade stays verbatim', () => {
    const { c } = one('Behavior = ArmorUpgrade ModuleTag_U\nTriggeredBy = Upgrade_A\nFXListUpgrade = FX_Up\nEnd');
    expect((c.config as { triggeredBy: string[] }).triggeredBy).toEqual(['zh.Upgrade_A']);
    expect(c.unmapped).toEqual([{ block: 'Behavior ArmorUpgrade ModuleTag_U', entries: ['FXListUpgrade FX_Up'] }]);
  });
  it('a TriggerAlt of none is null', () => {
    expect((one('Behavior = CommandSetUpgrade ModuleTag_U\nTriggerAlt = none\nEnd').c.config as { triggerAlt: unknown }).triggerAlt).toBeNull();
  });
});

describe('containers', () => {
  it('TransportContain: slots, kinds (INFANTRY unless given), exit delay, payload, regen; behaviours the sim does not run stay verbatim', () => {
    const { c } = one(`Behavior = TransportContain ModuleTag_T
      Slots = 8
      DamagePercentToUnits = 100%
      AllowInsideKindOf = INFANTRY VEHICLE
      ForbidInsideKindOf = AIRCRAFT
      ExitDelay = 100
      NumberOfExitPaths = 3
      PassengersAllowedToFire = Yes
      InitialPayload = Rifleman 5
      HealthRegen%PerSec = 25
      ArmedRidersUpgradeMyWeaponSet = Yes
      ExitBone = Hatch
      ScatterNearbyOnExit = No
    End`);
    expect(c.config).toEqual({
      containMax: 8, allowInsideKindOf: ['infantry', 'vehicle'], forbidInsideKindOf: ['aircraft'], allowAlliesInside: true, allowEnemiesInside: true,
      allowNeutralInside: true, damagePercentToUnits: 100, burnedDeathToUnits: true, exitDelayMs: 100, numberOfExitPaths: 3, passengersAllowedToFire: true,
      passengersInTurret: false, doorOpenTimeMs: 33, exitBone: { x: -1, y: -2, z: -3 }, initialPayload: { object: 'zh.Rifleman', count: 5 },
      // three paths: ExitStart01/ExitEnd01, none for 02 (the object's own position), ExitStart03/ExitEnd03
      exitPaths: [{ start: { x: 20, y: 1, z: 0 }, end: { x: 40, y: 1, z: 0 } }, { start: null, end: null }, { start: { x: 20, y: 3, z: 0 }, end: { x: 40, y: 3, z: 0 } }],
      armedRidersUpgradeMyWeaponSet: true, healthRegenPercentPerSec: 25,
    });
    expect(c.unmapped).toEqual([{ block: 'Behavior TransportContain ModuleTag_T', entries: ['ScatterNearbyOnExit No'] }]);
  });

  it('TransportContain constructor defaults: INFANTRY only, one exit path, a door that opens in one frame (33 ms round-trips to 1 tick)', () => {
    const { c } = one('Behavior = TransportContain ModuleTag_T\nEnd');
    expect(c.config).toMatchObject({ containMax: 0, allowInsideKindOf: ['infantry'], forbidInsideKindOf: [], numberOfExitPaths: 1, doorOpenTimeMs: 33, exitBone: null, initialPayload: null, exitPaths: [{ start: null, end: null }] });
    // without a bone lookup there is nothing to read
    expect((one('Behavior = TransportContain ModuleTag_T\nEnd', null).c.config as { exitPaths: unknown[] }).exitPaths).toEqual([]);
  });

  it('OverlordContain: one slot, a portable-structure rider, the payload template and the experience sink', () => {
    const { c } = one('Behavior = OverlordContain ModuleTag_O\nSlots = 1\nAllowInsideKindOf = PORTABLE_STRUCTURE\nPassengersAllowedToFire = Yes\nPayloadTemplateName = Hulk\nExperienceSinkForRider = No\nEnd');
    expect(c.config).toMatchObject({ containMax: 1, allowInsideKindOf: ['portableStructure'], passengersAllowedToFire: true, payloadTemplateName: 'zh.Hulk', experienceSinkForRider: false });
    expect(c.unmapped).toEqual([]);
  });

  it('HelixContain: the transport fields plus the payload; the pip flag is presentation and stays verbatim', () => {
    const { c } = one('Behavior = HelixContain ModuleTag_H\nSlots = 1\nPayloadTemplateName = Hulk\nShouldDrawPips = No\nEnd');
    expect(c.config).toMatchObject({ containMax: 1, payloadTemplateName: 'zh.Hulk', initialPayload: null });
    expect(c.unmapped).toEqual([{ block: 'Behavior HelixContain ModuleTag_H', entries: ['ShouldDrawPips No'] }]);
  });
});

describe('death, spawn, crates, healing', () => {
  it('CreateObjectDie: the creation list, the die filter and TransferPreviousHealth', () => {
    const { c } = one('Behavior = CreateObjectDie ModuleTag_D\nCreationList = OCL_X\nTransferPreviousHealth = Yes\nDeathTypes = ALL -BURNED\nEnd');
    expect(c.config).toMatchObject({ ocl: 'zh.OCL_X', transferPreviousHealth: true });
    expect((c.config as { deathTypes: string[] }).deathTypes).not.toContain('burned');
    expect(c.unmapped).toEqual([]);
  });
  it('CreateCrateDie lists every CrateData line; UpgradeDie names the upgrade to remove (only the first token counts)', () => {
    expect(one('Behavior = CreateCrateDie ModuleTag_D\nCrateData = CrateA\nCrateData = CrateB\nEnd').c.config).toMatchObject({ crateData: ['zh.CrateA', 'zh.CrateB'] });
    expect(one('Behavior = UpgradeDie ModuleTag_D\nUpgradeToRemove = Upgrade_A ModuleTag_13\nEnd').c.config).toMatchObject({ upgradeName: 'zh.Upgrade_A' });
  });
  it('SpawnBehavior: the one-shot harvester of a supply center', () => {
    const { c } = one('Behavior = SpawnBehavior ModuleTag_S\nSpawnNumber = 1\nSpawnReplaceDelay = 9999\nSpawnTemplateName = Chinook\nOneShot = Yes\nCanReclaimOrphans = No\nSlavesHaveFreeWill = Yes\nEnd');
    expect(c.config).toEqual({
      slavesHaveFreeWill: true, spawnedRequireSpawner: false, spawnNumber: 1, spawnReplaceDelayMs: 9999, spawnTemplates: ['zh.Chinook'], oneShot: true,
      canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 0,
    });
    expect(c.unmapped).toEqual([]);
  });
  it('the three crate collides share the pickup rules', () => {
    const common = 'ForbidOwnerPlayer = Yes\nBuildingPickup = Yes\nHumanOnly = Yes\nPickupScience = SCIENCE_X\nRequiredKindOf = VEHICLE\nForbiddenKindOf = PROJECTILE DOZER';
    const cfg = { forbidOwnerPlayer: true, buildingPickup: true, humanOnly: true, pickupScience: 'zh.SCIENCE_X', requiredKindOf: ['vehicle'], forbiddenKindOf: ['dozer', 'projectile'] }; // KindOf table order
    expect(one(`Behavior = MoneyCrateCollide ModuleTag_C\n${common}\nMoneyProvided = 1000\nUpgradedBoost = UpgradeType:Upgrade_AmericaSupplyLines Boost:25\nEnd`).c.config)
      .toEqual({ ...cfg, moneyProvided: 1000, upgradedBoost: [{ upgrade: 'zh.Upgrade_AmericaSupplyLines', amount: 25 }] });
    expect(one(`Behavior = VeterancyCrateCollide ModuleTag_C\n${common}\nEffectRange = 20\nAddsOwnerVeterancy = Yes\nIsPilot = Yes\nEnd`).c.config)
      .toEqual({ ...cfg, effectRange: 20, addsOwnerVeterancy: true, isPilot: true });
    expect(one(`Behavior = UnitCrateCollide ModuleTag_C\n${common}\nUnitName = Tank\nUnitCount = 2\nEnd`).c.config).toEqual({ ...cfg, unitName: 'zh.Tank', unitCount: 2 });
  });
  it('AutoHealBehavior: amount, delays, radius, kinds and the upgrade mux; KindOf absent means every kind', () => {
    const { c } = one('Behavior = AutoHealBehavior ModuleTag_A\nHealingAmount = 10\nHealingDelay = 1000\nStartHealingDelay = 5000\nRadius = 100\nAffectsWholePlayer = Yes\nSkipSelfForHealing = Yes\nSingleBurst = Yes\nStartsActive = Yes\nKindOf = INFANTRY\nForbiddenKindOf = DOZER\nTriggeredBy = Upgrade_A\nEnd');
    expect(c.config).toEqual({
      triggeredBy: ['zh.Upgrade_A'], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, singleBurst: true, healingAmount: 10, healingDelayMs: 1000,
      startHealingDelayMs: 5000, radius: 100, affectsWholePlayer: true, skipSelfForHealing: true, requiredKindOf: ['infantry'], forbiddenKindOf: ['dozer'], initiallyActive: true,
    });
    expect((one('Behavior = AutoHealBehavior ModuleTag_A\nHealingAmount = 1\nEnd').c.config as { requiredKindOf: string[]; healingDelayMs: number })).toMatchObject({ requiredKindOf: [], healingDelayMs: 143165576500 });
  });
  it('BaseRenerateUpdate has no keys of its own: any line stays verbatim', () => {
    const { c } = one('Behavior = BaseRegenerateUpdate ModuleTag_B\nMystery = 1\nEnd');
    expect(c.config).toEqual({});
    expect(c.unmapped).toEqual([{ block: 'Behavior BaseRegenerateUpdate ModuleTag_B', entries: ['Mystery 1'] }]);
  });
});
