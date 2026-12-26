// The grid's rows over the committed 2050 pack (the skirmish roster: 110 objects of the pack's 184, after the Zero Hour strip) and the skirmish fixture.
import { describe, expect, it } from 'vitest';
import { bareId, buildUnitRows, categoryOf, displayName, editCell, effectiveOf, factionTree, labelMap } from '../../src/mods';
import type { UnitRow } from '../../src/mods';
import { U2050_PACK, blank, skirmishWs, u2050Roster, u2050Ws } from './helpers';

const countBy = (rows: readonly UnitRow[], key: (r: UnitRow) => string | null): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const r of rows) out[String(key(r))] = (out[String(key(r))] ?? 0) + 1;
  return out;
};

describe('mods.unitIndex: rows of the 2050 roster', () => {
  const ws = u2050Ws();
  const labels = labelMap(ws.base);
  const roster = u2050Roster();
  const rows = buildUnitRows({ effective: ws.baseCtx, base: ws.baseCtx, roster, labels });

    it('one row per roster object: 122 of the pack\'s 175, "Show every object" gives all 259', () => {
    expect(roster).toHaveLength(125); // merge with the Fray generals: the four Fray general units are shown (118 on the Kiln track); the Writ (+1 on main); // K9 and K10: the Stoker and the Cinder are shown (The Host's and Firestorm's card units). K12: the Crucible is shown (Ironclad's card unit). FI-6c-3: the Jack is unhidden; generals S4: the Talon, the Stratos and the Rookery are shown (each is a general's, not hidden); the Canopy (Hardlight's) is shown too
    expect(rows).toHaveLength(125);
    expect(buildUnitRows({ effective: ws.baseCtx, base: ws.baseCtx, roster, labels, allObjects: true })).toHaveLength(258); // O4: the four capturable map structures; O5: the sixteen garrisonable variants of the civic props; L4: the Strike Corridor's aircraft; generals U1-U3: the Talon, the Stratos, the Canopy and the Rookery; the twenty-four landmarks of maps 02 to 10, the four fixtures, the four landmark props; FI-7: the pack has 159 objects (the new power objects are not on the roster)
    expect(buildUnitRows({ effective: ws.baseCtx, base: ws.baseCtx, roster: null, labels })).toHaveLength(258);
  });

  it('categories come from kinds: 40 structures, 48 vehicles, 25 infantry, 12 aircraft; a flying vehicle (the Bison) is an aircraft', () => {
    expect(countBy(rows, (r) => r.category)).toEqual({ structure: 40, vehicle: 48, infantry: 25, aircraft: 12 });
    expect(rows.find((r) => r.id === 'u2050.Bison')!.category).toBe('aircraft');
    expect(['selectable', 'vehicle', 'aircraft'].map((k) => categoryOf([k]))).toEqual(['other', 'vehicle', 'aircraft']);
    expect([categoryOf(['structure', 'vehicle']), categoryOf(['infantry', 'canAttack']), categoryOf([]), categoryOf(undefined)]).toEqual(['structure', 'infantry', 'other', 'other']);
  });

  it('the Bison row: name, kiln side, no general, and the plan\'s values (cost 1035, vision 200), none modified', () => {
    const bison = rows.find((r) => r.id === 'u2050.Bison')!;
    expect([bison.name, bison.faction, bison.side, bison.general, bison.modified]).toEqual(['Bison', 'u2050.FactionKiln', 'kiln', null, false]);
    expect([bison.values.cost, bison.values.vision]).toEqual([{ value: 1035, base: 1035, modified: false }, { value: 200, base: 200, modified: false }]);
    expect(Object.keys(bison.values)).toHaveLength(23);
    expect(rows[0]!.name.localeCompare(rows[1]!.name)).toBeLessThanOrEqual(0);
  });

  it('a building has no damage cell (null); factions group by base side: argent 38, kiln 32, fray 32, null directive 23', () => {
    expect(rows.find((r) => r.id === 'u2050.Airstrip')!.values.damage).toBeNull();
    const tree = factionTree(rows, ws.base.factions!.entries, labels, ['argent', 'kiln', 'fray', 'null-directive']);
    expect(tree.map((n) => [n.side, n.label, n.count, n.generals.length])).toEqual([['argent', 'Argent', 38, 3], ['kiln', 'Kiln', 32, 3], ['fray', 'Fray', 32, 3], ['null-directive', 'Null Directive', 23, 3]]);
  });

  it('with every object the tree has the generals, labelled without the side prefix, and the neutral object in a group of its own', () => {
    const all = buildUnitRows({ effective: ws.baseCtx, base: ws.baseCtx, roster, labels, allObjects: true });
    // O4's four neutral map structures on top of O5's sixteen garrison variants: 130 structures, 111 Neutral (the Kiln pass adds the Pyre Slag field and the Breaker thermite charge: 112, the Slag counted with the Kiln); 126 / 107 before O4, 110 / 91 before O5
    expect(countBy(all, (r) => r.category)).toEqual({ structure: 129, vehicle: 51, aircraft: 16, infantry: 25, other: 37 });
    const tree = factionTree(all, ws.base.factions!.entries, labels, ['argent', 'kiln', 'fray', 'null-directive']);
    expect(tree.map((n) => [n.side, n.label, n.count])).toEqual([['argent', 'Argent', 48], ['kiln', 'Kiln', 36], ['fray', 'Fray', 38], ['null-directive', 'Null Directive', 23], ['Neutral', 'Neutral', 113]]);
    expect(tree.map((n) => n.generals.map((g) => [g.label, g.count]))).toEqual([[['Hardlight', 1], ['Netrunner', 2], ['Skyward', 2]], [['Firestorm', 1], ['Ironclad', 1], ['The Host', 2]], [['Ghost Cell', 1], ['Sky Rats', 2], ['Wreckers', 2]], [['Colossus', 1], ['Grid', 2], ['Swarm', 1]], []]); // N8: the Null Directive's Batch (Swarm), Decree (Colossus), Herald and Lien (Grid) // generals S4: the Talon and the Stratos are Skyward's, the Forward Relay and the Rookery Netrunner's; the label is the general's own (FactionDef.generals)
    // the side order is the content set's; unlisted sides follow by name
    expect(factionTree(all, ws.base.factions!.entries, labels, ['fray']).map((n) => n.side)).toEqual(['fray', 'argent', 'kiln', 'Neutral', 'null-directive']);
  });

  it('after an edit the row is modified, the edited cell carries the base value, and other cells and units are not', () => {
    const o = editCell(ws, blank(U2050_PACK), 'u2050.Bison', 'cost', 1200);
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    const eff = effectiveOf(ws, o.overlay);
    expect(eff.ok).toBe(true);
    if (!eff.ok) return;
    const after = buildUnitRows({ effective: eff.ctx, base: ws.baseCtx, roster, labels });
    const bison = after.find((r) => r.id === 'u2050.Bison')!;
    expect([bison.modified, bison.values.cost, bison.values.vision]).toEqual([true, { value: 1200, base: 1035, modified: true }, { value: 200, base: 200, modified: false }]);
    expect(after.filter((r) => r.modified).map((r) => r.id)).toEqual(['u2050.Bison']);
  });
});

describe('mods.unitIndex: names and the fixture', () => {
  it('a name is the ruleset label, then the game\'s string, then the id without its namespace (digits allowed in the namespace)', () => {
    const labels = new Map([['u2050.Bison', 'Bison']]);
    const ui = new Map([['zh.Tank', 'Crusader']]);
    expect([displayName('u2050.Bison', labels, ui), displayName('zh.Tank', labels, ui), displayName('zh.Humvee', labels, ui), displayName('u2050.Anvil', labels)]).toEqual(['Bison', 'Crusader', 'Humvee', 'Anvil']);
    expect([bareId('u2050.Bison'), bareId('zh.Tank'), bareId('plain')]).toEqual(['Bison', 'Tank', 'plain']);
  });

  it('the skirmish fixture (no factions in its objects): 23 rows, side null, one "No faction" group', () => {
    const ws = skirmishWs();
    const rows = buildUnitRows({ effective: ws.baseCtx, base: ws.baseCtx, roster: null, labels: labelMap(ws.base) });
    expect(rows).toHaveLength(23);
    expect(rows.every((r) => r.side === null)).toBe(true);
    expect(factionTree(rows, ws.base.factions?.entries ?? [], new Map()).map((n) => [n.side, n.label, n.count])).toEqual([[null, 'No faction', 23]]);
  });
});
