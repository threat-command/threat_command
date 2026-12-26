// The Milestone 5 slot extensions on the real combat classes (phase 0; plan 5.3 "Extensions of M4 slots"):
// BodySlot.setArmorSetCondition / setMaxHealth / changeHealth, WeaponsSlot.setWeaponSetCondition / setBonusCondition,
// ExperienceSlot.scalar. They are what the upgrade modules of WP-A call.
import { describe, expect, it } from 'vitest';
import { bodyOf, experienceOf, weaponsOf } from '../../src/combat';
import { crusader, makeCombatWorld, unit } from '../fixtures/combat';

describe('BodySlot (health)', () => {
  const setup = (hp = 400) => {
    const w = makeCombatWorld({ templates: [unit({ id: 'fx.T', hp, armor: null, weapon: null, driver: false })] });
    const o = w.spawn('fx.T', 1, 50, 50);
    return { w, o, body: bodyOf(o)! };
  };

  it('setMaxHealth sameCurrent keeps the health, and clamps it when the maximum falls', () => {
    const { body } = setup();
    body.setMaxHealth(500, 'sameCurrent');
    expect([body.health, body.maxHealth]).toEqual([400, 500]);
    body.setMaxHealth(300, 'sameCurrent');
    expect([body.health, body.maxHealth]).toEqual([300, 300]);
  });

  it('setMaxHealth preserveRatio keeps health / max', () => {
    const { body } = setup();
    body.changeHealth(-200); // 200 of 400
    body.setMaxHealth(800, 'preserveRatio');
    expect([body.health, body.maxHealth]).toEqual([400, 800]);
  });

  it('setMaxHealth addCurrent adds the difference to the health too', () => {
    const { body } = setup();
    body.changeHealth(-100); // 300 of 400
    body.setMaxHealth(450, 'addCurrent');
    expect([body.health, body.maxHealth]).toEqual([350, 450]);
  });

  it('changeHealth clamps to [0, max], updates the damage state, and neither kills nor emits damage', () => {
    const { w, o, body } = setup();
    body.changeHealth(1000);
    expect(body.health).toBe(400);
    body.changeHealth(-300); // 100 of 400 = 25 percent: really damaged
    expect(body.damageState()).toBe('reallyDamaged');
    body.changeHealth(-1000);
    expect(body.health).toBe(0);
    expect(w.world.step().events.filter((e) => e.type === 'objectDied' || e.type === 'damaged')).toEqual([]);
    void o;
  });
});

describe('BodySlot.setArmorSetCondition', () => {
  it('selects the armour set whose conditions match (a player upgrade armour)', () => {
    const w = makeCombatWorld({
      templates: [unit({ id: 'fx.T', hp: 1000, weapon: null, driver: false, armorSets: [{ conditions: [], armor: 'fx.TankArmor' }, { conditions: ['playerUpgrade'], armor: 'fx.HeavyArmor' }] })],
    });
    const o = w.spawn('fx.T', 1, 50, 50);
    const body = bodyOf(o)!;
    expect(body.armorAdjust('armorPiercing', 100)).toBe(100); // TankArmor: 1.0
    body.setArmorSetCondition('playerUpgrade', true);
    expect(body.armorAdjust('armorPiercing', 100)).toBe(50); // HeavyArmor: 0.5
    body.setArmorSetCondition('playerUpgrade', false);
    expect(body.armorAdjust('armorPiercing', 100)).toBe(100);
  });
});

describe('WeaponsSlot and ExperienceSlot', () => {
  it('expose setWeaponSetCondition, setBonusCondition and the experience scalar on the contract slots', () => {
    const w = makeCombatWorld({ templates: [crusader()] });
    const o = w.spawn('fx.Crusader', 1, 50, 50);
    const weapons = weaponsOf(o)!;
    expect(typeof weapons.setWeaponSetCondition).toBe('function');
    weapons.setBonusCondition('playerUpgrade', true);
    expect(weapons.bonusConditions()).toContain('playerUpgrade');
    weapons.setBonusCondition('playerUpgrade', false);
    expect(weapons.bonusConditions()).not.toContain('playerUpgrade');
    const xp = experienceOf(o)!;
    expect(xp.scalar).toBe(1);
    xp.scalar = 2;
    xp.addScaled(50);
    expect(xp.value).toBe(100);
  });
});
