import { describe, expect, it } from 'vitest';
import type { ArmorEntryV0 } from '@threat-command/packs';
import { runMapper, withCode } from './helpers';

const run = (body: string) => runMapper<ArmorEntryV0>('armor', `Armor A\n${body}\nEnd\n`);
const ALL_38 = [
  'armorPiercing', 'auroraBomb', 'comancheVulcan', 'crush', 'deploy', 'disarm', 'explosion', 'falling', 'flame', 'gattling', 'hack', 'hazardCleanup',
  'healing', 'infantryMissile', 'jetMissiles', 'killGarrisoned', 'killPilot', 'landMine', 'laser', 'melee', 'microwave', 'molotovCocktail',
  'particleBeam', 'penalty', 'poison', 'radiation', 'smallArms', 'sniper', 'status', 'stealthJetMissiles', 'subdualBuilding', 'subdualMissile',
  'subdualUnresistable', 'subdualVehicle', 'surrender', 'toppling', 'unresistable', 'water',
];

describe('armor mapper', () => {
  it('lists all 38 damage types, sorted, all 100 when the armour has no lines (ArmorTemplate::clear)', () => {
    const e = run('').entry;
    expect(Object.keys(e.damagePercent)).toEqual(ALL_38);
    expect(Object.values(e.damagePercent).every((v) => v === 100)).toBe(true);
  });

  it('applies lines in order: a specific line, then DEFAULT, leaves DEFAULT in force (EA order)', () => {
    const e = run('Armor = SMALL_ARMS 50%\nArmor = DEFAULT 100%').entry;
    expect(e.damagePercent.smallArms).toBe(100);
    expect(e.damagePercent.crush).toBe(100);
  });

  it('DEFAULT first, then a specific line, keeps the specific value', () => {
    const e = run('Armor = DEFAULT 100%\nArmor = SMALL_ARMS 50%').entry;
    expect(e.damagePercent.smallArms).toBe(50);
    expect(e.damagePercent.crush).toBe(100);
  });

  it('DEFAULT sets every type to its value, not only the unmentioned ones', () => {
    const e = run('Armor = DEFAULT 70%\nArmor = FLAME 120%\nArmor = LASER 0%').entry;
    expect(e.damagePercent.flame).toBe(120);
    expect(e.damagePercent.laser).toBe(0);
    expect(Object.entries(e.damagePercent).filter(([, v]) => v === 70).length).toBe(36);
  });

  it('reads the number before the percent sign, decimals included', () => {
    const e = run('Armor = DEFAULT 100%\nArmor = RADIATION 12.5%\nArmor = POISON 0.1%').entry;
    expect(e.damagePercent.radiation).toBe(12.5);
    expect(e.damagePercent.poison).toBe(0.1);
  });

  it('matches DEFAULT and damage types ignoring case', () => {
    const e = run('Armor = Default 80%\nArmor = small_arms 10%').entry;
    expect(e.damagePercent.smallArms).toBe(10);
    expect(e.damagePercent.crush).toBe(80);
  });

  it('a repeated damage type takes the later line', () => {
    expect(run('Armor = FLAME 10%\nArmor = FLAME 20%').entry.damagePercent.flame).toBe(20);
  });

  it('an unknown damage type is an error and does not add a key', () => {
    const r = run('Armor = LASER_PLUS 10%');
    expect(Object.keys(r.entry.damagePercent).length).toBe(38);
    expect(withCode(r.diags, 'unknown-name').length).toBe(1);
  });

  it('an unreadable percent is an error and the line is ignored', () => {
    const r = run('Armor = FLAME lots');
    expect(r.entry.damagePercent.flame).toBe(100);
    expect(withCode(r.diags, 'bad-value').length).toBe(1);
  });

  it('accounts for every Armor line and reports no diagnostic', () => {
    const r = run('Armor = DEFAULT 100%\nArmor = FLAME 50%');
    expect(r.unaccounted).toEqual([]);
    expect(r.diags).toEqual([]);
    expect(r.skin).toEqual([]);
  });

  it('does not read other keys, so a foreign line stays visible to the ledger as unaccounted', () => {
    const r = run('Armor = DEFAULT 100%\nSomethingNew = 1');
    expect(r.unaccounted.length).toBe(1);
    expect(r.unaccounted[0]).toContain('SomethingNew');
  });

  it('the id is zh. plus the name as defined', () => {
    expect(runMapper<ArmorEntryV0>('armor', 'Armor Tank_Armor\nEnd\n').entry.id).toBe('zh.Tank_Armor');
  });
});
