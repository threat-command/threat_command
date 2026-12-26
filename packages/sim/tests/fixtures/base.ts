// `fixture:base`: the synthetic Milestone 5 ruleset (plan 12 phase 0 step 5), the base-building counterpart of `fixture:mini`.
// A USA-like and a China-like base with literal values chosen by hand, never read from Zero Hour data. Ids start `fx.`.
// Component configs follow the gen.rules/2 shapes of packages/packs/src/simComponentsV2.ts; tests/fixtures/base.test.ts
// validates every config against its descriptor, so a work package that refines a descriptor sees the fixture fail first.
//
// Each work package adds the templates its own tests need in tests/fixtures/base{A,B,C,D}.ts (spread this ruleset, never edit it).
//
// Contents (USA-like / China-like):
//   fx.CommandCenter, fx.Dozer; fx.Barracks + fx.Ranger (USA) / fx.ChinaBarracks + fx.RedGuard (China, quantity 2);
//   fx.PowerPlant (5, rods +5) / fx.ChinaPowerPlant (10, +5); fx.SupplyCenter (free Chinook) / fx.ChinaSupplyCenter (free truck);
//   fx.SupplyDock (map warehouse, 400 boxes); fx.Truck, fx.Chinook; fx.WarFactory (door, queue exit) + fx.Tank;
//   fx.Patriot (a `powered` armed building, consumes 3); three upgrades; command sets; one crate data; one OCL.

import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });

// ── component builders ────────────────────────────────────────────────────────────────────
const body = (type: 'body.active' | 'body.structure', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const physics = { key: 'physics', type: 'physics', config: {} };
const turretless = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const ai = (type: string, extra: Record<string, unknown> = {}) => ({ key: 'ai', type, config: { ...turretless, ...extra } });
const production = (over: Record<string, unknown> = {}) => ({
  key: 'production', type: 'production',
  config: { maxQueueEntries: 9, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [], disabledTypesToProcess: ['held'], ...over },
});
const exitDefault = { key: 'exit', type: 'productionExit.default', config: { unitCreatePoint: p3(30, 0), naturalRallyPoint: p3(60, 0), useSpawnRallyPoint: false } };
const exitQueue = { key: 'exit', type: 'productionExit.queue', config: { unitCreatePoint: p3(35, 0), naturalRallyPoint: p3(70, 0), exitDelayMs: 300, initialBurst: 1, allowAirborneCreation: false } };
const mux = (triggeredBy: string[] = []) => ({ triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false });
const dockGeometry = { start: p3(-40, 0), action: p3(0, 0), end: p3(40, 0), waiting: [p3(-60, 20), p3(-60, -20)] };

const structure = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 },
  vision: { range: 200 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer',
  ...extra,
  kinds: ['selectable', 'structure', ...(extra.kinds ?? [])],
  components: [body('body.structure', hp), ...(extra.components ?? []), die],
});

const unit = (id: string, hp: number, loco: string, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: [loco] }],
  ...extra,
  kinds: ['selectable', ...(extra.kinds ?? ['vehicle'])],
  components: [body('body.active', hp), ...(extra.components ?? []), physics, die],
});

const radarSet = { key: 'radar', type: 'radar', config: { radarExtendTimeMs: 1000 } };

function commandCenter(id: string, flavour: 'usa' | 'china'): Obj {
  return structure(id, 1000, {
    kinds: ['commandCenter'],
    cost: { money: 2000, buildTimeSec: 60, refund: 0 },
    buildable: 'no',
    commandSet: 'fx.CommandCenterSet',
    transportSlots: 0,
    components: [
      production(),
      exitDefault,
      // the USA command center grants its radar upgrade on completion (plan 3.1); the China one is bought
      ...(flavour === 'usa' ? [{ key: 'grant', type: 'onCreate.grantUpgrade', config: { upgradeToGrant: 'fx.UpgradeRadar', exemptStatus: ['underConstruction'] } }] : []),
      radarSet,
      { key: 'radarUp', type: 'upgrade.radar', config: { ...mux(['fx.UpgradeRadar']), disableProof: false } },
    ],
  });
}

function powerPlant(id: string, production: number): Obj {
  return structure(id, 600, {
    cost: { money: 800, buildTimeSec: 10, refund: 0 },
    buildable: 'yes',
    energy: { production, bonus: 5 },
    components: [
      { key: 'plant', type: 'powerPlant', config: { rodsExtendTimeMs: 2000 } },
      { key: 'rods', type: 'upgrade.powerPlant', config: mux(['fx.UpgradeControlRods']) },
    ],
  });
}

function supplyCenter(id: string, harvester: string): Obj {
  return structure(id, 800, {
    cost: { money: 1500, buildTimeSec: 20, refund: 400 },
    buildable: 'yes',
    energy: { production: -1, bonus: 0 },
    factoryExitWidth: 30,
    components: [
      { key: 'dock', type: 'dock.supplyCenter', config: { numberApproachPositions: 2, allowsPassthrough: false, geometry: dockGeometry, grantTemporaryStealthMs: 0 } },
      { key: 'create', type: 'onCreate.supplyCenter', config: {} },
      { key: 'free', type: 'spawn', config: { slavesHaveFreeWill: true, spawnedRequireSpawner: false, spawnNumber: 1, spawnReplaceDelayMs: 0, spawnTemplates: [harvester], oneShot: true, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 1 } },
    ],
  });
}

function barracks(id: string, soldier: string, quantity: number): Obj {
  return structure(id, 700, {
    cost: { money: 600, buildTimeSec: 10, refund: 0 },
    buildable: 'yes',
    commandSet: 'fx.BarracksSet',
    isPrerequisite: true,
    components: [
      production({ quantityModifiers: quantity > 1 ? [{ object: soldier, quantity }] : [] }),
      { ...exitQueue, config: { ...exitQueue.config, exitDelayMs: 300, initialBurst: 1 } },
    ],
  });
}

const rifleman = (id: string, hp: number, cost: number, time: number): Obj =>
  unit(id, hp, 'fx.LegsLoco', {
    kinds: ['infantry', 'canAttack'],
    geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 },
    cost: { money: cost, buildTimeSec: time, refund: 0 },
    buildable: 'yes',
    weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.RifleGun' }] }],
    components: [ai('ai.basic')],
  });

export function baseRuleset(): RulesetInput {
  const objects: Obj[] = [
    commandCenter('fx.CommandCenter', 'usa'),
    commandCenter('fx.ChinaCommandCenter', 'china'),
    unit('fx.Dozer', 200, 'fx.TreadLoco', {
      cost: { money: 1000, buildTimeSec: 5, refund: 0 },
      buildable: 'yes',
      commandSet: 'fx.DozerSet',
      components: [ai('ai.dozer', { repairHealthPercentPerSecond: 2, boredTimeMs: 5000, boredRange: 150 })],
    }),
    barracks('fx.Barracks', 'fx.Ranger', 1),
    barracks('fx.ChinaBarracks', 'fx.RedGuard', 2),
    rifleman('fx.Ranger', 120, 225, 5),
    rifleman('fx.RedGuard', 100, 300, 5),
    powerPlant('fx.PowerPlant', 5),
    powerPlant('fx.ChinaPowerPlant', 10),
    supplyCenter('fx.SupplyCenter', 'fx.Chinook'),
    supplyCenter('fx.ChinaSupplyCenter', 'fx.Truck'),
    // The map's supply source: a warehouse holding 400 boxes.
    structure('fx.SupplyDock', 500, {
      kinds: ['supplySource'],
      geometry: { shape: 'box', majorRadius: 20, minorRadius: 20, height: 10 },
      components: [
        { key: 'dock', type: 'dock.supplyWarehouse', config: { numberApproachPositions: 2, allowsPassthrough: false, geometry: dockGeometry, startingBoxes: 400, deleteWhenEmpty: false } },
        { key: 'create', type: 'onCreate.supplyWarehouse', config: {} },
      ],
    }),
    unit('fx.Truck', 150, 'fx.TreadLoco', {
      cost: { money: 600, buildTimeSec: 10, refund: 0 },
      buildable: 'yes',
      components: [ai('ai.supplyTruck', { maxBoxes: 4, supplyCenterActionDelayMs: 400, supplyWarehouseActionDelayMs: 1000, supplyWarehouseScanDistance: 700 })],
    }),
    unit('fx.Chinook', 300, 'fx.HoverLoco', {
      kinds: ['aircraft'],
      geometry: { shape: 'cylinder', majorRadius: 15, minorRadius: 15, height: 10 },
      cost: { money: 1200, buildTimeSec: 15, refund: 0 },
      buildable: 'yes',
      components: [ai('ai.chinook', { maxBoxes: 8, supplyCenterActionDelayMs: 2900, supplyWarehouseActionDelayMs: 1200, supplyWarehouseScanDistance: 700, upgradedSupplyBoost: 60, upgradedSupplyBoostUpgrade: 'fx.UpgradeSupplyLines' })],
    }),
    structure('fx.WarFactory', 1000, {
      cost: { money: 2000, buildTimeSec: 20, refund: 0 },
      buildable: 'yes',
      prerequisites: [{ anyOfObjects: ['fx.SupplyCenter', 'fx.ChinaSupplyCenter'] }],
      energy: { production: -1, bonus: 0 },
      commandSet: 'fx.WarFactorySet',
      buildCompletion: 'placedByPlayer',
      factoryExitWidth: 30,
      components: [
        production({ numDoorAnimations: 1, doorOpeningTimeMs: 2000, doorWaitOpenTimeMs: 1000, doorCloseTimeMs: 1000 }),
        exitQueue,
      ],
    }),
    unit('fx.Tank', 400, 'fx.TreadLoco', {
      kinds: ['vehicle', 'canAttack'],
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 },
      cost: { money: 800, buildTimeSec: 10, refund: 0 },
      buildable: 'yes',
      buildCompletion: 'appearsAtRallyPoint',
      prerequisites: [{ anyOfObjects: ['fx.WarFactory'] }],
      experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true },
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] }],
      components: [ai('ai.basic')],
    }),
    // An armed building that needs power: a brown-out disables it (plan 3.1 `powered`).
    structure('fx.Patriot', 500, {
      kinds: ['canAttack', 'powered'],
      cost: { money: 1000, buildTimeSec: 15, refund: 0 },
      buildable: 'yes',
      energy: { production: -3, bonus: 0 },
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.PatriotGun' }] }],
      components: [ai('ai.basic')],
    }),
    // A crate and what it needs.
    {
      id: 'fx.MoneyCrate',
      kinds: ['crate'],
      geometry: { shape: 'box', majorRadius: 6, minorRadius: 6, height: 6 },
      components: [{ key: 'crate', type: 'crate.money', config: { forbidOwnerPlayer: false, buildingPickup: false, humanOnly: false, pickupScience: null, requiredKindOf: [], forbiddenKindOf: [], moneyProvided: 1000, upgradedBoost: [] } }],
    },
  ];
  // The producers' command sets list buttons: a unit, a structure, an upgrade of each kind, sell and the rally point.
  const cmd = (id: string, action: string, extra: Record<string, unknown> = {}) => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });
  return {
    objects,
    weapons: [
      { id: 'fx.TankGun', damage: { primary: 40, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range: 150, minRange: 0, projectile: null, projectileSpeed: 400, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      { id: 'fx.RifleGun', damage: { primary: 5, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' }, range: 100, minRange: 0, projectile: null, projectileSpeed: 400, delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      { id: 'fx.PatriotGun', damage: { primary: 30, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range: 200, minRange: 0, projectile: null, projectileSpeed: 600, delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
    ],
    armors: [{ id: ARMOR, damagePercent: { armorPiercing: 100, smallArms: 100, normal: 100, unresistable: 100 } }],
    locomotors: [
      { id: 'fx.TreadLoco', surfaces: ['ground'], speed: 60, acceleration: 600, braking: 900, turnRateDegPerSec: 180, appearance: 'treads', zAxis: 'noZMotiveForce' },
      { id: 'fx.LegsLoco', surfaces: ['ground'], speed: 30, acceleration: 300, braking: 900, turnRateDegPerSec: 360, appearance: 'twoLegs', zAxis: 'noZMotiveForce' },
      { id: 'fx.HoverLoco', surfaces: ['air'], speed: 90, acceleration: 60, braking: 240, lift: 120, turnRateDegPerSec: 120, preferredHeight: 60, appearance: 'hover', zAxis: 'surfaceRelativeHeight' },
    ],
    upgrades: [
      { id: 'fx.UpgradeControlRods', type: 'object', cost: { money: 500, buildTimeSec: 10 } },
      { id: 'fx.UpgradeRadar', type: 'object', cost: { money: 500, buildTimeSec: 20 } },
      { id: 'fx.UpgradeSupplyLines', type: 'player', cost: { money: 800, buildTimeSec: 30 } },
    ],
    sciences: [{ id: 'fx.SCIENCE_Rank1' }, { id: 'fx.SCIENCE_Rank2' }, { id: 'fx.SCIENCE_Rank3' }, { id: 'fx.SCIENCE_Rank4' }, { id: 'fx.SCIENCE_Rank5' }],
    commandSets: [
      { id: 'fx.CommandCenterSet', slots: [{ slot: 1, command: 'fx.CmdBuildDozer' }, { slot: 2, command: 'fx.CmdUpgradeRadar' }, { slot: 3, command: 'fx.CmdSupplyLines' }, { slot: 13, command: 'fx.CmdRally' }, { slot: 14, command: 'fx.CmdSell' }] },
      { id: 'fx.DozerSet', slots: [{ slot: 1, command: 'fx.CmdBuildPlant' }, { slot: 2, command: 'fx.CmdBuildBarracks' }, { slot: 3, command: 'fx.CmdBuildSupplyCenter' }, { slot: 4, command: 'fx.CmdBuildWarFactory' }] },
      { id: 'fx.BarracksSet', slots: [{ slot: 1, command: 'fx.CmdTrainRanger' }, { slot: 13, command: 'fx.CmdRally' }, { slot: 14, command: 'fx.CmdSell' }] },
      { id: 'fx.WarFactorySet', slots: [{ slot: 1, command: 'fx.CmdTrainTank' }, { slot: 13, command: 'fx.CmdRally' }, { slot: 14, command: 'fx.CmdSell' }] },
    ],
    commands: [
      cmd('fx.CmdBuildDozer', 'unitBuild', { object: 'fx.Dozer' }),
      cmd('fx.CmdTrainRanger', 'unitBuild', { object: 'fx.Ranger' }),
      cmd('fx.CmdTrainTank', 'unitBuild', { object: 'fx.Tank' }),
      cmd('fx.CmdBuildPlant', 'dozerConstruct', { object: 'fx.PowerPlant' }),
      cmd('fx.CmdBuildBarracks', 'dozerConstruct', { object: 'fx.Barracks' }),
      cmd('fx.CmdBuildSupplyCenter', 'dozerConstruct', { object: 'fx.SupplyCenter' }),
      cmd('fx.CmdBuildWarFactory', 'dozerConstruct', { object: 'fx.WarFactory' }),
      cmd('fx.CmdUpgradeRadar', 'objectUpgrade', { upgrade: 'fx.UpgradeRadar' }),
      cmd('fx.CmdSupplyLines', 'playerUpgrade', { upgrade: 'fx.UpgradeSupplyLines' }),
      cmd('fx.CmdRally', 'setRallyPoint'),
      cmd('fx.CmdSell', 'sell'),
    ],
    crates: [
      { id: 'fx.CrateData', creationChance: 0.5, veterancyLevel: 'elite', killedByType: [], killerScience: null, ownedByMaker: false, crates: [{ object: 'fx.MoneyCrate', weight: 3 }, { object: 'fx.Ranger', weight: 1 }] },
    ],
    objectCreationLists: [
      {
        id: 'fx.OclReplacement',
        steps: [{
          kind: 'createObject', objects: ['fx.Ranger'], count: 2, disposition: ['likeExisting'], dispositionIntensity: 0, offset: p3(0, 0),
          minHealthPercent: 100, maxHealthPercent: 100, minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: true,
          skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: true, invulnerableTimeMs: 0, spreadFormation: false,
        }],
      },
    ],
    factions: [
      { id: 'fx.FactionUsa', side: 'fx.usa', playable: true, startMoney: 0, startingBuilding: 'fx.CommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [] },
      { id: 'fx.FactionChina', side: 'fx.china', playable: true, startMoney: 0, startingBuilding: 'fx.ChinaCommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [] },
    ],
    gameData: {
      // Literal economy values (plan 5.6). `multipleFactory` 0.8 makes the factory-count rule visible, which the stock 1.0 hides.
      valuePerSupplyBox: 75, buildSpeed: 1, minDistFromEdgeOfMapForBuild: 30, supplyBuildBorder: 20, allowedHeightVariationForBuilding: 10,
      minLowEnergyProductionSpeed: 0.5, maxLowEnergyProductionSpeed: 0.8, lowEnergyPenaltyModifier: 1, multipleFactory: 0.8,
      refundPercent: 50, sellPercentage: 50, baseRegenHealthPercentPerSecond: 0.3, baseRegenDelayMs: 3000, defaultStartingCash: 10000,
      ranks: [
        { level: 1, skillPointsNeeded: 0, sciencesGranted: ['fx.SCIENCE_Rank1'], sciencePurchasePointsGranted: 1 },
        { level: 2, skillPointsNeeded: 800, sciencesGranted: ['fx.SCIENCE_Rank2'], sciencePurchasePointsGranted: 1 },
        { level: 3, skillPointsNeeded: 1500, sciencesGranted: ['fx.SCIENCE_Rank3'], sciencePurchasePointsGranted: 1 },
        { level: 4, skillPointsNeeded: 2500, sciencesGranted: ['fx.SCIENCE_Rank4'], sciencePurchasePointsGranted: 1 },
        { level: 5, skillPointsNeeded: 5000, sciencesGranted: ['fx.SCIENCE_Rank5'], sciencePurchasePointsGranted: 3 },
      ],
    },
  };
}
