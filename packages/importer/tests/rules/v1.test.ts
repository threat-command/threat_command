// gen.rules/1: weapon and locomotor natives, the gameData kind, `threat-command import --only rules`, and `migrate-rules`
// (plan 9.2 items 2 to 8, acceptance 1 and 2). Synthetic data only: INI text behind the in-memory VFS.
import { stableJson, validateRulesFile } from '@threat-command/packs';
import type { LocomotorEntryV0, RulesFileV0, RulesKindV0, WeaponEntryV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { buildRuleset } from '../../src/rules/buildRuleset';
import { migrateRules, V0_KINDS } from '../../src/rules/migrate';
import { MODULE_MAP, moduleRow } from '../../src/rules/moduleMap';
import { runMapper } from './map/helpers';
import { DEFAULT_OBJECT, iniVfs } from './source/helpers';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';

const generator = { name: 'gen-importer', version: '0.0.0-test' };

describe('weapon natives (gen.rules/1)', () => {
  const FULL = `Weapon Scatterer
    AttackRange = 100
    ScatterRadius = 10
    ScatterRadiusVsInfantry = 20
    ScatterTargetScalar = 2
    ScatterTarget = X:0.5 Y:-1
    ScatterTarget = X: 0.25 Y: 0.75
    MinTargetPitch = -30
    MaxTargetPitch = 45
    ProjectileCollidesWith = ENEMIES STRUCTURES
    ShotsPerBarrel = 3
    AutoReloadWhenIdle = 2000
    AcceptableAimDelta = 5
    DamageDealtAtSelfPosition = Yes
    RadiusDamageAngle = 90
    LeechRangeWeapon = Yes
    ContinuousFireOne = 3
    ContinuousFireTwo = 6
    ContinuousFireCoast = 1000
    MinWeaponSpeed = 50
    ScaleWeaponSpeed = Yes
    ShockWaveAmount = 10
    ShockWaveRadius = 20
    ShockWaveTaperOff = 0.5
    RequestAssistRange = 80
    FireOCL = SomeOCL
  End`;
  const r = runMapper<WeaponEntryV0>('weapon', FULL);

  it('every v1 key becomes a native field, in the INI units, and leaves unmapped', () => {
    expect(r.entry.scatter).toEqual({ radius: 10, vsInfantry: 20, targetScalar: 2, targets: [{ x: 0.5, y: -1 }, { x: 0.25, y: 0.75 }] });
    expect(r.entry.targetPitch).toEqual({ minDeg: -30, maxDeg: 45 });
    expect(r.entry.projectileCollidesWith).toEqual(['enemies', 'structures']);
    expect(r.entry).toMatchObject({
      shotsPerBarrel: 3, autoReloadWhenIdleMs: 2000, acceptableAimDeltaDeg: 5, damageDealtAtSelfPosition: true, radiusDamageAngleDeg: 90,
      leechRange: true, minProjectileSpeed: 50, scaleProjectileSpeed: true, requestAssistRange: 80,
      continuousFire: { oneShots: 3, twoShots: 6, coastMs: 1000 }, shockWave: { amount: 10, radius: 20, taperOff: 0.5 },
    });
    // only the OCL key, which no M4 component reads, stays verbatim
    expect(r.entry.unmapped).toEqual(['FireOCL SomeOCL']);
    expect(r.unaccounted).toEqual([]);
    expect(r.diags).toEqual([]);
  });

  it('defaults are the WeaponTemplate constructor values (Weapon.cpp)', () => {
    const e = runMapper<WeaponEntryV0>('weapon', 'Weapon W\nEnd\n').entry;
    expect(e).toMatchObject({
      scatter: { radius: 0, vsInfantry: 0, targetScalar: 0, targets: [] }, targetPitch: { minDeg: -180, maxDeg: 180 }, projectileCollidesWith: ['structures'],
      shotsPerBarrel: 1, autoReloadWhenIdleMs: 0, acceptableAimDeltaDeg: 0, damageDealtAtSelfPosition: false, radiusDamageAngleDeg: 180, leechRange: false,
      continuousFire: { oneShots: 2147483647, twoShots: 2147483647, coastMs: 0 }, minProjectileSpeed: 999999, scaleProjectileSpeed: false,
    });
  });

  it('a malformed ScatterTarget is an error, not a silent zero', () => {
    const bad = runMapper<WeaponEntryV0>('weapon', 'Weapon W\nScatterTarget = X:1\nEnd\n');
    expect(bad.diags.filter((d) => d.code === 'bad-value')).toHaveLength(1);
    expect(bad.entry.scatter.targets).toEqual([]);
  });
});

describe('locomotor natives (gen.rules/1)', () => {
  const r = runMapper<LocomotorEntryV0>('locomotor', `Locomotor L
    Surfaces = AIR
    Speed = 120
    Appearance = HOVER
    PreferredHeightDamping = 0.5
    CirclingRadius = 200
    Extra2DFriction = 3
    SpeedLimitZ = 70
    MaxThrustAngle = 30
    GroupMovementPriority = MOVES_FRONT
    AllowAirborneMotiveForce = Yes
    Apply2DFrictionWhenAirborne = Yes
    AirborneTargetingHeight = 30
    LocomotorWorksWhenDead = Yes
    StickToGround = Yes
    CanMoveBackwards = Yes
    DownhillOnly = Yes
    TurnPivotOffset = -0.5
    CloseEnoughDist = 4
    CloseEnoughDist3D = Yes
    SlideIntoPlaceTime = 1000
    WanderWidthFactor = 0.5
    WanderLengthFactor = 2
    WanderAboutPointRadius = 60
    RudderCorrectionDegree = 3
    ElevatorCorrectionRate = 6
    PitchStiffness = 0.2
    ForwardVelocityPitchFactor = 0.5
    HasSuspension = Yes
    FrontWheelTurnAngle = 25
  End`);

  it('the movement natives are fields; tilt and suspension factors land in `presentation` (decision D10)', () => {
    expect(r.entry).toMatchObject({
      preferredHeightDamping: 0.5, circlingRadius: 200, extra2DFrictionPerSec: 3, speedLimitZ: 70, maxThrustAngleDeg: 30, groupMovementPriority: 'front',
      allowAirborneMotiveForce: true, apply2DFrictionWhenAirborne: true, airborneTargetingHeight: 30, worksWhenDead: true, stickToGround: true,
      canMoveBackwards: true, downhillOnly: true, turnPivotOffset: -0.5, closeEnoughDist: 4, closeEnoughDist3D: true, slideIntoPlaceTimeMs: 1000,
      wanderWidthFactor: 0.5, wanderLengthFactor: 2, wanderAboutPointRadius: 60, rudderCorrectionDeg: 3, rudderCorrectionRate: 0, elevatorCorrectionRate: 6,
    });
    expect(r.entry.presentation).toMatchObject({ pitchStiffness: 0.2, forwardVelocityPitchFactor: 0.5, hasSuspension: true, frontWheelTurnAngleDeg: 25, rollStiffness: 0.1 });
    expect(r.entry.unmapped).toEqual([]);
    expect(r.unaccounted).toEqual([]);
  });

  it('defaults are the LocomotorTemplate constructor values (Locomotor.cpp)', () => {
    const e = runMapper<LocomotorEntryV0>('locomotor', 'Locomotor L\nEnd\n').entry;
    expect(e).toMatchObject({
      preferredHeightDamping: 1, speedLimitZ: 999999, groupMovementPriority: 'middle', airborneTargetingHeight: 2147483647, closeEnoughDist: 1,
      wanderLengthFactor: 1, allowAirborneMotiveForce: false,
    });
    expect(e.presentation).toMatchObject({ pitchStiffness: 0.1, pitchDamping: 0.9, uniformAxialDamping: 1 });
  });
});

const GAMEDATA_DEFAULT = 'GameData\n  MapName = NoName.map\nEnd\n';
const GAMEDATA = `GameData
  MapName = Assault.map
  Gravity = -64.0
  UnitDamagedThreshold = 0.7
  UnitReallyDamagedThreshold = 0.35
  PartitionCellSize = 40.0
  MovementPenaltyDamageState = REALLYDAMAGED
  HealthBonus_Veteran = 120%
  HealthBonus_Elite = 130%
  HealthBonus_Heroic = 150%
  WeaponBonus = VETERAN DAMAGE 110%
  WeaponBonus = VETERAN DAMAGE 115%
  WeaponBonus = ELITE RATE_OF_FIRE 140%
  DefaultStartingCash = 10000
End
`;
const AIDATA = `AIData
  GuardInnerModifierHuman = 1.8
  GuardOuterModifierHuman = 2.2
  GuardChaseUnitsDuration = 10000
  InfantryPathfindDiameter = 6
  VehiclePathfindDiameter = 7
  SideInfo America
    ResourceGatherersEasy = 2
    SkillSet1
      Science = SCIENCE_PaladinTank
    End
  End
End
`;

const WORLD: Readonly<Record<string, string>> = {
  'default/gamedata.ini': GAMEDATA_DEFAULT,
  'gamedata.ini': GAMEDATA,
  'default/aidata.ini': AIDATA,
  'aidata.ini': 'AIData\n  VehiclePathfindDiameter = 8\nEnd\n',
  'default/object.ini': DEFAULT_OBJECT,
  'object/units.ini': [
    'Object Tank', '  KindOf = VEHICLE', '  BuildCost = 500',
    '  Body = ActiveBody B1', '    MaxHealth = 480.0', '    SubdualDamageCap = 5', '  End',
    '  Behavior = AIUpdateInterface A1', '    AutoAcquireEnemiesWhenIdle = Yes', '    Turret', '      TurretTurnRate = 180', '      ControlledWeaponSlots = PRIMARY', '    End', '    Mystery = 3', '  End',
    '  Behavior = PhysicsBehavior P1', '    Mass = 50', '  End',
    'End', '',
  ].join('\n'),
  'weapon.ini': 'Weapon Gun\n  AttackRange = 100\n  ScatterRadius = 3\n  ClipSize = 3\n  FireSound = Boom\nEnd\n',
  'locomotor.ini': 'Locomotor TankLoco\n  Speed = 30\n  Surfaces = GROUND\n  CanMoveBackwards = Yes\n  PitchStiffness = 0.3\nEnd\n',
  'armor.ini': 'Armor TankArmor\n  Armor = DEFAULT 100%\nEnd\n',
};

async function build(schema: 0 | 1) {
  const src = await loadRulesSource(iniVfs(WORLD), moduleRow);
  return { src, build: buildRuleset(src, { text: null, modules: moduleRow, generator, schema }) };
}

describe('gameData: GameData.ini and AIData.ini', () => {
  it('folds the files in load order into one zh.GameData entry in the INI units', async () => {
    const { build: b } = await build(1);
    const file = b.files.get('gameData')!;
    expect(validateRulesFile(file)).toMatchObject({ ok: true, errors: [] });
    expect(file.entries).toHaveLength(1);
    const e = file.entries[0] as unknown as Record<string, any>;
    expect(e).toMatchObject({
      id: 'zh.GameData', gravity: -64, unitDamagedThreshold: 0.7, unitReallyDamagedThreshold: 0.35, partitionCellSize: 40, movementPenaltyDamageState: 'reallyDamaged',
      defaultStartingCash: 10000, healthBonusPercent: { regular: 100, veteran: 120, elite: 130, heroic: 150 },
    });
    // a later WeaponBonus for the same condition and field replaces the earlier one
    expect(e.weaponBonuses).toEqual([
      { condition: 'veteran', field: 'damage', percent: 115 },
      { condition: 'elite', field: 'rateOfFire', percent: 140 },
    ]);
    // the last AIData block with a key wins it; keys no block has keep the stock default
    expect(e.ai).toMatchObject({ guardInnerModifierHuman: 1.8, guardOuterModifierHuman: 2.2, guardChaseUnitsDurationMs: 10000, infantryPathfindDiameter: 6, vehiclePathfindDiameter: 8 });
  });

  it('keys no mapper takes stay verbatim, and nothing is unaccounted', async () => {
    const { build: b } = await build(1);
    const e = b.files.get('gameData')!.entries[0] as unknown as { unmapped: unknown[] };
    expect(e.unmapped).toEqual([
      'MapName Assault.map',
      // the first AIData block's VehiclePathfindDiameter lost to the later block and is left over; SideInfo is kept whole for Milestone 6
      { block: 'AIData', entries: ['VehiclePathfindDiameter 7', { block: 'SideInfo America', entries: ['ResourceGatherersEasy 2', { block: 'SkillSet1', entries: ['Science SCIENCE_PaladinTank'] }] }] },
    ]);
    expect(b.report.totals.propertiesUnaccounted).toBe(0);
    expect(b.report.totals.unknownKeys).toBe(0);
  });

  it('gen.rules/0 mode writes no gameData file', async () => {
    const { build: b } = await build(0);
    expect(b.files.has('gameData')).toBe(false);
    expect([...b.files.keys()]).toHaveLength(11);
    expect([...b.files.values()].every((f) => (f.schema as string) === 'gen.rules/0')).toBe(true);
  });
});

describe('migrate-rules: a v0 pack converts to exactly the fresh v1 import (acceptance 2, synthetic data)', () => {
  const v0Files = async (): Promise<Map<RulesKindV0, RulesFileV0>> => {
    const { build: b } = await build(0);
    return b.files as Map<RulesKindV0, RulesFileV0>;
  };

  it('every one of the eleven v0 kinds migrates to the byte-identical v1 file', async () => {
    const v0 = await v0Files();
    const { build: fresh } = await build(1);
    const migrated = migrateRules({ rules: v0 });
    expect([...migrated.files.keys()]).toEqual(V0_KINDS);
    for (const kind of V0_KINDS) expect(stableJson(migrated.files.get(kind)), kind).toBe(stableJson(fresh.files.get(kind)));
    expect(migrated.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('the v0 pack really was v0: tank components carry no typed config and the weapon no scatter', async () => {
    const v0 = await v0Files();
    const tank = (v0.get('objects')!.entries as { components: { type: string; config: object }[] }[])[0]!;
    expect(tank.components.find((c) => c.type === 'ai.basic')!.config).toEqual({});
    expect('scatter' in (v0.get('weapons')!.entries[0] as object)).toBe(false);
    expect((v0.get('weapons')!.entries[0] as WeaponEntryV0).unmapped).toContain('ScatterRadius 3');
  });

  it('the migrated tank has the typed configs, and consumed keys left unmapped', async () => {
    const migrated = migrateRules({ rules: await v0Files() });
    const tank = (migrated.files.get('objects')!.entries as { components: { type: string; config: any; unmapped: unknown[] }[] }[])[0]!;
    const ai = tank.components.find((c) => c.type === 'ai.basic')!;
    expect(ai.config.turrets[0].turnRateDegPerSec).toBe(180);
    expect(ai.unmapped).toEqual([{ block: 'Behavior AIUpdateInterface A1', entries: ['Mystery 3'] }]);
    expect(tank.components.find((c) => c.type === 'body.active')!.config).toEqual({ maxHealth: 480, initialHealth: 0, subdualDamageCap: 5, subdualHealRateMs: 0, subdualHealAmount: 0 });
    const gun = migrated.files.get('weapons')!.entries[0] as unknown as WeaponEntryV0;
    expect(gun.scatter.radius).toBe(3);
    expect(gun.unmapped).toEqual([]);
    const loco = migrated.files.get('locomotors')!.entries[0] as unknown as LocomotorEntryV0;
    expect([loco.canMoveBackwards, loco.presentation.pitchStiffness]).toEqual([true, 0.3]);
  });

  it('migration needs all eleven v0 files', async () => {
    const v0 = await v0Files();
    v0.delete('weapons');
    expect(() => migrateRules({ rules: v0 })).toThrow(/rules\/weapons\.json/);
  });
});

describe('the module map and the component mappers agree', () => {
  it('every object component of the synthetic world validates against its typed config', async () => {
    const { build: b } = await build(1);
    expect(validateRulesFile(b.files.get('objects'))).toMatchObject({ ok: true, errors: [] });
    expect(MODULE_MAP.length).toBe(223);
  });
});
