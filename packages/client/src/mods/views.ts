// The mod app's view models (plan docs/plans/mod-app.md WP-C): what the page draws, computed from the rows (`unitIndex.ts`), the columns (`columns.ts`) and the
// active overlay, with no DOM. The grid's visible columns, filtered and sorted rows and the window of rows it draws; the number format; the bulk cards'
// average and preview; which units a restore would change; the inspector's field groups; and the Export screen's exact change summary. The page only
// turns these into elements, so every rule here has a literal test (`packages/client/tests/mods/views.test.ts`).
//
// Engine names only (principle 2). Pure, no DOM.

import { applyOverlays, parsePath, patternOf, traceKey } from '@threat-command/packs';
import type { OverlayJson, OverlayPatchV1, OverlayTraceEntry, OverlayV1 } from '@threat-command/packs';
import { TUNABLE_FIELDS, entryIndex, fieldSlotsOf, humanize, readPath, shortId, viaOf } from '../tuning/catalog';
import type { SharedKind, TuningKind } from '../tuning/catalog';
import { DEFAULT_SCOPE, changeCount, isOwnClone, patchFor } from '../tuning/model';
import type { EditScope, EditTarget } from '../tuning/model';
import { formatValue, groupFieldViews, provenanceOf } from '../tuning/provenance';
import type { FieldViewLike, Provenance, ViewGroup } from '../tuning/provenance';
import { MOD_COLUMNS, cellOf, columnById } from './columns';
import type { ModColumn } from './columns';
import { resetUnit, sharedEditsOf } from './edits';
import type { BulkOpKind, ModWorkspace, SharedEdit } from './edits';
import { matchNum, matchText } from './filterExpr';
import { bareId } from './names';
import { CATEGORIES } from './unitIndex';
import type { UnitCategory, UnitRow } from './unitIndex';

// ---------------------------------------------------------------------------------------------------------
// Columns

/** The columns the grid shows, in the order of `ids` (the stored `settings.visible`); unknown and repeated ids are dropped. */
export function visibleColumns(ids: readonly string[]): ModColumn[] {
  const seen = new Set<string>();
  const out: ModColumn[] = [];
  for (const id of ids) {
    const c = columnById(id);
    if (c === undefined || seen.has(id)) continue;
    seen.add(id);
    out.push(c);
  }
  return out;
}

/** Turns one column on or off: off removes it; on puts it back at its catalogue position among the visible ones. */
export function toggleColumn(ids: readonly string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  if (columnById(id) === undefined) return [...ids];
  const order = MOD_COLUMNS.map((c) => c.id);
  return [...ids, id].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

// ---------------------------------------------------------------------------------------------------------
// Filtering and sorting (Forge: faction tree, general, category chips, search, column filters and "Modified only" are ANDed)

/** Which part of the factions tree is chosen: everything, one base side (`null` side: the objects with no faction), or one general. */
export type FactionFilter = { kind: 'all' } | { kind: 'side'; side: string | null } | { kind: 'general'; general: string };

export interface GridQuery {
  search: string;
  categories: readonly UnitCategory[];
  faction: FactionFilter;
  modifiedOnly: boolean;
  /** Column id -> expression; `__name` and `__type` are the text filters of the Unit and Type columns. */
  filters: Readonly<Record<string, string>>;
}

export const NAME_FILTER = '__name';
export const TYPE_FILTER = '__type';

export const emptyQuery = (): GridQuery => ({ search: '', categories: [], faction: { kind: 'all' }, modifiedOnly: false, filters: {} });

/** A row counts as modified when a computed column differs from the base, or the active mod changes it elsewhere (`changed`: inspector-only fields). */
export const isRowModified = (row: UnitRow, changed?: ReadonlySet<string>): boolean => row.modified || (changed?.has(row.id) ?? false);

/** The category chip's label. */
export const categoryLabel = (c: UnitCategory): string => c.charAt(0).toUpperCase() + c.slice(1);

/**
 * Does `row` pass every part of the query? Column filters act on the visible columns only (a hidden column's filter is kept but ignored, as in Forge).
 * Search matches the name or the id; the type filter matches the category label.
 */
export function rowMatches(row: UnitRow, q: GridQuery, columns: readonly ModColumn[], changed?: ReadonlySet<string>): boolean {
  if (q.faction.kind === 'side' && row.side !== q.faction.side) return false;
  if (q.faction.kind === 'general' && row.general !== q.faction.general) return false;
  if (q.categories.length > 0 && !q.categories.includes(row.category)) return false;
  const s = q.search.trim();
  if (s !== '' && !matchText(row.name, s) && !matchText(row.id, s)) return false;
  if (!matchText(row.name, q.filters[NAME_FILTER] ?? '')) return false;
  if (!matchText(categoryLabel(row.category), q.filters[TYPE_FILTER] ?? '')) return false;
  for (const c of columns) {
    const expr = q.filters[c.id];
    if (expr === undefined || expr.trim() === '') continue;
    if (!matchNum(row.values[c.id]?.value ?? null, expr)) return false;
  }
  if (q.modifiedOnly && !isRowModified(row, changed)) return false;
  return true;
}

export function filterRows(rows: readonly UnitRow[], q: GridQuery, columns: readonly ModColumn[], changed?: ReadonlySet<string>): UnitRow[] {
  return rows.filter((r) => rowMatches(r, q, columns, changed));
}

/** `name`, `type`, or a column id. `dir` 1 is ascending. */
export interface GridSort { key: string; dir: 1 | -1 }

/** A click on a header: the same key reverses, another key sorts ascending. */
export const nextSort = (s: GridSort, key: string): GridSort => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 });

/**
 * Sorted copy. Names compare as text; type by category label; a column by its value, with cells the unit does not have (`-`) always last in both
 * directions. Ties fall back to the name, then the id, so the order never depends on the input order.
 */
export function sortRows(rows: readonly UnitRow[], s: GridSort): UnitRow[] {
  const byName = (a: UnitRow, b: UnitRow): number => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  return [...rows].sort((a, b) => {
    if (s.key === 'name') return byName(a, b) * s.dir;
    if (s.key === 'type') return categoryLabel(a.category).localeCompare(categoryLabel(b.category)) * s.dir || byName(a, b);
    const va = a.values[s.key]?.value;
    const vb = b.values[s.key]?.value;
    if (va === undefined && vb === undefined) return byName(a, b);
    if (va === undefined) return 1;
    if (vb === undefined) return -1;
    return (va - vb) * s.dir || byName(a, b);
  });
}

/** What the grid draws: the filtered rows in sort order. */
export const gridRows = (rows: readonly UnitRow[], q: GridQuery, s: GridSort, columns: readonly ModColumn[], changed?: ReadonlySet<string>): UnitRow[] =>
  sortRows(filterRows(rows, q, columns, changed), s);

/** Rows per category (every category, 0 included), for the chips. */
export function categoryCounts(rows: readonly UnitRow[]): Record<UnitCategory, number> {
  const out = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<UnitCategory, number>;
  for (const r of rows) out[r.category] += 1;
  return out;
}

/** How many filter-row inputs hold something (the Filters button's count). */
export const activeFilterCount = (filters: Readonly<Record<string, string>>): number => Object.values(filters).filter((v) => v.trim() !== '').length;

/** True when anything narrows the list (the toolbar's Clear button shows). */
export const anyFilter = (q: GridQuery): boolean =>
  q.search.trim() !== '' || q.categories.length > 0 || q.modifiedOnly || activeFilterCount(q.filters) > 0;

// ---------------------------------------------------------------------------------------------------------
// Selection (Forge: the header box selects every filtered row, or clears the whole selection when they are all in it)

export type SelectAllState = 'none' | 'some' | 'all';

export function selectAllState(filtered: readonly string[], selected: ReadonlySet<string>): SelectAllState {
  if (filtered.length === 0) return 'none';
  const n = filtered.filter((id) => selected.has(id)).length;
  return n === 0 ? 'none' : n === filtered.length ? 'all' : 'some';
}

export function toggleSelectAll(filtered: readonly string[], selected: ReadonlySet<string>): Set<string> {
  return selectAllState(filtered, selected) === 'all' ? new Set() : new Set(filtered);
}

// ---------------------------------------------------------------------------------------------------------
// Numbers

const round2 = (x: number): number => Math.round(x * 100) / 100;

function group(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** A number as the grid writes it: at most two decimals, no trailing zeros, and with `thousands` commas from 1,000 up (never locale-dependent). */
export function formatNumber(v: number, thousands = true): string {
  if (!Number.isFinite(v)) return String(v);
  const r = round2(v);
  const neg = r < 0;
  const [i, d] = String(Math.abs(r)).split('.') as [string, string | undefined];
  const whole = thousands && Math.abs(r) >= 1000 ? group(i) : i;
  return `${neg ? '-' : ''}${whole}${d === undefined ? '' : `.${d}`}`;
}

/** A cell's text. Power is signed (`+5` makes power, `-3` uses it), as Forge writes it. */
export function formatCell(v: number, column: Pick<ModColumn, 'id'>, thousands = true): string {
  if (column.id === 'power' && v > 0) return `+${formatNumber(v, thousands)}`;
  return formatNumber(v, thousands);
}

/** What a typed cell means: a number, with thousands commas and spaces allowed; null for anything else (empty included). */
export function parseCellInput(text: string): number | null {
  const t = text.trim().replace(/(?<=\d),(?=\d{3}(\D|$))/g, '').replace(/\s+/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// ---------------------------------------------------------------------------------------------------------
// Bulk edit cards

export interface BulkPreview {
  /** Selected units that have the field. */
  count: number;
  /** Selected units that do not (bulk edit skips them). */
  skipped: number;
  /** The average over `count`, rounded as the column rounds (null when no selected unit has the field). */
  avg: number | null;
  /** The average after the op, or null with no value or no field. */
  preview: number | null;
}

const roundCol = (x: number, integer: boolean): number => (integer ? Math.round(x) : round2(x));

/** The card's `avg -> preview` (Forge's math on the selected units' current values: `+`, `-`, `x`, `=`). */
export function bulkPreview(selected: readonly UnitRow[], column: ModColumn, op: BulkOpKind, value: number | null): BulkPreview {
  const vals = selected.map((r) => r.values[column.id]?.value).filter((v): v is number => typeof v === 'number');
  const skipped = selected.length - vals.length;
  if (vals.length === 0) return { count: 0, skipped, avg: null, preview: null };
  const avg = roundCol(vals.reduce((a, b) => a + b, 0) / vals.length, column.integer);
  if (value === null || !Number.isFinite(value)) return { count: vals.length, skipped, avg, preview: null };
  const raw = op === 'add' ? avg + value : op === 'sub' ? avg - value : op === 'mul' ? avg * value : value;
  return { count: vals.length, skipped, avg, preview: roundCol(raw, column.integer) };
}

/** Forge's five Quick Templates (column id, op, value); applying one enables its column if hidden. */
export const BULK_TEMPLATES: readonly { id: string; label: string; column: string; op: BulkOpKind; value: number }[] = [
  { id: 'durability', label: 'Durability +20% health', column: 'maxHealth', op: 'mul', value: 1.2 },
  { id: 'cheaper', label: 'Cheaper units -15% cost', column: 'cost', op: 'mul', value: 0.85 },
  { id: 'faster-build', label: 'Faster build -25% time', column: 'buildTime', op: 'mul', value: 0.75 },
  { id: 'mobility', label: 'Mobility +10% speed', column: 'speed', op: 'mul', value: 1.1 },
  { id: 'vision', label: 'Extended vision +50', column: 'vision', op: 'add', value: 50 },
];

// ---------------------------------------------------------------------------------------------------------
// The windowed grid

export interface WindowRange {
  /** First and one-past-last row index to draw. */
  start: number;
  end: number;
  /** Offset of the first drawn row and the full body height, in px. */
  top: number;
  height: number;
}

/** The rows a windowed grid draws: the ones in view plus `overscan` above and below (plan 2: 20). */
export function windowRange(scrollTop: number, viewport: number, rowHeight: number, total: number, overscan = 20): WindowRange {
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight);
  const visible = Math.ceil(Math.max(0, viewport) / rowHeight) + 1;
  const start = Math.max(0, first - overscan);
  const end = Math.min(total, first + visible + overscan);
  return { start, end: Math.max(start, end), top: start * rowHeight, height: total * rowHeight };
}

export const ROW_HEIGHT = { compact: 30, comfortable: 38 } as const;

// ---------------------------------------------------------------------------------------------------------
// What a restore would change, per unit

export interface UnitChange {
  /** Field changes `resetUnit` removes (its default: shared definitions kept). */
  own: number;
  /** Edits on definitions this unit shares with others ("all N users" scope): kept by a unit reset unless the dialog's box is ticked. */
  shared: SharedEdit[];
}

/**
 * Every unit the active overlay changes, with what a unit reset would remove. Only units a patch can reach are examined: the patched objects, the owners
 * of clones (`ov.*_MOD_<unit>`), and the users of every patched weapon, armour or locomotor. `own` counts field changes (`changeCount`), not patches.
 */
export function unitChanges(ws: ModWorkspace, active: OverlayV1 | null): Map<string, UnitChange> {
  const out = new Map<string, UnitChange>();
  if (active === null || active.patches.length === 0) return out;
  const candidates = new Set<string>();
  const byShort = new Map<string, string>();
  for (const id of ws.baseCtx.objects.keys()) byShort.set(shortId(id), id);
  for (const p of active.patches) {
    if (p.kind === 'objects') { if (ws.baseCtx.objects.has(p.entry)) candidates.add(p.entry); continue; }
    if (p.entry.startsWith('ov.') && p.entry.includes('_MOD_')) {
      const owner = byShort.get(p.entry.slice(p.entry.lastIndexOf('_MOD_') + 5));
      if (owner !== undefined) candidates.add(owner);
      continue;
    }
    for (const u of ws.baseCtx.users[p.kind as SharedKind]?.get(p.entry) ?? []) candidates.add(u);
  }
  const total = changeCount(active);
  for (const id of [...candidates].sort()) {
    const own = total - changeCount(resetUnit(ws, active, id));
    const shared = sharedEditsOf(ws, active, id);
    if (own > 0 || shared.length > 0) out.set(id, { own, shared });
  }
  return out;
}

/** The ids of every unit the mod changes (the grid's amber dots and row restores). */
export const changedUnits = (changes: ReadonlyMap<string, UnitChange>): Set<string> => new Set(changes.keys());

// ---------------------------------------------------------------------------------------------------------
// The inspector (the in-game panel's field views, built in the page over the effective ruleset)

export interface InspectorField {
  label: string;
  unit: string;
  integer: boolean;
  /** The field as the panel's model sees it. */
  view: FieldViewLike;
  value: OverlayJson | undefined;
  /** Base -> each change -> result. */
  provenance: Provenance;
  /** The field differs from where it started (base, or the clone's source). */
  modified: boolean;
  /** What `edit` / `reset` take. */
  target: EditTarget;
  /** The patch that changes it in the active overlay, or null. */
  patch: Extract<OverlayPatchV1, { op: 'set' | 'add' | 'mul' }> | null;
}

export interface InspectorGroup {
  key: string;
  title: string;
  kind: string;
  /** The definition the fields live in (null: the unit's own fields). */
  entry: string | null;
  /** For a clone: the shared definition it was copied from. */
  clonedFrom: string | null;
  /** The shared definition's id as players know it (the clone's source, or the entry), and how many objects use it in the base ruleset. */
  shared: { id: string; users: number } | null;
  /** Who an edit applies to (only meaningful when `shared` has more than one user). */
  scope: EditScope;
  fields: InspectorField[];
  /** For `rescope`. */
  sites: ViewGroup['sites'];
  siblings: ViewGroup['siblings'];
  users: string[];
}

/** One value-or-restart column of the inspector's Special group (a `modOnly` column: power, max simultaneous, crush, transport). */
export interface InspectorSpecial { column: ModColumn; value: number; base: number; modified: boolean }

export interface InspectorView {
  groups: InspectorGroup[];
  special: InspectorSpecial[];
}

/** `kind|clone` -> source, for every clone in the overlay. */
function cloneSources(o: OverlayV1 | null): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of o?.patches ?? []) if (p.op === 'clone' && !m.has(`${p.kind}|${p.entry}`)) m.set(`${p.kind}|${p.entry}`, p.from);
  return m;
}

/**
 * Who an edit of a shared group goes to, as the in-game panel decides it: this unit's own copy is `unit`; a group whose fields already carry a patch on the
 * shared id is `all`; otherwise the stored preference (`prefs`, key `kind|definition`), else the default (M7-S1: this unit only).
 */
export function scopeOfGroup(g: Pick<InspectorGroup, 'entry' | 'kind' | 'clonedFrom'> & { paths: readonly string[] }, active: OverlayV1 | null, unitId: string, prefs: ReadonlyMap<string, EditScope> = new Map()): EditScope {
  if (g.entry === null) return 'all';
  if (isOwnClone(g.entry, unitId)) return 'unit';
  if (active !== null && g.paths.some((p) => patchFor(active, g.kind, g.entry as string, p) !== null)) return 'all';
  return prefs.get(`${g.kind}|${g.clonedFrom ?? g.entry}`) ?? DEFAULT_SCOPE;
}

/**
 * The inspector of one unit: the catalogue's fields (`fieldSlotsOf` over the effective ruleset, so a field of a cloned weapon is the clone's), grouped as the
 * in-game panel groups them (`groupFieldViews`), each with its provenance and its edit target; plus the restart-only columns as the Special group. Null when
 * the overlay does not apply or the unit is not in the ruleset.
 */
export function inspectorView(ws: ModWorkspace, active: OverlayV1 | null, unitId: string, prefs: ReadonlyMap<string, EditScope> = new Map()): InspectorView | null {
  const applied = active === null || active.patches.length === 0 ? null : applyOverlays(ws.base, [active]);
  if (applied !== null && !applied.ok) return null;
  const docs = applied === null ? ws.base : applied.rules;
  const trace: ReadonlyMap<string, OverlayTraceEntry> = applied === null ? new Map() : applied.trace;
  const objects = entryIndex(docs, 'objects');
  if (!objects.has(unitId)) return null;
  const indexes = new Map<string, Map<string, Record<string, unknown>>>();
  const entryOf = (kind: string, id: string): Record<string, unknown> | undefined => {
    let m = indexes.get(kind);
    if (m === undefined) { m = entryIndex(docs, kind); indexes.set(kind, m); }
    return m.get(id);
  };
  // who uses a definition: the base ruleset's users (what "all N users" means), and only this unit for its own clone
  const usersOf = (kind: SharedKind, id: string): string[] => (isOwnClone(id, unitId) ? [unitId] : [...(ws.baseCtx.users[kind].get(id) ?? [])]);
  const sources = cloneSources(active);
  const views: FieldViewLike[] = [];
  for (const slot of fieldSlotsOf(unitId, docs)) {
    const value = readPath(entryOf(slot.kind, slot.entry), slot.path);
    const t = trace.get(traceKey(slot.kind, slot.entry, slot.path));
    const from = t?.clonedFrom ?? sources.get(`${slot.kind}|${slot.entry}`) ?? null;
    views.push({
      row: slot.row.id, kind: slot.kind, entry: slot.entry, path: slot.path, via: viaOf(slot),
      base: t ? t.base : from !== null ? undefined : (value as OverlayJson | undefined),
      clonedFrom: from, steps: t ? [...t.steps] : [], result: t ? t.result : (value as OverlayJson | undefined),
      live: slot.row.liveHint, users: slot.def ? usersOf(slot.def.kind, slot.def.id) : [],
    });
  }
  const labels = new Map<string, string>(active === null ? [] : [[active.id, active.label]]);
  const groups: InspectorGroup[] = groupFieldViews(views).map((g) => {
    const sharedId = g.clonedFrom ?? g.entry;
    const sharedUsers = sharedId === null || g.kind === 'objects' ? 0 : (ws.baseCtx.users[g.kind as SharedKind]?.get(sharedId) ?? []).length;
    const paths = g.fields.map((f) => f.view.path);
    const scope = scopeOfGroup({ entry: g.entry, kind: g.kind, clonedFrom: g.clonedFrom, paths }, active, unitId, prefs);
    const fields = g.fields.map((f): InspectorField => {
      const provenance = provenanceOf(f.view, f.unit, labels);
      const target: EditTarget = {
        template: unitId, kind: f.view.kind as TuningKind, entry: f.view.entry, path: f.view.path, sites: g.sites, users: g.users, integer: f.integer,
        ...(g.siblings.length > 0 ? { siblings: g.siblings } : {}),
      };
      return {
        label: f.label, unit: f.unit, integer: f.integer, view: f.view, value: f.view.result, provenance,
        modified: provenance.changed, target, patch: active === null ? null : patchFor(active, f.view.kind, f.view.entry, f.view.path),
      };
    });
    return {
      key: g.key, title: g.title, kind: g.kind, entry: g.entry, clonedFrom: g.clonedFrom,
      shared: sharedId === null || g.kind === 'objects' ? null : { id: sharedId, users: sharedUsers }, scope, fields, sites: g.sites, siblings: g.siblings, users: g.users,
    };
  });
  const effCtx = applied === null ? ws.baseCtx : { ...ws.baseCtx, docs, objects };
  const special: InspectorSpecial[] = [];
  for (const column of MOD_COLUMNS.filter((c) => c.modOnly)) {
    const e = cellOf(effCtx, unitId, column);
    if (e === null) continue;
    const b = cellOf(ws.baseCtx, unitId, column);
    special.push({ column, value: e.value, base: b?.value ?? e.value, modified: b !== null && b.value !== e.value });
  }
  return { groups, special };
}

/** The `↻ next game` mark: a column the sim cannot change in a running game. */
export const isNextGame = (column: Pick<ModColumn, 'live'>): boolean => column.live === 'restart';

// ---------------------------------------------------------------------------------------------------------
// The exact change summary (Export screen, plan 7 item 53: deterministic, by unit: field old -> new)

export interface SummaryLine { label: string; from: string; to: string }
export interface SummaryGroup {
  /** The object the changes belong to, or null for a definition edited for all its users. */
  unit: string | null;
  title: string;
  lines: SummaryLine[];
}

const KIND_WORD: Record<string, string> = { weapons: 'Weapon', armors: 'Armour', locomotors: 'Locomotor', objects: 'Object' };

function fieldLabelOf(kind: string, path: string): { label: string; unit: string } {
  const steps = parsePath(path);
  const pattern = Array.isArray(steps) ? patternOf(steps) : path;
  if (kind === 'armors' && path.startsWith('damagePercent.')) return { label: `Damage taken: ${humanize(path.slice('damagePercent.'.length))}`, unit: '%' };
  const row = TUNABLE_FIELDS.find((r) => r.kind === kind && r.pathPattern === pattern);
  if (row !== undefined) return { label: row.label, unit: row.unit };
  const col = MOD_COLUMNS.find((c) => c.kind === kind && c.patterns.includes(pattern));
  if (col !== undefined) return { label: col.label, unit: col.unit };
  return { label: path, unit: '' };
}

/**
 * Every field the overlay changes, grouped by the unit it belongs to (its own fields and its clones' fields) or by the shared definition edited for all
 * users, as `label: base -> result`. Reference sets and clones are the plumbing of "only this unit" and are not lines of their own. Groups are in name order,
 * lines in patch order. Empty when the overlay does not apply.
 */
export function changeSummary(ws: ModWorkspace, overlay: OverlayV1 | null, nameOf: (id: string) => string): SummaryGroup[] {
  if (overlay === null || overlay.patches.length === 0) return [];
  const r = applyOverlays(ws.base, [overlay]);
  if (!r.ok) return [];
  const byShort = new Map<string, string>();
  for (const id of ws.baseCtx.objects.keys()) byShort.set(shortId(id), id);
  const clones = new Set(overlay.patches.filter((p) => p.op === 'clone').map((p) => p.entry));
  const groups = new Map<string, SummaryGroup>();
  const seen = new Set<string>();
  for (const p of overlay.patches) {
    if (p.op === 'clone') continue;
    const isRefSet = p.op === 'set' && p.kind === 'objects' && (typeof p.value === 'string' ? clones.has(p.value) : Array.isArray(p.value) && p.value.some((v) => typeof v === 'string' && clones.has(v)));
    if (isRefSet) continue;
    const key = traceKey(p.kind, p.entry, p.path);
    if (seen.has(key)) continue;
    seen.add(key);
    let unit: string | null;
    let title: string;
    if (p.kind === 'objects') { unit = p.entry; title = nameOf(p.entry); }
    else if (p.entry.startsWith('ov.') && p.entry.includes('_MOD_')) {
      unit = byShort.get(p.entry.slice(p.entry.lastIndexOf('_MOD_') + 5)) ?? null;
      title = unit === null ? p.entry : nameOf(unit);
    } else {
      unit = null;
      const users = (ws.baseCtx.users[p.kind as SharedKind]?.get(p.entry) ?? []).length;
      title = `${KIND_WORD[p.kind] ?? p.kind} ${bareId(p.entry)} (all ${users} users)`;
    }
    const gk = unit ?? `${p.kind}|${p.entry}`;
    const g = groups.get(gk) ?? { unit, title, lines: [] };
    groups.set(gk, g);
    const t = r.trace.get(key);
    const { label, unit: u } = fieldLabelOf(p.kind, p.path);
    const start = t === undefined ? undefined : t.base !== undefined ? t.base : t.steps[0]?.before;
    g.lines.push({ label, from: formatValue(start, u), to: formatValue(t?.result, u) });
  }
  return [...groups.values()].sort((a, b) => a.title.localeCompare(b.title));
}

/** The summary as plain text, one unit per paragraph (what Copy puts on the clipboard). */
export function summaryText(groups: readonly SummaryGroup[]): string {
  return groups.map((g) => [g.title, ...g.lines.map((l) => `  ${l.label}: ${l.from} -> ${l.to}`)].join('\n')).join('\n\n');
}

/** Which base sides the changed units belong to (the profile card's "focus") and how many units the mod changes. */
export function focusOf(changes: ReadonlyMap<string, UnitChange>, rows: readonly UnitRow[]): { sides: string[]; units: number } {
  const sides = new Set<string>();
  const side = new Map(rows.map((r) => [r.id, r.side]));
  for (const id of changes.keys()) { const s = side.get(id); if (s !== null && s !== undefined) sides.add(s); }
  return { sides: [...sides].sort(), units: changes.size };
}

// ---------------------------------------------------------------------------------------------------------
// Faction colours

/** Forge's side colours for Zero Hour, and the 2050 faction lights (WP4F-D2), keyed by the content set's side keys (`setup.sides[].key`), never by ids. */
export const SIDE_COLOURS: Readonly<Record<string, string>> = {
  usa: '#5b8fd6', china: '#e0554d', gla: '#cba15a',
  argent: '#6fd3ec', kiln: '#f2c443', fray: '#a9d05e', 'null-directive': '#e2463c',
};
export const NO_SIDE_COLOUR = '#8a93a3';

/**
 * The colour of each base side of the factions tree. A tree side is a faction's `baseSide` (or `side`); the content set names its sides by key and faction
 * id, so a tree side takes the colour of the first set side whose faction entry has that base side (or, with no faction entry, whose key is the side).
 */
export function sideColours(setSides: readonly { key: string; faction: string }[], factionDocs: readonly unknown[], palette: Readonly<Record<string, string>> = SIDE_COLOURS): Map<string, string> {
  const baseOf = new Map<string, string>();
  for (const f of factionDocs) {
    if (typeof f !== 'object' || f === null) continue;
    const e = f as { id?: unknown; baseSide?: unknown; side?: unknown };
    if (typeof e.id !== 'string') continue;
    baseOf.set(e.id, typeof e.baseSide === 'string' ? e.baseSide : typeof e.side === 'string' ? e.side : e.id);
  }
  const out = new Map<string, string>();
  for (const s of setSides) {
    const colour = palette[s.key];
    if (colour === undefined) continue;
    const tree = baseOf.get(s.faction) ?? s.key;
    if (!out.has(tree)) out.set(tree, colour);
  }
  return out;
}
