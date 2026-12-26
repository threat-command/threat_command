// The object FX bindings (zh-skin/fx/objects.json): modules, draws, armour sets, weapons and debris, read from synthetic INI through the real rules source and module map.
import { describe, expect, it } from 'vitest';
import { validateObjectFx } from '@threat-command/packs';
import { moduleRow } from '../../src/rules/moduleMap';
import { objectFxFrom, weaponBindings } from '../../src/skin/fx/objectFx';
import { stripFxLeftovers } from '../../src/skin/fx/leftovers';
import { FxIssues } from '../../src/skin/fx/iniFx';
import { DEFAULT_OBJECT, load } from '../rules/source/helpers';
import { ini } from '../helpers/ini';
import type { SkinUnmappedFileV0 } from '@threat-command/packs';

const OBJECTS = `
Object Crusader
  Draw = W3DTankDraw ModuleTag_01
    DefaultConditionState
      Model = AVLeopard
      WeaponFireFXBone = PRIMARY TurretMS
      ParticleSysBone = Exhaust DozerSmokeLight
    End
    ConditionState = REALLYDAMAGED
      Model = AVLeopard_D
      ParticleSysBone = Fire01 BigFire
    End
    ConditionState = RUBBLE NIGHT
      Model = AVLeopard_R
    End
    IgnoreConditionStates = SNOW
  End
  ArmorSet
    Conditions = None
    Armor = TankArmor
    DamageFX = TankDamageFX
  End
  ArmorSet
    Conditions = VETERAN
    Armor = TankArmor
    DamageFX = TankDamageFXVet
  End
  Behavior = SlowDeathBehavior ModuleTag_10
    DeathTypes = ALL -CRUSHED -SPLATTED
    ProbabilityModifier = 50
    DestructionDelay = 500
    DestructionDelayVariance = 100
    FX = INITIAL FX_Initial
    FX = INITIAL FX_InitialB
    OCL = MIDPOINT OCL_Mid
    FX = FINAL FX_Final
  End
  Behavior = TransitionDamageFX ModuleTag_12
    DamageFXTypes = ALL -WATER
    ReallyDamagedParticleSystem1 = Bone:Smoke RandomBone:Yes PSys:SmallLightSmokeColumn
    ReallyDamagedFXList1 = Loc: X:0 Y:0 Z:5 FXList:FX_Damage
    RubbleOCL1 = Loc:X:1 Y:2 Z:3 OCL:OCL_Rubble
  End
  Behavior = FXListDie ModuleTag_14
    DeathTypes = NONE +CRUSHED +SPLATTED
    DeathFX = FX_CarCrush
    ExemptStatus = HIJACKED
  End
  Behavior = FXListDie ModuleTag_15
    StartsActive = No
    DeathFX = FX_Never
  End
  Behavior = BoneFXUpdate ModuleTag_06
    PristineParticleSystem1 = bone:NULL OnlyOnce:Yes 0 0 PSys:Trail
    ReallyDamagedFXList2 = bone:Fire02 OnlyOnce:No 100 200 FXList:FX_Spark
  End
End
Object Plain
End
ObjectCreationList OCL_Debris
  CreateDebris
    ModelNames = AVDebris1 AVDebris2
    Count = 2
    Mass = 5
    Disposition = SEND_IT_FLYING RANDOM_FORCE
    DispositionIntensity = 1.5
    Offset = X:0 Y:0 Z:2
    SpinRate = 30
    MinLifetime = 1000
    MaxLifetime = 2000
    ExtraBounciness = 0.5
    FXFinal = FX_Final
    Shadow = SHADOW_DECAL
    FadeOut = Yes
    FadeTime = 500
  End
End
`;
const WEAPONS = `
Weapon CrusaderTankGun
  ProjectileObject = ShellProj
  WeaponSpeed = 300
  PrimaryDamageRadius = 12
  FireFX = FX_Reg
  VeterancyFireFX = HEROIC FX_Hero
  ProjectileDetonationFX = FX_Boom
  ProjectileExhaust = MissileExhaust
  VeterancyProjectileExhaust = ELITE MissileExhaustElite
End
Weapon Laser
  FireFX = None
End
`;

async function build() {
  const src = await load({ 'default/object.ini': DEFAULT_OBJECT, 'object/test.ini': OBJECTS.split('ObjectCreationList')[0] as string, 'objectcreationlist.ini': `ObjectCreationList${OBJECTS.split('ObjectCreationList')[1] as string}` }, moduleRow);
  const issues = new FxIssues();
  const doc = objectFxFrom(src, [ini(WEAPONS)], issues);
  return { doc, issues };
}

describe('object FX bindings', () => {
  it('reads the die, transition, bone, slow death, draw and armour modules of an object and nothing for one without', async () => {
    const { doc, issues } = await build();
    expect(issues.list).toEqual([]);
    expect(validateObjectFx(doc).ok).toBe(true);
    expect(doc.objects.map((o) => o.object)).toEqual(['zh.Crusader']);
    const o = doc.objects[0]!;
    // FXListDie: a StartsActive = No module is not carried; the crush one keeps its mux
    expect(o.die).toEqual([{ key: 'ModuleTag_14', fx: 'FX_CarCrush', deathTypes: ['crushed', 'splatted'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: ['hijacked'], requiredStatus: [], orientToObject: true }]);
    expect(o.slowDeath).toHaveLength(1);
    expect(o.slowDeath[0]).toMatchObject({
      key: 'ModuleTag_10', type: 'SlowDeathBehavior', probability: 50, initial: ['FX_Initial', 'FX_InitialB'], midpoint: [], final: ['FX_Final'],
      destructionDelayTicks: 15, destructionDelayVarianceTicks: 3,
    });
    expect(o.slowDeath[0]!.deathTypes).not.toContain('crushed');
    expect(o.slowDeath[0]!.deathTypes).toContain('normal');
    expect(o.transitions).toHaveLength(1);
    expect(o.transitions[0]!.effects).toEqual([
      { state: 'reallyDamaged', kind: 'particles', index: 1, name: 'SmallLightSmokeColumn', at: { bone: 'Smoke', randomBone: true, loc: null } },
      { state: 'reallyDamaged', kind: 'fx', index: 1, name: 'FX_Damage', at: { bone: null, randomBone: false, loc: [0, 0, 5] } },
      { state: 'rubble', kind: 'ocl', index: 1, name: 'zh.OCL_Rubble', at: { bone: null, randomBone: false, loc: [1, 2, 3] } },
    ]);
    expect(o.transitions[0]!.damageFxTypes.all).toBe(true);
    expect(o.transitions[0]!.damageFxTypes.exclude).toEqual(['water']);
    expect(o.bones[0]!.effects).toEqual([
      { state: 'pristine', kind: 'particles', index: 1, name: 'Trail', bone: 'NULL', onlyOnce: true, delayTicks: [0, 0] },
      { state: 'reallyDamaged', kind: 'fx', index: 2, name: 'FX_Spark', bone: 'Fire02', onlyOnce: false, delayTicks: [3, 6] },
    ]);
    expect(o.damageFx).toEqual([{ conditions: [], template: 'TankDamageFX' }, { conditions: ['veteran'], template: 'TankDamageFXVet' }]);
  });

  it('the draw module: every condition state with the bones it shows (the default\'s bones are in every state), the fire bone per slot', async () => {
    const { doc } = await build();
    const o = doc.objects[0]!;
    expect(o.fireBones).toEqual([{ slot: 'primary', bone: 'turretms' }]);
    expect(o.particleDraws).toHaveLength(1);
    const d = o.particleDraws[0]!;
    expect(d.module).toBe('ModuleTag_01');
    expect(d.ignoreConditions).toEqual(['snow']);
    expect(d.defaultState).toBe(0);
    expect(d.states.map((s) => [s.conditions, s.bones.map((b) => `${b.bone}:${b.system}`)])).toEqual([
      [[[]], ['exhaust:DozerSmokeLight']],
      [[['reallyDamaged']], ['exhaust:DozerSmokeLight', 'fire01:BigFire']],
      [[['rubble', 'night']], ['exhaust:DozerSmokeLight']],
    ]);
  });

  it('weapons: FireFX sets every veterancy level, the Veterancy key one level, in file order; the projectile, speed and radius ride along', async () => {
    const issues = new FxIssues();
    const w = weaponBindings([ini(WEAPONS)], issues);
    expect(issues.list).toEqual([]);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({
      weapon: 'zh.CrusaderTankGun', projectile: true, damageRadius: 12,
      fireFx: { regular: 'FX_Reg', veteran: 'FX_Reg', elite: 'FX_Reg', heroic: 'FX_Hero' },
      projectileDetonationFx: { regular: 'FX_Boom', veteran: 'FX_Boom', elite: 'FX_Boom', heroic: 'FX_Boom' },
      projectileExhaust: { regular: 'MissileExhaust', veteran: 'MissileExhaust', elite: 'MissileExhaustElite', heroic: 'MissileExhaust' },
    });
    expect(w[0]!.weaponSpeed).toBeCloseTo(10, 5);
  });

  it('debris: the CreateDebris nuggets of an object creation list in engine units', async () => {
    const { doc } = await build();
    expect(doc.debris).toHaveLength(1);
    const n = doc.debris[0]!.nuggets[0]!;
    expect(doc.debris[0]!.ocl).toBe('zh.OCL_Debris');
    expect(n).toMatchObject({
      models: ['avdebris1', 'avdebris2'], count: 2, mass: 5, disposition: ['sendItFlying', 'randomForce'], dispositionIntensity: 1.5, offset: [0, 0, 2],
      minLifetime: 30, maxLifetime: 60, fadeOut: true, fadeIn: false, fadeTicks: 15, bounciness: 0.5, finalFx: 'FX_Final', shadow: 'SHADOW_DECAL',
    });
    // 30 degrees a second is half a degree a tick in radians; an unset rate stays -1
    expect(n.spinRate).toBeCloseTo((30 * Math.PI) / 180 / 30, 6);
    expect(n.yawRate).toBe(-1);
  });
});

describe('the leftovers', () => {
  const unmapped: SkinUnmappedFileV0 = {
    schema: 'gen.skin-unmapped/0',
    entries: [
      { kind: 'weapons', id: 'zh.Gun', entries: ['FireFX FX_A', 'VeterancyFireFX HEROIC FX_B', 'FireSound Boom', 'WeaponRecoil 20'] },
      { kind: 'weapons', id: 'zh.OnlyFx', entries: ['ProjectileDetonationFX FX_C'] },
      { kind: 'objectCreationLists', id: 'zh.OCL', entries: [{ block: 'CreateDebris', entries: ['ModelNames A', 'Mass 5', 'AnimationSet X Y Z', 'Count 1'] }, { block: 'CreateDebris', entries: ['ModelNames B', 'Mass 1'] }] },
      {
        kind: 'objects', id: 'zh.Tank',
        entries: [
          'Scale 1.0',
          { block: 'ArmorSet', entries: ['Conditions None', 'DamageFX TankDamageFX'] },
          { block: 'Behavior FXListDie ModuleTag_14', entries: ['DeathTypes NONE +CRUSHED', 'DeathFX FX_CarCrush', 'TriggeredBy Upgrade_X'] },
          { block: 'Behavior TransitionDamageFX ModuleTag_12', entries: ['ReallyDamagedFXList1 Loc: X:0 Y:0 Z:0 FXList:FX_A', 'DamageFXTypes ALL', 'DamageOCLTypes NONE'] },
          { block: 'Behavior BoneFXDamage ModuleTag_07', entries: [] },
          { block: 'Draw W3DTankDraw ModuleTag_01', entries: [{ block: 'ConditionState', entries: ['ParticleSysBone Smoke Puff', 'Model X'] }, { block: 'TransitionState', entries: ['ParticleSysBone Keep Me'] }] },
        ],
      },
    ],
  };

  it('takes out the consumed lines and keeps every other line and every entry that still has one', () => {
    const { leftovers, moved } = stripFxLeftovers(unmapped);
    expect(moved).toBe(2 + 1 + 5 + 1 + 1 + 2 + 1 + 1 + 1);
    const byId = new Map(leftovers.entries.map((e) => [e.id, e.entries]));
    expect(byId.get('zh.Gun')).toEqual(['FireSound Boom', 'WeaponRecoil 20']);
    expect(byId.has('zh.OnlyFx')).toBe(false);
    expect(byId.get('zh.OCL')).toEqual([{ block: 'CreateDebris', entries: ['AnimationSet X Y Z'] }]);
    const tank = byId.get('zh.Tank') as unknown[];
    expect(tank).toEqual([
      'Scale 1.0',
      { block: 'ArmorSet', entries: ['Conditions None'] },
      { block: 'Behavior FXListDie ModuleTag_14', entries: ['TriggeredBy Upgrade_X'] },
      { block: 'Behavior TransitionDamageFX ModuleTag_12', entries: ['DamageOCLTypes NONE'] },
      { block: 'Draw W3DTankDraw ModuleTag_01', entries: [{ block: 'ConditionState', entries: ['Model X'] }, { block: 'TransitionState', entries: ['ParticleSysBone Keep Me'] }] },
    ]);
  });

  it('does not modify its input', () => {
    const before = JSON.stringify(unmapped);
    stripFxLeftovers(unmapped);
    expect(JSON.stringify(unmapped)).toBe(before);
  });
});
