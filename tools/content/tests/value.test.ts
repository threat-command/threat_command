// `npm run content -- value` (tools/content/value.ts): the design value table. Synthetic weapons and armour, expected numbers worked out by hand.
import { describe, expect, it } from 'vitest';
import { dpsOf, renderValue, repoValueTable, valueTable } from '../value';

const weapon = (id: string, over: Record<string, unknown> = {}): Record<string, any> => ({
  id, damage: { primary: 40, type: 'armorPiercing' }, range: 150, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], ...over,
});
const unit = (id: string, cost: number, hp: number, ...weapons: string[]): Record<string, any> => ({
  id, faction: 'u2050.FactionArgent', category: 'unit', buildable: 'yes', cost: { money: cost }, components: [{ key: 'body', config: { maxHealth: hp } }],
  weaponSets: [{ weapons: weapons.map((ref, i) => ({ slot: i === 0 ? 'primary' : 'secondary', ref })) }],
});
const armors = [
  { id: 'u2050.Armor_Infantry', damagePercent: { armorPiercing: 25 } },
  { id: 'u2050.Armor_Vehicle', damagePercent: { armorPiercing: 100 } },
  { id: 'u2050.Armor_Structure', damagePercent: { armorPiercing: 50 } },
  { id: 'u2050.Armor_Defense', damagePercent: { armorPiercing: 50 } },
  { id: 'u2050.Armor_Aircraft', damagePercent: { armorPiercing: 80 } },
];

describe('design value', () => {
  it('dps: one shot a second is its damage; a clip of 4 shots 300 ms apart that reloads in 2,000 ms', () => {
    expect(dpsOf(weapon('w'))).toBe(40);
    // 4 shots of 40 = 160 over (3 x 300 + 2,000) = 2,900 ms
    expect(dpsOf(weapon('w', { clipSize: 4, clipReloadMs: 2000, delayBetweenShotsMs: { min: 300, max: 300 } }))).toBeCloseTo(55.17, 2);
  });

  it('value is sqrt(dps x hp) x sqrt(range / 150), per $1,000: 40 dps, 100 hp, range 150, $1,000 is 63.2', () => {
    const [row] = valueTable([unit('u2050.A', 1000, 100, 'w')], [weapon('w')], armors);
    expect(row).toMatchObject({ id: 'u2050.A', target: 'Vehicle', dps: 40, hp: 100, range: 150, cost: 1000 });
    expect(row!.value).toBeCloseTo(63.25, 2);
    expect(row!.perThousand).toBeCloseTo(63.25, 2);
    // double the range: x sqrt(2); half the cost: x2
    const far = valueTable([unit('u2050.A', 500, 100, 'w')], [weapon('w', { range: 300 })], armors)[0]!;
    expect(far.perThousand).toBeCloseTo(63.25 * Math.SQRT2 * 2, 1);
  });

  it('the intended target is the armour class the weapon does most to, among the classes it can hit; an anti-air weapon is judged against aircraft', () => {
    expect(valueTable([unit('u2050.A', 1000, 100, 'w')], [weapon('w', { damage: { primary: 40, type: 'armorPiercing' } })], [...armors, { id: 'u2050.Armor_Infantry', damagePercent: { armorPiercing: 200 } }])[0]!.target).toBe('Infantry');
    const aa = valueTable([unit('u2050.A', 1000, 100, 'w')], [weapon('w', { targets: ['airborneVehicle'] })], armors)[0]!;
    expect(aa.target).toBe('Aircraft');
    expect(aa.dps).toBe(32);
  });

  it('the best of a unit\'s weapons counts; an unarmed, unbuildable or free object has no row; the render lists the rows and a mean per faction', () => {
    const rows = valueTable([unit('u2050.A', 1000, 100, 'w', 'strong'), { ...unit('u2050.B', 1000, 100, 'w'), buildable: 'no' }, unit('u2050.C', 1000, 100), unit('u2050.D', 0, 100, 'w')], [weapon('w'), weapon('strong', { damage: { primary: 90, type: 'armorPiercing' } })], armors);
    expect(rows.map((r) => [r.id, r.weapon, r.dps])).toEqual([['u2050.A', 'strong', 90]]);
    expect(renderValue(rows)).toContain('Argent: mean 94.9 per $1000 over 1 units');
  });

  it('the committed rules give a row for the Sabre', () => {
    const sabre = repoValueTable().find((r) => r.id === 'u2050.Sabre');
    expect(sabre).toMatchObject({ weapon: 'Coilgun', target: 'Vehicle', cost: 1050 });
  });
});
