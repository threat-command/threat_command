import { describe, expect, it } from 'vitest';
import type { WeaponEntryV0 } from '@threat-command/packs';
import { runMapper, withCode } from './helpers';
import type { CtxOptions } from './helpers';

const run = (text: string, opts: CtxOptions = {}) => runMapper<WeaponEntryV0>('weapon', text, opts);
const weapon = (body: string): string => `Weapon W\n${body}\nEnd\n`;

const FULL = `
Weapon TankGun
  PrimaryDamage = 60.5
  PrimaryDamageRadius = 5.25
  SecondaryDamage = 20
  SecondaryDamageRadius = 12.5
  DamageType = ARMOR_PIERCING
  DeathType = EXPLODED
  AttackRange = 150.25
  MinimumAttackRange = 30
  ProjectileObject = TankShell
  WeaponSpeed = 300.5
  DelayBetweenShots = 1000
  ClipSize = 3
  ClipReloadTime = 4000
  AutoReloadsClip = RETURN_TO_BASE
  PreAttackDelay = 500
  PreAttackType = PER_CLIP
  RadiusDamageAffects = SELF ENEMIES
  AntiGround = No
  AntiAirborneVehicle = Yes
  WeaponBonus = PLAYER_UPGRADE DAMAGE 125%
  WeaponBonus = CONTINUOUS_FIRE_FAST RATE_OF_FIRE 200%
  FireSound = TankFire
  FireFX = FX_TankFire
  ScatterRadius = 3
End
`;

describe('weapon mapper: every native field (plan 6.3)', () => {
  const r = run(FULL, { ids: { object: ['TankShell'] }, rulesSchema: 0 });

  it('maps the whole block to the exact v0 entry (gen.rules/0 mode)', () => {
    expect(r.entry).toEqual({
      id: 'zh.TankGun',
      damage: { primary: 60.5, primaryRadius: 5.25, secondary: 20, secondaryRadius: 12.5, type: 'armorPiercing', deathType: 'exploded' },
      range: 150.25,
      minRange: 30,
      projectile: 'zh.TankShell',
      projectileSpeed: 300.5,
      delayBetweenShotsMs: { min: 1000, max: 1000 },
      clipSize: 3,
      clipReloadMs: 4000,
      autoReload: 'returnToBase',
      preAttackDelayMs: 500,
      preAttackType: 'perClip',
      radiusDamageAffects: ['self', 'enemies'],
      targets: ['airborneVehicle'],
      // list order of the conditions (CONTINUOUS_FIRE_FAST comes before PLAYER_UPGRADE), not file order
      bonuses: [
        { condition: 'continuousFireFast', field: 'rateOfFire', percent: 200 },
        { condition: 'playerUpgrade', field: 'damage', percent: 125 },
      ],
      unmapped: ['ScatterRadius 3'],
    });
  });
  it('range is AttackRange and minRange is MinimumAttackRange, not the other way round', () => {
    expect(r.entry.range).toBe(150.25);
    expect(r.entry.minRange).toBe(30);
  });
  it('presentation keys go to the skin and never into the entry', () => {
    expect(r.skin).toEqual(['FireSound TankFire', 'FireFX FX_TankFire']);
    expect(JSON.stringify(r.entry)).not.toContain('TankFire');
  });
  it('accounts for every source line and raises no diagnostic', () => {
    expect(r.unaccounted).toEqual([]);
    expect(r.diags).toEqual([]);
  });
});

describe('weapon mapper: defaults are WeaponTemplate constructor values', () => {
  it('an empty weapon', () => {
    expect(run('Weapon Empty\nEnd\n', { rulesSchema: 0 }).entry).toEqual({
      id: 'zh.Empty',
      damage: { primary: 0, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'explosion', deathType: 'normal' },
      range: 0, minRange: 0, projectile: null, projectileSpeed: 999999, delayBetweenShotsMs: { min: 0, max: 0 }, clipSize: 0, clipReloadMs: 0,
      autoReload: 'yes', preAttackDelayMs: 0, preAttackType: 'perShot', radiusDamageAffects: ['allies', 'enemies', 'neutrals'],
      targets: ['ground'], bonuses: [], unmapped: [],
    });
  });
  it('ProjectileObject None is no projectile', () => {
    expect(run(weapon('ProjectileObject = None')).entry.projectile).toBeNull();
  });
});

describe('weapon mapper: DelayBetweenShots', () => {
  const delay = (v: string) => run(weapon(`DelayBetweenShots = ${v}`)).entry.delayBetweenShotsMs;
  it('one number is both ends, read with %d: 250.0 is 250', () => {
    expect(delay('250.0')).toEqual({ min: 250, max: 250 });
    expect(delay('2000.5')).toEqual({ min: 2000, max: 2000 });
  });
  it('Min:100 Max:200 is a range', () => {
    expect(delay('Min:100 Max:200')).toEqual({ min: 100, max: 200 });
  });
  it('the colon is a separator, so spaces around it read the same', () => {
    expect(delay('Min : 100 Max : 300')).toEqual({ min: 100, max: 300 });
    expect(delay('MIN:50 max:60')).toEqual({ min: 50, max: 60 });
  });
  it('a lone Min uses it for both ends', () => {
    expect(delay('Min:100')).toEqual({ min: 100, max: 100 });
  });
  it('an unreadable value is an error and the default', () => {
    const r = run(weapon('DelayBetweenShots = fast'));
    expect(r.entry.delayBetweenShotsMs).toEqual({ min: 0, max: 0 });
    expect(withCode(r.diags, 'bad-value').length).toBe(1);
    expect(r.diags[0]?.severity).toBe('error');
  });
});

describe('weapon mapper: Anti* keys set or clear one bit each', () => {
  const targets = (body: string) => run(weapon(body)).entry.targets;
  it('ground is on by default', () => {
    expect(targets('')).toEqual(['ground']);
  });
  it('AntiGround = No clears it', () => {
    expect(targets('AntiGround = No')).toEqual([]);
  });
  it('several bits come out in bit order, not file order', () => {
    expect(targets('AntiParachute = Yes\nAntiMine = Yes\nAntiAirborneVehicle = Yes')).toEqual(['airborneVehicle', 'ground', 'mine', 'parachute']);
  });
  it('a repeated key is last-wins', () => {
    expect(targets('AntiProjectile = Yes\nAntiProjectile = No')).toEqual(['ground']);
  });
  it('a value that is not Yes or No is an error and leaves the bit alone', () => {
    const r = run(weapon('AntiMine = Maybe'));
    expect(r.entry.targets).toEqual(['ground']);
    expect(withCode(r.diags, 'bad-value').length).toBe(1);
  });
});

describe('weapon mapper: RadiusDamageAffects', () => {
  const affects = (v: string) => run(weapon(`RadiusDamageAffects = ${v}`)).entry.radiusDamageAffects;
  it('a plain list replaces the default', () => {
    expect(affects('SELF')).toEqual(['self']);
    expect(affects('NOT_AIRBORNE ENEMIES')).toEqual(['enemies', 'notAirborne']);
  });
  it('NONE is empty', () => {
    expect(affects('NONE')).toEqual([]);
  });
  it('+/- modify the default set', () => {
    expect(affects('+SELF -ALLIES')).toEqual(['self', 'enemies', 'neutrals']);
  });
  it('mixing plain names with +/- is an error', () => {
    const r = run(weapon('RadiusDamageAffects = SELF +ENEMIES'));
    expect(withCode(r.diags, 'bad-flag-list').length).toBe(1);
  });
  it('an unknown flag warns and keeps a fallback spelling', () => {
    const r = run(weapon('RadiusDamageAffects = SELF BRAND_NEW'));
    expect(r.entry.radiusDamageAffects).toEqual(['self', 'brandNew']);
    expect(withCode(r.diags, 'unknown-name').length).toBe(1);
  });
});

describe('weapon mapper: WeaponBonus', () => {
  it('a later line for the same condition and field replaces the earlier one', () => {
    const r = run(weapon('WeaponBonus = PLAYER_UPGRADE DAMAGE 125%\nWeaponBonus = PLAYER_UPGRADE DAMAGE 150%'));
    expect(r.entry.bonuses).toEqual([{ condition: 'playerUpgrade', field: 'damage', percent: 150 }]);
  });
  it('bonuses come out in condition then field list order', () => {
    const r = run(weapon('WeaponBonus = ELITE RANGE 110%\nWeaponBonus = GARRISONED DAMAGE 80%\nWeaponBonus = ELITE DAMAGE 120%'));
    expect(r.entry.bonuses).toEqual([
      { condition: 'garrisoned', field: 'damage', percent: 80 },
      { condition: 'elite', field: 'damage', percent: 120 },
      { condition: 'elite', field: 'range', percent: 110 },
    ]);
  });
  it('an unknown condition, field or percent is an error and the line is dropped', () => {
    const r = run(weapon('WeaponBonus = NOPE DAMAGE 125%\nWeaponBonus = ELITE SPEED 125%\nWeaponBonus = ELITE DAMAGE lots'));
    expect(r.entry.bonuses).toEqual([]);
    expect(withCode(r.diags, 'bad-value').length).toBe(3);
  });
});

describe('weapon mapper: names and references', () => {
  it('an unknown damage type warns and falls back to lower camel case', () => {
    const r = run(weapon('DamageType = FUTURE_BEAM'));
    expect(r.entry.damage.type).toBe('futureBeam');
    expect(withCode(r.diags, 'unknown-name').length).toBe(1);
  });
  it('an enum value is matched ignoring case, like EA', () => {
    expect(run(weapon('DamageType = small_arms\nDeathType = burned')).entry.damage).toMatchObject({ type: 'smallArms', deathType: 'burned' });
  });
  it('a projectile that exists only with other case uses the defined spelling and warns', () => {
    const r = run(weapon('ProjectileObject = tankshell'), { ids: { object: ['TankShell'] } });
    expect(r.entry.projectile).toBe('zh.TankShell');
    expect(withCode(r.diags, 'ref-case').length).toBe(1);
    expect(r.unresolved).toEqual([]);
  });
  it('an unresolved projectile is kept, warned and recorded', () => {
    const r = run(weapon('ProjectileObject = Ghost'), { ids: { object: ['TankShell'] } });
    expect(r.entry.projectile).toBe('zh.Ghost');
    expect(withCode(r.diags, 'ref-unresolved').length).toBe(1);
    expect(r.unresolved).toEqual([{ field: 'projectile', target: 'Ghost' }]);
  });
});

describe('weapon mapper: values are read as EA reads them', () => {
  it('%d for clip size and ms durations: 2.9 is 2, 4000.7 is 4000', () => {
    const e = run(weapon('ClipSize = 2.9\nClipReloadTime = 4000.7\nPreAttackDelay = 10.9')).entry;
    expect(e.clipSize).toBe(2);
    expect(e.clipReloadMs).toBe(4000);
    expect(e.preAttackDelayMs).toBe(10);
  });
  it('%f for ranges and damage keeps the decimal exactly', () => {
    const e = run(weapon('AttackRange = 2.1\nPrimaryDamage = 0.1\nWeaponSpeed = 33.3333')).entry;
    expect(e.range).toBe(2.1);
    expect(e.damage.primary).toBe(0.1);
    expect(e.projectileSpeed).toBe(33.3333);
  });
  it('an unreadable number is an error and the default', () => {
    const r = run(weapon('AttackRange = far'));
    expect(r.entry.range).toBe(0);
    expect(withCode(r.diags, 'bad-value').length).toBe(1);
  });
  it('a repeated key is read from its last effective occurrence', () => {
    // the resolver hands the cursor only effective fields, but a raw repeat must not be summed or first-wins
    expect(run(weapon('AttackRange = 10\nAttackRange = 20')).entry.range).toBe(20);
  });
});
