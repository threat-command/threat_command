// gen.rules/5 component config mappers (GLA milestone plan section 6 items 1 and 2, WP-D acceptance 1): every one of the 26 GLA component types has a hand-written block here with a
// literal expected config, and the keys a mapper consumes leave `unmapped` (mutation 22: a mapper that leaves a consumed key in `unmapped`, or drops the key and lets the default
// stand, fails the test of its type below). The leftovers asserted are presentation only (sounds, FX, voice lines, particle systems).
import { describe, expect, it } from 'vitest';
import type { ObjectEntryV4 } from '@threat-command/packs';
import { COMPONENT_CONFIG_DESCRIPTORS_V5, SIM_COMPONENT_TYPES_V4, SIM_COMPONENT_TYPES_V5, validateComponentConfigV5 } from '@threat-command/packs/sim';
import type { BoneLookup } from '../../../src/rules/contracts';
import { COMPONENT_MAPPERS_V4, COMPONENT_MAPPERS_V5, componentMapperForSchema } from '../../../src/rules/map/components/index';
import { MODULE_MAP } from '../../../src/rules/moduleMap';
import { runMapper } from './helpers';

const IDS = {
  object: ['GLAHoleBarracks', 'GLAInfantryWorker', 'Chem_GLABarracks', 'Rebel', 'Terrorist', 'Kell', 'AmericaParachute', 'Parachute2', 'Payload'],
  upgrade: ['Upgrade_A', 'Upgrade_B', 'Upgrade_C'],
  weapon: ['DemoBlast'],
  science: ['SCIENCE_GLA'],
  specialPower: ['SP_Cash'],
  commandSet: ['BikeRebelSet', 'BikeKellSet'],
  objectCreationList: ['OCL_Poison', 'OCL_Start', 'OCL_Ground', 'OCL_Final'],
};
const p = (x: number, y: number, z: number) => ({ x, y, z });
const DRAW = `Draw = W3DModelDraw ModuleTag_Draw
DefaultConditionState
Model = Stash
End
End
`;
const BONES: BoneLookup = (model) => {
  if (model !== 'stash') return undefined;
  const m = new Map<string, { x: number; y: number; z: number }>();
  m.set('spawnpoint01', p(1, 2, 3)); m.set('spawnpoint02', p(4, 5, 6)); m.set('spawnpoint04', p(99, 99, 99)); // 03 is missing: the series stops at the first gap
  return m;
};

const row = (type: string) => MODULE_MAP.find((r) => r.type === type)!;
const run = (body: string, ctx: { bones?: BoneLookup } = {}) =>
  runMapper<ObjectEntryV4>('object', `Object T\n${DRAW}${body}\nEnd\n`, { modules: MODULE_MAP, ids: IDS, rulesSchema: 5, ...ctx });
/** One module of `type` made from `lines`; its component, the leftovers and every error the mapper reported. */
function mod(type: string, lines: string, ctx: { bones?: BoneLookup } = {}) {
  const r = row(type);
  const word = r.slot === 'body' ? 'Body' : 'Behavior';
  const res = run(`${word} = ${r.zh} ModuleTag_T\n${lines}\nEnd`, ctx);
  const components = res.entry.components.filter((c) => c.type !== 'renderer.model');
  expect(components, `${type}: one component`).toHaveLength(1);
  return { ...res, c: components[0]!, errors: res.diags.filter((d) => d.severity === 'error') };
}
/** The leftover lines of the module (what stays in `unmapped`). */
const left = (c: { unmapped: unknown[] }): string[] => c.unmapped.flatMap((u) => (typeof u === 'object' && u !== null ? (u as { entries: string[] }).entries : [u as string]));

const filter = { deathTypes: expect.any(Array), veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [] };
const mux0 = { triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false };
const crate0 = { forbidOwnerPlayer: false, buildingPickup: false, humanOnly: false, pickupScience: null, requiredKindOf: [], forbiddenKindOf: [] };
const containDefaults = {
  forbidInsideKindOf: [], allowAlliesInside: true, allowEnemiesInside: true, allowNeutralInside: true, damagePercentToUnits: 0, burnedDeathToUnits: true,
  exitDelayMs: 0, numberOfExitPaths: 1, passengersAllowedToFire: false, passengersInTurret: false, doorOpenTimeMs: 33, exitBone: null,
};
const keys0 = {
  goAggressiveOnExit: false, delayExitInAir: false, weaponBonusPassedToPassengers: false, scatterNearbyOnExit: true, orientLikeContainerOnExit: false, keepContainerVelocityOnExit: false,
  exitPitchRateDegPerSec: 0, destroyRidersWhoAreNotFreeToExit: false,
};

describe('the gen.rules/5 mapper table', () => {
  it('is exactly the 26 types of simComponentsV5; schema 5 adds it, schema 4 does not know the 24 new types', () => {
    expect(Object.keys(COMPONENT_MAPPERS_V5).sort()).toEqual([...SIM_COMPONENT_TYPES_V5].sort());
    expect(SIM_COMPONENT_TYPES_V5).toHaveLength(26);
    for (const t of SIM_COMPONENT_TYPES_V5) {
      expect(componentMapperForSchema(t, 5), t).toBe(COMPONENT_MAPPERS_V5[t]);
      if (t !== 'container.transport' && t !== 'body.undead') expect(componentMapperForSchema(t, 4), t).toBeUndefined();
    }
    // the two partial types keep their schema-4 mapper below schema 5
    expect(componentMapperForSchema('container.transport', 4)).not.toBe(COMPONENT_MAPPERS_V5['container.transport']);
    expect(componentMapperForSchema('body.undead', 4)).toBeDefined();
    // the other types are untouched
    for (const t of SIM_COMPONENT_TYPES_V4) expect(componentMapperForSchema(t, 5), t).toBe((COMPONENT_MAPPERS_V4 as Record<string, unknown>)[t]);
  });
  it('every type is a row of the module map with domain rules', () => {
    for (const t of SIM_COMPONENT_TYPES_V5) {
      const rows = MODULE_MAP.filter((r) => r.type === t);
      expect(rows.length, t).toBeGreaterThan(0);
      for (const r of rows) expect(r.domain, `${t} ${r.zh}`).toBe('rules');
    }
  });

  for (const type of SIM_COMPONENT_TYPES_V5) {
    it(`${type}: an empty module maps to a complete config (constructor defaults) that validates, leaving nothing behind`, () => {
      const { c, unaccounted, errors } = mod(type, '');
      expect(c.type).toBe(type);
      expect(validateComponentConfigV5(type, c.config)).toEqual({ ok: true, errors: [] });
      const props = Object.keys((COMPONENT_CONFIG_DESCRIPTORS_V5[type] as { props: object }).props).sort();
      const optional = (COMPONENT_CONFIG_DESCRIPTORS_V5[type] as { optional?: readonly string[] }).optional ?? [];
      // every field of the descriptor is present, except the optional ones a transport leaves out when they are false / 0
      expect(Object.keys(c.config).sort()).toEqual(props.filter((k) => !optional.includes(k) || k === 'scatterNearbyOnExit').sort());
      expect(c.unmapped).toEqual([]);
      expect(unaccounted).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

describe('WP-A types', () => {
  it('WorkerAIUpdate: the dozer keys, the supply-truck keys and the boost; AIUpdate keys are read; the voice line stays', () => {
    const { c, errors } = mod('ai.worker', `RepairHealthPercentPerSecond = 2%
      BoredTime = 5000
      BoredRange = 150
      MaxBoxes = 3
      UpgradedSupplyBoost = 25
      SupplyCenterActionDelay = 150
      SupplyWarehouseActionDelay = 160
      SupplyWarehouseScanDistance = 700
      SuppliesDepletedVoice = WorkerVoiceSuppliesDepleted
      AutoAcquireEnemiesWhenIdle = Yes`);
    expect(errors).toEqual([]);
    expect(c.config).toMatchObject({
      repairHealthPercentPerSecond: 2, boredTimeMs: 5000, boredRange: 150, maxBoxes: 3, upgradedSupplyBoost: 25,
      supplyCenterActionDelayMs: 150, supplyWarehouseActionDelayMs: 160, supplyWarehouseScanDistance: 700,
      autoAcquire: { whenIdle: true }, moodCheckRateMs: 2000, turrets: [],
    });
    expect(left(c)).toEqual(['SuppliesDepletedVoice WorkerVoiceSuppliesDepleted']);
    // constructor defaults: nothing carried, the warehouse scan 100
    expect(mod('ai.worker', '').c.config).toMatchObject({ maxBoxes: 0, supplyWarehouseScanDistance: 100, upgradedSupplyBoost: 0, repairHealthPercentPerSecond: 0 });
  });
  it('RebuildHoleExposeDie: the hole and its health', () => {
    const { c, errors } = mod('death.rebuildHole', 'HoleName = GLAHoleBarracks\nHoleMaxHealth = 500.0');
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ ...filter, holeName: 'zh.GLAHoleBarracks', holeMaxHealth: 500 });
    expect(c.unmapped).toEqual([]);
  });
  it('RebuildHoleBehavior: the worker, the respawn delay and the regeneration as written; the default is 10 (0.1 as a fraction)', () => {
    const { c, errors } = mod('rebuildHole', 'WorkerObjectName = GLAInfantryWorker\nWorkerRespawnDelay = 20000\nHoleHealthRegen%PerSecond = 0.5%');
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ workerObjectName: 'zh.GLAInfantryWorker', workerRespawnDelayMs: 20000, holeHealthRegenPercentPerSecond: 0.5 });
    expect(c.unmapped).toEqual([]);
    expect(mod('rebuildHole', 'WorkerObjectName = GLAInfantryWorker').c.config).toMatchObject({ workerRespawnDelayMs: 0, holeHealthRegenPercentPerSecond: 10 });
  });
  it('ReplaceObjectUpgrade: the upgrade mux and the replacement object', () => {
    const { c, errors } = mod('upgrade.replaceObject', 'ReplaceObject = Chem_GLABarracks\nTriggeredBy = Upgrade_A Upgrade_B\nConflictsWith = Upgrade_C');
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ ...mux0, triggeredBy: ['zh.Upgrade_A', 'zh.Upgrade_B'], conflictsWith: ['zh.Upgrade_C'], replaceObject: 'zh.Chem_GLABarracks' });
    expect(c.unmapped).toEqual([]);
  });
  it('SalvageCrateCollide: the shared crate keys and the chances as percents; the defaults are 100, 25, 75, 25 and 75', () => {
    const { c, errors } = mod('crate.salvage', `ForbiddenKindOf = PROJECTILE
      BuildingPickup = Yes
      PickupScience = SCIENCE_GLA
      WeaponChance = 90%
      LevelChance = 30%
      MoneyChance = 60%
      MinMoney = 10
      MaxMoney = 20`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      ...crate0, buildingPickup: true, pickupScience: 'zh.SCIENCE_GLA', forbiddenKindOf: ['projectile'],
      weaponChancePercent: 90, levelChancePercent: 30, moneyChancePercent: 60, minMoney: 10, maxMoney: 20,
    });
    expect(c.unmapped).toEqual([]);
    expect(mod('crate.salvage', '').c.config).toMatchObject({ weaponChancePercent: 100, levelChancePercent: 25, moneyChancePercent: 75, minMoney: 25, maxMoney: 75 });
  });
  it('CashBountyPower: the power and the percent', () => {
    const { c, errors } = mod('power.cashBounty', 'SpecialPowerTemplate = SP_Cash\nBounty = 20%');
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ specialPower: 'zh.SP_Cash', bountyPercent: 20 });
    expect(c.unmapped).toEqual([]);
  });
  it('SpawnPointProductionExitUpdate: the bone name and the SpawnPoint01.. bones of the model (the series stops at a gap); no bones without a lookup', () => {
    const { c, errors } = mod('productionExit.spawnPoint', 'SpawnPointBoneName = SpawnPoint', { bones: BONES });
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ spawnPointBoneName: 'SpawnPoint', spawnPoints: [p(1, 2, 3), p(4, 5, 6)] });
    expect(c.unmapped).toEqual([]);
    expect(mod('productionExit.spawnPoint', 'SpawnPointBoneName = SpawnPoint').c.config).toEqual({ spawnPointBoneName: 'SpawnPoint', spawnPoints: [] });
  });
  it('DemoTrapUpdate: the modes, the three slots, the range, the ignored kinds and the weapon', () => {
    const { c, errors } = mod('demoTrap', `DefaultProximityMode = Yes
      DetonationWeaponSlot = PRIMARY
      ProximityModeWeaponSlot = SECONDARY
      ManualModeWeaponSlot = TERTIARY
      TriggerDetonationRange = 40.0
      IgnoreTargetTypes = PROJECTILE UNATTACKABLE
      ScanRate = 500
      AutoDetonationWithFriendsInvolved = Yes
      DetonationWeapon = DemoBlast
      DetonateWhenKilled = Yes`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      defaultProximityMode: true, detonationWeaponSlot: 'primary', proximityModeWeaponSlot: 'secondary', manualModeWeaponSlot: 'tertiary', triggerDetonationRange: 40,
      ignoreTargetTypes: ['projectile', 'unattackable'], scanRateMs: 500, autoDetonationWithFriendsInvolved: true, detonationWeapon: 'zh.DemoBlast', detonateWhenKilled: true,
    });
    expect(c.unmapped).toEqual([]);
  });
  it('GrantStealthBehavior: the growing radius and the kinds; the particle system stays; the constructor radius is 0 to 200 at 10', () => {
    const { c, errors } = mod('grantStealth', 'StartRadius = 20.0\nFinalRadius = 100.0\nRadiusGrowRate = 10.0\nKindOf = VEHICLE INFANTRY\nRadiusParticleSystemName = Glow');
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ startRadius: 20, finalRadius: 100, radiusGrowRate: 10, kindOf: ['infantry', 'vehicle'] });
    expect(left(c)).toEqual(['RadiusParticleSystemName Glow']);
    expect(mod('grantStealth', '').c.config).toEqual({ startRadius: 0, finalRadius: 200, radiusGrowRate: 10, kindOf: [] });
  });
});

describe('WP-B types', () => {
  it('TunnelContain: the heal time; the OpenContain keys over INFANTRY and unlimited; the default heals in 1 frame', () => {
    const { c, errors } = mod('container.tunnel', 'TimeForFullHeal = 5000');
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ ...containDefaults, containMax: 0x7fffffff, allowInsideKindOf: ['infantry'], exitPaths: [], timeForFullHealMs: 5000 });
    expect(c.unmapped).toEqual([]);
    expect(mod('container.tunnel', '').c.config).toMatchObject({ timeForFullHealMs: 33 });
  });
  it('RiderChangeContain: the eight transport keys, the payload, each rider row and the scuttle timer; a dead command set is no override', () => {
    const { c, errors } = mod('container.riderChange', `Slots = 1
      ScatterNearbyOnExit = No
      HealthRegen%PerSec = 0
      DamagePercentToUnits = 100%
      BurnedDeathToUnits = No
      AllowInsideKindOf = INFANTRY
      ExitDelay = 250
      GoAggressiveOnExit = Yes
      InitialPayload = Rebel 1
      Rider2 = Rebel RIDER2 WEAPON_RIDER2 STATUS_RIDER2 BikeRebelSet SET_NORMAL
      Rider5 = Terrorist RIDER5 WEAPON_RIDER5 STATUS_RIDER5 NoSuchSet SET_SLUGGISH
      Rider4 = Kell RIDER4 WEAPON_RIDER4 STATUS_RIDER4 BikeKellSet SET_NORMAL
      ScuttleDelay = 1500
      ScuttleStatus = TOPPLED
      EnterSound = Enter`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      ...containDefaults, containMax: 1, allowInsideKindOf: ['infantry'], damagePercentToUnits: 100, burnedDeathToUnits: false, exitDelayMs: 250, exitPaths: [],
      initialPayload: { object: 'zh.Rebel', count: 1 }, armedRidersUpgradeMyWeaponSet: false, healthRegenPercentPerSec: 0,
      ...keys0, scatterNearbyOnExit: false, goAggressiveOnExit: true,
      riders: [
        { index: 2, template: 'zh.Rebel', modelCondition: 'rider2', weaponSetFlag: 'weaponRider2', status: 'rider2', commandSet: 'zh.BikeRebelSet', locomotorSet: 'normal' },
        { index: 4, template: 'zh.Kell', modelCondition: 'rider4', weaponSetFlag: 'weaponRider4', status: 'rider4', commandSet: 'zh.BikeKellSet', locomotorSet: 'normal' },
        { index: 5, template: 'zh.Terrorist', modelCondition: 'rider5', weaponSetFlag: 'weaponRider5', status: 'rider5', commandSet: null, locomotorSet: 'sluggish' },
      ],
      scuttleDelayMs: 1500, scuttleStatus: 'toppled',
    });
    expect(left(c)).toEqual(['EnterSound Enter']);
  });
  it('TransportContain: the eight keys are written only when they are not false / 0, and ScatterNearbyOnExit (true in EA) whenever it is not No', () => {
    const { c, errors } = mod('container.transport', `Slots = 5
      GoAggressiveOnExit = Yes
      DelayExitInAir = Yes
      WeaponBonusPassedToPassengers = Yes
      ScatterNearbyOnExit = Yes
      OrientLikeContainerOnExit = Yes
      KeepContainerVelocityOnExit = Yes
      ExitPitchRate = 30
      DestroyRidersWhoAreNotFreeToExit = Yes
      EnterSound = GarrisonEnter`);
    expect(errors).toEqual([]);
    expect(c.config).toMatchObject({ containMax: 5, ...keys0, goAggressiveOnExit: true, delayExitInAir: true, weaponBonusPassedToPassengers: true, scatterNearbyOnExit: true, orientLikeContainerOnExit: true, keepContainerVelocityOnExit: true, exitPitchRateDegPerSec: 30, destroyRidersWhoAreNotFreeToExit: true });
    expect(left(c)).toEqual(['EnterSound GarrisonEnter']);
    // a plain transport: only the true-by-default scatter; `No` writes nothing
    const plain = mod('container.transport', 'Slots = 3').c.config as Record<string, unknown>;
    expect(Object.keys(plain).filter((k) => k in keys0)).toEqual(['scatterNearbyOnExit']);
    const noScatter = mod('container.transport', 'Slots = 3\nScatterNearbyOnExit = No').c;
    expect(Object.keys(noScatter.config).filter((k) => k in keys0)).toEqual([]);
    expect(noScatter.unmapped).toEqual([]);
  });
  it('UndeadBody: the body keys and the second life (constructor 1)', () => {
    const { c, errors } = mod('body.undead', 'MaxHealth = 400\nInitialHealth = 400\nSecondLifeMaxHealth = 650.0');
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ maxHealth: 400, initialHealth: 400, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0, secondLifeMaxHealth: 650 });
    expect(c.unmapped).toEqual([]);
    expect(mod('body.undead', 'MaxHealth = 400').c.config).toMatchObject({ secondLifeMaxHealth: 1 });
  });
  it('BattleBusSlowDeathBehavior: the slow death keys, the passengers percent, the hulk delay and the three OCLs; FX lines stay', () => {
    const { c, errors } = mod('slowDeath.battleBus', `DeathTypes = ALL -CRUSHED -SPLATTED
      ProbabilityModifier = 5
      ModifierBonusPerOverkillPercent = 20%
      FXStartUndeath = FX_Start
      OCLStartUndeath = OCL_Start
      FXHitGround = FX_Ground
      OCLHitGround = OCL_Ground
      ThrowForce = 100.0
      PercentDamageToPassengers = 50%
      EmptyHulkDestructionDelay = 1000
      DestructionDelay = 100
      DestructionDelayVariance = 200
      FX = FINAL FX_Final
      OCL = FINAL OCL_Final`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      ...filter, deathTypes: expect.not.arrayContaining(['crushed', 'splatted']), probabilityModifier: 5, modifierBonusPerOverkillPercent: 20, destructionDelayMs: 100, destructionDelayVarianceMs: 200,
      throwForce: 100, percentDamageToPassengers: 50, emptyHulkDestructionDelayMs: 1000, oclStartUndeath: 'zh.OCL_Start', oclHitGround: 'zh.OCL_Ground', oclFinal: 'zh.OCL_Final',
    });
    expect(left(c).sort()).toEqual(['FX FINAL FX_Final', 'FXHitGround FX_Ground', 'FXStartUndeath FX_Start']);
    expect(mod('slowDeath.battleBus', '').c.config).toMatchObject({ probabilityModifier: 10, throwForce: 1, percentDamageToPassengers: 0, oclFinal: null });
  });
  it('MobMemberSlavedUpdate: the radii, the squirrelliness, and the bail time (a frame count in the INI) in milliseconds', () => {
    const { c, errors } = mod('mobMemberSlaved', 'MustCatchUpRadius = 70\nNoNeedToCatchUpRadius = 25\nSquirrelliness = 0.05\nCatchUpCrisisBailTime = 30');
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ mustCatchUpRadius: 70, noNeedToCatchUpRadius: 25, squirrelliness: 0.05, catchUpCrisisBailTimeMs: 1000 });
    expect(c.unmapped).toEqual([]);
    expect(mod('mobMemberSlaved', '').c.config).toMatchObject({ mustCatchUpRadius: 50, noNeedToCatchUpRadius: 25, squirrelliness: 0 });
  });
  it('FireOCLAfterWeaponCooldownUpdate: the upgrade mux, the slot, the creation list and the lifetime rule', () => {
    const { c, errors } = mod('spawnAfterCooldown', `WeaponSlot = SECONDARY
      OCL = OCL_Poison
      MinShotsToCreateOCL = 4
      OCLLifetimePerSecond = 10000
      OCLLifetimeMaxCap = 180000
      TriggeredBy = Upgrade_A Upgrade_B
      ConflictsWith = Upgrade_C`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      ...mux0, triggeredBy: ['zh.Upgrade_A', 'zh.Upgrade_B'], conflictsWith: ['zh.Upgrade_C'], weaponSlot: 'secondary', ocl: 'zh.OCL_Poison', minShotsToCreateOcl: 4,
      oclLifetimePerSecondMs: 10000, oclLifetimeMaxCapMs: 180000,
    });
    expect(c.unmapped).toEqual([]);
    expect(mod('spawnAfterCooldown', '').c.config).toMatchObject({ weaponSlot: 'primary', minShotsToCreateOcl: 1, oclLifetimePerSecondMs: 1000, oclLifetimeMaxCapMs: 33333 });
  });
});

describe('WP-C types', () => {
  it('HijackerUpdate: the parachute object', () => {
    const { c, errors } = mod('hijacker', 'ParachuteName = AmericaParachute');
    expect(errors).toEqual([]);
    expect(c.config).toEqual({ parachuteName: 'zh.AmericaParachute' });
    expect(c.unmapped).toEqual([]);
    expect(mod('hijacker', '').c.config).toEqual({ parachuteName: null });
  });
  it('the hijack, car-bomb, command-centre, superweapon and fake-building collides carry the shared crate keys; the execute FX stays', () => {
    for (const type of ['infiltrate.hijack', 'infiltrate.carBomb', 'infiltrate.commandCenter', 'infiltrate.superweapon', 'infiltrate.fakeBuilding']) {
      const { c, errors } = mod(type, 'RequiredKindOf = VEHICLE\nBuildingPickup = Yes\nForbidOwnerPlayer = Yes\nHumanOnly = Yes\nExecuteFX = FX_Done');
      expect(errors, type).toEqual([]);
      expect(c.config, type).toEqual({ ...crate0, forbidOwnerPlayer: true, buildingPickup: true, humanOnly: true, requiredKindOf: ['vehicle'] });
      expect(left(c), type).toEqual(['ExecuteFX FX_Done']);
    }
  });
  it('the sabotage collides add their one number: power window, cash, production pause and internet pause', () => {
    const cases: [string, string, string, number][] = [
      ['infiltrate.powerPlant', 'SabotagePowerDuration = 30000', 'sabotagePowerDurationMs', 30000],
      ['infiltrate.supplyCenter', 'StealCashAmount = 1000', 'stealCashAmount', 1000],
      ['infiltrate.militaryFactory', 'SabotageDuration = 30000', 'sabotageDurationMs', 30000],
      ['infiltrate.internetCenter', 'SabotageDuration = 15000', 'sabotageDurationMs', 15000],
    ];
    for (const [type, line, field, value] of cases) {
      const { c, errors } = mod(type, `BuildingPickup = Yes\n${line}`);
      expect(errors, type).toEqual([]);
      expect(c.config, type).toEqual({ ...crate0, buildingPickup: true, [field]: value });
      expect(c.unmapped, type).toEqual([]);
      expect((mod(type, '').c.config as Record<string, number>)[field], `${type} default`).toBe(0);
    }
  });
});
