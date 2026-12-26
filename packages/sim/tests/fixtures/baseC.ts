// WP-C's additions to `fixture:base` (Milestone 5; plan 12 WP-C): containers and riders, crates and what drops them,
// healers, and a set of creation lists. Spreads `baseRuleset()` and never edits it. Literal values chosen by hand, ids start `fx.C.`.
// `tests/fixtures/baseC.test.ts` validates every config against the gen.rules/2 descriptors.

import type { ComponentFactory, RulesetInput, SimObject, World } from '../../src';
import { compileContent, createSim, flat, realParts } from '../../src';
import { baseRuleset } from './base';

type Obj = NonNullable<RulesetInput['objects']>[number];
type OclStepInput = NonNullable<NonNullable<RulesetInput['objectCreationLists']>[number]['steps']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });

const body = (hp: number) => ({ key: 'body', type: 'body.active', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const inactiveBody = { key: 'body', type: 'body.inactive', config: { maxHealth: 0, initialHealth: 0, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } };
const physics = { key: 'physics', type: 'physics', config: {} };
const die = { key: 'die', type: 'death.destroy', config: {} };
const ai = { key: 'ai', type: 'ai.basic', config: { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] } };
const ALL_DEATHS = ['normal', 'none', 'crushed', 'burned', 'exploded', 'poisoned', 'toppled', 'flooded', 'suicided', 'lasered', 'detonated', 'splatted', 'poisonedBeta', 'extra2', 'extra3', 'extra4', 'extra5', 'extra6', 'extra7', 'extra8', 'poisonedGamma'];
const ALL_VET = ['regular', 'veteran', 'elite', 'heroic'];
const filter = (over: Record<string, unknown> = {}) => ({ deathTypes: ALL_DEATHS, veterancyLevels: ALL_VET, exemptStatus: [], requiredStatus: [], ...over });
const mux = (triggeredBy: string[] = []) => ({ triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false });
const experience = { value: [10, 10, 20, 40], required: [0, 100, 200, 400], trainable: true };

const base = (id: string, kinds: string[], extra: Partial<Obj>): Obj => ({
  id,
  kinds,
  geometry: { shape: 'sphere', majorRadius: 6, minorRadius: 6, height: 8 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  ...extra,
});

/** `ContainCoreConfig`: the fields of the overlord container. */
export const coreConfig = (over: Record<string, unknown> = {}) => ({
  containMax: 3, allowInsideKindOf: ['infantry'], forbidInsideKindOf: [], allowAlliesInside: true, allowEnemiesInside: true, allowNeutralInside: true,
  damagePercentToUnits: 0, burnedDeathToUnits: true, exitDelayMs: 100, numberOfExitPaths: 1, passengersAllowedToFire: false, passengersInTurret: false,
  doorOpenTimeMs: 100, exitBone: null, exitPaths: [{ start: p3(20, 0), end: p3(60, 0) }],
  ...over,
});
/** `ContainTransportConfig`: the core plus the transport fields (a helix container takes `payloadTemplateName` on top). */
export const containConfig = (over: Record<string, unknown> = {}) => ({ ...coreConfig(), initialPayload: null, armedRidersUpgradeMyWeaponSet: false, healthRegenPercentPerSec: 0, ...over });

const crateCommon = (over: Record<string, unknown> = {}) => ({ forbidOwnerPlayer: false, buildingPickup: false, humanOnly: false, pickupScience: null, requiredKindOf: [], forbiddenKindOf: [], ...over });
const autoHeal = (over: Record<string, unknown> = {}) => ({
  ...mux(), singleBurst: false, healingAmount: 10, healingDelayMs: 1000, startHealingDelayMs: 5000, radius: 0, affectsWholePlayer: false, skipSelfForHealing: false,
  requiredKindOf: [], forbiddenKindOf: [], initiallyActive: true, ...over,
});

const rider = (id: string, extra: Partial<Obj> = {}): Obj => base(id, ['selectable', 'infantry', 'canAttack'], {
  transportSlots: 1,
  experience,
  locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }],
  weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.RifleGun' }] }],
  components: [body(100), ai, physics, die],
  ...extra,
});

const vehicle = (id: string, hp: number, components: unknown[], extra: Partial<Obj> = {}, withDie = true): Obj => base(id, ['selectable', 'vehicle'], {
  geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 },
  locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
  experience,
  components: [body(hp), ai, physics, ...components, ...(withDie ? [die] : [])],
  ...extra,
} as Partial<Obj>);

const oclStep = (over: Record<string, unknown>): OclStepInput => ({
  kind: 'createObject', objects: ['fx.C.Rider'], count: 1, disposition: ['onGroundAligned'], dispositionIntensity: 0, offset: p3(0, 0),
  minHealthPercent: 100, maxHealthPercent: 100, minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: false,
  skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: true, invulnerableTimeMs: 0, spreadFormation: false, ...over,
}) as OclStepInput;

/** China's supply center with the real shape of the data: the free harvester leaves through a `productionExit.supplyCenter` slot (WP-A) after the one-shot `spawn` (WP-C) made it. */
const centerWithExit = (objects: readonly Obj[]): Obj[] => {
  const center = objects.find((o) => o.id === 'fx.ChinaSupplyCenter');
  if (center === undefined) return [];
  return [{ ...center, id: 'fx.C.CenterExit', components: [...(center.components ?? []), { key: 'exit', type: 'productionExit.supplyCenter', config: { unitCreatePoint: p3(30, 0), naturalRallyPoint: p3(60, 0), grantTemporaryStealthMs: 0 } }] } as Obj];
};

export function baseCRuleset(): RulesetInput {
  const b = baseRuleset();
  const extra: Obj[] = [
    rider('fx.C.Rider'),
    rider('fx.C.Veteran'),
    rider('fx.C.Heavy', { transportSlots: 2 }),
    rider('fx.C.Pilot', { components: [body(40), ai, physics, { key: 'pilot', type: 'crate.veterancy', config: { ...crateCommon(), addsOwnerVeterancy: false, isPilot: true, effectRange: 0 } }, die] }),
    // containers
    vehicle('fx.C.Jeep', 100, [], { transportSlots: 1 }), // a vehicle that WOULD take a slot: only the kind lists keep it out of a rifleman's truck
    vehicle('fx.C.Truck', 300, [{ key: 'contain', type: 'container.transport', config: containConfig() }]),
    vehicle('fx.C.TruckFull', 300, [{ key: 'contain', type: 'container.transport', config: containConfig({ initialPayload: { object: 'fx.C.Rider', count: 3 } }) }]),
    vehicle('fx.C.Doomed', 100, [{ key: 'contain', type: 'container.transport', config: containConfig({ damagePercentToUnits: 50, burnedDeathToUnits: true }) }]),
    vehicle('fx.C.Bomb', 100, [{ key: 'contain', type: 'container.transport', config: containConfig({ damagePercentToUnits: 100, burnedDeathToUnits: true }) }]),
    vehicle('fx.C.NoAllies', 300, [{ key: 'contain', type: 'container.transport', config: containConfig({ allowAlliesInside: false }) }]),
    // WP-A's `upgrade.passengersFire` on WP-C's real container (integration seam: the upgrade turns the riders' fire on)
    vehicle('fx.C.TruckUp', 300, [
      { key: 'contain', type: 'container.transport', config: containConfig() },
      { key: 'u.fire', type: 'upgrade.passengersFire', config: { triggeredBy: ['fx.C.UpFire'], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false } },
    ]),
    vehicle('fx.C.Gunship', 300, [{ key: 'contain', type: 'container.transport', config: containConfig({ passengersAllowedToFire: true }) }]),
    vehicle('fx.C.Medic', 300, [{ key: 'contain', type: 'container.transport', config: containConfig({ healthRegenPercentPerSec: 30 }) }]),
    // WP-B's `ai.chinook` on WP-C's transport container: lands (the `land` behaviour) before its riders leave (integration seam)
    base('fx.C.Chinook', ['selectable', 'aircraft'], {
      geometry: { shape: 'box', majorRadius: 20, minorRadius: 6, height: 12 },
      experience,
      locomotorSets: [{ set: 'normal', refs: ['fx.C.ChinookLoco'] }, { set: 'taxiing', refs: ['fx.C.TaxiLoco'] }],
      components: [
        body(300),
        { key: 'ai', type: 'ai.chinook', config: { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [], maxBoxes: 8, supplyCenterActionDelayMs: 2900, supplyWarehouseActionDelayMs: 1200, supplyWarehouseScanDistance: 700, upgradedSupplyBoost: 60, upgradedSupplyBoostUpgrade: 'fx.UpgradeSupplyLines' } },
        physics,
        { key: 'contain', type: 'container.transport', config: containConfig({ containMax: 5 }) },
        die,
      ],
    } as Partial<Obj>),
    vehicle('fx.C.Heli', 300, [{ key: 'contain', type: 'container.transport', config: containConfig({ containMax: 5 }) }], { kinds: ['selectable', 'vehicle', 'aircraft'] }),
    vehicle('fx.C.TwoLane', 300, [{ key: 'contain', type: 'container.transport', config: containConfig({ numberOfExitPaths: 2, exitPaths: [{ start: p3(20, 0), end: p3(60, 0) }, { start: p3(0, 20), end: p3(0, 60) }] }) }]),
    // the Overlord and its bunker
    vehicle('fx.C.Overlord', 1100, [{ key: 'contain', type: 'container.overlord', config: { ...coreConfig({ containMax: 1, allowInsideKindOf: ['portableStructure'], passengersAllowedToFire: true }), payloadTemplateName: 'fx.C.Bunker', experienceSinkForRider: true } }]),
    vehicle('fx.C.OverlordBare', 1100, [{ key: 'contain', type: 'container.overlord', config: { ...coreConfig({ containMax: 1, allowInsideKindOf: ['portableStructure'] }), payloadTemplateName: null, experienceSinkForRider: true } }]),
    base('fx.C.Bunker', ['structure', 'portableStructure'], {
      transportSlots: 1,
      experience,
      components: [body(200), { key: 'contain', type: 'container.transport', config: containConfig({ containMax: 5, passengersAllowedToFire: true }) }, die],
    }),
    // a helicopter that carries a portable structure outside its passenger list
    vehicle('fx.C.Helix', 500, [{ key: 'contain', type: 'container.helix', config: { ...containConfig({ containMax: 4 }), payloadTemplateName: 'fx.C.Bunker' } }], { kinds: ['selectable', 'vehicle', 'aircraft'] }),
    // crates
    base('fx.C.UnitCrate', ['crate'], { components: [{ key: 'crate', type: 'crate.unit', config: { ...crateCommon(), unitName: 'fx.C.Rider', unitCount: 2 } }] }),
    base('fx.C.BoostCrate', ['crate'], { components: [{ key: 'crate', type: 'crate.money', config: { ...crateCommon(), moneyProvided: 1000, upgradedBoost: [{ upgrade: 'fx.UpgradeSupplyLines', amount: 250 }] } }] }),
    base('fx.C.EnemyCrate', ['crate'], { components: [{ key: 'crate', type: 'crate.money', config: { ...crateCommon({ forbidOwnerPlayer: true }), moneyProvided: 500, upgradedBoost: [] } }] }),
    base('fx.C.ScienceCrate', ['crate'], { components: [{ key: 'crate', type: 'crate.money', config: { ...crateCommon({ pickupScience: 'fx.SCIENCE_Rank2' }), moneyProvided: 100, upgradedBoost: [] } }] }),
    base('fx.C.KindCrate', ['crate'], { components: [{ key: 'crate', type: 'crate.money', config: { ...crateCommon({ requiredKindOf: ['infantry', 'canAttack'], forbiddenKindOf: ['vehicle'] }), moneyProvided: 100, upgradedBoost: [] } }] }),
    base('fx.C.HumanCrate', ['crate'], { components: [{ key: 'crate', type: 'crate.money', config: { ...crateCommon({ humanOnly: true }), moneyProvided: 100, upgradedBoost: [] } }] }),
    base('fx.C.LevelCrate', ['crate'], { components: [{ key: 'crate', type: 'crate.veterancy', config: { ...crateCommon(), addsOwnerVeterancy: false, isPilot: false, effectRange: 0 } }] }),
    // the things that die and drop them
    rider('fx.C.Victim', { components: [body(50), ai, physics, { key: 'drop', type: 'death.dropCrate', config: { ...filter(), crateData: ['fx.C.CrateData'] } }, die] }),
    rider('fx.C.Decoy', { components: [body(50), ai, physics, { key: 'drop', type: 'death.dropCrate', config: { ...filter(), crateData: ['fx.C.CrateDataKiller'] } }, die] }),
    rider('fx.C.Owned', { components: [body(50), ai, physics, { key: 'drop', type: 'death.dropCrate', config: { ...filter(), crateData: ['fx.C.CrateDataOwned'] } }, die] }),
    rider('fx.C.SureVictim', { components: [body(50), ai, physics, { key: 'drop', type: 'death.dropCrate', config: { ...filter(), crateData: ['fx.C.CrateDataMoney'] } }, die] }),
    rider('fx.C.Twice', { components: [body(50), ai, physics, { key: 'drop', type: 'death.dropCrate', config: { ...filter(), crateData: ['fx.C.CrateDataSure', 'fx.C.CrateDataSure'] } }, die] }),
    // healers
    vehicle('fx.C.SelfHealer', 500, [{ key: 'heal', type: 'autoHeal', config: autoHeal() }]),
    vehicle('fx.C.EliteHealer', 500, [{ key: 'heal', type: 'autoHeal', config: autoHeal({ ...mux(['fx.Upgrade_Veterancy_ELITE', 'fx.Upgrade_Veterancy_HEROIC']), initiallyActive: false, startHealingDelayMs: 0, healingAmount: 10, healingDelayMs: 300 }) }]),
    vehicle('fx.C.UpgradeHealer', 500, [{ key: 'heal', type: 'autoHeal', config: autoHeal({ ...mux(['fx.C.UpHeal']), initiallyActive: false }) }]),
    vehicle('fx.C.QuickHealer', 500, [{ key: 'heal', type: 'autoHeal', config: autoHeal({ startHealingDelayMs: 0, healingAmount: 5, healingDelayMs: 300 }) }]),
    vehicle('fx.C.Aura', 300, [{ key: 'heal', type: 'autoHeal', config: autoHeal({ radius: 100, healingAmount: 6, startHealingDelayMs: 0, healingDelayMs: 300 }) }]),
    vehicle('fx.C.Banner', 300, [{ key: 'heal', type: 'autoHeal', config: autoHeal({ affectsWholePlayer: true, skipSelfForHealing: true, healingAmount: 4, startHealingDelayMs: 0, healingDelayMs: 300, requiredKindOf: ['infantry'] }) }]),
    vehicle('fx.C.Pulse', 300, [{ key: 'heal', type: 'autoHeal', config: autoHeal({ radius: 100, singleBurst: true, healingAmount: 50, startHealingDelayMs: 0, healingDelayMs: 300 }) }]),
    base('fx.C.Regen', ['selectable', 'structure'], { buildCompletion: 'placedByPlayer', components: [body(1000), { key: 'regen', type: 'baseRegenerate', config: {} }, die] }),
    // hulks: no health, no damage can be done to them
    base('fx.C.Hulk', ['vehicle', 'noCollide', 'hulk'], { geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, components: [inactiveBody, physics, { key: 'life', type: 'lifetime', config: { minLifetimeMs: 1500, maxLifetimeMs: 1500 } }] }),
    base('fx.C.Debris', ['debris'], { geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, components: [physics, { key: 'life', type: 'lifetime', config: { minLifetimeMs: 3000, maxLifetimeMs: 3000 } }] }),
    // dies and runs a creation list on the way
    rider('fx.C.Leaver', { components: [body(50), ai, physics, { key: 'spawn', type: 'death.spawn', config: { ...filter(), ocl: 'fx.C.OclLike', transferPreviousHealth: false } }, die] }),
    rider('fx.C.Carcass', { components: [body(100), ai, physics, { key: 'spawn', type: 'death.spawn', config: { ...filter(), ocl: 'fx.C.OclReplace', transferPreviousHealth: true } }, die] }),
    rider('fx.C.OnlyBurn', { components: [body(50), ai, physics, { key: 'spawn', type: 'death.spawn', config: { ...filter({ deathTypes: ['burned'] }), ocl: 'fx.C.OclLike', transferPreviousHealth: false } }, die] }),
    rider('fx.C.Replacement', { components: [body(100), ai, physics, die] }),
    vehicle('fx.C.Wreck', 100, [{
      key: 'slow', type: 'slowDeath.basic',
      config: { probabilityModifier: 10, destructionDelayMs: 300, phases: { initial: { ocl: ['fx.C.OclGround'] }, final: { ocl: ['fx.C.OclLike'] } } },
    }], {}, false), // a slow death is the object's death: no death.destroy beside it
    // makes things
    vehicle('fx.C.Factory', 300, [{ key: 'spawn', type: 'spawn', config: { slavesHaveFreeWill: true, spawnedRequireSpawner: false, spawnNumber: 2, spawnReplaceDelayMs: 0, spawnTemplates: ['fx.C.Rider', 'fx.C.Veteran'], oneShot: true, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 0 } }]),
    // a spawner whose exit module is a test double (`test.exit`, see tests/ocl/spawn.test.ts)
    vehicle('fx.C.DoorFactory', 300, [
      { key: 'door', type: 'test.exit', config: {} },
      { key: 'spawn', type: 'spawn', config: { slavesHaveFreeWill: true, spawnedRequireSpawner: false, spawnNumber: 2, spawnReplaceDelayMs: 0, spawnTemplates: ['fx.C.Rider'], oneShot: true, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 0 } },
    ]),
    vehicle('fx.C.Mother', 300, [{ key: 'spawn', type: 'spawn', config: { slavesHaveFreeWill: false, spawnedRequireSpawner: true, spawnNumber: 1, spawnReplaceDelayMs: 0, spawnTemplates: ['fx.C.Rider'], oneShot: true, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 0 } }]),
  ];

  const crates = [
    ...(b.crates ?? []),
    { id: 'fx.C.CrateData', creationChance: 0.75, veterancyLevel: 'elite', killedByType: [], killerScience: null, ownedByMaker: false, crates: [{ object: 'fx.MoneyCrate', weight: 0.75 }, { object: 'fx.C.UnitCrate', weight: 0.25 }] },
    { id: 'fx.C.CrateDataKiller', creationChance: 1, veterancyLevel: null, killedByType: ['vehicle', 'canAttack'], killerScience: 'fx.SCIENCE_Rank2', ownedByMaker: false, crates: [{ object: 'fx.MoneyCrate', weight: 1 }] },
    { id: 'fx.C.CrateDataOwned', creationChance: 1, veterancyLevel: null, killedByType: [], killerScience: null, ownedByMaker: true, crates: [{ object: 'fx.C.EnemyCrate', weight: 1 }] },
    { id: 'fx.C.CrateDataMoney', creationChance: 1, veterancyLevel: null, killedByType: [], killerScience: null, ownedByMaker: false, crates: [{ object: 'fx.MoneyCrate', weight: 1 }] },
    { id: 'fx.C.CrateDataSure', creationChance: 1, veterancyLevel: null, killedByType: [], killerScience: null, ownedByMaker: false, crates: [{ object: 'fx.MoneyCrate', weight: 0.5 }] },
  ];

  const ocls = [
    ...(b.objectCreationLists ?? []),
    { id: 'fx.C.OclGround', steps: [oclStep({})] },
    { id: 'fx.C.OclLike', steps: [oclStep({ disposition: ['likeExisting'], offset: p3(10, 0) })] },
    { id: 'fx.C.OclReplace', steps: [oclStep({ objects: ['fx.C.Replacement'], disposition: ['likeExisting'] })] },
    { id: 'fx.C.OclFlying', steps: [oclStep({ objects: ['fx.C.Debris'], count: 4, disposition: ['sendItFlying'], dispositionIntensity: 2 })] },
    { id: 'fx.C.OclFlyBunker', steps: [oclStep({ objects: ['fx.C.Bunker'], disposition: ['sendItFlying'], dispositionIntensity: 2 })] },
    { id: 'fx.C.OclUp', steps: [oclStep({ objects: ['fx.C.Debris'], disposition: ['sendItUp'], dispositionIntensity: 2 })] },
    { id: 'fx.C.OclOut', steps: [oclStep({ objects: ['fx.C.Debris'], count: 3, disposition: ['sendItOut'], dispositionIntensity: 2 })] },
    { id: 'fx.C.OclRandom', steps: [oclStep({ objects: ['fx.C.Debris'], disposition: ['randomForce'], force: { minMagnitude: 4, maxMagnitude: 8, minPitchDeg: 30, maxPitchDeg: 60 } })] },
    { id: 'fx.C.OclInherit', steps: [oclStep({ objects: ['fx.C.Debris'], disposition: ['likeExisting', 'inheritVelocity'] })] },
    { id: 'fx.C.OclContain', steps: [oclStep({ disposition: ['likeExisting'], containInsideSourceObject: true })] },
    { id: 'fx.C.OclContainBunker', steps: [oclStep({ objects: ['fx.C.Bunker'], disposition: ['likeExisting'], containInsideSourceObject: true })] },
    { id: 'fx.C.OclHealth', steps: [oclStep({ disposition: ['likeExisting'], minHealthPercent: 50, maxHealthPercent: 50 })] },
    { id: 'fx.C.OclVet', steps: [oclStep({ disposition: ['likeExisting'], inheritsVeterancy: true })] },
    { id: 'fx.C.OclLife', steps: [oclStep({ objects: ['fx.C.Debris'], disposition: ['likeExisting'], minLifetimeMs: 1000, maxLifetimeMs: 1000 })] },
    { id: 'fx.C.OclMulti', steps: [oclStep({ objects: ['fx.C.Rider', 'fx.C.Veteran'], count: 6, disposition: ['likeExisting'] })] },
    { id: 'fx.C.OclSpread', steps: [oclStep({ count: 2, spreadFormation: true, formation: { minDistanceA: 10, minDistanceB: 20, maxDistance: 40 }, disposition: ['likeExisting'] })] },
    { id: 'fx.C.OclAirborne', steps: [oclStep({ disposition: ['likeExisting'], skipIfSignificantlyAirborne: true })] },
    { id: 'fx.C.OclLive', steps: [oclStep({ disposition: ['likeExisting'], requiresLivePlayer: true })] },
    { id: 'fx.C.OclInTruck', steps: [oclStep({ disposition: ['likeExisting'], putInContainer: 'fx.C.Truck' })] },
    { id: 'fx.C.OclNone', steps: [oclStep({ disposition: [] })] },
    { id: 'fx.C.OclWeapon', steps: [{ kind: 'fireWeapon', weapon: 'fx.TankGun' } as OclStepInput] },
    { id: 'fx.C.OclAttack', steps: [{ kind: 'attack', numberOfShots: 1, weaponSlot: 'primary', deliveryDecalRadius: 0 } as OclStepInput] },
    { id: 'fx.C.OclForce', steps: [{ kind: 'applyRandomForce', spinRate: 0, minForce: 5, maxForce: 5, minPitchDeg: 45, maxPitchDeg: 45 } as OclStepInput] },
    { id: 'fx.C.OclTwo', steps: [oclStep({ objects: ['fx.C.Veteran'], disposition: ['likeExisting'] }), oclStep({ objects: ['fx.C.Rider'], disposition: ['likeExisting'], offset: p3(0, 10) })] },
  ];

  return {
    ...b,
    objects: [...(b.objects ?? []), ...extra, ...centerWithExit(b.objects ?? [])],
    locomotors: [
      ...(b.locomotors ?? []),
      { id: 'fx.C.ChinookLoco', surfaces: ['air'], speed: 150, acceleration: 60, braking: 100, lift: 120, turnRateDegPerSec: 180, preferredHeight: 100, appearance: 'hover', zAxis: 'surfaceRelativeHeight' },
      { id: 'fx.C.TaxiLoco', surfaces: ['air'], speed: 30, acceleration: 30, braking: 50, lift: 120, turnRateDegPerSec: 90, preferredHeight: 0, appearance: 'hover', zAxis: 'surfaceRelativeHeight' },
    ],
    upgrades: [
      ...(b.upgrades ?? []),
      { id: 'fx.C.UpHeal', type: 'object', cost: { money: 100, buildTimeSec: 5 } },
      { id: 'fx.C.UpFire', type: 'object', cost: { money: 100, buildTimeSec: 5 } },
      { id: 'fx.Upgrade_Veterancy_VETERAN', type: 'object', cost: { money: 0, buildTimeSec: 0 } },
      { id: 'fx.Upgrade_Veterancy_ELITE', type: 'object', cost: { money: 0, buildTimeSec: 0 } },
      { id: 'fx.Upgrade_Veterancy_HEROIC', type: 'object', cost: { money: 0, buildTimeSec: 0 } },
    ],
    gameData: { ...(b.gameData ?? {}), hooks: { veteranUpgrade: 'fx.Upgrade_Veterancy_VETERAN', eliteUpgrade: 'fx.Upgrade_Veterancy_ELITE', heroicUpgrade: 'fx.Upgrade_Veterancy_HEROIC' } },
    crates,
    objectCreationLists: ocls,
  } as RulesetInput;
}

export interface CWorld {
  world: World;
  create(template: string, owner: number, x?: number, y?: number, z?: number): SimObject;
  /** `create` followed by the create modules' build-complete step. */
  make(template: string, owner?: number, x?: number, y?: number, z?: number): SimObject;
  run(ticks: number): void;
}

/** The base ruleset plus WP-C's additions on the real engine parts: players 1 (USA, human) and 2 (China, enemies of 1). */
export function makeCWorld(opts: { seed?: number; ruleset?: RulesetInput; computer2?: boolean; extraFactories?: readonly ComponentFactory[] } = {}): CWorld {
  const map = flat(80, 60);
  const content = compileContent(opts.ruleset ?? baseCRuleset());
  const parts = realParts(map, content);
  const world = createSim({
    seed: opts.seed ?? 1,
    content: parts.content ?? content,
    map,
    players: [
      { index: 1, faction: 'fx.FactionUsa', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }], sciences: ['fx.SCIENCE_Rank1', 'fx.SCIENCE_Rank2'] },
      { index: 2, faction: 'fx.FactionChina', color: 2, money: 0, ...(opts.computer2 === true ? { type: 'computer' as const } : {}) },
    ],
    factories: [...parts.factories, ...(opts.extraFactories ?? [])],
    services: parts.services,
    debugCommands: true,
  });
  parts.bind?.(world);
  const create = (template: string, owner: number, x = 400, y = 400, z = 0): SimObject => world.create(template, owner, { x, y, z }, 0);
  return {
    world,
    create,
    make(template, owner = 1, x = 400, y = 400, z = 0) {
      const o = create(template, owner, x, y, z);
      world.buildComplete(o);
      return o;
    },
    run(ticks) {
      for (let i = 0; i < ticks; i++) world.step();
    },
  };
}
