// `coverShield` and the kind targets (docs/components/cover-shield.md): the Phalanx's shield and hammer, the Auger's drill. fx.Phalanx and fx.Auger are fx.Ranger (120 health, armour that takes
// smallArms at 100 percent) with the component or the weapon. Hard-coded expected values: every number is added up by hand beside it. Facing: a yaw of 180 degrees looks toward -x.
import { describe, expect, it } from 'vitest';
import type { ObjectInput } from '../../src/content/compile';
import type { SimObject, WeaponDef } from '../../src';
import { compileContent } from '../../src';
import { neutralBonus } from '../../src/combat/bonuses';
import { coverShieldActive } from '../../src/combat/coverShield';
import { dealWeaponDamage } from '../../src/combat/radiusDamage';
import { partsU2050 } from '../../src/parts/u2050';
import { weaponDef } from '../fixtures/combat';
import { glaRuleset } from '../fixtures/glaEngine';
import { glaWorld } from '../fixtures/glaWorld';

const SHIELD = { key: 'coverShield', type: 'coverShield', config: { radius: 40, arcDegrees: 90 } };
const WEST = 180;

const weapon = (id: string, damage: number, targets: string[]) => ({
  id, damage: { primary: damage, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range: 25, minRange: 0, projectile: null, projectileSpeed: 999999,
  delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets, bonuses: [],
});

function ruleset(r: ReturnType<typeof glaRuleset>) {
  const ranger = r.objects.find((o) => o.id === 'fx.Ranger')!;
  const armed = (id: string, ref: string, extra: Partial<ObjectInput> = {}): ObjectInput => ({
    ...ranger, id, ...extra, weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref }] }],
  });
  return {
    ...r,
    weapons: [...r.weapons, weapon('fx.Hammer', 30, ['vehicle']), weapon('fx.Drill', 20, ['structure'])],
    objects: [
      ...r.objects,
      armed('fx.Phalanx', 'fx.Hammer', { components: [...(ranger.components ?? []), SHIELD] }),
      armed('fx.Auger', 'fx.Drill'),
    ],
  };
}

function setup() {
  return glaWorld({ ruleset });
}
type G = ReturnType<typeof setup>;
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;

/** One direct rifle shot of 10 smallArms from `shooter` at `victim`, through the real damage path. */
function shoot(g: G, shooter: SimObject, victim: SimObject, def: Partial<WeaponDef> = {}): void {
  dealWeaponDamage(g.world, {
    weapon: weaponDef({ id: 'fx.TestShot', primaryDamage: 10, damageType: 'smallArms', radiusDamageAffects: ['enemies'], ...def }),
    bonus: neutralBonus(), sourceId: shooter.id, sourcePlayer: shooter.owner, victimId: victim.id, pos: { ...victim.pos }, selfIds: [shooter.id],
  });
}

describe('coverShield', () => {
  it('a shot at a friend behind the Phalanx, from inside its front arc, is taken by the Phalanx', () => {
    const g = setup();
    const foe = g.spawn('fx.Ranger', 1, 100, 300);
    const phalanx = g.spawn('fx.Phalanx', 2, 300, 300, WEST * Math.PI / 180);
    const friend = g.spawn('fx.Ranger', 2, 330, 300);
    shoot(g, foe, friend);
    expect([hp(friend), hp(phalanx)]).toEqual([120, 110]); // the Phalanx takes the 10
  });

  it('from the flank (outside the 90 degree arc) the friend is hit', () => {
    const g = setup();
    const foe = g.spawn('fx.Ranger', 1, 300, 100); // due south of a Phalanx that looks west: 90 degrees off its facing
    const phalanx = g.spawn('fx.Phalanx', 2, 300, 300, WEST * Math.PI / 180);
    const friend = g.spawn('fx.Ranger', 2, 330, 300);
    shoot(g, foe, friend);
    expect([hp(friend), hp(phalanx)]).toEqual([110, 120]);
  });

  it('a friend beyond the cover radius (50 against 40) is hit', () => {
    const g = setup();
    const foe = g.spawn('fx.Ranger', 1, 100, 300);
    const phalanx = g.spawn('fx.Phalanx', 2, 300, 300, WEST * Math.PI / 180);
    const friend = g.spawn('fx.Ranger', 2, 350, 300);
    shoot(g, foe, friend);
    expect([hp(friend), hp(phalanx)]).toEqual([110, 120]);
  });

  it('a Phalanx that is not nearer the shooter than the friend (the friend in front of it) covers nothing', () => {
    const g = setup();
    const foe = g.spawn('fx.Ranger', 1, 100, 300);
    const friend = g.spawn('fx.Ranger', 2, 300, 300);
    const phalanx = g.spawn('fx.Phalanx', 2, 330, 300, WEST * Math.PI / 180);
    shoot(g, foe, friend);
    expect([hp(friend), hp(phalanx)]).toEqual([110, 120]);
  });

  it('area damage is not blocked: a weapon with a radius still hurts the friend, and flame is area too', () => {
    const g = setup();
    const foe = g.spawn('fx.Ranger', 1, 100, 300);
    const phalanx = g.spawn('fx.Phalanx', 2, 300, 300, WEST * Math.PI / 180);
    const friend = g.spawn('fx.Ranger', 2, 330, 300);
    shoot(g, foe, friend, { primaryRadius: 5 });
    expect([hp(friend), hp(phalanx)]).toEqual([110, 120]);
    shoot(g, foe, friend, { damageType: 'flame' });
    expect([hp(friend), hp(phalanx)]).toEqual([100, 120]);
  });

  it('a dead or disabled Phalanx covers nothing', () => {
    const g = setup();
    const foe = g.spawn('fx.Ranger', 1, 100, 300);
    const phalanx = g.spawn('fx.Phalanx', 2, 300, 300, WEST * Math.PI / 180);
    const friend = g.spawn('fx.Ranger', 2, 330, 300);
    g.world.setDisabled(phalanx, 'underpowered', true);
    shoot(g, foe, friend);
    expect([hp(friend), hp(phalanx)]).toEqual([110, 120]);
    g.world.setDisabled(phalanx, 'underpowered', false);
    shoot(g, foe, friend);
    expect([hp(friend), hp(phalanx)]).toEqual([110, 110]); // online again
    g.world.damage(phalanx.id, { source: foe.id, sourcePlayer: 1, damageType: 'unresistable', deathType: 'normal', amount: 500, weapon: null });
    g.step(2);
    shoot(g, foe, friend);
    expect(hp(friend)).toBe(100); // dead: the friend takes the next one
  });

  it('with several Phalanxes the one nearest the friend takes the shot, ties by object id', () => {
    const g = setup();
    const foe = g.spawn('fx.Ranger', 1, 100, 300);
    const far = g.spawn('fx.Phalanx', 2, 300, 300, WEST * Math.PI / 180); // 30 from the friend
    const near = g.spawn('fx.Phalanx', 2, 310, 305, WEST * Math.PI / 180); // about 20.6 from the friend
    const friend = g.spawn('fx.Ranger', 2, 330, 300);
    shoot(g, foe, friend);
    expect([hp(far), hp(near), hp(friend)]).toEqual([120, 110, 120]);
    const g2 = setup();
    const foe2 = g2.spawn('fx.Ranger', 1, 100, 300);
    const first = g2.spawn('fx.Phalanx', 2, 310, 320, WEST * Math.PI / 180); // both about 28.3 from the friend
    const second = g2.spawn('fx.Phalanx', 2, 310, 280, WEST * Math.PI / 180);
    const friend2 = g2.spawn('fx.Ranger', 2, 330, 300);
    shoot(g2, foe2, friend2);
    expect([hp(first), hp(second), hp(friend2)]).toEqual([110, 120, 120]); // the lower id
  });

  it('only enemies of the Phalanx are covered against: a neutral shooter and an ally of the friend are not intercepted', () => {
    const g = setup();
    const neutral = g.spawn('fx.Ranger', 3, 100, 300);
    const phalanx = g.spawn('fx.Phalanx', 2, 300, 300, WEST * Math.PI / 180);
    const friend = g.spawn('fx.Ranger', 2, 330, 300);
    shoot(g, neutral, friend);
    expect([hp(friend), hp(phalanx)]).toEqual([110, 120]);
  });

  it('the Phalanx struck itself takes the shot (it covers itself only through its armour)', () => {
    const g = setup();
    const foe = g.spawn('fx.Ranger', 1, 100, 300);
    const phalanx = g.spawn('fx.Phalanx', 2, 300, 300, WEST * Math.PI / 180);
    shoot(g, foe, phalanx);
    expect(hp(phalanx)).toBe(110);
  });
});

describe('the gate', () => {
  it('the factory exists only for content that configures it', () => {
    const withShield = compileContent(ruleset(glaRuleset()));
    expect(partsU2050(withShield).factories.map((f) => f.type)).toContain('coverShield');
    expect(partsU2050(compileContent(glaRuleset())).factories.map((f) => f.type)).not.toContain('coverShield');
  });

  it('a world with no Phalanx never asks the shield, and one with a Phalanx does', () => {
    const plain = glaWorld();
    plain.spawn('fx.Ranger', 2, 300, 300);
    expect(coverShieldActive(plain.world)).toBe(false);
    const g = setup();
    expect(coverShieldActive(g.world)).toBe(false); // no Phalanx made yet
    g.spawn('fx.Phalanx', 2, 300, 300);
    expect(coverShieldActive(g.world)).toBe(true);
  });

  it('a world with no Phalanx damages as before', () => {
    const g = glaWorld();
    const foe = g.spawn('fx.Ranger', 1, 100, 300);
    const a = g.spawn('fx.Ranger', 2, 300, 300);
    const b = g.spawn('fx.Ranger', 2, 330, 300);
    shoot(g, foe, b);
    expect([hp(a), hp(b)]).toEqual([120, 110]);
  });
});

describe('kind targets (the hammer and the drill)', () => {
  it('the hammer is chosen against a vehicle and refused against infantry and structures', () => {
    const g = setup();
    const phalanx = g.spawn('fx.Phalanx', 1, 300, 300);
    const tank = g.spawn('fx.Tank', 2, 500, 300);
    const ranger = g.spawn('fx.Ranger', 2, 500, 340);
    const barracks = g.spawn('fx.Barracks', 2, 500, 400);
    const weapons = phalanx.slots.weapons!;
    expect(weapons.chooseFor({ kind: 'object', id: tank.id })).toBe('primary');
    expect(weapons.chooseFor({ kind: 'object', id: ranger.id })).toBeNull();
    expect(weapons.chooseFor({ kind: 'object', id: barracks.id })).toBeNull();
    expect(weapons.chooseFor({ kind: 'position', pos: { x: 500, y: 300, z: 0 } })).toBeNull(); // not a ground shot either
  });

  it('the drill is chosen against a structure and refused against infantry and vehicles', () => {
    const g = setup();
    const auger = g.spawn('fx.Auger', 1, 300, 300);
    const tank = g.spawn('fx.Tank', 2, 500, 300);
    const ranger = g.spawn('fx.Ranger', 2, 500, 340);
    const barracks = g.spawn('fx.Barracks', 2, 500, 400);
    const weapons = auger.slots.weapons!;
    expect(weapons.chooseFor({ kind: 'object', id: barracks.id })).toBe('primary');
    expect(weapons.chooseFor({ kind: 'object', id: ranger.id })).toBeNull();
    expect(weapons.chooseFor({ kind: 'object', id: tank.id })).toBeNull();
  });

  it('an ordinary weapon (targets: ground) is unaffected: a Ranger still chooses a Ranger, a tank and a structure', () => {
    const g = setup();
    const ranger = g.spawn('fx.Ranger', 1, 300, 300);
    const victims = [g.spawn('fx.Ranger', 2, 500, 300), g.spawn('fx.Tank', 2, 500, 340), g.spawn('fx.Barracks', 2, 500, 400)];
    for (const v of victims) expect(ranger.slots.weapons!.chooseFor({ kind: 'object', id: v.id })).toBe('primary');
  });

  it('an Auger ordered to attack a unit does nothing; ordered at a structure beside it, it drills the structure', () => {
    const g = setup();
    const auger = g.spawn('fx.Auger', 1, 300, 300);
    const ranger = g.spawn('fx.Ranger', 2, 330, 300);
    const barracks = g.spawn('fx.Barracks', 2, 340, 380);
    const barracksHp = hp(barracks);
    g.world.enqueue({ type: 'attackObject', player: 1, objects: [auger.id], target: ranger.id });
    g.step(120);
    expect(hp(ranger)).toBe(120);
    expect(hp(barracks)).toBe(barracksHp);
    g.world.enqueue({ type: 'attackObject', player: 1, objects: [auger.id], target: barracks.id });
    g.step(200);
    expect(hp(barracks)).toBeLessThan(barracksHp);
    expect(hp(ranger)).toBe(120); // it never turned on the unit beside it
  });
});
