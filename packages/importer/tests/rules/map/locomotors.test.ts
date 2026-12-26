import { describe, expect, it } from 'vitest';
import type { LocomotorEntryV0 } from '@threat-command/packs';
import { runMapper, withCode } from './helpers';

const run = (body: string, rulesSchema: 0 | 1 = 0) => runMapper<LocomotorEntryV0>('locomotor', `Locomotor L\n${body}\nEnd\n`, { rulesSchema });

describe('locomotor mapper: every native field', () => {
  const r = run(`
    Surfaces = GROUND CLIFF
    Speed = 30.5
    SpeedDamaged = 20.25
    TurnRate = 180
    TurnRateDamaged = 90.5
    Acceleration = 100.5
    AccelerationDamaged = 50.25
    Lift = 10
    LiftDamaged = 5
    Braking = 75
    MinSpeed = 2.5
    MinTurnSpeed = 3.5
    PreferredHeight = 120
    Appearance = TREADS
    ZAxisBehavior = SURFACE_RELATIVE_HEIGHT
    PitchStiffness = 0.5
    HasSuspension = Yes
    SlideIntoPlaceTime = 100
  `);
  it('maps the whole block to the exact v0 entry (units as written)', () => {
    expect(r.entry).toEqual({
      id: 'zh.L',
      surfaces: ['ground', 'cliff'],
      speed: 30.5, speedDamaged: 20.25, minSpeed: 2.5, minTurnSpeed: 3.5,
      acceleration: 100.5, accelerationDamaged: 50.25, braking: 75,
      lift: 10, liftDamaged: 5,
      turnRateDegPerSec: 180, turnRateDamagedDegPerSec: 90.5,
      preferredHeight: 120, appearance: 'treads', zAxis: 'surfaceRelativeHeight',
      unmapped: ['PitchStiffness 0.5', 'HasSuspension Yes', 'SlideIntoPlaceTime 100'],
    });
  });
  it('does not convert speed to a per-frame value', () => {
    expect(r.entry.speed).toBe(30.5);
    expect(r.entry.turnRateDegPerSec).toBe(180);
  });
  it('accounts for every line without a diagnostic', () => {
    expect(r.unaccounted).toEqual([]);
    expect(r.diags).toEqual([]);
    expect(r.skin).toEqual([]);
  });
});

describe('locomotor mapper: constructor defaults', () => {
  it('an empty locomotor', () => {
    expect(run('').entry).toEqual({
      id: 'zh.L', surfaces: [], speed: 0, speedDamaged: 0, minSpeed: 0, minTurnSpeed: 99999, acceleration: 0, accelerationDamaged: 0,
      braking: 99999, lift: 0, liftDamaged: 0, turnRateDegPerSec: 0, turnRateDamagedDegPerSec: 0, preferredHeight: 0, appearance: 'other',
      zAxis: 'noZMotiveForce', unmapped: [],
    });
  });
});

describe('locomotor mapper: validate() fix-ups', () => {
  it('absent *Damaged values take the undamaged value', () => {
    const e = run('Speed = 40\nTurnRate = 120\nAcceleration = 60\nLift = 7').entry;
    expect(e.speedDamaged).toBe(40);
    expect(e.turnRateDamagedDegPerSec).toBe(120);
    expect(e.accelerationDamaged).toBe(60);
    expect(e.liftDamaged).toBe(7);
  });
  it('a negative *Damaged value is treated as absent', () => {
    const e = run('Speed = 40\nSpeedDamaged = -1\nTurnRate = 120\nTurnRateDamaged = -5').entry;
    expect(e.speedDamaged).toBe(40);
    expect(e.turnRateDamagedDegPerSec).toBe(120);
  });
  it('an explicit zero *Damaged value stays zero', () => {
    expect(run('Speed = 40\nSpeedDamaged = 0').entry.speedDamaged).toBe(0);
  });
  it('WINGS with MinSpeed 0 or absent gets 0.01; a positive MinSpeed is kept', () => {
    expect(run('Appearance = WINGS\nMinSpeed = 0\nMinTurnSpeed = 2').entry).toMatchObject({ minSpeed: 0.01, minTurnSpeed: 2 });
    expect(run('Appearance = WINGS').entry).toMatchObject({ minSpeed: 0.01, minTurnSpeed: 99999 });
    expect(run('Appearance = WINGS\nMinSpeed = 5\nMinTurnSpeed = -1').entry).toMatchObject({ minSpeed: 5, minTurnSpeed: 0.01 });
  });
  it('non-WINGS appearances keep MinSpeed 0', () => {
    expect(run('Appearance = TREADS\nMinSpeed = 0').entry.minSpeed).toBe(0);
  });
  it('THRUST heals a zero Speed, SpeedDamaged and MinSpeed to 0.01', () => {
    expect(run('Appearance = THRUST').entry).toMatchObject({ speed: 0.01, speedDamaged: 0.01, minSpeed: 0.01 });
    expect(run('Appearance = THRUST\nSpeed = 50\nSpeedDamaged = 0\nMinSpeed = 4').entry).toMatchObject({ speed: 50, speedDamaged: 0.01, minSpeed: 4 });
  });
  it('THRUST with a ZAxisBehavior or Lift is an error EA rejects', () => {
    expect(withCode(run('Appearance = THRUST\nZAxisBehavior = ABSOLUTE_HEIGHT').diags, 'bad-value').length).toBe(1);
    expect(withCode(run('Appearance = THRUST\nLift = 5').diags, 'bad-value').length).toBe(1);
    expect(withCode(run('Appearance = THRUST\nSpeed = 5').diags, 'bad-value').length).toBe(0);
  });
});

describe('locomotor mapper: names', () => {
  it('flag list: NONE is empty, +/- modify, an unknown surface warns', () => {
    expect(run('Surfaces = NONE').entry.surfaces).toEqual([]);
    expect(run('Surfaces = AIR WATER').entry.surfaces).toEqual(['water', 'air']);
    const r = run('Surfaces = GROUND SPACE');
    expect(r.entry.surfaces).toEqual(['ground', 'space']);
    expect(withCode(r.diags, 'unknown-name').length).toBe(1);
  });
  it('an unknown appearance warns and falls back', () => {
    const r = run('Appearance = HOVERCRAFT');
    expect(r.entry.appearance).toBe('hovercraft');
    expect(withCode(r.diags, 'unknown-name').length).toBe(1);
  });
  it('an unreadable speed is an error and the default', () => {
    const r = run('Speed = fast');
    expect(r.entry.speed).toBe(0);
    expect(withCode(r.diags, 'bad-value').length).toBe(1);
  });
});
