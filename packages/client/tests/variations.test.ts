import type { FactionV0, UnitV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { groupUnits } from '../src/render/stateLogic';
import { buildEntries, chooseLoad, countUnits, describeCounts, displayLabel, indexUnits, parentOf, variationOptions, variationsOf } from '../src/render/variations';

const u = (id: string, label: string | null, variations: string[] = [], general = 'zh.FactionGLA', category = 'vehicle'): UnitV0 =>
  ({ id, label, faction: 'gla', general, category, kinds: [], variations }) as UnitV0;

const factions: FactionV0[] = [
  { id: 'zh.FactionGLA', label: 'GLA', faction: 'gla', isBase: true, playable: true },
  { id: 'zh.FactionGLAToxin', label: 'Toxin General', faction: 'gla', isBase: false, playable: true },
];

const T = 'zh.GLAVehicleTechnical';
const units: UnitV0[] = [
  u(T, null, [`${T}ChassisOne`, `${T}ChassisTwo`, `${T}ChassisThree`]),
  u(`${T}ChassisOne`, 'Technical'),
  u(`${T}ChassisTwo`, 'Technical'),
  u(`${T}ChassisThree`, 'Technical'),
  u('zh.GLATankScorpion', 'Scorpion'),
  u('zh.GLAInfantryRebel', 'Rebel', [], 'zh.FactionGLA', 'infantry'),
];
const byId = indexUnits(units);

describe('variationsOf', () => {
  it('lists declared variations that exist, in order, without duplicates or self', () => {
    const parent = u('zh.P', null, ['zh.B', 'zh.Missing', 'zh.A', 'zh.B', 'zh.P']);
    const idx = indexUnits([parent, u('zh.A', 'A'), u('zh.B', 'B')]);
    expect(variationsOf(parent, idx).map((v) => v.id)).toEqual(['zh.B', 'zh.A']);
  });
});

describe('chooseLoad', () => {
  it('a parent loads its first variation and reports the parent', () => {
    expect(chooseLoad(T, byId)).toEqual({ id: `${T}ChassisOne`, variationOf: T });
  });
  it('a variation id loads as itself and reports its parent', () => {
    expect(chooseLoad(`${T}ChassisTwo`, byId)).toEqual({ id: `${T}ChassisTwo`, variationOf: T });
  });
  it('a plain unit loads as itself with no parent', () => {
    expect(chooseLoad('zh.GLATankScorpion', byId)).toEqual({ id: 'zh.GLATankScorpion', variationOf: null });
  });
  it('an unknown id passes through; a parent whose variations are all missing loads itself', () => {
    expect(chooseLoad('zh.Nope', byId)).toEqual({ id: 'zh.Nope', variationOf: null });
    const idx = indexUnits([u('zh.P', 'P', ['zh.Gone'])]);
    expect(chooseLoad('zh.P', idx)).toEqual({ id: 'zh.P', variationOf: null });
  });
  it('skips a missing first variation and takes the first one that exists', () => {
    const idx = indexUnits([u('zh.P', 'P', ['zh.Gone', 'zh.B']), u('zh.B', 'B')]);
    expect(chooseLoad('zh.P', idx).id).toBe('zh.B');
  });
});

describe('shared variations (a general parent lists the base unit variations)', () => {
  // Real data: zh.Chem_GLAVehicleTechnical (Toxin General) lists the BASE zh.GLAVehicleTechnicalChassisX.
  const chem = u('zh.Chem_GLAVehicleTechnical', null, [`${T}ChassisOne`, `${T}ChassisTwo`], 'zh.FactionGLAToxin');
  const shared = indexUnits([chem, ...units]);
  it('prefers the parent already on screen when it lists the variation', () => {
    expect(chooseLoad(`${T}ChassisTwo`, shared, T).variationOf).toBe(T);
    expect(chooseLoad(`${T}ChassisTwo`, shared, chem.id).variationOf).toBe(chem.id);
  });
  it('ignores a preferred parent that does not list the variation', () => {
    expect(chooseLoad(`${T}ChassisThree`, shared, chem.id).variationOf).toBe(T);
  });
  it('without a hint, picks the parent in the same group over an earlier one in file order', () => {
    expect(parentOf(`${T}ChassisOne`, shared)).toBe(T);
  });
});

describe('parentOf / displayLabel', () => {
  it('finds the parent of a variation', () => {
    expect(parentOf(`${T}ChassisThree`, byId)).toBe(T);
    expect(parentOf(T, byId)).toBeNull();
  });
  it('uses the own label, else the first labelled variation, else the stripped id', () => {
    expect(displayLabel(byId.get(T)!, byId)).toBe('Technical');
    expect(displayLabel(u('zh.X', 'Own', [`${T}ChassisOne`]), byId)).toBe('Own');
    expect(displayLabel(u('zh.GLAVehicleNoLabel', null), byId)).toBe('GLAVehicleNoLabel');
  });
});

describe('variationOptions', () => {
  it('disambiguates identical labels with the id suffix after the parent id', () => {
    const vs = variationsOf(byId.get(T)!, byId);
    expect(variationOptions(byId.get(T)!, vs, byId).map((o) => o.title)).toEqual([
      'Technical - ChassisOne', 'Technical - ChassisTwo', 'Technical - ChassisThree']);
  });
  it('keeps plain labels when they are unique', () => {
    const p = u('zh.P', null, ['zh.A', 'zh.B']);
    const idx = indexUnits([p, u('zh.A', 'Van'), u('zh.B', 'Truck')]);
    expect(variationOptions(p, variationsOf(p, idx), idx).map((o) => o.title)).toEqual(['Van', 'Truck']);
  });
});

describe('buildEntries / groupUnits', () => {
  it('nests variations under the parent and drops them from the top level of the same group', () => {
    const vehicles = units.filter((x) => x.category === 'vehicle');
    const entries = buildEntries(vehicles, byId);
    expect(entries.map((e) => e.unit.id)).toEqual([T, 'zh.GLATankScorpion']);
    expect(entries[0]!.variations.map((v) => v.id)).toEqual([`${T}ChassisOne`, `${T}ChassisTwo`, `${T}ChassisThree`]);
    expect(entries[0]!.title).toBe('Technical');
  });
  it('keeps a variation as its own entry when its parent is in a different group', () => {
    const odd = [u('zh.P', 'P', ['zh.V'], 'zh.FactionGLA', 'vehicle'), u('zh.V', 'V', [], 'zh.FactionGLAToxin', 'vehicle')];
    const idx = indexUnits(odd);
    expect(buildEntries(odd, idx).map((e) => [e.unit.id, e.variations.length])).toEqual([['zh.P', 0], ['zh.V', 0]]);
    // End to end through the tree: V sits under the Toxin General, P under GLA, both top-level.
    const g = groupUnits(odd, factions)[0]!;
    expect(g.children.map((c) => [c.label, c.count])).toEqual([['GLA', 1], ['Toxin General', 1]]);
  });
  it('does not make two units that list each other vanish', () => {
    const loop = [u('zh.A', 'A', ['zh.B']), u('zh.B', 'B', ['zh.A'])];
    expect(buildEntries(loop, indexUnits(loop)).length).toBeGreaterThan(0);
  });
  it('the tree has one Technical entry, no top-level ChassisX, and counts entries', () => {
    const g = groupUnits(units, factions);
    const vehicle = g[0]!.children[0]!.children.find((c) => c.label === 'vehicle')!;
    expect(vehicle.units.map((x) => x.id)).toEqual(['zh.GLATankScorpion', T]);
    expect(vehicle.entries.find((e) => e.unit.id === T)!.variations).toHaveLength(3);
    expect(g[0]!.count).toBe(3); // Technical, Scorpion, Rebel
  });
  it('filtering by a variation label keeps the parent with all its variations', () => {
    const g = groupUnits(units, factions, 'technical');
    const vehicle = g[0]!.children[0]!.children[0]!;
    expect(vehicle.entries.map((e) => [e.unit.id, e.variations.length])).toEqual([[T, 3]]);
    expect(g[0]!.count).toBe(1);
  });
  it('filtering by a name that matches nothing drops empty groups', () => {
    expect(groupUnits(units, factions, 'zzz')).toEqual([]);
  });
});

describe('countUnits / describeCounts', () => {
  it('counts entries separately from nested variation objects', () => {
    expect(countUnits(units)).toEqual({ entries: 3, nested: 3, objects: 6 });
    expect(describeCounts(countUnits(units))).toBe('3 units (+3 build variations nested under them)');
  });
  it('says plain "N units" when nothing is nested', () => {
    expect(describeCounts(countUnits(units.slice(4)))).toBe('2 units');
  });
});
