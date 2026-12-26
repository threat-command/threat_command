// Veterancy and kill value follow cost (review step 2 task V, plan section 4.5). Expected numbers are worked out by hand, not derived from the constants.
import { describe, expect, it } from 'vitest';
import { killValue, structurePay, unitExperience, unitSkillPoints } from '../lib/veterancy';
import { objectOf, toolchain } from './helpers';

const built = (id: string): Record<string, any> => objectOf(toolchain().built, id);

describe('veterancy formula', () => {
  // 2050 units have two levels (Veteran, Elite); the fourth slot is the unreachable 1000000000 the format needs (FI-1, solar.io 2026-11-12)
  it('Ripper ($125): v 6, thresholds 12 / 30 and the unreachable fourth', () => {
    expect(killValue(125)).toBe(6);
    expect(unitExperience(125).required).toEqual([0, 12, 30, 1000000000]);
  });
  it('Sabre ($1,000): v 50, thresholds 100 / 250 and the unreachable fourth, pays 50 / 63 / 75 / 100', () => {
    expect(unitExperience(1000)).toEqual({ value: [50, 63, 75, 100], required: [0, 100, 250, 1000000000] });
    expect(unitSkillPoints(1000)).toEqual([40, 50, 60, 80]);
  });
  it('Comet ($1,900): v 95, thresholds 190 / 475 and the unreachable fourth', () => {
    expect(unitExperience(1900).required).toEqual([0, 190, 475, 1000000000]);
  });
  it('kill value is clamped to 5 and 150', () => {
    expect(killValue(40)).toBe(5);
    expect(killValue(9000)).toBe(150);
  });
  it('a $1,700 structure pays 43 experience and 34 skill points', () => {
    const p = structurePay(1700);
    expect(p.experience.value).toEqual([43, 43, 43, 43]);
    expect(p.skillPointValue).toEqual([34, 34, 34, 34]);
  });
});

describe('veterancy in the shipped rules', () => {
  it('units carry the numbers their cost gives', () => {
    expect(built('u2050.Ripper').experience).toMatchObject({ trainable: true, value: [6, 8, 9, 12], required: [0, 12, 30, 1000000000] });
    expect(built('u2050.Sabre').experience).toMatchObject({ value: [53, 66, 80, 106], required: [0, 106, 265, 1000000000] });
    expect(built('u2050.Comet').experience).toMatchObject({ required: [0, 172, 430, 1000000000] });
    expect(built('u2050.Sabre').skillPointValue).toEqual([42, 53, 63, 84]);
  });
  it('a unit with no levels of its own (the $150 Tinker) still pays by its cost', () => {
    expect(built('u2050.Tinker').experience).toMatchObject({ trainable: false, value: [8, 10, 12, 16] });
  });
  it('structures pay; walls and traps pay nothing', () => {
    expect(built('u2050.Depot').experience).toMatchObject({ value: [43, 43, 43, 43], trainable: false });
    expect(built('u2050.Depot').skillPointValue).toEqual([34, 34, 34, 34]);
    for (const id of ['u2050.ArgentWall', 'u2050.SnarePost']) {
      expect(built(id).experience.value).toEqual([0, 0, 0, 0]);
      expect(built(id).skillPointValue ?? null).toBeNull();
    }
  });
  it('the 2050 bonus table is the plan one', () => {
    const gd = toolchain().built.files['gameData']!.entries[0] as Record<string, any>;
    expect(gd.healthBonusPercent).toEqual({ regular: 100, veteran: 115, elite: 135, heroic: 160 });
    const row = (c: string, f: string): number | undefined => gd.weaponBonuses.find((b: any) => b.condition === c && b.field === f)?.percent;
    // two levels only: the heroic weapon rows are gone (FI-1)
    expect([row('veteran', 'rateOfFire'), row('elite', 'damage'), row('elite', 'rateOfFire')]).toEqual([110, 110, 115]);
    expect([row('hero', 'damage'), row('hero', 'rateOfFire'), row('veteran', 'damage')]).toEqual([undefined, undefined, undefined]);
  });
});
