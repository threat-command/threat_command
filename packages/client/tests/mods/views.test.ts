// The mod app's view models (plan docs/plans/mod-app.md WP-C) over the committed 2050 pack's skirmish roster (110 objects). Every expected value is written out:
// counts were taken by hand from content/packs/u2050-rules/rules/objects.json, never from the function under test.
import { describe, expect, it } from 'vitest';
import {
  BULK_TEMPLATES, DEFAULT_VISIBLE_COLUMNS, NAME_FILTER, ROW_HEIGHT, TYPE_FILTER, activeFilterCount, anyFilter, buildUnitRows, bulkPreview, categoryCounts, changeSummary, columnById,
  editCell, effectiveOf, emptyQuery, filterRows, focusOf, formatCell, formatNumber, gridRows, inspectorView, labelMap, nextSort, parseCellInput, scopeOfGroup, selectAllState,
  sideColours, sortRows, summaryText, toggleColumn, toggleSelectAll, unitChanges, visibleColumns, windowRange,
} from '../../src/mods';
import type { GridQuery, ModColumn, UnitRow } from '../../src/mods';
import type { OverlayV1 } from '@threat-command/packs';
import { U2050_PACK, blank, u2050Roster, u2050Ws } from './helpers';

const ws = u2050Ws();
const labels = labelMap(ws.base);
const roster = u2050Roster();
const rows = buildUnitRows({ effective: ws.baseCtx, base: ws.baseCtx, roster, labels });
const all = visibleColumns(DEFAULT_VISIBLE_COLUMNS);
const q = (over: Partial<GridQuery>): GridQuery => ({ ...emptyQuery(), ...over });
const must = (r: { ok: true; overlay: OverlayV1 } | { ok: false; message: string }): OverlayV1 => {
  if (!r.ok) throw new Error(r.message);
  return r.overlay;
};
const col = (id: string): ModColumn => columnById(id) as ModColumn;
const byId = (id: string): UnitRow => rows.find((r) => r.id === id) as UnitRow;

describe('mods.views: columns', () => {
  it('visible columns follow the stored order and drop unknown and repeated ids', () => {
    expect(visibleColumns(['speed', 'cost', 'nope', 'cost']).map((c) => c.id)).toEqual(['speed', 'cost']);
    expect(all).toHaveLength(12);
  });

  it('turning a column on puts it at its catalogue place; off removes it', () => {
    const on = toggleColumn(DEFAULT_VISIBLE_COLUMNS, 'reload');
    expect(on).toEqual(['cost', 'buildTime', 'power', 'maxHealth', 'damage', 'range', 'shotDelay', 'clipSize', 'reload', 'vision', 'speed', 'maxSimultaneous', 'crushable']);
    expect(toggleColumn(on, 'cost')).toEqual(['buildTime', 'power', 'maxHealth', 'damage', 'range', 'shotDelay', 'clipSize', 'reload', 'vision', 'speed', 'maxSimultaneous', 'crushable']);
    expect(toggleColumn(['cost'], 'nope')).toEqual(['cost']);
  });
});

describe('mods.views: filtering (the 2050 roster, 125 rows)', () => {
  it('the cost filter row: >1000 is 51 units, >=1000 is 51, 500-1000 is 41 (the Hauler is 450 now; F14: the Barb costs 500), and thousands commas are ignored', () => {
    expect(rows).toHaveLength(125); // FI-6c-3: the Jack is unhidden; generals S4: the Talon, the Stratos and the Rookery are shown
    expect(filterRows(rows, q({ filters: { cost: '>1000' } }), all)).toHaveLength(51);
    expect(filterRows(rows, q({ filters: { cost: '> 1,000' } }), all)).toHaveLength(51);
    expect(filterRows(rows, q({ filters: { cost: '>=1000' } }), all)).toHaveLength(51);
    expect(filterRows(rows, q({ filters: { cost: '500-1000' } }), all)).toHaveLength(41);
    expect(filterRows(rows, q({ filters: { cost: '=1035' } }), all).map((r) => r.id)).toContain('u2050.Bison');
  });

  it('a filter on a hidden column is kept but ignored; junk is not a filter', () => {
    const noCost = all.filter((c) => c.id !== 'cost');
    expect(filterRows(rows, q({ filters: { cost: '>1000' } }), noCost)).toHaveLength(125);
    expect(filterRows(rows, q({ filters: { cost: 'lots' } }), all)).toHaveLength(125);
  });

  it('categories, sides, search, the name and type filters AND together', () => {
    expect(filterRows(rows, q({ categories: ['vehicle'] }), all)).toHaveLength(48);
    expect(filterRows(rows, q({ categories: ['vehicle', 'aircraft'] }), all)).toHaveLength(60);
    expect(filterRows(rows, q({ faction: { kind: 'side', side: 'kiln' } }), all)).toHaveLength(32);
    expect(filterRows(rows, q({ faction: { kind: 'side', side: 'kiln' }, categories: ['aircraft'] }), all).map((r) => r.id)).toContain('u2050.Bison');
    expect(filterRows(rows, q({ search: 'bison' }), all).map((r) => r.id)).toEqual(['u2050.Bison']);
    expect(filterRows(rows, q({ search: 'U2050.BIS' }), all).map((r) => r.id)).toEqual(['u2050.Bison']);
    expect(filterRows(rows, q({ filters: { [NAME_FILTER]: 'anv' } }), all).map((r) => r.id)).toEqual(['u2050.Anvil']);
    expect(filterRows(rows, q({ filters: { [TYPE_FILTER]: 'airc' } }), all)).toHaveLength(12);
  });

  it('Modified only keeps the rows the mod changes, the computed columns or the inspector-only ones (`changed`)', () => {
    const o = must(editCell(ws, blank(U2050_PACK), 'u2050.Bison', 'cost', 1200));
    const eff = effectiveOf(ws, o);
    if (!eff.ok) throw new Error(eff.message);
    const after = buildUnitRows({ effective: eff.ctx, base: ws.baseCtx, roster, labels });
    expect(filterRows(after, q({ modifiedOnly: true }), all).map((r) => r.id)).toEqual(['u2050.Bison']);
    expect(filterRows(after, q({ modifiedOnly: true }), all, new Set(['u2050.Anvil'])).map((r) => r.id)).toEqual(['u2050.Anvil', 'u2050.Bison']);
  });

  it('category counts include every category; the filter count and Clear see each kind of filter', () => {
    expect(categoryCounts(rows)).toEqual({ infantry: 25, vehicle: 48, aircraft: 12, structure: 40, other: 0 });
    expect(activeFilterCount({ cost: '>1', speed: ' ', [NAME_FILTER]: 'a' })).toBe(2);
    expect([anyFilter(emptyQuery()), anyFilter(q({ search: 'x' })), anyFilter(q({ categories: ['other'] })), anyFilter(q({ modifiedOnly: true })), anyFilter(q({ filters: { cost: '1' } }))])
      .toEqual([false, true, true, true, true]);
  });
});

describe('mods.views: sorting', () => {
  it('by a column: Anvil (1800) before Bison (1350) before Bandit (500) descending; a click on the same header reverses', () => {
    const three = rows.filter((r) => ['u2050.Anvil', 'u2050.Bison', 'u2050.Bandit'].includes(r.id));
    expect(sortRows(three, { key: 'cost', dir: -1 }).map((r) => r.id)).toEqual(['u2050.Anvil', 'u2050.Bison', 'u2050.Bandit']);
    expect(sortRows(three, { key: 'cost', dir: 1 }).map((r) => r.id)).toEqual(['u2050.Bandit', 'u2050.Bison', 'u2050.Anvil']);
    expect(nextSort({ key: 'cost', dir: 1 }, 'cost')).toEqual({ key: 'cost', dir: -1 });
    expect(nextSort({ key: 'cost', dir: -1 }, 'speed')).toEqual({ key: 'speed', dir: 1 });
  });

  it('cells a unit does not have sort last in both directions (a building has no damage)', () => {
    const up = sortRows(rows, { key: 'damage', dir: 1 });
    const down = sortRows(rows, { key: 'damage', dir: -1 });
    expect(up[up.length - 1]!.values.damage).toBeNull();
    expect(down[down.length - 1]!.values.damage).toBeNull();
    expect(down[0]!.values.damage).not.toBeNull();
    expect(up.findIndex((r) => r.values.damage === null)).toBe(down.findIndex((r) => r.values.damage === null));
  });

  it('by name and by type; gridRows filters then sorts', () => {
    const named = sortRows(rows, { key: 'name', dir: 1 });
    expect([named[0]!.name.localeCompare(named[1]!.name) <= 0, sortRows(rows, { key: 'name', dir: -1 })[0]!.id]).toEqual([true, named[named.length - 1]!.id]);
    expect(sortRows(rows, { key: 'type', dir: 1 })[0]!.category).toBe('aircraft');
    expect(gridRows(rows, q({ categories: ['aircraft'] }), { key: 'cost', dir: -1 }, all)).toHaveLength(12);
  });
});

describe('mods.views: selection', () => {
  it('the header box: none, some, all; a click selects every filtered row, or clears all when they are all in', () => {
    const ids = ['a', 'b', 'c'];
    expect([selectAllState(ids, new Set()), selectAllState(ids, new Set(['a'])), selectAllState(ids, new Set(['a', 'b', 'c', 'z'])), selectAllState([], new Set(['a']))]).toEqual(['none', 'some', 'all', 'none']);
    expect([...toggleSelectAll(ids, new Set(['a', 'z']))]).toEqual(['a', 'b', 'c']);
    expect([...toggleSelectAll(ids, new Set(['a', 'b', 'c', 'z']))]).toEqual([]);
  });
});

describe('mods.views: numbers', () => {
  it('two decimals at most, thousands commas from 1,000 when on, never locale-dependent', () => {
    expect([formatNumber(1500), formatNumber(1500, false), formatNumber(999), formatNumber(12.345), formatNumber(0.1), formatNumber(-2500), formatNumber(1234567.5), formatNumber(0)])
      .toEqual(['1,500', '1500', '999', '12.35', '0.1', '-2,500', '1,234,567.5', '0']);
  });

  it('power is signed as Forge writes it', () => {
    expect([formatCell(5, col('power')), formatCell(-3, col('power')), formatCell(0, col('power')), formatCell(5, col('cost'))]).toEqual(['+5', '-3', '0', '5']);
  });

  it('a typed cell: commas and spaces are fine, anything else is not a number', () => {
    expect(['1,200', ' 90 ', '-5', '1.5', '.5', '+7', '12,000,000', '', 'abc', '1,20', '1.2.3', '5x'].map(parseCellInput)).toEqual([1200, 90, -5, 1.5, 0.5, 7, 12000000, null, null, null, null, null]);
  });
});

describe('mods.views: bulk cards', () => {
  const sel = ['u2050.Bison', 'u2050.Anvil', 'u2050.Bandit'].map(byId); // costs 1035, 1590, 405

  it('avg -> preview with Forge\'s four ops; an integer column rounds', () => {
    expect(bulkPreview(sel, col('cost'), 'mul', 1.2)).toEqual({ count: 3, skipped: 0, avg: 1010, preview: 1212 });
    expect(bulkPreview(sel, col('cost'), 'add', 100).preview).toBe(1110);
    expect(bulkPreview(sel, col('cost'), 'sub', 33).preview).toBe(977);
    expect(bulkPreview(sel, col('cost'), 'set', 900).preview).toBe(900);
    expect(bulkPreview(sel, col('cost'), 'mul', null)).toEqual({ count: 3, skipped: 0, avg: 1010, preview: null });
  });

  it('a unit without the field is skipped and counted; none with it gives no average', () => {
    const withBuilding = [...sel, byId('u2050.Airstrip')];
    expect(bulkPreview(withBuilding, col('damage'), 'add', 10)).toEqual({ count: 2, skipped: 2, avg: 32.95, preview: 42.95 }); // (29.9 + 36) / 2, the Bandit has no gun (FI-6c-1); damage is not a whole-number field
    expect(bulkPreview([byId('u2050.Airstrip')], col('damage'), 'add', 10)).toEqual({ count: 0, skipped: 1, avg: null, preview: null });
  });

  it('Forge\'s five templates, each naming a real column', () => {
    expect(BULK_TEMPLATES.map((t) => [t.column, t.op, t.value])).toEqual([['maxHealth', 'mul', 1.2], ['cost', 'mul', 0.85], ['buildTime', 'mul', 0.75], ['speed', 'mul', 1.1], ['vision', 'add', 50]]);
    for (const t of BULK_TEMPLATES) expect(columnById(t.column)).toBeDefined();
  });
});

describe('mods.views: the windowed grid', () => {
  it('draws the rows in view plus 20 above and below', () => {
    expect(windowRange(0, 300, 30, 1000)).toEqual({ start: 0, end: 31, top: 0, height: 30000 });
    expect(windowRange(3000, 300, 30, 1000)).toEqual({ start: 80, end: 131, top: 2400, height: 30000 });
    expect(windowRange(29900, 300, 30, 1000)).toEqual({ start: 976, end: 1000, top: 29280, height: 30000 });
    expect(windowRange(0, 300, 38, 5)).toEqual({ start: 0, end: 5, top: 0, height: 190 });
    expect(windowRange(500, 300, 30, 0)).toEqual({ start: 0, end: 0, top: 0, height: 0 });
    expect(ROW_HEIGHT).toEqual({ compact: 30, comfortable: 38 });
  });
});

describe('mods.views: what a restore would change', () => {
  // Bison: its cost; Veto: its missile for this unit only (a clone); Magpie: the scrap cannon it shares with the War Rig (all 2 users)
  const a = must(editCell(ws, blank(U2050_PACK), 'u2050.Bison', 'cost', 1200));
  const b = must(editCell(ws, a, 'u2050.Veto', 'damage', 90));
  const c = must(editCell(ws, b, 'u2050.Magpie', 'damage', 60, 'set', 'all'));

  it('per unit: what Reset unit removes, and the shared edits it keeps unless asked', () => {
    const ch = unitChanges(ws, c);
    expect([...ch.keys()]).toEqual(['u2050.Bison', 'u2050.Magpie', 'u2050.Veto', 'u2050.WarRig']);
    expect(ch.get('u2050.Bison')).toEqual({ own: 1, shared: [] });
    expect(ch.get('u2050.Veto')).toEqual({ own: 1, shared: [] });
    expect(ch.get('u2050.Magpie')).toEqual({ own: 0, shared: [{ kind: 'weapons', entry: 'u2050.Weapon_ScrapCannon', paths: ['damage.primary'], users: 2 }] });
    expect(unitChanges(ws, blank(U2050_PACK)).size).toBe(0);
    expect(unitChanges(ws, null).size).toBe(0);
  });

  it('the profile card\'s focus: the sides of the changed units', () => {
    expect(focusOf(unitChanges(ws, b), rows)).toEqual({ sides: ['kiln', 'null-directive'], units: 2 });
    expect(focusOf(unitChanges(ws, c), rows)).toEqual({ sides: ['fray', 'kiln', 'null-directive'], units: 4 }); // the scrap cannon's two users are Fray, Magpie and War Rig; Bison is Kiln, Veto is Null Directive
  });

  it('the exact summary: by unit, label base -> result; a shared edit is its own group', () => {
    const s = changeSummary(ws, c, (id) => labels.get(id) ?? id);
    expect(s).toEqual([
      { unit: 'u2050.Bison', title: 'Bison', lines: [{ label: 'Cost', from: '$1035', to: '$1200' }] },
      { unit: null, title: 'Weapon Weapon_AaMissile (all 1 users)', lines: [{ label: 'Damage', from: '34', to: '90' }] },
      { unit: null, title: 'Weapon Weapon_ScrapCannon (all 2 users)', lines: [{ label: 'Damage', from: '34', to: '60' }] },
    ]);
    expect(summaryText(s)).toBe('Bison\n  Cost: $1035 -> $1200\n\nWeapon Weapon_AaMissile (all 1 users)\n  Damage: 34 -> 90\n\nWeapon Weapon_ScrapCannon (all 2 users)\n  Damage: 34 -> 60');
    expect(changeSummary(ws, blank(U2050_PACK), (id) => id)).toEqual([]);
  });
});

describe('mods.views: the inspector', () => {
  it('the Magpie: its groups in catalogue order, the scrap cannon shared by 2, scope this unit by default; the Special group from the restart-only columns', () => {
    const v = inspectorView(ws, null, 'u2050.Magpie');
    if (v === null) throw new Error('no view');
    expect(v.groups.map((g) => g.title)).toEqual(['Cost and build', 'Body', 'Primary weapon', 'Armour', 'Movement', 'Vision']);
    const gun = v.groups.find((g) => g.title === 'Primary weapon')!;
    expect([gun.entry, gun.shared, gun.scope]).toEqual(['u2050.Weapon_ScrapCannon', { id: 'u2050.Weapon_ScrapCannon', users: 2 }, 'unit']);
    const dmg = gun.fields.find((f) => f.label === 'Damage')!;
    expect([dmg.value, dmg.modified, dmg.patch, dmg.target.kind, dmg.target.entry, dmg.target.path]).toEqual([34, false, null, 'weapons', 'u2050.Weapon_ScrapCannon', 'damage.primary']);
    expect(v.special.map((s) => s.column.id)).toEqual(['power', 'maxSimultaneous', 'crushable', 'crusher', 'transportSlots']);
    expect(v.groups[0]!.fields.map((f) => [f.label, f.value])).toEqual([['Cost', 880], ['Build time', 9]]);
  });

  it('after "this unit only": the fields live in the Magpie\'s own clone, scope unit, provenance 34 -> 90 naming the profile', () => {
    const o = must(editCell(ws, blank(U2050_PACK), 'u2050.Magpie', 'damage', 90));
    const v = inspectorView(ws, o, 'u2050.Magpie')!;
    const gun = v.groups.find((g) => g.title === 'Primary weapon')!;
    expect([gun.entry, gun.clonedFrom, gun.shared, gun.scope]).toEqual(['ov.u2050.Weapon_ScrapCannon_MOD_u2050.Magpie', 'u2050.Weapon_ScrapCannon', { id: 'u2050.Weapon_ScrapCannon', users: 2 }, 'unit']);
    const dmg = gun.fields.find((f) => f.label === 'Damage')!;
    expect([dmg.value, dmg.modified, dmg.provenance.start, dmg.provenance.result, dmg.provenance.steps.map((s) => [s.label, s.opText])]).toEqual([90, true, '34', '90', [['Test mod', '= 90']]]);
    expect(dmg.patch).toEqual({ op: 'set', kind: 'weapons', entry: 'ov.u2050.Weapon_ScrapCannon_MOD_u2050.Magpie', path: 'damage.primary', value: 90 });
    expect(gun.fields.find((f) => f.label === 'Range')!.modified).toBe(false);
  });

  it('scope: all once the shared id carries a patch, else the stored preference', () => {
    const o = must(editCell(ws, blank(U2050_PACK), 'u2050.Magpie', 'damage', 60, 'set', 'all'));
    const g = { entry: 'u2050.Weapon_ScrapCannon', kind: 'weapons', clonedFrom: null, paths: ['damage.primary'] };
    expect(scopeOfGroup(g, o, 'u2050.Magpie')).toBe('all');
    expect(scopeOfGroup(g, null, 'u2050.Magpie')).toBe('unit');
    expect(scopeOfGroup(g, null, 'u2050.Magpie', new Map([['weapons|u2050.Weapon_ScrapCannon', 'all']]))).toBe('all');
    expect(scopeOfGroup({ ...g, entry: null }, null, 'u2050.Magpie')).toBe('all');
    expect(inspectorView(ws, null, 'u2050.NoSuchUnit')).toBeNull();
  });
});

describe('mods.views: faction colours', () => {
  it('2050: each side its faction light', () => {
    const sides = [{ key: 'argent', faction: 'u2050.FactionArgent' }, { key: 'kiln', faction: 'u2050.FactionKiln' }, { key: 'fray', faction: 'u2050.FactionFray' }];
    expect([...sideColours(sides, ws.base.factions!.entries)]).toEqual([['argent', '#6fd3ec'], ['kiln', '#f2c443'], ['fray', '#a9d05e']]);
  });

  it('a general\'s side takes its base side\'s colour; a key with no palette colour gives none', () => {
    const sides = [{ key: 'usa', faction: 'x.FactionA' }, { key: 'usaAir', faction: 'x.FactionAAir' }, { key: 'china', faction: 'x.FactionC' }];
    const factions = [{ id: 'x.FactionA', baseSide: 'alpha' }, { id: 'x.FactionAAir', baseSide: 'alpha' }, { id: 'x.FactionC', side: 'gamma' }];
    expect([...sideColours(sides, factions)]).toEqual([['alpha', '#5b8fd6'], ['gamma', '#e0554d']]);
  });
});
