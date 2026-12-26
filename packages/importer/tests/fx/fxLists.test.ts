// FXList.ini nuggets against FXList.cpp (:96-762), and DamageFX.ini against DamageFX.cpp (:173-257).
import { describe, expect, it } from 'vitest';
import { validateDamageFx, validateFxLists } from '@threat-command/packs';
import { parseDamageFx } from '../../src/skin/fx/damageFx';
import { parseFxLists } from '../../src/skin/fx/fxLists';
import { FxIssues, msToTicksCeil, joinLabels } from '../../src/skin/fx/iniFx';
import { ini } from '../helpers/ini';

function lists(text: string): { doc: ReturnType<typeof parseFxLists>; issues: FxIssues } {
  const issues = new FxIssues();
  return { doc: parseFxLists([ini(text)], issues), issues };
}

describe('FXList.ini', () => {
  const TEXT = `
FXList FX_Everything
  ParticleSystem
    Name = Boom
    Count = 3
    Offset = X:1 Y:-2 Z:3
    Radius = 15 30 UNIFORM
    Height = 10 10 CONSTANT
    InitialDelay = 300 600
    RotateY = 90
    OrientToObject = Yes
    CreateAtGroundHeight = Yes
    UseCallersRadius = Yes
  End
  Sound
    Name = BoomSound
  End
  ViewShake
    Type = SEVERE
  End
  LightPulse
    Color = R:255 G:128 B:51
    Radius = 30
    RadiusAsPercentOfObjectSize = 150%
    IncreaseTime = 0
    DecreaseTime = 500
  End
  TerrainScorch
    Type = SCORCH_2
    Radius = 25
  End
  Tracer
    DecayAt = 0.5
    Length = 20
    Width = 0.5
    Speed = 300
    Color = R:230 G:204 B:179
  End
  FXListAtBonePos
    FX = FX_Other
    BoneName = FIREPOINT
    OrientToBone = No
  End
End
`;
  it('reads the eight nugget types with EA\'s defaults and conversions', () => {
    const { doc, issues } = lists(TEXT);
    expect(issues.list).toEqual([]);
    const n = doc.lists[0]!.nuggets;
    expect(n[0]).toMatchObject({
      type: 'particles', system: 'Boom', count: 3, offset: [1, -2, 3], radius: [15, 30], height: [10, 10], orientToObject: true, createAtGroundHeight: true, useCallersRadius: true,
      ricochet: false, attachToObject: false,
    });
    // InitialDelay is milliseconds (300 to 600 is 9 to 18 ticks); RotateY is degrees (90 is a quarter turn)
    const p = n[0] as Extract<(typeof n)[number], { type: 'particles' }>;
    expect(p.delay[0]).toBeCloseTo(9, 5);
    expect(p.delay[1]).toBeCloseTo(18, 5);
    expect(p.rotate[1]).toBeCloseTo(Math.PI / 2, 12);
    expect(n[1]).toEqual({ type: 'sound', event: 'BoomSound' });
    expect(n[2]).toEqual({ type: 'viewShake', shake: 'severe' });
    // 500 ms is 15 ticks; the percentage is a fraction
    expect(n[3]).toEqual({ type: 'lightPulse', color: [255, 128, 51], radius: 30, radiusAsPercentOfObjectSize: 1.5, increaseTicks: 0, decreaseTicks: 15 });
    expect(n[4]).toEqual({ type: 'terrainScorch', scorch: 'scorch2', radius: 25 });
    // a tracer's speed is units per second in the file and per tick in the engine; it names GenericTracer when it names none
    expect(n[5]).toMatchObject({ type: 'tracer', tracer: 'GenericTracer', bone: null, decayAt: 0.5, length: 20, width: 0.5, color: [230, 204, 179], probability: 1 });
    expect((n[5] as { speed: number }).speed).toBeCloseTo(10, 5);
    expect(n[6]).toEqual({ type: 'fxAtBone', fx: 'FX_Other', bone: 'FIREPOINT', orientToBone: false });
    expect(validateFxLists(doc).ok).toBe(true);
  });

  it('an InitialDelay that is not given is -1, "keep the system\'s own"', () => {
    const n = lists('FXList F\n  ParticleSystem\n    Name = A\n  End\nEnd\n').doc.lists[0]!.nuggets[0] as { delay: number[]; count: number };
    expect(n.delay).toEqual([-1, -1]);
    expect(n.count).toBe(1);
  });

  it('an unknown nugget type is an error and an empty list is a list', () => {
    const bad = lists('FXList F\n  Smell\n    Name = Pine\n  End\nEnd\n');
    expect(bad.issues.errors.map((i) => i.code)).toEqual(['unknown-nugget']);
    expect(lists('FXList FX_GIDie\n; yes, an empty FXList\nEnd\n').doc.lists[0]!.nuggets).toEqual([]);
  });

  it('reads the offset spellings of the stock files: a stray colon (Y:15:) and a space after the label (x: -7.869)', () => {
    const n = lists('FXList F\n  ParticleSystem\n    Name = A\n    Offset = X:-30 Y:15: Z:10\n  End\n  ParticleSystem\n    Name = B\n    Offset = x: -7.869 y: .07 z: 3.663\n  End\nEnd\n');
    expect(n.issues.list).toEqual([]);
    expect((n.doc.lists[0]!.nuggets[0] as { offset: number[] }).offset).toEqual([-30, 15, 10]);
    expect((n.doc.lists[0]!.nuggets[1] as { offset: number[] }).offset).toEqual([-7.869, 0.07, 3.663]);
    expect(joinLabels(['x:', '1', 'Loc:', 'X:2'])).toEqual(['x:1', 'Loc:', 'X:2']);
  });

  it('a list defined twice is replaced by the later one', () => {
    const { doc } = lists('FXList F\n  Sound\n    Name = A\n  End\nEnd\nFXList f\n  Sound\n    Name = B\n  End\nEnd\n');
    expect(doc.lists).toHaveLength(1);
    expect(doc.lists[0]!.nuggets).toEqual([{ type: 'sound', event: 'B' }]);
  });
});

describe('durations', () => {
  it('round up in 32-bit arithmetic as ceilf(ms * 30 / 1000): 300 ms is 9 ticks, 301 is 10, 0 is 0', () => {
    expect(msToTicksCeil(300)).toBe(9);
    expect(msToTicksCeil(301)).toBe(10);
    expect(msToTicksCeil(0)).toBe(0);
    expect(msToTicksCeil(1000)).toBe(30);
    expect(msToTicksCeil(34)).toBe(2);
  });
});

describe('DamageFX.ini', () => {
  const TEXT = `
DamageFX TankDamageFX
  ThrottleTime = DEFAULT 300
  AmountForMajorFX = DEFAULT 2.0
  MajorFX = DEFAULT FX_Major
  MinorFX = ARMOR_PIERCING None
  VeterancyMajorFX = HEROIC SMALL_ARMS FX_Hero
  VeterancyThrottleTime = ELITE DEFAULT 100
End
`;
  it('is one row per line, in order, with the engine damage names and the throttle in ticks', () => {
    const issues = new FxIssues();
    const doc = parseDamageFx([ini(TEXT)], issues);
    expect(issues.list).toEqual([]);
    expect(doc.templates[0]!.rows).toEqual([
      { veterancy: 'all', damageType: 'default', amountForMajor: null, majorFx: null, minorFx: null, throttleTicks: 9 },
      { veterancy: 'all', damageType: 'default', amountForMajor: 2, majorFx: null, minorFx: null, throttleTicks: null },
      { veterancy: 'all', damageType: 'default', amountForMajor: null, majorFx: 'FX_Major', minorFx: null, throttleTicks: null },
      { veterancy: 'all', damageType: 'armorPiercing', amountForMajor: null, majorFx: null, minorFx: 'None', throttleTicks: null },
      { veterancy: 'heroic', damageType: 'smallArms', amountForMajor: null, majorFx: 'FX_Hero', minorFx: null, throttleTicks: null },
      { veterancy: 'elite', damageType: 'default', amountForMajor: null, majorFx: null, minorFx: null, throttleTicks: 3 },
    ]);
    expect(validateDamageFx(doc).ok).toBe(true);
  });

  it('refuses an unknown damage type, veterancy level and key', () => {
    const issues = new FxIssues();
    parseDamageFx([ini('DamageFX F\n  MajorFX = SPITBALL FX_A\n  VeterancyMajorFX = GOD DEFAULT FX_A\n  Colour = DEFAULT red\nEnd\n')], issues);
    expect(issues.errors.map((i) => i.code)).toEqual(['bad-damage-type', 'bad-veterancy', 'unknown-damagefx-key']);
  });
});
