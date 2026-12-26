// gen.rules/4 component config mappers (Milestone 6b plan section 6 item 3, WP-D acceptance 1): every one of the 57 M6b component types has a
// hand-written block here with a literal expected config, and the keys a mapper consumes leave `unmapped` (mutation 25: a mapper that leaves a
// consumed key in `unmapped`, or that drops the key and lets the default stand, fails the test of its type below). The leftovers asserted are
// presentation only (sounds, FX, particle systems, decals).
import { describe, expect, it } from 'vitest';
import type { ObjectEntryV4 } from '@threat-command/packs';
import { COMPONENT_CONFIG_DESCRIPTORS_V4, SIM_COMPONENT_TYPES_V3, SIM_COMPONENT_TYPES_V4, validateComponentConfigV4 } from '@threat-command/packs/sim';
import type { BoneLookup } from '../../../src/rules/contracts';
import { COMPONENT_MAPPERS_V3, COMPONENT_MAPPERS_V4, componentMapperForSchema } from '../../../src/rules/map/components/index';
import { M6B_MAPPED_TYPES } from '../../../src/rules/map/components/m6b';
import { MODULE_MAP } from '../../../src/rules/moduleMap';
import { runMapper } from './helpers';

const IDS = {
  object: ['Ref', 'Mine', 'MineUp', 'Flare', 'Gunship3', 'Gattling', 'Bomb', 'Missile', 'Chute', 'Debris', 'Remnant', 'Roster', 'SpecialThing', 'Stick'],
  upgrade: ['Upgrade_A', 'Upgrade_B', 'Upgrade_Boost', 'Upgrade_Mines2'],
  weapon: ['HowitzerW', 'Shockwave', 'OccupantW', 'CrushW', 'ReactPristine', 'ReactDamaged', 'ContW', 'DetW', 'StickW', 'PdlW', 'BombW'],
  science: ['SCIENCE_One', 'SCIENCE_Two', 'SCIENCE_Cash2', 'SCIENCE_Spectre'],
  specialPower: ['SP_Test', 'SP_Other'],
  objectCreationList: ['OCL_A', 'OCL_B', 'OCL_C', 'OCL_D', 'OCL_E', 'OCL_F'],
};
const SIDES = { america: { id: 'zh.FactionAmerica', baseSide: 'america' }, chinaarmy: { id: 'zh.FactionChinaArmy', baseSide: 'china' } };

// a building with a garrisoned model per damage state (a decoy with an extra condition must lose the best match), and bones named as EA reads them
const DRAW = `Draw = W3DModelDraw ModuleTag_Draw
DefaultConditionState
Model = Bldg
End
ConditionState = GARRISONED
Model = Bldg_G
End
ConditionState = GARRISONED DAMAGED
Model = Bldg_GD
End
ConditionState = GARRISONED DAMAGED NIGHT
Model = Bldg_Decoy
End
ConditionState = GARRISONED REALLYDAMAGED
Model = Bldg_GR
End
End
`;
const p = (x: number, y: number, z: number) => ({ x, y, z });
const BONES: BoneLookup = (model) => {
  const m = new Map<string, { x: number; y: number; z: number }>();
  if (model === 'bldg_g') {
    m.set('firepoint01', p(1, 2, 3)); m.set('firepoint02', p(4, 5, 6)); m.set('firepoint04', p(99, 99, 99)); // 03 is missing: the series stops at the first gap
    m.set('station01', p(7, 8, 9)); m.set('station02', p(10, 11, 12)); m.set('station03', p(13, 14, 15));
    return m;
  }
  if (model === 'bldg_gd') { m.set('firepoint01', p(21, 22, 23)); return m; }
  if (model === 'bldg_decoy') { m.set('firepoint01', p(-1, -1, -1)); return m; }
  if (model === 'bldg') { m.set('firepoint01', p(-2, -2, -2)); return m; }
  return undefined;
};

const row = (type: string) => MODULE_MAP.find((r) => r.type === type)!;
const run = (body: string, extra = '') =>
  runMapper<ObjectEntryV4>('object', `Object T\n${DRAW}${extra}${body}\nEnd\n`, { modules: MODULE_MAP, ids: IDS, sides: SIDES, rulesSchema: 4, bones: BONES, laserOuterWidth: (n) => (n === 'OrbitalLaser' ? 26 : undefined) });
/** One module of `type` made from `lines`; its component, the leftovers and every error the mapper reported. */
function mod(type: string, lines: string, extra = '') {
  const r = row(type);
  const word = r.slot === 'body' ? 'Body' : 'Behavior';
  const res = run(`${word} = ${r.zh} ModuleTag_T\n${lines}\nEnd`, extra);
  const components = res.entry.components.filter((c) => c.type !== 'renderer.model');
  expect(components, `${type}: one component`).toHaveLength(1);
  return { ...res, c: components[0]!, errors: res.diags.filter((d) => d.severity === 'error') };
}
/** The leftover lines of the module (what stays in `unmapped`). */
const left = (c: { unmapped: unknown[] }): string[] => c.unmapped.flatMap((u) => (typeof u === 'object' && u !== null ? (u as { entries: string[] }).entries : [u as string]));

const d3 = p(0, 0, 0);
const filter = { deathTypes: expect.any(Array), veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [] };
const mux0 = { triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false };
const aiDefaults = {
  autoAcquire: { whenIdle: false, stealthed: false, notWhileAttacking: false, attackBuildings: false },
  moodCheckRateMs: 2000, forbidPlayerCommands: false, turretsLinked: false, turrets: [],
};
const containDefaults = {
  forbidInsideKindOf: [], allowAlliesInside: true, allowEnemiesInside: true, allowNeutralInside: true, damagePercentToUnits: 0, burnedDeathToUnits: true,
  exitDelayMs: 0, numberOfExitPaths: 1, passengersAllowedToFire: false, passengersInTurret: false, doorOpenTimeMs: 33, exitBone: null,
};
const base = (specialPower: string | null, startsPaused = false, scripted = false) => ({ specialPower, startsPaused, scriptedSpecialPowerOnly: scripted });

describe('the M6b mapper table', () => {
  it('is exactly the 57 types of simComponentsV4 and shares none with the M6 table', () => {
    expect(Object.keys(COMPONENT_MAPPERS_V4).sort()).toEqual([...SIM_COMPONENT_TYPES_V4].sort());
    expect([...M6B_MAPPED_TYPES].sort()).toEqual([...SIM_COMPONENT_TYPES_V4].sort());
    for (const t of SIM_COMPONENT_TYPES_V4) expect(Object.keys(COMPONENT_MAPPERS_V3).includes(t), t).toBe(false);
    expect(SIM_COMPONENT_TYPES_V4).toHaveLength(57);
  });
  it('schema 4 adds the M6b set (and replaces the Chinook mapper); schema 3 and below do not know the M6b types', () => {
    for (const t of SIM_COMPONENT_TYPES_V4) {
      expect(componentMapperForSchema(t, 4), t).toBeDefined();
      if (t !== 'ai.chinook' && t !== 'body.hive') expect(componentMapperForSchema(t, 3), t).toBeUndefined();
    }
    expect(componentMapperForSchema('ai.chinook', 4)).not.toBe(componentMapperForSchema('ai.chinook', 3));
    for (const t of SIM_COMPONENT_TYPES_V3) expect(componentMapperForSchema(t, 4), t).toBe(componentMapperForSchema(t, 3));
  });
  it('every M6b type is a row of the module map with domain rules', () => {
    for (const t of SIM_COMPONENT_TYPES_V4) {
      const rows = MODULE_MAP.filter((r) => r.type === t);
      expect(rows.length, t).toBeGreaterThan(0);
      for (const r of rows) expect(r.domain, `${t} ${r.zh}`).toBe('rules');
    }
  });

  for (const type of SIM_COMPONENT_TYPES_V4) {
    it(`${type}: an empty module maps to a complete config (constructor defaults) that validates, leaving nothing behind`, () => {
      const { c, unaccounted, errors } = mod(type, '');
      expect(c.type).toBe(type);
      expect(validateComponentConfigV4(type, c.config)).toEqual({ ok: true, errors: [] });
      // Every required field is present and nothing outside the descriptor. A field the descriptor marks optional may be absent: slaved.fireAtMasterTarget is 2050-only and Zero Hour's mapper never emits it.
      const d = COMPONENT_CONFIG_DESCRIPTORS_V4[type] as { props: object; optional?: readonly string[] };
      const all = Object.keys(d.props);
      const keys = Object.keys(c.config);
      expect(all.filter((k) => !(d.optional ?? []).includes(k)).filter((k) => !keys.includes(k)), 'a required field of the descriptor is missing').toEqual([]);
      expect(keys.filter((k) => !all.includes(k)), 'a field outside the descriptor').toEqual([]);
      if (type === 'slaved') expect(keys).not.toContain('fireAtMasterTarget');
      expect(c.unmapped).toEqual([]);
      expect(unaccounted).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

describe('WP-A: powers and airborne delivery', () => {
  it('OCLSpecialPower: the OCL, the science upgrades in order, the create location and the two flags', () => {
    const { c, errors } = mod('power.spawn', `SpecialPowerTemplate = SP_Test
      OCL = OCL_A
      UpgradeOCL = SCIENCE_One OCL_B
      UpgradeOCL = SCIENCE_Two OCL_C
      CreateLocation = CREATE_ABOVE_LOCATION
      ReferenceObject = Ref
      OCLAdjustPositionToPassable = Yes
      StartsPaused = Yes
      ScriptedSpecialPowerOnly = Yes
      InitiateSound = Snd`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      ...base('zh.SP_Test', true, true), ocl: 'zh.OCL_A', upgradeOcls: [{ science: 'zh.SCIENCE_One', ocl: 'zh.OCL_B' }, { science: 'zh.SCIENCE_Two', ocl: 'zh.OCL_C' }],
      createLocation: 'createAboveLocation', referenceObject: 'zh.Ref', adjustPositionToPassable: true,
    });
    expect(left(c)).toEqual(['InitiateSound Snd']);
  });
  it('OCLSpecialPower: the defaults are edge near source, no OCL, not passable', () => {
    const { c } = mod('power.spawn', 'SpecialPowerTemplate = SP_Other');
    expect(c.config).toEqual({ ...base('zh.SP_Other'), ocl: null, upgradeOcls: [], createLocation: 'createAtEdgeNearSource', referenceObject: null, adjustPositionToPassable: false });
  });
  it('SpecialAbility: the update-starts-attack flag', () => {
    const { c } = mod('power.ability', 'SpecialPowerTemplate = SP_Test\nUpdateModuleStartsAttack = Yes\nStartsPaused = Yes\nInitiateSound = S');
    expect(c.config).toEqual({ ...base('zh.SP_Test', true), updateModuleStartsAttack: true });
    expect(left(c)).toEqual(['InitiateSound S']);
  });
  it('CashHackSpecialPower: the base amount and the amount per science', () => {
    const { c } = mod('power.cashHack', 'SpecialPowerTemplate = SP_Test\nMoneyAmount = 1000\nUpgradeMoneyAmount = SCIENCE_Cash2 2000\nUpgradeMoneyAmount = SCIENCE_One 4000');
    expect(c.config).toEqual({ ...base('zh.SP_Test'), moneyAmount: 1000, upgradeMoneyAmounts: [{ science: 'zh.SCIENCE_Cash2', amount: 2000 }, { science: 'zh.SCIENCE_One', amount: 4000 }] });
    expect(c.unmapped).toEqual([]);
  });
  it('SpyVisionSpecialPower: base, bonus per captured building and maximum duration', () => {
    const { c } = mod('power.spyVision', 'SpecialPowerTemplate = SP_Test\nBaseDuration = 30000\nBonusDurationPerCaptured = 10000\nMaxDuration = 240000');
    expect(c.config).toEqual({ ...base('zh.SP_Test'), baseDurationMs: 30000, bonusDurationPerCapturedMs: 10000, maxDurationMs: 240000 });
  });
  it('CleanupAreaPower: the move range', () => {
    const { c } = mod('power.cleanupArea', 'SpecialPowerTemplate = SP_Test\nMaxMoveDistanceFromLocation = 300.0');
    expect(c.config).toEqual({ ...base('zh.SP_Test'), maxMoveDistanceFromLocation: 300 });
  });
  it('SpecialPowerCreate has no data; SpecialPowerCompletionDie names its power and takes the die filter', () => {
    expect(mod('onCreate.specialPower', '').c.config).toEqual({});
    const { c } = mod('death.powerCompletion', 'SpecialPowerTemplate = SP_Other\nDeathTypes = NONE +BURNED\nVeterancyLevels = ALL -REGULAR');
    expect(c.config).toEqual({ deathTypes: ['burned'], veterancyLevels: ['veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [], specialPower: 'zh.SP_Other' });
  });
  it('DeliverPayloadAIUpdate: the aircraft side of the delivery (the maximum attempts default to 0 here, the data class says 1)', () => {
    const { c, errors } = mod('ai.deliverPayload', `DoorDelay = 500
      DeliveryDistance = 450
      MaxAttempts = 4
      DropDelay = 300
      DropOffset = X:0 Y:0 Z:-10
      DropVariance = X:20 Y:30 Z:0
      PutInContainer = Chute
      MoodAttackCheckRate = 1000`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      ...aiDefaults, moodCheckRateMs: 1000, doorDelayMs: 500, deliveryDistance: 450, preOpenDistance: 0, maxAttempts: 4, dropDelayMs: 300, dropOffset: p(0, 0, -10),
      dropVariance: p(20, 30, 0), inheritTransportVelocity: false, exitPitchRateDegPerSec: 0, parachuteDirectly: false, visibleItemsDroppedPerInterval: 0, visibleNumBones: 0,
      visiblePayloadTemplateName: null, visiblePayloadWeaponTemplate: null, selfDestructObject: false, fireWeapon: false, diveStartDistance: 0, diveEndDistance: 0,
      strafingWeaponSlot: null, strafeLength: 0, putInContainer: 'zh.Chute',
    });
    expect(c.unmapped).toEqual([]);
    expect(mod('ai.deliverPayload', '').c.config).toMatchObject({ maxAttempts: 0 });
  });
  it('ParachuteContain: the rates (degrees per second), the damping and the open distance; open contain defaults', () => {
    const { c } = mod('container.parachute', 'PitchRateMax = 60\nRollRateMax = 45\nLowAltitudeDamping = 0.3\nParachuteOpenDist = 25.0\nAllowInsideKindOf = INFANTRY PARACHUTABLE\nParachuteOpenSound = Snd');
    expect(c.config).toEqual({
      ...containDefaults, containMax: 0x7fffffff, allowInsideKindOf: ['infantry', 'parachutable'], exitPaths: [{ start: null, end: null }],
      pitchRateMaxDegPerSec: 60, rollRateMaxDegPerSec: 45, lowAltitudeDamping: 0.3, parachuteOpenDist: 25,
    });
    expect(left(c)).toEqual(['ParachuteOpenSound Snd']);
  });
  it('ParticleUplinkCannonUpdate: the timings, the damage and the swath; the FX, bones and sounds stay', () => {
    const { c, errors } = mod('particleUplinkCannon', `SpecialPowerTemplate = SP_Test
      BeginChargeTime = 5000
      RaiseAntennaTime = 4667
      ReadyDelayTime = 2000
      WidthGrowTime = 2000
      BeamTravelTime = 2500
      TotalFiringTime = 10000
      RevealRange = 50.0
      SwathOfDeathDistance = 200.0
      SwathOfDeathAmplitude = 50.0
      DamagePerSecond = 400
      TotalDamagePulses = 40
      DamageType = PARTICLE_BEAM
      DamageRadiusScalar = 3.4
      ManualDrivingSpeed = 20
      ManualFastDrivingSpeed = 40
      DoubleClickToFastDriveDelay = 300
      DamagePulseRemnantObjectName = Remnant
      ParticleBeamLaserName = OrbitalLaser
      OuterEffectBoneName = FX
      GroundHitFX = FX_Hit`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      ...base('zh.SP_Test'), beginChargeMs: 5000, raiseAntennaMs: 4667, readyDelayMs: 2000, totalFiringMs: 10000, damagePerSecond: 400, totalDamagePulses: 40,
      widthGrowMs: 2000, beamTravelMs: 2500, damageType: 'particleBeam', damageRadiusScalar: 3.4, revealRange: 50, swathOfDeathDistance: 200, swathOfDeathAmplitude: 50,
      manualDrivingSpeed: 20, manualFastDrivingSpeed: 40, doubleClickToFastDriveDelayMs: 300, damagePulseRemnantObjectName: 'zh.Remnant', beamWidth: 26,
    });
    expect(left(c)).toEqual(['OuterEffectBoneName FX', 'GroundHitFX FX_Hit']);
  });
  it('NeutronMissileUpdate: the flight keys; MaxTurnRate defaults to the constructor 999 radians per frame in degrees per second', () => {
    const { c } = mod('neutronMissile', `DistanceToTravelBeforeTurning = 200
      MaxTurnRate = 7200
      ForwardDamping = 0.1
      RelativeSpeed = 2.0
      TargetFromDirectlyAbove = 10
      SpecialAccelFactor = 3
      SpecialSpeedTime = 1500
      SpecialSpeedHeight = 160
      SpecialJitterDistance = 0.4
      LaunchFX = FX`);
    expect(c.config).toEqual({
      distanceToTravelBeforeTurning: 200, maxTurnRateDegPerSec: 7200, forwardDamping: 0.1, relativeSpeed: 2, targetFromDirectlyAbove: 10, specialAccelFactor: 3,
      specialSpeedTimeMs: 1500, specialSpeedHeight: 160, specialJitterDistance: 0.4,
    });
    expect(left(c)).toEqual(['LaunchFX FX']);
    expect((mod('neutronMissile', '').c.config as { maxTurnRateDegPerSec: number }).maxTurnRateDegPerSec).toBeCloseTo(1717154.5, 0);
  });
  it('NeutronMissileSlowDeathBehavior: nine blasts with their radii and damage, the destruction delay and the radiation OCL', () => {
    const { c } = mod('slowDeath.neutronMissile', `DestructionDelay = 3501
      Blast1Enabled = Yes
      Blast1Delay = 580
      Blast1ScorchDelay = 100
      Blast1InnerRadius = 60.0
      Blast1OuterRadius = 60.0
      Blast1MaxDamage = 0.0
      Blast1MinDamage = 0.0
      Blast1ToppleSpeed = 0.5
      Blast1PushForce = 10.0
      Blast6Enabled = Yes
      Blast6Delay = 1180
      Blast6InnerRadius = 60.0
      Blast6OuterRadius = 210.0
      Blast6MaxDamage = 3500.0
      Blast6MinDamage = 200.0
      Blast6ToppleSpeed = 0.35
      Blast6PushForce = 4.0
      Blast9Delay = 999999
      OCL = MIDPOINT OCL_D
      FXList = INITIAL FX_Nuke
      ScorchMarkSize = 320`);
    const blasts = (c.config as { blasts: unknown[] }).blasts;
    expect(blasts).toHaveLength(9);
    expect(blasts[0]).toEqual({ enabled: true, delayMs: 580, innerRadius: 60, outerRadius: 60, maxDamage: 0, minDamage: 0, toppleSpeed: 0.5, pushForce: 10 });
    expect(blasts[5]).toEqual({ enabled: true, delayMs: 1180, innerRadius: 60, outerRadius: 210, maxDamage: 3500, minDamage: 200, toppleSpeed: 0.35, pushForce: 4 });
    expect(blasts[8]).toEqual({ enabled: false, delayMs: 999999, innerRadius: 0, outerRadius: 0, maxDamage: 0, minDamage: 0, toppleSpeed: 0, pushForce: 0 });
    expect(blasts[1]).toEqual({ enabled: false, delayMs: 0, innerRadius: 0, outerRadius: 0, maxDamage: 0, minDamage: 0, toppleSpeed: 0, pushForce: 0 });
    expect(c.config).toMatchObject({ destructionDelayMs: 3501, ocl: { location: 'midpoint', ocl: 'zh.OCL_D' } });
    expect(left(c)).toEqual(['Blast1ScorchDelay 100', 'FXList INITIAL FX_Nuke', 'ScorchMarkSize 320']);
  });
  it('NeutronBlastBehavior: the radius and the two flags (constructor: 10, airborne and allies hit)', () => {
    expect(mod('neutronBlast', 'BlastRadius = 70\nAffectAirborne = No\nAffectAllies = No').c.config).toEqual({ blastRadius: 70, affectAirborne: false, affectAllies: false });
    expect(mod('neutronBlast', '').c.config).toEqual({ blastRadius: 10, affectAirborne: true, affectAllies: true });
  });
  it('MissileLauncherBuildingUpdate: the three door times', () => {
    const { c } = mod('missileLauncherBuilding', 'SpecialPowerTemplate = SP_Test\nDoorOpenTime = 8000\nDoorWaitOpenTime = 2000\nDoorCloseTime = 8000\nDoorOpeningFX = FX');
    expect(c.config).toEqual({ ...base('zh.SP_Test'), doorOpenTimeMs: 8000, doorWaitOpenTimeMs: 2000, doorCloseTimeMs: 8000 });
    expect(left(c)).toEqual(['DoorOpeningFX FX']);
  });
  it('SpectreGunshipUpdate: the howitzer, the gattling OBJECT and the orbit; the decals and the FX stay', () => {
    const { c } = mod('spectreGunship', `SpecialPowerTemplate = SP_Test
      GattlingTemplateName = Gattling
      HowitzerFiringRate = 300
      OrbitTime = 10000
      HowitzerFollowLag = 400
      AttackAreaRadius = 150
      StrafingIncrement = 30
      OrbitInsertionSlope = 0.6
      RandomOffsetForHowitzer = 25
      TargetingReticleRadius = 30
      GunshipOrbitRadius = 260
      HowitzerWeaponTemplate = HowitzerW
      GattlingStrafeFXParticleSystem = Smoke`);
    expect(c.config).toEqual({
      ...base('zh.SP_Test'), howitzerWeapon: 'zh.HowitzerW', gattlingWeapon: 'zh.Gattling', randomOffsetForHowitzer: 25, targetingReticleRadius: 30,
      orbitInsertionSlope: 0.6, gunshipOrbitRadius: 260, howitzerFiringRateMs: 300, howitzerFollowLagMs: 400, strafingIncrement: 30, attackAreaRadius: 150, orbitTimeMs: 10000,
    });
    expect(left(c)).toEqual(['GattlingStrafeFXParticleSystem Smoke']);
  });
  it('SpectreGunshipDeploymentUpdate: the gunship, the science and the gunship create-location list', () => {
    const { c } = mod('spectreGunshipDeployment', `SpecialPowerTemplate = SP_Test
      GunshipTemplateName = Gunship3
      RequiredScience = SCIENCE_Spectre
      AttackAreaRadius = 220
      CreateLocation = CREATE_AT_EDGE_FARTHEST_FROM_SOURCE`);
    expect(c.config).toEqual({ ...base('zh.SP_Test'), requiredScience: 'zh.SCIENCE_Spectre', gunshipTemplateName: 'zh.Gunship3', attackAreaRadius: 220, createLocation: 'createAtEdgeFarthestFromSource' });
    expect(mod('spectreGunshipDeployment', '').c.config).toMatchObject({ createLocation: 'createAtEdgeFarthestFromTarget', attackAreaRadius: 200 });
  });
  it('EMPUpdate: the durations, the radius and the exclusions (constructor: 200 radius, one frame of life)', () => {
    const { c } = mod('emp', 'DisabledDuration = 10000\nLifetime = 3000\nEffectRadius = 10\nDoesNotAffect = ALLIES\nDoesNotAffectMyOwnBuildings = Yes\nStartFadeTime = 1500\nStartScale = 0.01');
    expect(c.config).toEqual({ disabledDurationMs: 10000, lifetimeMs: 3000, startFadeMs: 1500, effectRadius: 10, doesNotAffect: ['allies'], doesNotAffectMyOwnBuildings: true });
    expect(left(c)).toEqual(['StartScale 0.01']);
    expect(mod('emp', '').c.config).toEqual({ disabledDurationMs: 0, lifetimeMs: 33, startFadeMs: 0, effectRadius: 200, doesNotAffect: [], doesNotAffectMyOwnBuildings: false });
  });
  it('LeafletDropBehavior: the delay, the duration and the radius (constructor: 60)', () => {
    expect(mod('leafletDrop', 'Delay = 2500\nDisabledDuration = 20000\nAffectRadius = 110.0\nLeafletFXParticleSystem = P').c.config).toEqual({ disabledDurationMs: 20000, delayMs: 2500, affectRadius: 110 });
    expect(mod('leafletDrop', '').c.config).toEqual({ disabledDurationMs: 0, delayMs: 33, affectRadius: 60 });
  });
  it('WeaponBonusUpdate: the kinds, the window and the frenzy condition', () => {
    const { c } = mod('weaponBonus', 'RequiredAffectKindOf = CAN_ATTACK\nForbiddenAffectKindOf = STRUCTURE\nBonusDuration = 30000\nBonusDelay = 100000\nBonusRange = 200\nBonusConditionType = FRENZY_THREE');
    expect(c.config).toEqual({ requiredAffectKindOf: ['canAttack'], forbiddenAffectKindOf: ['structure'], bonusDurationMs: 30000, bonusDelayMs: 100000, bonusRange: 200, bonusConditionType: 'frenzyThree' });
  });
  it('SmartBombTargetHomingUpdate and BunkerBusterBehavior', () => {
    expect(mod('smartBombTargetHoming', 'CourseCorrectionScalar = 0.9').c.config).toEqual({ courseCorrectionScalar: 0.9 });
    expect(mod('smartBombTargetHoming', '').c.config).toEqual({ courseCorrectionScalar: 0.99 });
    const { c } = mod('bunkerBuster', `UpgradeRequired = Upgrade_A
      SeismicEffectRadius = 200
      SeismicEffectMagnitude = 5
      ShockwaveWeaponTemplate = Shockwave
      OccupantDamageWeaponTemplate = OccupantW
      DetonationFX = FX
      CrashThroughBunkerFXFrequency = 571`);
    expect(c.config).toEqual({ upgradeRequired: 'zh.Upgrade_A', seismicEffectRadius: 200, seismicEffectMagnitude: 5, shockwaveWeapon: 'zh.Shockwave', occupantDamageWeapon: 'zh.OccupantW' });
    expect(left(c)).toEqual(['DetonationFX FX', 'CrashThroughBunkerFXFrequency 571']);
    expect(mod('bunkerBuster', '').c.config).toMatchObject({ seismicEffectRadius: 140, seismicEffectMagnitude: 6 });
  });
});

describe('WP-B: vision, containers, the map world', () => {
  it('DynamicShroudClearingRangeUpdate: the shrink and grow timings', () => {
    const { c } = mod('dynamicShroudClearingRange', 'ChangeInterval = 50\nFinalVision = 250.0\nGrowDelay = 0\nGrowInterval = 10\nGrowTime = 1000\nShrinkDelay = 10000\nShrinkTime = 2500\nGridDecalTemplate\nTexture = EXGrid\nEnd');
    expect(c.config).toEqual({ finalVision: 250, changeIntervalMs: 50, shrinkDelayMs: 10000, shrinkTimeMs: 2500, growDelayMs: 0, growTimeMs: 1000, growIntervalMs: 10 });
    expect(c.unmapped).toEqual([{ block: 'Behavior DynamicShroudClearingRangeUpdate ModuleTag_T', entries: [{ block: 'GridDecalTemplate', entries: ['Texture EXGrid'] }] }]);
  });
  it('StealthUpgrade is the upgrade mux', () => {
    expect(mod('upgrade.stealth', 'TriggeredBy = Upgrade_A\nConflictsWith = Upgrade_B\nRemovesUpgrades = Upgrade_Boost\nRequiresAllTriggers = Yes').c.config).toEqual({
      triggeredBy: ['zh.Upgrade_A'], conflictsWith: ['zh.Upgrade_B'], removesUpgrades: ['zh.Upgrade_Boost'], requiresAllTriggers: true,
    });
  });
  it('GarrisonContain: the keys, and the fire points of each garrisoned damage state read from the matching model (the best match, not the default model)', () => {
    const { c, errors } = mod('container.garrison', `ContainMax = 10
      ImmuneToClearBuildingAttacks = Yes
      IsEnclosingContainer = No
      MobileGarrison = Yes
      InitialRoster = Roster 3
      HealObjects = Yes
      TimeForFullHeal = 5000
      DamagePercentToUnits = 50%
      EnterSound = GarrisonEnter`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      ...containDefaults, containMax: 10, allowInsideKindOf: ['infantry'], damagePercentToUnits: 50, exitPaths: [{ start: null, end: null }],
      immuneToClearBuildingAttacks: true, isEnclosingContainer: false, mobileGarrison: true, initialRoster: { object: 'zh.Roster', count: 3 }, healObjects: true, timeForFullHealMs: 5000,
      firePoints: { pristine: [p(1, 2, 3), p(4, 5, 6)], damaged: [p(21, 22, 23)], reallyDamaged: [] },
      stationPoints: [p(7, 8, 9), p(10, 11, 12), p(13, 14, 15)],
    });
    expect(left(c)).toEqual(['EnterSound GarrisonEnter']);
    // an enclosing garrison: the states with fewer bones keep the centre in the rest (EA starts every one of the 40 points at the structure's position)
    const enclosing = mod('container.garrison', 'ContainMax = 10\nIsEnclosingContainer = Yes').c.config as { firePoints: Record<string, unknown[]> };
    expect(enclosing.firePoints).toEqual({ pristine: [p(1, 2, 3), p(4, 5, 6)], damaged: [p(21, 22, 23), p(0, 0, 0)], reallyDamaged: [p(0, 0, 0), p(0, 0, 0)] });
  });
  it('GarrisonContain: the constructor defaults (infantry only, enclosing, 33 ms to heal) and no geometry without a bone lookup', () => {
    const { c } = mod('container.garrison', '');
    expect(c.config).toMatchObject({ allowInsideKindOf: ['infantry'], isEnclosingContainer: true, immuneToClearBuildingAttacks: false, initialRoster: null, healObjects: false, timeForFullHealMs: 33 });
    const bare = runMapper<ObjectEntryV4>('object', `Object T\n${DRAW}Behavior = GarrisonContain ModuleTag_T\nEnd\nEnd\n`, { modules: MODULE_MAP, ids: IDS, rulesSchema: 4 });
    expect(bare.entry.components.find((x) => x.type === 'container.garrison')!.config).toMatchObject({ firePoints: { pristine: [], damaged: [], reallyDamaged: [] }, stationPoints: [] });
  });
  it('HiveStructureBody: the body keys and the two damage-type lists (NONE +X, absent is none)', () => {
    const { c } = mod('body.hive', 'MaxHealth = 1000\nInitialHealth = 900\nPropagateDamageTypesToSlavesWhenExisting = NONE +SMALL_ARMS +POISON\nSwallowDamageTypesIfSlavesNotExisting = NONE +SNIPER');
    expect(c.config).toEqual({
      maxHealth: 1000, initialHealth: 900, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0,
      propagateDamageTypesToSlavesWhenExisting: ['smallArms', 'poison'], swallowDamageTypesIfSlavesNotExisting: ['sniper'],
    });
    expect(mod('body.hive', 'MaxHealth = 5').c.config).toMatchObject({ propagateDamageTypesToSlavesWhenExisting: [], swallowDamageTypesIfSlavesNotExisting: [] });
  });
  it('StructureCollapseUpdate: the delays and the per-phase OCLs; the FX lists stay', () => {
    const { c } = mod('structureCollapse', `MinCollapseDelay = 500
      MaxCollapseDelay = 1000
      MinBurstDelay = 250
      MaxBurstDelay = 800
      CollapseDamping = 0.1
      MaxShudder = 0.6
      BigBurstFrequency = 4
      OCL = INITIAL OCL_A
      OCL = DELAY OCL_B
      OCL = FINAL OCL_C
      FXList = BURST FX_B`);
    expect(c.config).toEqual({
      minCollapseDelayMs: 500, maxCollapseDelayMs: 1000, collapseDamping: 0.1, maxShudder: 0.6, minBurstDelayMs: 250, maxBurstDelayMs: 800, bigBurstFrequency: 4,
      ocls: [{ phase: 'initial', ocl: 'zh.OCL_A' }, { phase: 'delay', ocl: 'zh.OCL_B' }, { phase: 'final', ocl: 'zh.OCL_C' }],
    });
    expect(left(c)).toEqual(['FXList BURST FX_B']);
  });
  it('StructureToppleUpdate: the delays, the integrity and the crushing weapon', () => {
    const { c } = mod('structureTopple', 'MinToppleDelay = 250\nMaxToppleDelay = 500\nMinToppleBurstDelay = 1500\nMaxToppleBurstDelay = 2500\nStructuralIntegrity = 0.75\nStructuralDecay = 1.0\nCrushingWeaponName = CrushW\nTopplingFX = FX');
    expect(c.config).toEqual({
      minToppleDelayMs: 250, maxToppleDelayMs: 500, minToppleBurstDelayMs: 1500, maxToppleBurstDelayMs: 2500, structuralIntegrity: 0.75, structuralDecay: 1, crushingWeapon: 'zh.CrushW',
    });
    expect(left(c)).toEqual(['TopplingFX FX']);
  });
  it('KeepObjectDie and CrushDie take the die filter; CrushDie keeps its sounds', () => {
    expect(mod('death.keep', 'DeathTypes = NONE +NORMAL').c.config).toEqual({ ...filter, deathTypes: ['normal'] });
    const { c } = mod('death.crushed', 'DeathTypes = NONE +CRUSHED +SPLATTED\nTotalCrushSound = CarAlarm');
    expect(c.config).toEqual({ ...filter, deathTypes: ['crushed', 'splatted'] });
    expect(left(c)).toEqual(['TotalCrushSound CarAlarm']);
  });
  it('FloatUpdate (disabled by default) and TechBuildingBehavior (no data; the pulse FX stays)', () => {
    expect(mod('float', 'Enabled = Yes').c.config).toEqual({ enabled: true });
    expect(mod('float', '').c.config).toEqual({ enabled: false });
    const { c } = mod('techBuilding', 'PulseFX = FX\nPulseFXRate = 5000');
    expect(c.config).toEqual({});
    expect(left(c)).toEqual(['PulseFX FX', 'PulseFXRate 5000']);
  });
  it('FireWeaponWhenDamagedBehavior: the weapons by damage state, the damage types (ALL, minus a type) and the mux', () => {
    const { c } = mod('fireWeapon.whenDamaged', `StartsActive = Yes
      TriggeredBy = Upgrade_A
      ReactionWeaponPristine = ReactPristine
      ReactionWeaponDamaged = ReactDamaged
      ContinuousWeaponPristine = ContW
      DamageTypes = ALL -WATER
      DamageAmount = 1`);
    const types = (c.config as { damageTypes: string[] }).damageTypes;
    expect(types).toHaveLength(37);
    expect(types).not.toContain('water');
    expect(c.config).toMatchObject({
      ...mux0, triggeredBy: ['zh.Upgrade_A'], startsActive: true, reactionWeaponPristine: 'zh.ReactPristine', reactionWeaponDamaged: 'zh.ReactDamaged', reactionWeaponReallyDamaged: null,
      continuousWeaponPristine: 'zh.ContW', continuousWeaponDamaged: null, continuousWeaponReallyDamaged: null, damageAmount: 1,
    });
    expect((mod('fireWeapon.whenDamaged', '').c.config as { damageTypes: string[] }).damageTypes).toHaveLength(38);
  });
  it('AutoDepositUpdate: timing, amounts and the upgrade boost pair', () => {
    const { c } = mod('autoDeposit', 'DepositTiming = 12000\nDepositAmount = 200\nInitialCaptureBonus = 1000\nActualMoney = No\nUpgradedBoost = UpgradeType:Upgrade_Boost Boost:20');
    expect(c.config).toEqual({ depositTimingMs: 12000, depositAmount: 200, initialCaptureBonus: 1000, actualMoney: false, upgradedBoost: [{ upgrade: 'zh.Upgrade_Boost', boost: 20 }] });
    expect(c.unmapped).toEqual([]);
    expect(mod('autoDeposit', '').c.config).toMatchObject({ actualMoney: true, upgradedBoost: [] });
  });
  it('CostModifierUpgrade: the kinds and the percentage (kept as -10, not -0.1) with the mux', () => {
    const { c } = mod('upgrade.costModifier', 'TriggeredBy = Upgrade_A\nEffectKindOf = VEHICLE\nPercentage = -10%');
    expect(c.config).toEqual({ ...mux0, triggeredBy: ['zh.Upgrade_A'], effectKindOf: ['vehicle'], percentage: -10 });
  });
  it('OCLUpdate: the delay window, the edge flag and the OCL by side (a faction resolves through its Side)', () => {
    const { c, errors } = mod('periodicSpawn', `OCL = OCL_A
      MinDelay = 120000
      MaxDelay = 150000
      CreateAtEdge = Yes
      FactionTriggered = Yes
      FactionOCL = Faction:America OCL:OCL_B
      FactionOCL = Faction:ChinaArmy OCL:OCL_C`);
    expect(errors).toEqual([]);
    expect(c.config).toEqual({
      ocl: 'zh.OCL_A', minDelayMs: 120000, maxDelayMs: 150000, createAtEdge: true, factionTriggered: true,
      factionOcls: [{ faction: 'zh.FactionAmerica', ocl: 'zh.OCL_B' }, { faction: 'zh.FactionChinaArmy', ocl: 'zh.OCL_C' }],
    });
    expect(c.unmapped).toEqual([]);
  });
  it('BattlePlanUpdate: the animation times, the member kinds and the three scalars of the plans', () => {
    const { c } = mod('battlePlan', `SpecialPowerTemplate = SP_Test
      BombardmentPlanAnimationTime = 7000
      HoldTheLinePlanAnimationTime = 6000
      SearchAndDestroyPlanAnimationTime = 5000
      TransitionIdleTime = 100
      ValidMemberKindOf = INFANTRY CAN_ATTACK VEHICLE
      InvalidMemberKindOf = DOZER STRUCTURE AIRCRAFT DRONE
      BattlePlanChangeParalyzeTime = 5000
      HoldTheLinePlanArmorDamageScalar = 0.9
      SearchAndDestroyPlanSightRangeScalar = 1.2
      StrategyCenterSearchAndDestroySightRangeScalar = 2.0
      StrategyCenterSearchAndDestroyDetectsStealth = No
      StrategyCenterHoldTheLineMaxHealthScalar = 2.0
      StrategyCenterHoldTheLineMaxHealthChangeType = ADD_CURRENT_HEALTH_TOO
      BombardmentMessageLabel = MESSAGE:X`);
    expect(c.config).toEqual({
      ...base('zh.SP_Test'), bombardmentPlanAnimationTimeMs: 7000, holdTheLinePlanAnimationTimeMs: 6000, searchAndDestroyPlanAnimationTimeMs: 5000, transitionIdleTimeMs: 100,
      validMemberKindOf: ['canAttack', 'infantry', 'vehicle'], invalidMemberKindOf: ['structure', 'aircraft', 'dozer', 'drone'], battlePlanChangeParalyzeTimeMs: 5000,
      holdTheLinePlanArmorDamageScalar: 0.9, searchAndDestroyPlanSightRangeScalar: 1.2, strategyCenterSearchAndDestroySightRangeScalar: 2,
      strategyCenterSearchAndDestroyDetectsStealth: false, strategyCenterHoldTheLineMaxHealthScalar: 2, strategyCenterHoldTheLineMaxHealthChangeType: 'addCurrent',
    });
    expect(left(c)).toEqual(['BombardmentMessageLabel MESSAGE:X']);
    expect(mod('battlePlan', '').c.config).toMatchObject({ strategyCenterSearchAndDestroyDetectsStealth: true, strategyCenterHoldTheLineMaxHealthChangeType: 'preserveRatio', holdTheLinePlanArmorDamageScalar: 1 });
  });
  it('SpyVisionUpdate: the flags, the durations, the kinds (empty = every kind) and the mux', () => {
    const { c } = mod('spyVision', 'NeedsUpgrade = Yes\nSelfPowered = Yes\nSelfPoweredDuration = 20000\nSelfPoweredInterval = 240000\nSpyOnKindof = COMMANDCENTER\nTriggeredBy = Upgrade_A');
    expect(c.config).toEqual({ ...mux0, triggeredBy: ['zh.Upgrade_A'], needsUpgrade: true, selfPowered: true, spyOnKindOf: ['commandCenter'], selfPoweredDurationMs: 20000, selfPoweredIntervalMs: 240000 });
    expect(mod('spyVision', '').c.config).toMatchObject({ spyOnKindOf: [], needsUpgrade: false });
  });
  it('GenerateMinefieldBehavior: the mines, the upgrade, the layout; the density and distance default to the stock GameData values', () => {
    const { c } = mod('generateMinefield', `MineName = Mine
      UpgradedMineName = MineUp
      TriggeredBy = Upgrade_A
      UpgradedTriggeredBy = Upgrade_Mines2
      Upgradable = Yes
      AlwaysCircular = Yes
      SmartBorder = Yes
      SmartBorderSkipInterior = No
      DistanceAroundObject = 80
      GenerateOnlyOnDeath = Yes
      RandomJitter = 10%
      GenerationFX = FX`);
    expect(c.config).toEqual({
      ...mux0, triggeredBy: ['zh.Upgrade_A'], mineName: 'zh.Mine', upgradedMineName: 'zh.MineUp', upgradable: true, upgradedTriggeredBy: ['zh.Upgrade_Mines2'],
      distanceAroundObject: 80, minesPerSquareFoot: 0.004, randomized: true, smartBorder: true, smartBorderSkipInterior: false, alwaysCircular: true, generateOnlyOnDeath: true,
    });
    expect(left(c)).toEqual(['GenerationFX FX']);
    expect(mod('generateMinefield', '').c.config).toMatchObject({ distanceAroundObject: 40, minesPerSquareFoot: 0.004, smartBorderSkipInterior: true, randomized: false });
  });
  it('MinefieldBehavior: the weapon, who sets it off, the virtual mines and the regeneration', () => {
    const { c } = mod('minefield', `DetonationWeapon = DetW
      DetonatedBy = ENEMIES NEUTRAL ALLIES
      NumVirtualMines = 8
      Regenerates = Yes
      StopsRegenAfterCreatorDies = No
      RepeatDetonateMoveThresh = 5.0
      ScootFromStartingPointTime = 1000
      DegenPercentPerSecondAfterCreatorDies = 3.33%`);
    expect(c.config).toEqual({
      detonationWeapon: 'zh.DetW', detonatedBy: ['enemies', 'neutral', 'allies'], scootFromStartingPointMs: 1000, repeatDetonateMoveThresh: 5, numVirtualMines: 8, regenerates: true,
      stopsRegenAfterCreatorDies: false, degenPercentPerSecondAfterCreatorDies: 3.33,
    });
    expect(mod('minefield', '').c.config).toMatchObject({ detonatedBy: ['enemies', 'neutral'], numVirtualMines: 1, stopsRegenAfterCreatorDies: true, repeatDetonateMoveThresh: 1 });
  });
});

describe('WP-C: unit behaviours', () => {
  it('SpecialAbilityUpdate: ranges, times, special objects and the flags (constructor: huge ranges, one object, face the target)', () => {
    const { c } = mod('specialAbility', `SpecialPowerTemplate = SP_Test
      StartAbilityRange = 150.0
      AbilityAbortRange = 250.0
      PreparationTime = 20000
      PersistentPrepTime = 500
      PackTime = 1000
      UnpackTime = 5500
      PreTriggerUnstealthTime = 5000
      SkipPackingWithNoTarget = Yes
      SpecialObject = SpecialThing
      SpecialObjectAttachToBone = Muzzle01
      MaxSpecialObjects = 10
      SpecialObjectsPersistent = Yes
      EffectDuration = 15000
      EffectValue = 1500
      UniqueSpecialObjectTargets = Yes
      SpecialObjectsPersistWhenOwnerDies = Yes
      AlwaysValidateSpecialObjects = Yes
      FlipOwnerAfterUnpacking = Yes
      FleeRangeAfterCompletion = 100.0
      LoseStealthOnTrigger = Yes
      AwardXPForTriggering = 12
      ApproachRequiresLOS = No
      NeedToFaceTarget = No
      PersistenceRequiresRecharge = Yes
      UnpackSound = Snd`);
    expect(c.config).toEqual({
      ...base('zh.SP_Test'), startAbilityRange: 150, preparationTimeMs: 20000, specialObject: 'zh.SpecialThing', maxSpecialObjects: 10, specialObjectsPersistWhenOwnerDies: true,
      alwaysValidateSpecialObjects: true, specialObjectsPersistent: true, uniqueSpecialObjectTargets: true, unpackTimeMs: 5500, packTimeMs: 1000, skipPackingWithNoTarget: true,
      flipOwnerAfterUnpacking: true, fleeRangeAfterCompletion: 100, loseStealthOnTrigger: true, preTriggerUnstealthTimeMs: 5000, abilityAbortRange: 250, persistentPrepTimeMs: 500,
      specialObjectAttachToBone: 'Muzzle01', awardXpForTriggering: 12, effectDurationMs: 15000, effectValue: 1500, approachRequiresLos: false, needToFaceTarget: false,
      persistenceRequiresRecharge: true,
    });
    expect(left(c)).toEqual(['UnpackSound Snd']);
    expect(mod('specialAbility', '').c.config).toMatchObject({
      startAbilityRange: 10000000, abilityAbortRange: 10000000, maxSpecialObjects: 1, effectValue: 1, approachRequiresLos: true, needToFaceTarget: true, specialObject: null,
    });
  });
  it('StickyBombUpdate: the offset (constructor 10) and the geometry weapon', () => {
    expect(mod('stickyBomb', 'OffsetZ = 4\nGeometryBasedDamageWeapon = StickW\nGeometryBasedDamageFX = FX').c.config).toEqual({ offsetZ: 4, geometryBasedDamageWeapon: 'zh.StickW' });
    expect(mod('stickyBomb', '').c.config).toEqual({ offsetZ: 10, geometryBasedDamageWeapon: null });
  });
  it('CommandButtonHuntUpdate has no engine data', () => {
    expect(mod('commandButtonHunt', '').c.config).toEqual({});
  });
  it('SlavedUpdate: the ranges, the repair keys (percent and times) and the layer flag', () => {
    const { c } = mod('slaved', `GuardMaxRange = 35
      GuardWanderRange = 36
      AttackRange = 75
      AttackWanderRange = 10
      ScoutRange = 76
      ScoutWanderRange = 11
      DistToTargetToGrantRangeBonus = 20
      RepairRange = 8
      RepairMinAltitude = 18.0
      RepairMaxAltitude = 24.0
      RepairRatePerSecond = 10.0
      RepairWhenBelowHealth% = 60
      RepairMinReadyTime = 300
      RepairMaxReadyTime = 750
      RepairMinWeldTime = 250
      RepairMaxWeldTime = 500
      StayOnSameLayerAsMaster = Yes
      RepairWeldingSys = BlueSparks`);
    expect(c.config).toEqual({
      guardMaxRange: 35, guardWanderRange: 36, attackRange: 75, attackWanderRange: 10, scoutRange: 76, scoutWanderRange: 11, distToTargetToGrantRangeBonus: 20, repairRange: 8,
      repairMinAltitude: 18, repairMaxAltitude: 24, repairRatePerSecond: 10, repairWhenBelowHealthPercent: 60, repairMinReadyTimeMs: 300, repairMaxReadyTimeMs: 750,
      repairMinWeldTimeMs: 250, repairMaxWeldTimeMs: 500, stayOnSameLayerAsMaster: true,
    });
    expect(left(c)).toEqual(['RepairWeldingSys BlueSparks']);
  });
  it('PointDefenseLaserUpdate: the weapon, the target kinds, the scan and the lead factor', () => {
    const { c } = mod('pointDefenseLaser', 'WeaponTemplate = PdlW\nPrimaryTargetTypes = BALLISTIC_MISSILE SMALL_MISSILE\nSecondaryTargetTypes = INFANTRY\nScanRate = 100\nScanRange = 250.0\nPredictTargetVelocityFactor = 2.0');
    expect(c.config).toEqual({
      weapon: 'zh.PdlW', primaryTargetTypes: ['smallMissile', 'ballisticMissile'], secondaryTargetTypes: ['infantry'], scanRateMs: 100, scanRange: 250, predictTargetVelocityFactor: 2,
    });
  });
  it('DeployStyleAIUpdate and AssaultTransportAIUpdate take the AI keys (a turret stays structured) and their own', () => {
    const d = mod('ai.deployStyle', 'PackTime = 3333\nUnpackTime = 1000\nTurretsFunctionOnlyWhenDeployed = Yes\nTurretsMustCenterBeforePacking = Yes\nManualDeployAnimations = Yes\nAutoAcquireEnemiesWhenIdle = Yes\nTurret\nTurretTurnRate = 80\nEnd');
    expect(d.c.config).toMatchObject({
      packTimeMs: 3333, unpackTimeMs: 1000, turretsFunctionOnlyWhenDeployed: true, turretsMustCenterBeforePacking: true, manualDeployAnimations: true,
      autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: false },
    });
    expect((d.c.config as { turrets: { turnRateDegPerSec: number }[] }).turrets[0]!.turnRateDegPerSec).toBe(80);
    expect(d.c.unmapped).toEqual([]);
    expect(mod('ai.assaultTransport', 'MembersGetHealedAtLifeRatio = 0.5').c.config).toEqual({ ...aiDefaults, membersGetHealedAtLifeRatio: 0.5 });
  });
  it('ChinookAIUpdate: the stock combat-drop values, the supply fields, and the "never drops" defaults of a plain Chinook', () => {
    const { c } = mod('ai.chinook', 'NumRopes = 4\nPerRopeDelayMin = 900\nPerRopeDelayMax = 1500\nRopeFinalHeight = 10\nRappelSpeed = 30\nMinDropHeight = 40\nUpgradedSupplyBoost = 5\nRopeWidth = 0.5');
    expect(c.config).toMatchObject({ numRopes: 4, perRopeDelayMinMs: 900, perRopeDelayMaxMs: 1500, ropeFinalHeight: 10, rappelSpeed: 30, minDropHeight: 40, upgradedSupplyBoost: 5 });
    expect(left(c)).toEqual(['RopeWidth 0.5']);
    const plain = mod('ai.chinook', '').c.config as { numRopes: number; perRopeDelayMinMs: number; perRopeDelayMaxMs: number; rappelSpeed: number; minDropHeight: number };
    expect(plain).toMatchObject({ numRopes: 4, rappelSpeed: 32, minDropHeight: 30 });
    expect(plain.perRopeDelayMinMs).toBe(143165576500); // 0x7fffffff... as the M5 "never" in milliseconds: UINT_MAX frames
  });
  it('EjectPilotDie: the two lists and the die filter', () => {
    expect(mod('death.ejectPilot', 'AirCreationList = OCL_A\nGroundCreationList = OCL_B\nVeterancyLevels = ALL -REGULAR\nExemptStatus = HIJACKED').c.config).toEqual({
      ...filter, veterancyLevels: ['veteran', 'elite', 'heroic'], exemptStatus: ['hijacked'], airOcl: 'zh.OCL_A', groundOcl: 'zh.OCL_B',
    });
  });
  it('PilotFindVehicleUpdate, PoisonedBehavior, CleanupHazardUpdate', () => {
    expect(mod('pilotFindVehicle', 'ScanRate = 1000\nScanRange = 300\nMinHealth = 0.25').c.config).toEqual({ scanRateMs: 1000, scanRange: 300, minHealth: 0.25 });
    expect(mod('pilotFindVehicle', '').c.config).toEqual({ scanRateMs: 0, scanRange: 0, minHealth: 0.5 });
    expect(mod('poisoned', 'PoisonDamageInterval = 100\nPoisonDuration = 3000').c.config).toEqual({ poisonDamageIntervalMs: 100, poisonDurationMs: 3000 });
    expect(mod('cleanupHazard', 'WeaponSlot = SECONDARY\nScanRate = 1000\nScanRange = 100.0').c.config).toEqual({ weaponSlot: 'secondary', scanRateMs: 1000, scanRange: 100 });
    expect(mod('cleanupHazard', '').c.config).toMatchObject({ weaponSlot: 'primary' });
  });
  it('ProjectileStreamUpdate has no data; FirestormDynamicGeometryInfoUpdate: the geometry and the damage ticks', () => {
    expect(mod('projectileStream', '').c.config).toEqual({});
    const { c } = mod('firestormDynamicGeometryInfo', `InitialDelay = 800
      InitialHeight = 10.0
      InitialMajorRadius = 1.0
      FinalHeight = 12.0
      FinalMajorRadius = 90.0
      TransitionTime = 3000
      ReverseAtTransitionTime = Yes
      DelayBetweenDamageFrames = 500
      DamageAmount = 100.0
      ParticleSystem1 = FireStormMain`);
    expect(c.config).toEqual({
      initialDelayMs: 800, initialHeight: 10, initialMajorRadius: 1, finalHeight: 12, finalMajorRadius: 90, transitionTimeMs: 3000, reverseAtTransitionTime: true,
      delayBetweenDamageFramesMs: 500, damageAmount: 100,
    });
    expect(left(c)).toEqual(['ParticleSystem1 FireStormMain']);
    expect(mod('firestormDynamicGeometryInfo', '').c.config).toMatchObject({ transitionTimeMs: 33 });
  });
  it('WanderAIUpdate is the AI block; HackInternetAIUpdate the hack timings and cash by veterancy', () => {
    expect(mod('ai.wander', 'MoodAttackCheckRate = 500').c.config).toEqual({ ...aiDefaults, moodCheckRateMs: 500 });
    expect(mod('ai.hackInternet', 'UnpackTime = 7300\nPackTime = 5133\nCashUpdateDelay = 2000\nCashUpdateDelayFast = 1800\nRegularCashAmount = 5\nVeteranCashAmount = 6\nEliteCashAmount = 8\nHeroicCashAmount = 10\nXpPerCashUpdate = 1\nPackUnpackVariationFactor = 0.5').c.config).toEqual({
      ...aiDefaults, unpackTimeMs: 7300, packTimeMs: 5133, cashUpdateDelayMs: 2000, cashUpdateDelayFastMs: 1800, regularCashAmount: 5, veteranCashAmount: 6, eliteCashAmount: 8,
      heroicCashAmount: 10, xpPerCashUpdate: 1, packUnpackVariationFactor: 0.5,
    });
  });
  it('InternetHackContain: the transport slots and the regeneration', () => {
    const { c } = mod('container.internetHack', 'Slots = 8\nAllowInsideKindOf = MONEY_HACKER\nHealthRegen%PerSec = 10\nGoAggressiveOnExit = Yes\nScatterNearbyOnExit = No\nDamagePercentToUnits = 50%');
    expect(c.config).toMatchObject({ containMax: 8, allowInsideKindOf: ['moneyHacker'], healthRegenPercentPerSec: 10, goAggressiveOnExit: true, damagePercentToUnits: 50 });
    expect(left(c)).toEqual(['ScatterNearbyOnExit No']);
  });
  it('PreorderCreate has no data', () => {
    expect(mod('onCreate.preorder', '').c.config).toEqual({});
  });
});

describe('references and units', () => {
  it('a dead soft reference warns and maps to null; an unresolved hard reference is recorded', () => {
    const { c, diags, unresolved } = mod('bunkerBuster', 'UpgradeRequired = Upgrade_Missing\nShockwaveWeaponTemplate = NoSuchWeapon');
    expect(c.config).toMatchObject({ shockwaveWeapon: null, upgradeRequired: 'zh.Upgrade_Missing' });
    expect(diags.filter((x) => x.code === 'dead-ref').map((x) => x.message)).toEqual([expect.stringContaining('NoSuchWeapon')]);
    expect(unresolved).toEqual([{ field: 'upgradeRequired', target: 'Upgrade_Missing' }]);
  });
  it('a bad value is reported as an error and the constructor default stands', () => {
    const { c, errors } = mod('emp', 'EffectRadius = abc');
    expect(c.config).toMatchObject({ effectRadius: 200 });
    expect(errors).toHaveLength(1);
  });
});
