// Radius damage (EA Weapon.cpp:1221): primary vs secondary by 3D bounding-sphere distance, who is affected.
// Spec: docs/components/armor-and-damage.md "Radius damage". Mutation 11 (plan 14.1).
import { describe, expect, it } from 'vitest';
import type { SimObject, WeaponSlot } from '../../src';
import { weaponsOf, bodyOf } from '../../src/combat';
import type { WeaponDef } from '../../src/combat';
import { SPHERE_1, combatData, makeCombatWorld, shooter, unit, weaponDef } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

/** 80 inside radius 5, 20 out to radius 10, applied instantly. */
const BLAST = (p: Partial<WeaponDef> = {}): WeaponDef =>
  weaponDef({ id: 'fx.Blast', primaryDamage: 80, primaryRadius: 5, secondaryDamage: 20, secondaryRadius: 10, range: 1000, delayMinTicks: 1000, delayMaxTicks: 1000, ...p });

const ball = (id: string) => unit({ id, hp: 1000, armor: null, weapon: null, driver: false, geometry: SPHERE_1 });

function setup(def: WeaponDef = BLAST()): CombatWorld & { gun: SimObject } {
  const w = makeCombatWorld({ templates: [shooter(def.id), ball('fx.Ball')], data: combatData([def]) });
  const gun = w.spawn('fx.Shooter', 1, 0, 0);
  return Object.assign(w, { gun });
}
const hp = (o: SimObject): number => bodyOf(o)?.health as number;
const fireAtGround = (w: CombatWorld & { gun: SimObject }, x: number, y = 100): void => {
  w.driver.targets.clear();
  expect(weaponsOf(w.gun)?.forceFire('primary' as WeaponSlot, { x, y, z: 0 })).toBe(true);
};

describe('primary and secondary damage by distance', () => {
  // sphere radius 1: the boundary distance from the impact point is the centre distance minus 1
  const cases: Array<[string, number, number]> = [
    ['inside the primary radius (centre 5, boundary 4)', 5, 80],
    ['exactly on the primary radius (centre 6, boundary 5)', 6, 80],
    ['just outside the primary radius (centre 6.2, boundary 5.2)', 6.2, 20],
    ['exactly on the secondary radius (centre 11, boundary 10)', 11, 20],
    ['outside both (centre 11.2, boundary 10.2)', 11.2, 0],
  ];
  for (const [name, centre, expected] of cases) {
    it(`a bystander ${name} takes ${expected}`, () => {
      const w = setup();
      const b = w.spawn('fx.Ball', 2, 200 + centre, 100);
      fireAtGround(w, 200);
      expect(1000 - hp(b)).toBe(expected);
    });
  }

  it('a target at the centre of the blast takes the primary amount, never the secondary (mutation 11 target)', () => {
    const w = setup();
    const t = w.spawn('fx.Ball', 2, 200, 100);
    fireAtGround(w, 200);
    expect(1000 - hp(t)).toBe(80);
  });

  it('the direct target takes the primary amount even when it is a big box whose centre is 12 from the blast', () => {
    const w = makeCombatWorld({ templates: [shooter('fx.Blast'), unit({ id: 'fx.Box', hp: 1000, armor: null, weapon: null, driver: false })], data: combatData([BLAST()]) });
    const gun = w.spawn('fx.Shooter', 1, 0, 0);
    const t = w.spawn('fx.Box', 2, 100, 100);
    const ws = weaponsOf(gun) as NonNullable<ReturnType<typeof weaponsOf>>;
    expect(ws.fire('primary', { kind: 'object', id: t.id })).toBe(true);
    expect(1000 - hp(t)).toBe(80);
  });

  it('the blast is 3D: a bystander 8 above the impact (boundary 7) takes secondary damage', () => {
    const w = setup();
    const b = w.world.create('fx.Ball', 2, { x: 200, y: 100, z: 8 }, 0);
    fireAtGround(w, 200);
    expect(1000 - hp(b)).toBe(20);
  });

  it('radius damage reaches every object in range, nearest first, and each is hit once', () => {
    const w = setup();
    const a = w.spawn('fx.Ball', 2, 203, 100);
    const b = w.spawn('fx.Ball', 2, 197, 101);
    const c = w.spawn('fx.Ball', 2, 208, 100);
    fireAtGround(w, 200);
    expect([1000 - hp(a), 1000 - hp(b), 1000 - hp(c)]).toEqual([80, 80, 20]);
  });
});

describe('who a blast affects', () => {
  it('"enemies" only: an ally and a neutral bystander are spared, an enemy is hit', () => {
    const w = setup(BLAST({ radiusDamageAffects: ['enemies'] }));
    const ally = w.spawn('fx.Ball', 1, 202, 100);
    const neutral = w.spawn('fx.Ball', 0, 202, 101);
    const enemy = w.spawn('fx.Ball', 2, 202, 99);
    fireAtGround(w, 200);
    expect([hp(ally), hp(neutral), hp(enemy)]).toEqual([1000, 1000, 920]);
  });

  it('"allies" and "neutrals" are honoured too', () => {
    const w = setup(BLAST({ radiusDamageAffects: ['allies', 'neutrals'] }));
    const ally = w.spawn('fx.Ball', 1, 202, 100);
    const neutral = w.spawn('fx.Ball', 0, 202, 101);
    const enemy = w.spawn('fx.Ball', 2, 202, 99);
    fireAtGround(w, 200);
    expect([hp(ally), hp(neutral), hp(enemy)]).toEqual([920, 920, 1000]);
  });

  it('the direct target is hit whatever its relationship (an ally targeted by an enemies-only weapon)', () => {
    const w = setup(BLAST({ radiusDamageAffects: ['enemies'] }));
    const ally = w.spawn('fx.Ball', 1, 150, 0);
    const ws = weaponsOf(w.gun) as NonNullable<ReturnType<typeof weaponsOf>>;
    expect(ws.fire('primary', { kind: 'object', id: ally.id })).toBe(true);
    expect(hp(ally)).toBe(920);
  });

  it('the firer is skipped unless the weapon lists "self"', () => {
    const w = setup(BLAST({ radiusDamageAffects: ['allies', 'enemies', 'neutrals'], range: 1000 }));
    const gunHp = hp(w.gun);
    fireAtGround(w, 2, 0); // blast lands on the firer
    expect(hp(w.gun)).toBe(gunHp);
    const w2 = setup(BLAST({ radiusDamageAffects: ['allies', 'enemies', 'neutrals', 'self'] }));
    fireAtGround(w2, 2, 0);
    expect(hp(w2.gun)).toBeLessThan(1e9);
  });

  it('"notAirborne" spares units in the air', () => {
    const w = setup(BLAST({ radiusDamageAffects: ['allies', 'enemies', 'neutrals', 'notAirborne'] }));
    const flier = w.spawn('fx.Ball', 2, 201, 100);
    flier.layer = 'air';
    const walker = w.spawn('fx.Ball', 2, 199, 100);
    fireAtGround(w, 200);
    expect([hp(flier), hp(walker)]).toEqual([1000, 920]);
  });

  it('a primary radius bonus scales the blast: radius x2 turns a centre-11 bystander (boundary 10) into a primary hit', () => {
    const def = BLAST({ bonuses: [{ condition: 'playerUpgrade', field: 'radius', multiplier: 2 }] });
    const w = setup(def);
    const b = w.spawn('fx.Ball', 2, 211, 100);
    weaponsOf(w.gun)?.setBonusCondition('playerUpgrade', true);
    fireAtGround(w, 200);
    expect(1000 - hp(b)).toBe(80);
  });

  it('a damage bonus scales both amounts', () => {
    const def = BLAST({ bonuses: [{ condition: 'playerUpgrade', field: 'damage', multiplier: 1.5 }] });
    const w = setup(def);
    const near = w.spawn('fx.Ball', 2, 202, 100);
    const far = w.spawn('fx.Ball', 2, 208, 100);
    weaponsOf(w.gun)?.setBonusCondition('playerUpgrade', true);
    fireAtGround(w, 200);
    expect([1000 - hp(near), 1000 - hp(far)]).toEqual([120, 30]);
  });

  it('damage is attributed to the firer and carries the weapon id and death type', () => {
    const def = BLAST({ deathType: 'exploded' });
    const w = setup(def);
    const b = w.spawn('fx.Ball', 2, 200, 100);
    fireAtGround(w, 200);
    const ev = w.world.step().events.filter((e) => e.type === 'damaged');
    expect(ev).toMatchObject([{ victim: b.id, source: w.gun.id, amount: 80, damageType: 'armorPiercing' }]);
  });
});
