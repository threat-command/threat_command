// The mod app's grid columns (plan docs/plans/mod-app.md 3.3): Forge's one-number-per-unit view, built over the tuning catalogue (`tuning/catalog.ts`), not
// copied from it. A column is a catalogue row (or, for a field the in-game panel may not offer because it needs a restart, a `modOnly` row of this file) plus
// how a unit-level cell reaches it: the unit's own field, its first body component, its default-set primary weapon, or every locomotor of its `normal` set.
// `cellOf` turns (ruleset, unit, column) into the value and the `EditTarget`s `tuning/model.ts` edits, so every edit, reset and clone rule is the panel's.
//
// Engine names only (principle 2). Pure, no DOM.

import { formatPath, parsePath, selectorText } from '@threat-command/packs';
import type { OverlayLiveClass, PathStep, RulesDocs } from '@threat-command/packs';
import { catalogRow, defUsesOf, entryIndex, localUsersIndex, readPath } from '../tuning/catalog';
import type { DefUse, RefSite, SharedKind, TuningKind, UsersIndex } from '../tuning/catalog';
import type { EditTarget } from '../tuning/model';

export const COLUMN_GROUPS = [
  { id: 'build', label: 'Build & Resources' },
  { id: 'combat', label: 'Combat & Defense' },
  { id: 'movement', label: 'Movement' },
  { id: 'special', label: 'Special' },
] as const;
export type ColumnGroupId = (typeof COLUMN_GROUPS)[number]['id'];

/** How a unit-level cell reaches its field. */
export type ColumnReach = 'object' | 'body' | 'weapon' | 'locomotor';

export interface ModColumn {
  /** Stable id (stored in `settings.visible`). */
  id: string;
  group: ColumnGroupId;
  label: string;
  /** Display unit (`$`, `s`, `ms`, `/s`, `°/s`); '' for a plain number. */
  unit: string;
  reach: ColumnReach;
  /** The kind the value lives in. */
  kind: TuningKind;
  /** Field paths inside that entry in `patternOf` form (`cost.money`, `components[].config.maxHealth`). More than one: the cell edits all of them (shot delay: min and max). */
  patterns: readonly string[];
  /** Ruleset type is an integer: a typed value must be whole, `add` and `mul` round half away from zero. */
  integer: boolean;
  /** What the sim's registry says. Only `restart` columns are `modOnly`. */
  live: OverlayLiveClass;
  /** Not in the in-game panel's catalogue (the sim cannot change it in a running game): the mod app edits it before the compile. */
  modOnly: boolean;
  /** The catalogue rows the column is made of (empty for `modOnly`). */
  catalogRows: readonly string[];
  defaultVisible: boolean;
}

interface Spec {
  id: string; group: ColumnGroupId; label?: string; defaultVisible?: boolean;
  /** Catalogue-backed: the row ids (label, kind, pattern, unit, integer and liveness come from them). */
  rows?: readonly string[];
  /** `modOnly`: this file's own row. */
  own?: { reach: ColumnReach; kind: TuningKind; pattern: string; unit: string; integer: boolean; label: string };
}

/** Defines, in display order. The twelve `defaultVisible` ones are Forge's `DEFAULT_VISIBLE`. */
const SPECS: readonly Spec[] = [
  { id: 'cost', group: 'build', rows: ['cost.money'], defaultVisible: true },
  { id: 'buildTime', group: 'build', rows: ['cost.buildTimeSec'], defaultVisible: true },
  { id: 'power', group: 'build', defaultVisible: true, own: { reach: 'object', kind: 'objects', pattern: 'energy.production', unit: '', integer: true, label: 'Power' } },

  { id: 'maxHealth', group: 'combat', rows: ['body.maxHealth'], defaultVisible: true },
  { id: 'initialHealth', group: 'combat', rows: ['body.initialHealth'] },
  { id: 'damage', group: 'combat', rows: ['weapon.damage.primary'], defaultVisible: true },
  { id: 'damageRadius', group: 'combat', rows: ['weapon.damage.primaryRadius'] },
  { id: 'range', group: 'combat', rows: ['weapon.range'], defaultVisible: true },
  { id: 'shotDelay', group: 'combat', label: 'Shot delay', rows: ['weapon.delayBetweenShotsMs.min', 'weapon.delayBetweenShotsMs.max'], defaultVisible: true },
  { id: 'clipSize', group: 'combat', rows: ['weapon.clipSize'], defaultVisible: true },
  { id: 'reload', group: 'combat', rows: ['weapon.clipReloadMs'] },
  { id: 'projectileSpeed', group: 'combat', rows: ['weapon.projectileSpeed'] },
  { id: 'vision', group: 'combat', rows: ['vision.range'], defaultVisible: true },
  { id: 'shroudClear', group: 'combat', rows: ['vision.shroudClearRange'] },

  { id: 'speed', group: 'movement', rows: ['movement.speed'], defaultVisible: true },
  { id: 'speedDamaged', group: 'movement', rows: ['movement.speedDamaged'] },
  { id: 'turnRate', group: 'movement', rows: ['movement.turnRateDegPerSec'] },
  { id: 'acceleration', group: 'movement', rows: ['movement.acceleration'] },
  { id: 'braking', group: 'movement', rows: ['movement.braking'] },

  { id: 'maxSimultaneous', group: 'special', defaultVisible: true, own: { reach: 'object', kind: 'objects', pattern: 'maxSimultaneousOfType', unit: '', integer: true, label: 'Max simultaneous' } },
  { id: 'crushable', group: 'special', defaultVisible: true, own: { reach: 'object', kind: 'objects', pattern: 'crush.crushableLevel', unit: '', integer: true, label: 'Crushable level' } },
  { id: 'crusher', group: 'special', own: { reach: 'object', kind: 'objects', pattern: 'crush.crusherLevel', unit: '', integer: true, label: 'Crusher level' } },
  { id: 'transportSlots', group: 'special', own: { reach: 'object', kind: 'objects', pattern: 'transportSlots', unit: '', integer: true, label: 'Transport slots' } },
];

const reachOf = (kind: TuningKind, pattern: string): ColumnReach =>
  kind === 'weapons' ? 'weapon' : kind === 'locomotors' ? 'locomotor' : pattern.startsWith('components[]') ? 'body' : 'object';

/** The restart-only fields (`liveHint` of the catalogue has no `restart`): classified by the sim's registry in the columns test, which pins that these are `restart`. */
export const MOD_ONLY_LIVE: OverlayLiveClass = 'restart';

function build(spec: Spec): ModColumn {
  if (spec.own !== undefined) {
    const o = spec.own;
    return { id: spec.id, group: spec.group, label: o.label, unit: o.unit, reach: o.reach, kind: o.kind, patterns: [o.pattern], integer: o.integer, live: MOD_ONLY_LIVE, modOnly: true, catalogRows: [], defaultVisible: spec.defaultVisible === true };
  }
  const rows = (spec.rows ?? []).map((id) => {
    const r = catalogRow(id);
    if (r === undefined) throw new Error(`mods/columns: no catalogue row ${id}`);
    return r;
  });
  const first = rows[0];
  if (first === undefined) throw new Error(`mods/columns: ${spec.id} has no rows`);
  return {
    id: spec.id, group: spec.group, label: spec.label ?? first.label, unit: first.unit, reach: reachOf(first.kind, first.pathPattern), kind: first.kind,
    patterns: rows.map((r) => r.pathPattern), integer: first.integer, live: first.liveHint, modOnly: false, catalogRows: rows.map((r) => r.id), defaultVisible: spec.defaultVisible === true,
  };
}

/** Every column, in display order. */
export const MOD_COLUMNS: readonly ModColumn[] = SPECS.map(build);
export const columnById = (id: string): ModColumn | undefined => MOD_COLUMNS.find((c) => c.id === id);
/** The ids shown by default. */
export const DEFAULT_VISIBLE_COLUMNS: readonly string[] = MOD_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.id);

// ---------------------------------------------------------------------------------------------------------
// Cells

type Entry = Record<string, unknown>;
const isRecord = (v: unknown): v is Entry => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** What `cellOf` needs about one ruleset: the objects by id and who uses each shared definition. Build it once per ruleset (`columnContext`). */
export interface ColumnContext {
  docs: RulesDocs;
  objects: ReadonlyMap<string, Entry>;
  weapons: ReadonlyMap<string, Entry>;
  locomotors: ReadonlyMap<string, Entry>;
  users: UsersIndex;
}

export function columnContext(docs: RulesDocs): ColumnContext {
  return { docs, objects: entryIndex(docs, 'objects'), weapons: entryIndex(docs, 'weapons'), locomotors: entryIndex(docs, 'locomotors'), users: localUsersIndex(docs) };
}

/** One editable field of a cell: its current value and the target `tuning/model.ts` edits. */
export interface CellField {
  /** Canonical path inside the entry the target names. */
  path: string;
  value: number;
  target: EditTarget;
}

/** A unit's cell in one column: the displayed value (the first field's) and every field one edit changes. */
export interface Cell {
  value: number;
  fields: readonly CellField[];
}

const BODY_PREFIX = 'components[].config.';
// The grid asks for every cell of every row on each change (2,114 objects x 23 columns on Zero Hour with "Show every object"): the canonical paths, their
// parsed steps and each entry's definition uses are memoised. The rulesets are never mutated (copy-on-write), so an entry object's uses cannot change.
const canonicalMemo = new Map<string, string>();
const canonical = (pattern: string, bodyKey = ''): string => {
  const key = `${pattern}|${bodyKey}`;
  const hit = canonicalMemo.get(key);
  if (hit !== undefined) return hit;
  let out: string;
  if (pattern.startsWith(BODY_PREFIX)) out = `components${selectorText([['key', bodyKey]])}.config.${pattern.slice(BODY_PREFIX.length)}`;
  else {
    const steps = parsePath(pattern);
    if (!Array.isArray(steps)) throw new Error(`mods/columns: bad pattern ${pattern}`);
    out = formatPath(steps);
  }
  canonicalMemo.set(key, out);
  return out;
};
const stepsMemo = new Map<string, readonly PathStep[]>();
/** `readPath` over a canonical path parsed once. */
const read = (entry: unknown, path: string): ReturnType<typeof readPath> => {
  let steps = stepsMemo.get(path);
  if (steps === undefined) {
    const parsed = parsePath(path);
    if (!Array.isArray(parsed)) return undefined;
    steps = parsed;
    stepsMemo.set(path, steps);
  }
  return readPath(entry, steps);
};
const usesMemo = new WeakMap<object, DefUse[]>();
const usesOf = (unit: Entry): DefUse[] => {
  let d = usesMemo.get(unit);
  if (d === undefined) { d = defUsesOf(unit); usesMemo.set(unit, d); }
  return d;
};

/** The unit's first body component (`body.*` types, in module order): its key, or null. */
function bodyKeyOf(unit: Entry): string | null {
  const list = Array.isArray(unit.components) ? unit.components : [];
  for (const c of list) if (isRecord(c) && str(c.type).startsWith('body.') && isRecord(c.config)) return str(c.key);
  return null;
}

const sharedKind = (kind: TuningKind): SharedKind => kind as SharedKind;

/**
 * The cell of `unitId` in `column` over the ruleset in `ctx` (the EFFECTIVE ruleset, after the active mod, so a unit's weapon is the clone its set names).
 * Null when the unit does not have the field: no object, no weapon in the default set's primary slot, no locomotor at `normal`, no body.
 */
export function cellOf(ctx: ColumnContext, unitId: string, column: ModColumn): Cell | null {
  const unit = ctx.objects.get(unitId);
  if (unit === undefined) return null;
  const template = unitId;
  if (column.reach === 'object' || column.reach === 'body') {
    const bodyKey = column.reach === 'body' ? bodyKeyOf(unit) : '';
    if (bodyKey === null) return null;
    const fields: CellField[] = [];
    for (const pattern of column.patterns) {
      const path = canonical(pattern, bodyKey ?? '');
      const v = read(unit, path);
      if (typeof v !== 'number') return null;
      fields.push({ path, value: v, target: { template, kind: 'objects', entry: unitId, path, sites: [], users: [], integer: column.integer } });
    }
    return fields[0] === undefined ? null : { value: fields[0].value, fields };
  }
  const defs = usesOf(unit);
  if (column.reach === 'weapon') {
    const def = defs.find((d) => d.kind === 'weapons' && d.sites.some((s) => s.key === '' && s.slot === 'primary'));
    const weapon = def === undefined ? undefined : ctx.weapons.get(def.id);
    if (def === undefined || weapon === undefined) return null;
    const fields: CellField[] = [];
    for (const pattern of column.patterns) {
      const path = canonical(pattern);
      const v = read(weapon, path);
      if (typeof v !== 'number') return null;
      fields.push({ path, value: v, target: { template, kind: 'weapons', entry: def.id, path, sites: def.sites, users: ctx.users.weapons.get(def.id) ?? [], integer: column.integer } });
    }
    return fields[0] === undefined ? null : { value: fields[0].value, fields };
  }
  // locomotor: every locomotor of the `normal` set, edited together (decisions 2026-10-19 "Every locomotor is supported and edited")
  const normal: DefUse[] = defs.filter((d): d is DefUse => d.kind === 'locomotors' && d.sites.some((s) => s.key === 'normal'));
  const first = normal[0];
  const firstEntry = first === undefined ? undefined : ctx.locomotors.get(first.id);
  if (first === undefined || firstEntry === undefined) return null;
  const site: RefSite = first.sites[0] as RefSite;
  const fields: CellField[] = [];
  for (const pattern of column.patterns) {
    const path = canonical(pattern);
    const v = read(firstEntry, path);
    if (typeof v !== 'number') return null;
    const siblings = normal.slice(1).filter((d) => typeof read(ctx.locomotors.get(d.id), path) === 'number').map((d) => ({ entry: d.id, users: ctx.users.locomotors.get(d.id) ?? [] }));
    fields.push({ path, value: v, target: { template, kind: sharedKind('locomotors'), entry: first.id, path, sites: [site], users: ctx.users.locomotors.get(first.id) ?? [], integer: column.integer, ...(siblings.length > 0 ? { siblings } : {}) } });
  }
  return fields[0] === undefined ? null : { value: fields[0].value, fields };
}
