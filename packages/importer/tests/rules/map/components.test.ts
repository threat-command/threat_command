// gen.rules/1 component config mappers (plan 9.2 item 1, acceptance 1): every Milestone 4 component type has a
// hand-written block here with a literal expected config, and the keys a mapper consumes leave `unmapped`
// (mutation 16: a mapper that leaves `TurretTurnRate` in `unmapped` fails the Crusader turret test below).
import { describe, expect, it } from 'vitest';
import type { ObjectEntryV0 } from '@threat-command/packs';
import { SIM_COMPONENT_TYPES, validateComponentConfig } from '@threat-command/packs/sim';
import { COMPONENT_MAPPERS, componentMapperFor } from '../../../src/rules/map/components/index';
import { MODULE_MAP } from '../../../src/rules/moduleMap';
import { runMapper, withCode } from './helpers';

const IDS = {
  objectCreationList: ['OCL_Debris', 'OCL_Boom'], weapon: ['DeathBlast', 'VehicleCrashesIntoBuildingWeapon'],
};
const run = (body: string) => runMapper<ObjectEntryV0>('object', `Object T\n${body}\nEnd\n`, { modules: MODULE_MAP, ids: IDS });
const one = (body: string) => {
  const r = run(body);
  expect(r.entry.components).toHaveLength(1);
  return { ...r, c: r.entry.components[0]! };
};

describe('every M4 type has a mapper, and every mapper output validates against the type', () => {
  it('the mapper table is exactly the M4 types (body.* by prefix)', () => {
    expect(Object.keys(COMPONENT_MAPPERS).sort()).toEqual(SIM_COMPONENT_TYPES.filter((t) => !t.startsWith('body.')).sort());
    for (const t of SIM_COMPONENT_TYPES) expect(componentMapperFor(t), t).toBeDefined();
    expect(componentMapperFor('container.transport')).toBeUndefined();
  });

  const MODULES: Record<string, string> = {
    'body.active': 'Body = ActiveBody B\nMaxHealth = 100\nEnd', 'body.structure': 'Body = StructureBody B\nEnd', 'body.inactive': 'Body = InactiveBody B\nEnd',
    'body.immortal': 'Body = ImmortalBody B\nEnd', 'body.highlander': 'Body = HighlanderBody B\nEnd',
    'physics': 'Behavior = PhysicsBehavior B\nEnd', 'death.destroy': 'Behavior = DestroyDie B\nEnd', 'death.instant': 'Behavior = InstantDeathBehavior B\nEnd',
    'slowDeath.basic': 'Behavior = SlowDeathBehavior B\nEnd', 'slowDeath.helicopter': 'Behavior = HelicopterSlowDeathBehavior B\nEnd',
    'slowDeath.jet': 'Behavior = JetSlowDeathBehavior B\nEnd', 'lifetime': 'Behavior = LifetimeUpdate B\nEnd', 'deletion': 'Behavior = DeletionUpdate B\nEnd',
    'heightDie': 'Behavior = HeightDieUpdate B\nEnd', 'dumbProjectile': 'Behavior = DumbProjectileBehavior B\nEnd', 'ai.missile': 'Behavior = MissileAIUpdate B\nEnd',
    'ai.basic': 'Behavior = AIUpdateInterface B\nEnd', 'ai.transport': 'Behavior = TransportAIUpdate B\nEnd', 'ai.jet': 'Behavior = JetAIUpdate B\nEnd',
  };
  for (const type of SIM_COMPONENT_TYPES) {
    it(`${type}: an empty module maps to a complete config (constructor defaults) that validates`, () => {
      const { c, unaccounted, diags } = one(MODULES[type]!);
      expect(c.type).toBe(type);
      expect(validateComponentConfig(type, c.config)).toEqual({ ok: true, errors: [] });
      expect(c.unmapped).toEqual([]);
      expect(unaccounted).toEqual([]);
      expect(diags.filter((d) => d.severity === 'error')).toEqual([]);
    });
  }
});

describe('body.*', () => {
  it('MaxHealth, InitialHealth and the subdual keys are native; an unknown key stays verbatim', () => {
    const { c } = one('Body = ActiveBody B1\nMaxHealth = 480.0\nInitialHealth = 400\nSubdualDamageCap = 1200\nSubdualDamageHealRate = 500\nSubdualDamageHealAmount = 100\nMystery = 1\nEnd');
    expect(c.config).toEqual({ maxHealth: 480, initialHealth: 400, subdualDamageCap: 1200, subdualHealRateMs: 500, subdualHealAmount: 100 });
    expect(c.unmapped).toEqual([{ block: 'Body ActiveBody B1', entries: ['Mystery 1'] }]);
  });
});

describe('physics', () => {
  it('maps every PhysicsBehavior key (friction per second, EA constructor defaults elsewhere)', () => {
    const { c } = one(`Behavior = PhysicsBehavior P
      Mass = 75.0
      ForwardFriction = 33
      LateralFriction = 22
      ZFriction = 10
      AerodynamicFriction = 0.1
      CenterOfMassOffset = 0.13
      AllowBouncing = Yes
      AllowCollideForce = No
      KillWhenRestingOnGround = Yes
      MinFallHeightForDamage = 50
      FallHeightDamageFactor = 2
      PitchRollYawFactor = 3
      VehicleCrashesIntoBuildingWeaponTemplate = DeathBlast
      ShockResistance = 1
    End`);
    expect(c.config).toEqual({
      mass: 75, shockResistance: 1, shockMaxYaw: 0.05, shockMaxPitch: 0.025, shockMaxRoll: 0.025, forwardFrictionPerSec: 33, lateralFrictionPerSec: 22,
      zFrictionPerSec: 10, aerodynamicFrictionPerSec: 0.1, centerOfMassOffset: 0.13, allowBouncing: true, allowCollideForce: false, killWhenRestingOnGround: true,
      minFallHeightForDamage: 50, fallHeightDamageFactor: 2, pitchRollYawFactor: 3, vehicleCrashesIntoBuildingWeapon: 'zh.DeathBlast',
      vehicleCrashesIntoNonBuildingWeapon: null,
    });
    expect(c.unmapped).toEqual([]);
  });
  it('an absent crash weapon key keeps the stock weapon of that name when the data has one', () => {
    const { c } = one('Behavior = PhysicsBehavior P\nMass = 1\nEnd');
    expect((c.config as { vehicleCrashesIntoBuildingWeapon: string | null }).vehicleCrashesIntoBuildingWeapon).toBe('zh.VehicleCrashesIntoBuildingWeapon');
    expect((c.config as { vehicleCrashesIntoNonBuildingWeapon: string | null }).vehicleCrashesIntoNonBuildingWeapon).toBeNull();
  });
});

describe('death.destroy and death.instant', () => {
  it('DeathTypes starts from ALL and applies +/- in order; the last line counts', () => {
    const all = (c: { config: unknown }): string[] => (c.config as { deathTypes: string[] }).deathTypes;
    expect(all(one('Behavior = DestroyDie D\nEnd').c)).toHaveLength(21);
    expect(all(one('Behavior = DestroyDie D\nDeathTypes = NONE +CRUSHED +SPLATTED\nEnd').c)).toEqual(['crushed', 'splatted']);
    const minus = all(one('Behavior = DestroyDie D\nDeathTypes = ALL -TOPPLED\nEnd').c);
    expect(minus).toHaveLength(20);
    expect(minus).not.toContain('toppled');
    expect(all(one('Behavior = DestroyDie D\nDeathTypes = ALL\nDeathTypes = NONE +DETONATED\nEnd').c)).toEqual(['detonated']);
    // a line that starts with -X or +X modifies ALL, not an empty set (EA: `flags = DEATH_TYPE_FLAGS_ALL` before the loop)
    const fromAll = all(one('Behavior = DestroyDie D\nDeathTypes = -CRUSHED\nEnd').c);
    expect(fromAll).toHaveLength(20);
    expect(fromAll).not.toContain('crushed');
    expect((one('Behavior = DestroyDie D\nVeterancyLevels = -REGULAR\nEnd').c.config as { veterancyLevels: string[] }).veterancyLevels).toEqual(['veteran', 'elite', 'heroic']);
  });
  it('RequiredStatus and ExemptStatus use the engine status names; VeterancyLevels filters levels', () => {
    const { c } = one('Behavior = DestroyDie D\nRequiredStatus = UNDER_CONSTRUCTION\nExemptStatus = STATUS_RIDER1 IS_BRAKING\nVeterancyLevels = ALL -REGULAR\nEnd');
    expect(c.config).toMatchObject({ requiredStatus: ['underConstruction'], exemptStatus: ['braking', 'rider1'], veterancyLevels: ['veteran', 'elite', 'heroic'] });
  });
  it('a plain name in DeathTypes is an error, as EA throws', () => {
    const r = run('Behavior = DestroyDie D\nDeathTypes = CRUSHED\nEnd');
    expect(withCode(r.diags, 'bad-flag-list')).toHaveLength(1);
  });
  it('instant death: FX, OCL and Weapon lists; a dead OCL name is dropped with a warning and is not an unresolved ref', () => {
    const r = run('Behavior = InstantDeathBehavior I\nDeathTypes = NONE +DETONATED\nFX = FX_A FX_B\nOCL = OCL_Boom OCL_Nowhere\nWeapon = DeathBlast\nEnd');
    expect(r.entry.components[0]!.config).toMatchObject({ deathTypes: ['detonated'], fx: ['zh.FX_A', 'zh.FX_B'], ocl: ['zh.OCL_Boom'], weapons: ['zh.DeathBlast'] });
    expect(withCode(r.diags, 'dead-ref')).toHaveLength(1);
    expect(r.unresolved).toEqual([]);
  });
});

describe('slowDeath.*', () => {
  it('slowDeath.basic: timings in ms, probability, fling, and the three effect phases', () => {
    const { c } = one(`Behavior = SlowDeathBehavior S
      DeathTypes = NONE +EXPLODED
      DestructionDelay = 4000
      DestructionDelayVariance = 300
      SinkDelay = 1000
      SinkDelayVariance = 100
      SinkRate = 0.5
      ProbabilityModifier = 25
      ModifierBonusPerOverkillPercent = 20%
      DestructionAltitude = -5
      FlingForce = 8
      FlingForceVariance = 3
      FlingPitch = 60
      FlingPitchVariance = 10
      FX = INITIAL FX_Start FX_More
      OCL = INITIAL OCL_Debris
      OCL = FINAL OCL_Boom
      Weapon = MIDPOINT DeathBlast
    End`);
    expect(c.config).toEqual({
      deathTypes: ['exploded'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [],
      sinkRatePerSec: 0.5, probabilityModifier: 25, modifierBonusPerOverkillPercent: 20, sinkDelayMs: 1000, sinkDelayVarianceMs: 100,
      destructionDelayMs: 4000, destructionDelayVarianceMs: 300, destructionAltitude: -5, flingForce: 8, flingForceVariance: 3, flingPitchDeg: 60,
      flingPitchVarianceDeg: 10,
      phases: {
        initial: { fx: ['zh.FX_Start', 'zh.FX_More'], ocl: ['zh.OCL_Debris'], weapons: [] },
        midpoint: { fx: [], ocl: [], weapons: ['zh.DeathBlast'] },
        final: { fx: [], ocl: ['zh.OCL_Boom'], weapons: [] },
      },
    });
    expect(c.unmapped).toEqual([]);
  });
  it('defaults: probability 10, destruction altitude -10, no effects', () => {
    expect(one('Behavior = SlowDeathBehavior S\nEnd').c.config).toMatchObject({ probabilityModifier: 10, destructionAltitude: -10, sinkRatePerSec: 0, destructionDelayMs: 0 });
  });
  it('a bad phase name is an error', () => {
    expect(withCode(run('Behavior = SlowDeathBehavior S\nFX = LATER FX_X\nEnd').diags, 'bad-value')).toHaveLength(1);
  });
  it('slowDeath.helicopter: spiral, spin, blade and rubble keys on top of the common ones', () => {
    const { c } = one(`Behavior = HelicopterSlowDeathBehavior H
      DestructionDelay = 99999999
      SpiralOrbitTurnRate = 140.0
      SpiralOrbitForwardSpeed = 350.0
      SpiralOrbitForwardSpeedDamping = .9999
      MinSelfSpin = 100
      MaxSelfSpin = 300
      SelfSpinUpdateDelay = 100
      SelfSpinUpdateAmount = 10
      FallHowFast = 12.0%
      MinBladeFlyOffDelay = 1500
      MaxBladeFlyOffDelay = 1500
      AttachParticle = SootySmokeTrail
      AttachParticleBone = Propeller02
      AttachParticleLoc = X:1 Y: 2 Z:3
      BladeObjectName = ComancheBlades
      BladeBoneName = Propeller01
      OCLEjectPilot = OCL_Boom
      FXBlade = FX_Blade
      FXHitGround = FX_Ground
      FXFinalBlowUp = FX_Blow
      OCLFinalBlowUp = OCL_Debris
      DelayFromGroundToFinalDeath = 30
      FinalRubbleObject = ComancheRubbleHull
      MaxBraking = 190
      SoundDeathLoop = ComancheDamagedLoop
    End`);
    expect(c.config).toMatchObject({
      destructionDelayMs: 99999999, spiralOrbitTurnRateDegPerSec: 140, spiralOrbitForwardSpeedPerSec: 350, spiralOrbitForwardSpeedDamping: 0.9999,
      minSelfSpinDegPerSec: 100, maxSelfSpinDegPerSec: 300, selfSpinUpdateDelayMs: 100, selfSpinUpdateAmountDeg: 10, fallHowFastPercent: 12,
      minBladeFlyOffDelayMs: 1500, maxBladeFlyOffDelayMs: 1500, attachParticle: 'zh.SootySmokeTrail', attachParticleBone: 'Propeller02',
      attachParticleLoc: { x: 1, y: 2, z: 3 }, bladeObjectName: 'ComancheBlades', bladeBoneName: 'Propeller01', oclEjectPilot: 'zh.OCL_Boom',
      fxBlade: 'zh.FX_Blade', oclBlade: null, fxHitGround: 'zh.FX_Ground', oclHitGround: null, fxFinalBlowUp: 'zh.FX_Blow', oclFinalBlowUp: 'zh.OCL_Debris',
      delayFromGroundToFinalDeathMs: 30, finalRubbleObject: 'ComancheRubbleHull', maxBrakingPerSec2: 190,
    });
    // the audio key is presentation the mapper does not take: it stays verbatim
    expect(c.unmapped).toEqual([{ block: 'Behavior HelicopterSlowDeathBehavior H', entries: ['SoundDeathLoop ComancheDamagedLoop'] }]);
  });
  it('slowDeath.jet', () => {
    const { c } = one(`Behavior = JetSlowDeathBehavior J
      FXInitialDeath = FX_Init
      OCLInitialDeath = None
      DelaySecondaryFromInitialDeath = 500
      FXSecondary = FX_Sec
      FXHitGround = FX_Hit
      DelayFinalBlowUpFromHitGround = 200
      OCLFinalBlowUp = OCL_Boom
      RollRate = 0.2
      RollRateDelta = 100%
      PitchRate = 0.0
      FallHowFast = 110.0%
    End`);
    expect(c.config).toMatchObject({
      fxInitialDeath: 'zh.FX_Init', oclInitialDeath: null, delaySecondaryFromInitialDeathMs: 500, fxSecondary: 'zh.FX_Sec', fxHitGround: 'zh.FX_Hit',
      delayFinalBlowUpFromHitGroundMs: 200, oclFinalBlowUp: 'zh.OCL_Boom', rollRate: 0.2, rollRateDeltaPercent: 100, pitchRate: 0, fallHowFastPercent: 110,
    });
  });
});

describe('lifetime, deletion, heightDie, dumbProjectile', () => {
  it('lifetime and deletion: min and max lifetime in ms', () => {
    expect(one('Behavior = LifetimeUpdate L\nMinLifetime = 3000\nMaxLifetime = 5000\nEnd').c.config).toEqual({ minLifetimeMs: 3000, maxLifetimeMs: 5000 });
    expect(one('Behavior = DeletionUpdate L\nMinLifetime = 600\nMaxLifetime = 600\nEnd').c.config).toEqual({ minLifetimeMs: 600, maxLifetimeMs: 600 });
  });
  it('heightDie', () => {
    const { c } = one('Behavior = HeightDieUpdate H\nTargetHeight = 50.0\nTargetHeightIncludesStructures = Yes\nOnlyWhenMovingDown = Yes\nDestroyAttachedParticlesAtHeight = 41.0\nSnapToGroundOnDeath = Yes\nInitialDelay = 1000\nEnd');
    expect(c.config).toEqual({ targetHeight: 50, targetHeightIncludesStructures: true, onlyWhenMovingDown: true, destroyAttachedParticlesAtHeight: 41, snapToGroundOnDeath: true, initialDelayMs: 1000 });
  });
  it('heightDie defaults: destroyAttachedParticlesAtHeight -1', () => {
    expect(one('Behavior = HeightDieUpdate H\nEnd').c.config).toMatchObject({ destroyAttachedParticlesAtHeight: -1, targetHeight: 0, initialDelayMs: 0 });
  });
  it('dumbProjectile: arc heights and indents (percent), garrison hit kill, adjust speed', () => {
    const { c } = one(`Behavior = DumbProjectileBehavior D
      MaxLifespan = 5000
      DetonateCallsKill = Yes
      OrientToFlightPath = No
      TumbleRandomly = Yes
      FirstHeight = 30 //TALL ARC LOOK GOOD
      SecondHeight = 150
      FirstPercentIndent = 50%
      SecondPercentIndent = 70%
      GarrisonHitKillRequiredKindOf = INFANTRY
      GarrisonHitKillForbiddenKindOf = NONE
      GarrisonHitKillCount = 10
      GarrisonHitKillFX = FX_Flash
      FlightPathAdjustDistPerSecond = 100
    End`);
    expect(c.config).toEqual({
      maxLifespanMs: 5000, tumbleRandomly: true, detonateCallsKill: true, orientToFlightPath: false, firstHeight: 30, secondHeight: 150,
      firstPercentIndent: 50, secondPercentIndent: 70, flightPathAdjustDistPerSec: 100,
      garrisonHitKill: { count: 10, fx: 'zh.FX_Flash', requiredKindOf: ['infantry'], forbiddenKindOf: [] },
    });
  });
  it('dumbProjectile defaults: 10 s lifespan, orient to flight path', () => {
    expect(one('Behavior = DumbProjectileBehavior D\nEnd').c.config).toMatchObject({ maxLifespanMs: 10000, orientToFlightPath: true, detonateCallsKill: false });
  });
});

describe('ai.*', () => {
  const CRUSADER = `Behavior = AIUpdateInterface ModuleTag_03
      Turret
        TurretTurnRate = 180
        ControlledWeaponSlots = PRIMARY
      End
      AutoAcquireEnemiesWhenIdle = Yes
    End`;

  it('Crusader: the turret turn rate is native and the Turret block leaves unmapped (mutation 16)', () => {
    const { c, unaccounted } = one(CRUSADER);
    expect(c.type).toBe('ai.basic');
    const cfg = c.config as { turrets: { turnRateDegPerSec: number; controlledSlots: string[]; slot: string }[]; autoAcquire: { whenIdle: boolean } };
    expect(cfg.turrets).toHaveLength(1);
    expect(cfg.turrets[0]).toMatchObject({ slot: 'main', turnRateDegPerSec: 180, controlledSlots: ['primary'], recenterMs: 2000, allowsPitch: false });
    expect(cfg.autoAcquire).toEqual({ whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: false });
    expect(c.unmapped).toEqual([]);
    expect(JSON.stringify(c.unmapped)).not.toContain('TurretTurnRate');
    expect(unaccounted).toEqual([]);
  });

  it('default turret rates are EA\'s 0.01 rad per frame, in degrees per second', () => {
    const cfg = one('Behavior = AIUpdateInterface A\nTurret\nControlledWeaponSlots = PRIMARY\nEnd\nEnd').c.config as { turrets: { turnRateDegPerSec: number; pitchRateDegPerSec: number }[] };
    expect(cfg.turrets[0]!.turnRateDegPerSec).toBeCloseTo(17.18873385392, 9);
    expect(cfg.turrets[0]!.pitchRateDegPerSec).toBeCloseTo(17.18873385392, 9);
  });

  it('a full turret: pitch, sweep per slot, idle scan, alt turret, mood rate and flags', () => {
    const { c } = one(`Behavior = AIUpdateInterface A
      AutoAcquireEnemiesWhenIdle = YES ATTACK_BUILDINGS
      MoodAttackCheckRate = 250
      ForbidPlayerCommands = Yes
      TurretsLinked = Yes
      Turret
        TurretTurnRate = 60
        TurretPitchRate = 180
        NaturalTurretAngle = 90
        NaturalTurretPitch = 5
        FirePitch = 10
        MinPhysicalPitch = -20
        GroundUnitPitch = 3
        ControlledWeaponSlots = PRIMARY SECONDARY
        TurretFireAngleSweep = PRIMARY 25
        TurretSweepSpeedModifier = SECONDARY 0.5
        AllowsPitch = Yes
        RecenterTime = 5000
        MinIdleScanAngle = 10
        MaxIdleScanAngle = 40
        MinIdleScanInterval = 1000
        MaxIdleScanInterval = 2000
        InitiallyDisabled = Yes
        FiresWhileTurning = Yes
        Mystery = 1
      End
      AltTurret
        ControlledWeaponSlots = TERTIARY
      End
    End`);
    const cfg = c.config as { turrets: unknown[] };
    expect(c.config).toMatchObject({
      autoAcquire: { whenIdle: true, attackBuildings: true }, moodCheckRateMs: 250, forbidPlayerCommands: true, turretsLinked: true,
    });
    expect(cfg.turrets[0]).toEqual({
      slot: 'main', turnRateDegPerSec: 60, pitchRateDegPerSec: 180, naturalYawDeg: 90, naturalPitchDeg: 5, firePitchDeg: 10, minPhysicalPitchDeg: -20,
      groundUnitPitchDeg: 3, controlledSlots: ['primary', 'secondary'], fireAngleSweepDeg: { primary: 25, secondary: 0, tertiary: 0 },
      sweepSpeedModifier: { primary: 1, secondary: 0.5, tertiary: 1 }, allowsPitch: true, recenterMs: 5000,
      idleScan: { minAngleDeg: 10, maxAngleDeg: 40, minIntervalMs: 1000, maxIntervalMs: 2000 }, initiallyDisabled: true, firesWhileTurning: true,
    });
    expect(cfg.turrets[1]).toMatchObject({ slot: 'alt', controlledSlots: ['tertiary'] });
    // the unknown turret key keeps its block header
    expect(c.unmapped).toEqual([{ block: 'Behavior AIUpdateInterface A', entries: [{ block: 'Turret', entries: ['Mystery 1'] }] }]);
  });

  it('No means no auto acquire; a unit without turrets has none', () => {
    const cfg = one('Behavior = AIUpdateInterface A\nAutoAcquireEnemiesWhenIdle = No\nEnd').c.config as { autoAcquire: object; turrets: unknown[] };
    expect(cfg.autoAcquire).toEqual({ whenIdle: false, stealthed: false, notWhileAttacking: false, attackBuildings: false });
    expect(cfg.turrets).toEqual([]);
  });

  it('ai.transport reads the same keys as ai.basic', () => {
    const { c } = one('Behavior = TransportAIUpdate T\nAutoAcquireEnemiesWhenIdle = Yes\nMoodAttackCheckRate = 250\nTurret\nTurretTurnRate = 60\nControlledWeaponSlots = PRIMARY SECONDARY TERTIARY\nEnd\nEnd');
    expect(c.type).toBe('ai.transport');
    expect(c.config).toMatchObject({ moodCheckRateMs: 250, turrets: [{ turnRateDegPerSec: 60, controlledSlots: ['primary', 'secondary', 'tertiary'] }] });
  });

  it('ai.missile', () => {
    const { c } = one(`Behavior = MissileAIUpdate M
      TryToFollowTarget = No
      FuelLifetime = 8000
      IgnitionDelay = 30
      InitialVelocity = 120
      DistanceToTravelBeforeTurning = 200
      DistanceToTargetBeforeDiving = 100
      DistanceToTargetForLock = 10
      IgnitionFX = FX_Ign
      UseWeaponSpeed = Yes
      DetonateOnNoFuel = Yes
      DistanceScatterWhenJammed = 100
      GarrisonHitKillCount = 2
      GarrisonHitKillRequiredKindOf = INFANTRY
      DetonateCallsKill = Yes
      KillSelfDelay = 2000
    End`);
    expect(c.config).toMatchObject({
      tryToFollowTarget: false, fuelLifetimeMs: 8000, ignitionDelayMs: 30, initialVelocityPerSec: 120, distanceToTravelBeforeTurning: 200,
      distanceToTargetBeforeDiving: 100, distanceToTargetForLock: 10, ignitionFx: 'zh.FX_Ign', useWeaponSpeed: true, detonateOnNoFuel: true,
      distanceScatterWhenJammed: 100, garrisonHitKill: { count: 2, fx: null, requiredKindOf: ['infantry'], forbiddenKindOf: [] }, detonateCallsKill: true,
      killSelfDelayMs: 2000,
    });
    expect(one('Behavior = MissileAIUpdate M\nEnd').c.config).toMatchObject({ tryToFollowTarget: true, distanceToTargetForLock: 75, killSelfDelayMs: 100 });
  });

  it('ai.jet in helicopter mode', () => {
    const { c } = one(`Behavior = JetAIUpdate J
      NeedsRunway = No
      MinHeight = 5
      OutOfAmmoDamagePerSecond = 10%
      TakeoffPause = 500
      AttackLocomotorType = SET_SUPERSONIC
      AttackLocomotorPersistTime = 100
      AttackersMissPersistTime = 2000
      ReturnForAmmoLocomotorType = SET_SLUGGISH
      ReturnToBaseIdleTime = 10000
      SneakyOffsetWhenAttacking = -20.0
      KeepsParkingSpaceWhenAirborne = No
      Turret
        TurretTurnRate = 0
        ControlledWeaponSlots = PRIMARY SECONDARY
      End
    End`);
    expect(c.config).toMatchObject({
      needsRunway: false, minHeight: 5, outOfAmmoDamagePerSecondPercent: 10, takeoffPauseMs: 500, attackLocomotorType: 'supersonic',
      attackLocomotorPersistMs: 100, attackersMissPersistMs: 2000, returnForAmmoLocomotorType: 'sluggish', returnToBaseIdleMs: 10000,
      sneakyOffsetWhenAttacking: -20, keepsParkingSpaceWhenAirborne: false, parkingOffset: 0,
    });
    expect((c.config as { turrets: { turnRateDegPerSec: number }[] }).turrets[0]!.turnRateDegPerSec).toBe(0);
  });
});

describe('modules outside the M4 set', () => {
  it('keep config {} and their whole block verbatim', () => {
    const r = runMapper<ObjectEntryV0>('object', 'Object T\nBehavior = SupplyCenterDockUpdate D\nValue = 5\nEnd\nEnd\n', { modules: MODULE_MAP });
    expect(r.entry.components).toEqual([{ key: 'D', type: 'dock.supplyCenter', config: {}, unmapped: [{ block: 'Behavior SupplyCenterDockUpdate D', entries: ['Value 5'] }] }]);
    expect(r.unaccounted).toEqual([]);
  });
  it('a skin module is still not a component', () => {
    const r = runMapper<ObjectEntryV0>('object', 'Object T\nBehavior = FXListDie F\nDeathFX = X\nEnd\nEnd\n', { modules: MODULE_MAP });
    expect(r.entry.components).toEqual([]);
    expect(r.skin).toEqual([{ block: 'Behavior FXListDie F', entries: ['DeathFX X'] }]);
  });
});
