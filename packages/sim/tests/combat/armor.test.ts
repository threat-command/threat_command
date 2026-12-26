// Armour coefficients and bonuses (tests/vectors/armor.json). Spec: docs/components/armor-and-damage.md. Mutation 10.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { adjustDamage, bypassesArmor, coefficient, combatDataFromContent, computeBonus, globalBonusesOf, neutralBonus } from '../../src/combat';
import type { ArmorDef, SimContent, WeaponInput } from '../../src';
import { CRUSADER_GUN, weaponDef } from '../fixtures/combat';
import { DEFAULT_GAME_DATA, compileContent } from '../../src';

const V = JSON.parse(readFileSync(new URL('../vectors/armor.json', import.meta.url), 'utf8')) as {
  armor: ArmorDef;
  adjust: Array<{ type: string; amount: number; expect: number }>;
};

describe('armour (EA Armor.cpp)', () => {
  for (const c of V.adjust) {
    it(`adjustDamage(${c.type}, ${c.amount}) = ${c.expect}`, () => {
      expect(adjustDamage(V.armor, c.type, c.amount)).toBe(c.expect);
    });
  }

  it('unresistable damage is never reduced, even by an armour that lists unresistable at 10% (mutation 10 target)', () => {
    expect(bypassesArmor('unresistable')).toBe(true);
    expect(bypassesArmor('subdualUnresistable')).toBe(true);
    expect(bypassesArmor('armorPiercing')).toBe(false);
    expect(adjustDamage(V.armor, 'unresistable', 100)).toBe(100);
  });

  it('no armour at all means coefficient 1', () => {
    expect(coefficient(null, 'armorPiercing')).toBe(1);
    expect(adjustDamage(null, 'smallArms', 7)).toBe(7);
  });

  it('armour built from a ruleset entry converts percent to a multiplier', () => {
    const a = compileContent({ objects: [], armors: [{ id: 'zh.X', damagePercent: { armorPiercing: 100, smallArms: 25, flame: 150 } }] }).armors?.get('zh.X');
    expect(a?.multiplier).toEqual({ armorPiercing: 1, flame: 1.5, smallArms: 0.25 });
  });
});

describe('weapon bonuses (EA Weapon.cpp:1821, 3518)', () => {
  const globals = globalBonusesOf({ gameData: DEFAULT_GAME_DATA } as SimContent);

  it('no active condition: every field is 1', () => {
    expect(computeBonus(globals, CRUSADER_GUN, new Set())).toEqual(neutralBonus());
  });

  it('veteran adds +20% rate of fire and +10% damage from the global table', () => {
    const b = computeBonus(globals, CRUSADER_GUN, new Set(['veteran']));
    expect(b.rateOfFire).toBeCloseTo(1.2, 12);
    expect(b.damage).toBeCloseTo(1.1, 12);
    expect(b.range).toBe(1);
  });

  it('elite and hero use their own rows (140%/120% and 160%/130%)', () => {
    const e = computeBonus(globals, CRUSADER_GUN, new Set(['elite']));
    expect([e.rateOfFire, e.damage]).toEqual([expect.closeTo(1.4, 12), expect.closeTo(1.2, 12)]);
    const h = computeBonus(globals, CRUSADER_GUN, new Set(['hero']));
    expect([h.rateOfFire, h.damage]).toEqual([expect.closeTo(1.6, 12), expect.closeTo(1.3, 12)]);
  });

  it('bonuses from several active conditions ADD their excess over 1 (veteran 1.2 + playerUpgrade 1.25 -> 1.45)', () => {
    const w = weaponDef({ id: 'fx.B', bonuses: [{ condition: 'playerUpgrade', field: 'damage', multiplier: 1.25 }] });
    const b = computeBonus(globals, w, new Set(['veteran', 'playerUpgrade']));
    expect(b.damage).toBeCloseTo(1 + 0.1 + 0.25, 12);
  });

  it('a condition no table lists changes nothing', () => {
    expect(computeBonus(globals, CRUSADER_GUN, new Set(['garrisoned']))).toEqual(neutralBonus());
  });
});

describe('combat data from compiled content (units converted once, by the compiler)', () => {
  const rule: WeaponInput = {
    id: 'zh.W', damage: { primary: 80, primaryRadius: 5, secondary: 20, secondaryRadius: 10, type: 'armorPiercing', deathType: 'normal' },
    range: 175, minRange: 0, projectile: 'zh.Shell', projectileSpeed: 300, delayBetweenShotsMs: { min: 300, max: 300 }, clipSize: 2, clipReloadMs: 2000,
    autoReload: 'yes', preAttackDelayMs: 0, preAttackType: 'perShot', radiusDamageAffects: ['allies', 'enemies', 'neutrals'], targets: ['ground'],
    bonuses: [{ condition: 'playerUpgrade', field: 'damage', percent: 125 }, { condition: 'veteran', field: 'nonsense', percent: 3 }],
  };
  const content = compileContent({ objects: [], weapons: [rule], armors: [{ id: 'zh.A', damagePercent: { smallArms: 10 } }] });

  it('ms are ticks once (ceil(ms * 3 / 100)), per second is per tick, percent is a multiplier: no second conversion in combat', () => {
    const d = combatDataFromContent(content).weapon('zh.W');
    expect([d?.delayMinTicks, d?.delayMaxTicks, d?.clipReloadTicks]).toEqual([9, 9, 60]);
    expect(d?.projectileSpeed).toBe(10);
    expect(d?.bonuses.filter((b) => b.field === 'damage')).toEqual([{ condition: 'playerUpgrade', field: 'damage', multiplier: 1.25 }]);
    // a bonus on a field the combat code does not know changes nothing
    expect(computeBonus([], d as NonNullable<typeof d>, new Set(['veteran', 'playerUpgrade']))).toMatchObject({ damage: 1.25, rateOfFire: 1 });
  });

  it('serves weapons, armours and the veterancy rows of the game data', () => {
    const data = combatDataFromContent(content);
    expect(data.weapon('zh.W')?.primaryDamage).toBe(80);
    expect(data.weapon('zh.Nope')).toBeUndefined();
    expect(data.armor('zh.A')?.multiplier.smallArms).toBeCloseTo(0.1, 12);
    expect(data.globalBonuses.filter((b) => b.condition === 'elite').map((b) => `${b.field}:${b.multiplier}`).sort()).toEqual(['damage:1.2', 'rateOfFire:1.4']);
  });
});
