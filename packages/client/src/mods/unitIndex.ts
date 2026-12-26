// The unit grid's rows (plan docs/plans/mod-app.md 3.2): one row per object of the content set's roster, with its faction, category and the effective and
// base value of every column. Pure: the page passes the two rulesets (`columnContext` of the base and of the base with the active mod).

import { cellOf, MOD_COLUMNS } from './columns';
import type { ColumnContext, ModColumn } from './columns';
import { bareId, displayName } from './names';

export const CATEGORIES = ['infantry', 'vehicle', 'aircraft', 'structure', 'other'] as const;
export type UnitCategory = (typeof CATEGORIES)[number];

type Entry = Record<string, unknown>;
const isRecord = (v: unknown): v is Entry => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The category chip of an object from its `kinds`. When an object carries several (the 2050 Bison is `vehicle` and `aircraft`), the first match of
 * structure, aircraft, infantry, vehicle wins, so a flying vehicle is an aircraft and a building is never a vehicle.
 */
export function categoryOf(kinds: unknown): UnitCategory {
  const k = Array.isArray(kinds) ? kinds.filter((x): x is string => typeof x === 'string') : [];
  for (const c of ['structure', 'aircraft', 'infantry', 'vehicle'] as const) if (k.includes(c)) return c;
  return 'other';
}

/** One cell: what the game plays now, what it would play with no mod, and whether they differ. */
export interface CellValue { value: number; base: number; modified: boolean }

export interface UnitRow {
  id: string;
  name: string;
  /** The faction entry id the object belongs to, or null. */
  faction: string | null;
  /** The faction's base side (`argent`, `usa`) or, with no faction entry, the faction text itself; null for an object with none. */
  side: string | null;
  /** The general (sub-faction) id, or null. */
  general: string | null;
  category: UnitCategory;
  /** Per column id: the cell, or null when the unit has no such field (`-` in the grid, not editable). */
  values: Record<string, CellValue | null>;
  /** Any of the computed columns differs from the base. */
  modified: boolean;
}

export interface UnitIndexInput {
  /** The ruleset with the active mod applied (the base itself for Vanilla). */
  effective: ColumnContext;
  base: ColumnContext;
  /** The content set's roster object ids, or null for every object. */
  roster: readonly string[] | null;
  /** Show every object, not only the roster. */
  allObjects?: boolean;
  /** Names by id (`labelMap`), and the game's UI strings as the second choice. */
  labels: ReadonlyMap<string, string>;
  ui?: ReadonlyMap<string, string>;
  /** The columns to compute (default: all). */
  columns?: readonly ModColumn[];
}

export function buildUnitRows(input: UnitIndexInput): UnitRow[] {
  const columns = input.columns ?? MOD_COLUMNS;
  const factions = input.effective.docs.factions?.entries ?? [];
  const sideOfFaction = new Map<string, string>();
  for (const f of factions) if (isRecord(f) && typeof f.id === 'string') sideOfFaction.set(f.id, typeof f.baseSide === 'string' ? f.baseSide : typeof f.side === 'string' ? f.side : f.id);
  const ids = input.roster !== null && input.allObjects !== true ? input.roster.filter((id) => input.effective.objects.has(id)) : [...input.effective.objects.keys()];
  const rows: UnitRow[] = ids.map((id) => {
    const obj = input.effective.objects.get(id) as Entry;
    const faction = typeof obj.faction === 'string' && obj.faction !== '' ? obj.faction : null;
    const values: Record<string, CellValue | null> = {};
    let modified = false;
    for (const col of columns) {
      const e = cellOf(input.effective, id, col);
      const b = cellOf(input.base, id, col);
      if (e === null) { values[col.id] = null; continue; }
      const base = b === null ? e.value : b.value;
      const differs = e.fields.some((f, i) => f.value !== (b?.fields[i]?.value ?? f.value));
      values[col.id] = { value: e.value, base, modified: differs };
      if (differs) modified = true;
    }
    return {
      id, name: displayName(id, input.labels, input.ui), faction, side: faction === null ? null : (sideOfFaction.get(faction) ?? bareId(faction)),
      general: typeof obj.general === 'string' && obj.general !== '' ? obj.general : null, category: categoryOf(obj.kinds), values, modified,
    };
  });
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export interface FactionNode {
  /** Base side id (`argent`), or null for objects with no faction. */
  side: string | null;
  label: string;
  count: number;
  generals: { id: string; label: string; count: number }[];
}

/**
 * The sidebar's Factions tree: rows grouped by base side (in `sideOrder`, the content set's `setup.sides`, then any other side by name, then the no-faction
 * group), each with its generals. Labels come from the factions' own labels, and from `labels` for generals.
 */
export function factionTree(rows: readonly UnitRow[], factionDocs: readonly unknown[], labels: ReadonlyMap<string, string>, sideOrder: readonly string[] = []): FactionNode[] {
  const sideLabel = new Map<string, string>();
  const factionLabel = new Map<string, string>();
  for (const f of factionDocs) {
    if (!isRecord(f) || typeof f.label !== 'string') continue;
    if (typeof f.id === 'string') factionLabel.set(f.id, f.label);
    // a faction's own generals (FactionDef.generals) name the objects only they can field
    if (Array.isArray(f.generals)) for (const g of f.generals) if (isRecord(g) && typeof g.id === 'string' && typeof g.label === 'string') factionLabel.set(g.id, g.label);
    const side = typeof f.baseSide === 'string' ? f.baseSide : typeof f.side === 'string' ? f.side : null;
    // the side's own faction (`playable`) names it; a general's entry reads "Kiln: Legion"
    if (side !== null && (f.playable === true || !sideLabel.has(side))) sideLabel.set(side, f.label);
  }
  const generalLabel = (id: string, side: string | null): string => {
    const text = factionLabel.get(id) ?? labels.get(id) ?? bareId(id);
    const own = side === null ? undefined : sideLabel.get(side);
    return own !== undefined && text.startsWith(`${own}: `) ? text.slice(own.length + 2) : text;
  };
  const bySide = new Map<string | null, UnitRow[]>();
  for (const r of rows) bySide.set(r.side, [...(bySide.get(r.side) ?? []), r]);
  const sides = [...bySide.keys()].filter((s): s is string => s !== null);
  sides.sort((a, b) => {
    const ia = sideOrder.indexOf(a);
    const ib = sideOrder.indexOf(b);
    return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib) || a.localeCompare(b);
  });
  const order: (string | null)[] = bySide.has(null) ? [...sides, null] : sides;
  return order.map((side) => {
    const list = bySide.get(side) as UnitRow[];
    const counts = new Map<string, number>();
    for (const r of list) if (r.general !== null) counts.set(r.general, (counts.get(r.general) ?? 0) + 1);
    return {
      side, label: side === null ? 'No faction' : (sideLabel.get(side) ?? side), count: list.length,
      generals: [...counts].map(([id, count]) => ({ id, label: generalLabel(id, side), count })).sort((a, b) => a.label.localeCompare(b.label)),
    };
  });
}
