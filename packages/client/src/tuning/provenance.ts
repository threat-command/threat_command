// The per-field provenance view (Milestone 7 WP-B, plan 8): a field's trace (`OverlayTrace` of `applyOverlays`, as the worker's
// `tuning.describe` / `tuning.preview` return it per field) turned into what the panel draws: the base value, one line per overlay change
// in stack order, and the result, in ruleset units. The same trace `npm run overlay -- explain` prints (WP-A), so the two agree by
// construction. Pure, no DOM.

import { parsePath } from '@threat-command/packs';
import type { OverlayJson, OverlayTraceStep } from '@threat-command/packs';
import { catalogRow, humanize, titleFromVia, TUNING_GROUPS } from './catalog';
import type { RefSite, TuningGroupId } from './catalog';

/** The trace of one field as the worker returns it (`TuningFieldView` is structurally this, plus the field's address). */
export interface FieldTrace {
  base: OverlayJson | undefined;
  /** For a clone's field: the id it was copied from (then `base` is undefined). */
  clonedFrom?: string | null;
  steps: readonly OverlayTraceStep[];
  result: OverlayJson | undefined;
}

export interface ProvenanceStep {
  overlay: string;
  /** The overlay's label when the stack knows it, else its id. */
  label: string;
  patch: number;
  op: 'set' | 'add' | 'mul';
  /** `= 90`, `+ 25`, `x 1.15` */
  opText: string;
  before: string;
  after: string;
  rounded: boolean;
}

export interface Provenance {
  /** The value the field starts from: the base value, or for a clone the source's value at the clone. */
  start: string;
  /** `base`, or `clone` with the source id. */
  origin: { kind: 'base' } | { kind: 'clone'; from: string };
  steps: ProvenanceStep[];
  result: string;
  /** The result differs from where the field started. */
  changed: boolean;
}

const jsonEqual = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A number for display: at most three decimals, no trailing zeros, thousands unseparated (ids and costs read as typed). */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
}

/** A value with its unit (`$900`, `10 s`, `2000 ms`, `25%`, `30 /s`); a non-number as JSON; a missing value as an em dash. */
export function formatValue(v: OverlayJson | undefined, unit: string): string {
  if (v === undefined) return '—';
  if (typeof v !== 'number') return typeof v === 'string' ? v : JSON.stringify(v);
  const s = formatNumber(v);
  if (unit === '$') return `$${s}`;
  if (unit === '%') return `${s}%`;
  return unit === '' ? s : `${s} ${unit}`;
}

/** The op as the panel writes it: `= 90`, `+ 25`, `× 1.15` (the multiplier has no unit). */
export function opText(op: 'set' | 'add' | 'mul', value: OverlayJson, unit: string): string {
  if (op === 'mul') return `× ${typeof value === 'number' ? formatNumber(value) : JSON.stringify(value)}`;
  const v = formatValue(value, unit);
  return op === 'add' ? `+ ${v}` : `= ${v}`;
}

/** Turns a field's trace into display rows. `labels` maps overlay ids to labels (the stack's); `unit` is the catalogue row's. */
export function provenanceOf(t: FieldTrace, unit: string, labels: ReadonlyMap<string, string> = new Map()): Provenance {
  const first = t.steps[0];
  const from = t.clonedFrom ?? null;
  const startValue = t.base !== undefined ? t.base : first !== undefined ? first.before : t.result;
  const steps = t.steps.map((s): ProvenanceStep => ({
    overlay: s.overlay,
    label: labels.get(s.overlay) ?? s.overlay,
    patch: s.patch,
    op: s.op,
    opText: opText(s.op, s.value, unit),
    before: formatValue(s.before, unit),
    after: formatValue(s.after, unit),
    rounded: s.rounded === true,
  }));
  return {
    start: formatValue(startValue, unit),
    origin: from !== null && t.base === undefined ? { kind: 'clone', from } : { kind: 'base' },
    steps,
    result: formatValue(t.result, unit),
    changed: t.steps.length > 0 && !jsonEqual(startValue, t.result),
  };
}

/** The plain-text table of one field, the way `npm run overlay -- explain` lists it: base, each overlay's change, result. */
export function explainLines(name: string, p: Provenance): string[] {
  const head = p.origin.kind === 'clone' ? `cloned from ${p.origin.from} (${p.start})` : `base ${p.start}`;
  return [`${name}: ${head}`, ...p.steps.map((s) => `  ${s.label}: ${s.opText} -> ${s.after}${s.rounded ? ' (rounded)' : ''}`), `  result ${p.result}`];
}

/** A derived figure that helps read a value (plan 8, nice-to-have): shots per minute for a shot delay. Null when none applies. */
export function derivedOf(rowId: string, v: OverlayJson | undefined): string | null {
  if (typeof v !== 'number' || v <= 0) return null;
  if (rowId === 'weapon.delayBetweenShotsMs.max' || rowId === 'weapon.delayBetweenShotsMs.min') return `${formatNumber(60000 / v)}/min`;
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// Grouping a template's field views for display (the panel draws one block per group)

/** A field as the worker's `tuning.describe` / `tuning.preview` returns it (`TuningFieldView` of the game protocol). */
export interface FieldViewLike extends FieldTrace {
  row: string;
  kind: string;
  entry: string;
  path: string;
  via: string | null;
  live: 'live' | 'newObjects';
  users: string[];
}

export interface ViewGroup<V extends FieldViewLike = FieldViewLike> {
  /** Stable across stacks: the group id, then for a shared definition the kind and its ordinal among the template's definitions of that kind. */
  key: string;
  group: TuningGroupId;
  title: string;
  kind: string;
  /** The definition the fields live in (a shared id or the template's clone); null for the template's own fields. */
  entry: string | null;
  via: string | null;
  users: string[];
  clonedFrom: string | null;
  /** The liveness all rows share, or `mixed`. */
  live: 'live' | 'newObjects' | 'mixed';
  /** Each row shows `view` (the first definition's); `others` are the same row in the sibling definitions (movement: the other locomotors at the set). */
  fields: { view: V; label: string; unit: string; integer: boolean; core: boolean; others: V[] }[];
  /** The template's reference sites that name `entry` (from the reference rows), for "only this unit". */
  sites: RefSite[];
  /** Movement: the other locomotors the template holds at this set, edited together with `entry` (solar.io, 2026-10-19). Empty otherwise. */
  siblings: { entry: string; users: string[] }[];
}

/** Display label of a field: the catalogue's, or for armour the damage type. */
export function fieldLabel(v: Pick<FieldViewLike, 'row' | 'path'>): string {
  if (v.row === 'armor.damagePercent') return humanize(v.path.slice('damagePercent.'.length));
  return catalogRow(v.row)?.label ?? v.path;
}

const selectorValue = (path: string, key: string): string | null => {
  const steps = parsePath(path);
  if (!Array.isArray(steps)) return null;
  for (const st of steps) for (const sel of st.selectors) for (const p of sel) if (p.key === key) return p.value;
  return null;
};

/** Groups field views in catalogue order: cost, body, one group per weapon, armour and locomotor, vision. Reference rows become `sites`. */
export function groupFieldViews<V extends FieldViewLike>(views: readonly V[]): ViewGroup<V>[] {
  const refs = views.filter((v) => v.row.startsWith('ref.'));
  const groups: ViewGroup<V>[] = [];
  const ordinals = new Map<string, number>();
  for (const v of views) {
    if (v.row.startsWith('ref.')) continue;
    const row = catalogRow(v.row);
    const group = row?.group ?? 'cost';
    const shared = v.kind !== 'objects';
    // movement groups by locomotor set (every locomotor at the set is edited together); weapons and armours by definition
    const set = v.kind === 'locomotors' && v.via !== null ? (selectorValue(v.via.split(' -> ')[0] ?? '', 'set') ?? 'normal') : null;
    let g = groups.find((x) => x.group === group && (set !== null ? x.key === `${group}|locomotors|${set}` : shared ? x.entry === v.entry : true));
    if (g && set !== null && g.entry !== v.entry) {
      if (!g.siblings.some((x) => x.entry === v.entry)) g.siblings.push({ entry: v.entry, users: [...v.users] });
      const same = g.fields.find((f) => f.view.row === v.row && f.view.path === v.path);
      if (same) { same.others.push(v); continue; }
    }
    if (!g) {
      const n = shared ? (ordinals.get(v.kind) ?? 0) : 0;
      if (shared && set === null) ordinals.set(v.kind, n + 1);
      const sitePath = set !== null ? `locomotorSets[set=${set}].refs` : null;
      const sites: RefSite[] = shared
        ? refs.filter((r) => (sitePath === null || r.path === sitePath) && (r.result === v.entry || (Array.isArray(r.result) && r.result.includes(v.entry)))).map((r) => ({
          path: r.path,
          value: Array.isArray(r.result) ? r.result.filter((x): x is string => typeof x === 'string') : String(r.result),
          key: selectorValue(r.path, 'key') ?? selectorValue(r.path, 'set') ?? '',
          slot: selectorValue(r.path, 'slot'),
        }))
        : [];
      g = {
        key: set !== null ? `${group}|locomotors|${set}` : shared ? `${group}|${v.kind}|${n}` : group,
        group,
        title: shared ? titleFromVia(v.kind, v.via) : (TUNING_GROUPS.find((x) => x.id === group)?.label ?? group),
        kind: v.kind,
        entry: shared ? v.entry : null,
        via: v.via,
        users: [...v.users],
        clonedFrom: v.clonedFrom ?? null,
        live: v.live,
        fields: [],
        sites,
        siblings: [],
      };
      groups.push(g);
    }
    if (g.live !== v.live) g.live = 'mixed';
    g.fields.push({ view: v, label: fieldLabel(v), unit: row?.unit ?? '', integer: row?.integer ?? false, core: row?.core ?? true, others: [] });
  }
  // two fields of one row in a group (a template with two bodies): tell them apart by the component key
  for (const g of groups) {
    for (const f of g.fields) {
      if (g.fields.filter((x) => x.view.row === f.view.row).length < 2) continue;
      const m = /^components\[key=([^\]]*)\]/.exec(f.view.path);
      if (m) f.label = `${f.label} (${m[1]})`;
    }
  }
  const order = new Map(TUNING_GROUPS.map((x, i) => [x.id, i]));
  return groups.map((g, i) => ({ g, i })).sort((a, b) => (order.get(a.g.group) ?? 99) - (order.get(b.g.group) ?? 99) || a.i - b.i).map((x) => x.g);
}
