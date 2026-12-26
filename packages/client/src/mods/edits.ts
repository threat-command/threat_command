// The mod app's edits over the tuning model (plan docs/plans/mod-app.md 3.4 and 4): a typed cell, Forge's bulk edit, and every restore (a field, a unit, a
// faction, the whole game, Vanilla), each a pure function from one `gen.overlay/1` document to the next. The patch rules (one patch per field, a clone for
// "this unit only", clones nobody uses go away) are `tuning/model.ts`'s; nothing here re-implements them. Every edit is checked with `applyOverlays`
// before it is returned, so the grid never draws a ruleset the game would refuse.
//
// Pure, no DOM.

import { applyOverlays, roundHalfAway } from '@threat-command/packs';
import type { OverlayIssue, OverlayPatchV1, OverlayV1, RulesDocs } from '@threat-command/packs';
import { defUsesOf } from '../tuning/catalog';
import { DEFAULT_SCOPE, changeCount, cloneIdFor, edit, isOwnClone, isShared, reset } from '../tuning/model';
import type { EditOp, EditScope, EditTarget } from '../tuning/model';
import { cellOf, columnById, columnContext } from './columns';
import type { Cell, ColumnContext, ModColumn } from './columns';
import type { ModState } from './modState';

export { changeCount, DEFAULT_SCOPE };
export type { EditScope };

// ---------------------------------------------------------------------------------------------------------
// The workspace: the base ruleset and what is derived from it once

export interface ModWorkspace {
  /** The game's ruleset, never changed (principle 5). */
  base: RulesDocs;
  baseCtx: ColumnContext;
}

export const workspaceOf = (base: RulesDocs): ModWorkspace => ({ base, baseCtx: columnContext(base) });

export type Effective = { ok: true; docs: RulesDocs; ctx: ColumnContext; warnings: OverlayIssue[] } | { ok: false; message: string; issues: OverlayIssue[] };

/** First error of a failed apply as one line. */
export const issueText = (issues: readonly OverlayIssue[]): string => {
  const e = issues.find((i) => i.severity === 'error') ?? issues[0];
  return e === undefined ? 'the change does not apply' : `${e.code}${e.at ? ` at ${e.at}` : ''}: ${e.message}`;
};

/** The ruleset the grid draws: the base with `active` applied (the base itself when there is no overlay or it has no patches). */
export function effectiveOf(ws: ModWorkspace, active: OverlayV1 | null): Effective {
  if (active === null || active.patches.length === 0) return { ok: true, docs: ws.base, ctx: ws.baseCtx, warnings: [] };
  const r = applyOverlays(ws.base, [active]);
  if (!r.ok) return { ok: false, message: issueText(r.errors), issues: r.errors };
  return { ok: true, docs: r.rules, ctx: columnContext(r.rules), warnings: r.warnings };
}

export type EditFailure = { ok: false; message: string; issues: OverlayIssue[] };
/** `changed` is the number of fields whose patch the step made, changed or removed. */
export type EditOutcome = { ok: true; overlay: OverlayV1; changed: number } | EditFailure;

const fail = (message: string, issues: OverlayIssue[] = []): EditFailure => ({ ok: false, message, issues });

/** Refuses an overlay `applyOverlays` rejects (an edit that would produce `invalid-result`, `bad-value` and the like). */
function checked(ws: ModWorkspace, overlay: OverlayV1, changed: number): EditOutcome {
  if (overlay.patches.length === 0) return { ok: true, overlay, changed };
  const r = applyOverlays(ws.base, [overlay]);
  return r.ok ? { ok: true, overlay, changed } : fail(issueText(r.errors), r.errors);
}

const columnOf = (c: ModColumn | string): ModColumn | undefined => (typeof c === 'string' ? columnById(c) : c);

/** Where `edit` puts the patch of a target: the template's own field, the shared definition, or this template's clone of it. */
const landingEntry = (t: EditTarget, scope: EditScope): string => (t.kind === 'objects' ? t.entry : isShared(t) && scope === 'unit' ? cloneIdFor(t.entry, t.template) : t.entry);

const round2 = (x: number): number => Math.round(x * 100) / 100;
/** Integer fields round half away from zero (as `applyOverlays` does); other values to 2 decimals (as Forge does). */
const roundFor = (x: number, integer: boolean): number => (integer ? roundHalfAway(x) : round2(x));

// ---------------------------------------------------------------------------------------------------------
// One cell

/**
 * One typed edit of a unit's cell (inline cell or inspector field). Exact value, no rounding: an integer column refuses a fractional `set`. A `set` equal
 * to the unit's default value drops the field's patch instead of pinning the default (Forge's "unchanged is not a mod"); one equal to the current value
 * changes nothing. `scope` matters for a shared weapon or locomotor: `unit` (the default, M7-S1) clones it for this unit, `all` patches the shared id.
 */
export function editCell(ws: ModWorkspace, active: OverlayV1, unitId: string, column: ModColumn | string, value: number, op: EditOp = 'set', scope: EditScope = DEFAULT_SCOPE): EditOutcome {
  const col = columnOf(column);
  if (col === undefined) return fail(`unknown column ${String(column)}`);
  const eff = effectiveOf(ws, active);
  if (!eff.ok) return eff;
  const cell = cellOf(eff.ctx, unitId, col);
  if (cell === null) return fail(`this unit has no ${col.label.toLowerCase()}`);
  if (op === 'set' && cell.fields.every((f) => f.value === value)) return { ok: true, overlay: active, changed: 0 };
  if (op === 'set') {
    const baseCell = cellOf(ws.baseCtx, unitId, col);
    if (baseCell !== null && baseCell.fields.every((f) => f.value === value)) return resetField(ws, active, unitId, col);
  }
  let next = active;
  try {
    for (const f of cell.fields) next = edit(next, f.target, value, op, scope);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
  return checked(ws, next, cell.fields.length);
}

// ---------------------------------------------------------------------------------------------------------
// Bulk edit (Forge: add / subtract / multiply / set over the selected units, one undo step)

export const BULK_OPS = ['add', 'sub', 'mul', 'set'] as const;
export type BulkOpKind = (typeof BULK_OPS)[number];

/** One armed bulk card: a column and what to do to it. */
export interface BulkEdit { column: string; op: BulkOpKind; value: number }

export type BulkOutcome =
  | { ok: true; overlay: OverlayV1; /** units whose overlay changed */ changed: string[]; /** (unit, column) pairs left alone because the unit has no such field */ skipped: { unit: string; column: string }[] }
  | EditFailure;

/**
 * Applies the armed cards to the selected units as ONE new overlay. Every result is PINNED (solar.io, 2026-11-15, Q3): per unit and field the computed number is stored as a `set`,
 * never as a relative `mul`/`add` patch. A bulk x1.2 on a value of 100 stores 120 and the cell shows 120. The math starts from the value the grid shows (a second x1.2 on 120
 * stores 144). `sub` is `add` of the negative. Integer fields round half away from zero, other values to 2 decimals. An op that changes
 * nothing (`add 0`, `mul 1`) is skipped. The whole bulk is refused if `applyOverlays` rejects the result.
 */
export function bulkApply(ws: ModWorkspace, active: OverlayV1, unitIds: readonly string[], edits: readonly BulkEdit[], scope: EditScope = DEFAULT_SCOPE): BulkOutcome {
  const eff = effectiveOf(ws, active);
  if (!eff.ok) return eff;
  let next = active;
  const changed = new Set<string>();
  const skipped: { unit: string; column: string }[] = [];
  for (const be of edits) {
    const col = columnById(be.column);
    if (col === undefined) return fail(`unknown column ${be.column}`);
    if (!Number.isFinite(be.value)) return fail('enter a number');
    for (const unit of unitIds) {
      const cell = cellOf(eff.ctx, unit, col);
      if (cell === null) { skipped.push({ unit, column: col.id }); continue; }
      for (const f of cell.fields) {
        const before = next;
        const rel: { op: 'add' | 'mul'; v: number } | null = be.op === 'set' ? null : be.op === 'sub' ? { op: 'add', v: -be.value } : { op: be.op, v: be.value };
        try {
          if (rel === null) next = edit(next, f.target, roundFor(be.value, col.integer), 'set', scope);
          else if (rel.v === (rel.op === 'add' ? 0 : 1)) continue;
          else next = edit(next, f.target, roundFor(rel.op === 'add' ? f.value + rel.v : f.value * rel.v, col.integer), 'set', scope);
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
        if (next !== before) changed.add(unit);
      }
    }
  }
  const out = checked(ws, next, changed.size);
  return out.ok ? { ok: true, overlay: out.overlay, changed: [...changed], skipped } : out;
}

// ---------------------------------------------------------------------------------------------------------
// Restore to default

/** One field back to default: drops its patch (a clone left with no field patch goes, with the reference sets that pointed at it). */
export function resetField(ws: ModWorkspace, active: OverlayV1, unitId: string, column: ModColumn | string): EditOutcome {
  const col = columnOf(column);
  if (col === undefined) return fail(`unknown column ${String(column)}`);
  const eff = effectiveOf(ws, active);
  if (!eff.ok) return eff;
  const cell: Cell | null = cellOf(eff.ctx, unitId, col);
  if (cell === null) return fail(`this unit has no ${col.label.toLowerCase()}`);
  let next = active;
  for (const f of cell.fields) next = reset(next, f.target);
  return checked(ws, next, next.patches.length === active.patches.length ? 0 : cell.fields.length);
}

/** An edit on a definition other units use too ("all N users" scope): `resetUnit` leaves it unless the caller asks. */
export interface SharedEdit {
  kind: 'weapons' | 'armors' | 'locomotors';
  entry: string;
  /** Canonical paths with a patch. */
  paths: string[];
  /** How many objects use the definition (this unit included). */
  users: number;
}

const patchKey = (p: OverlayPatchV1): string => `${p.kind}|${p.entry}`;

/**
 * The patches of the active overlay on definitions this unit shares with others (a weapon, armour or locomotor edited with "all users" scope).
 * `resetUnit` keeps them unless listed in `shared`; the confirm dialog shows these ("Also reset Crusader Gun for all 3 users").
 */
export function sharedEditsOf(ws: ModWorkspace, active: OverlayV1, unitId: string): SharedEdit[] {
  const unit = ws.baseCtx.objects.get(unitId);
  if (unit === undefined) return [];
  const out: SharedEdit[] = [];
  for (const def of defUsesOf(unit)) {
    const users = (ws.baseCtx.users[def.kind].get(def.id) ?? []).length;
    if (users <= 1 || out.some((o) => o.kind === def.kind && o.entry === def.id)) continue;
    const paths = active.patches.filter((p) => p.op !== 'clone' && p.kind === def.kind && p.entry === def.id).map((p) => (p as { path: string }).path);
    if (paths.length > 0) out.push({ kind: def.kind, entry: def.id, paths, users });
  }
  return out;
}

/**
 * One unit back to default: drops every patch on the unit itself (its fields and its reference sets), every clone made for it (`ov.*_MOD_<unit>`) with the
 * patches on those clones, and the patches on definitions only this unit uses. Patches on a definition other units share are kept unless named in
 * `shared` (see `sharedEditsOf`). Other units' patches are never touched.
 */
export function resetUnit(ws: ModWorkspace, active: OverlayV1, unitId: string, shared: readonly Pick<SharedEdit, 'kind' | 'entry'>[] = []): OverlayV1 {
  const drop = new Set<string>(shared.map((s) => `${s.kind}|${s.entry}`));
  for (const p of active.patches) if (p.op === 'clone' && isOwnClone(p.entry, unitId)) drop.add(patchKey(p));
  const unit = ws.baseCtx.objects.get(unitId);
  if (unit !== undefined) {
    for (const def of defUsesOf(unit)) {
      const users = ws.baseCtx.users[def.kind].get(def.id) ?? [];
      if (users.every((u) => u === unitId)) drop.add(`${def.kind}|${def.id}`);
    }
  }
  const patches = active.patches.filter((p) => !(p.kind === 'objects' && p.entry === unitId && p.op !== 'clone') && !drop.has(patchKey(p)));
  return patches.length === active.patches.length ? active : { ...active, patches };
}

/** Every unit of a faction (or any list of units) back to default; shared definitions are left alone, as `resetUnit` does by default. */
export function resetFaction(ws: ModWorkspace, active: OverlayV1, unitIds: readonly string[]): OverlayV1 {
  return unitIds.reduce((overlay, id) => resetUnit(ws, overlay, id), active);
}

/** The whole game back to default: the active profile keeps its id and label, its patches become none. */
export const resetAll = (active: OverlayV1): OverlayV1 => (active.patches.length === 0 ? active : { ...active, patches: [] });

/** Play Vanilla: no active profile. The profiles are kept. */
export const useVanilla = (state: ModState): ModState => (state.active === null ? state : { ...state, active: null });

// ---------------------------------------------------------------------------------------------------------
// Undo / redo (whole documents, cheap)

export const UNDO_CAP = 200;

export interface UndoStack<T> { past: readonly T[]; present: T; future: readonly T[] }

export const createUndo = <T>(present: T): UndoStack<T> => ({ past: [], present, future: [] });
/** A new present; the redo list is cleared. The oldest step is dropped above `UNDO_CAP`. The same value pushes nothing. */
export function pushUndo<T>(s: UndoStack<T>, next: T): UndoStack<T> {
  if (Object.is(next, s.present)) return s;
  return { past: [...s.past, s.present].slice(-UNDO_CAP), present: next, future: [] };
}
export const canUndo = <T>(s: UndoStack<T>): boolean => s.past.length > 0;
export const canRedo = <T>(s: UndoStack<T>): boolean => s.future.length > 0;
export function undo<T>(s: UndoStack<T>): UndoStack<T> {
  const prev = s.past[s.past.length - 1];
  return prev === undefined ? s : { past: s.past.slice(0, -1), present: prev, future: [s.present, ...s.future] };
}
export function redo<T>(s: UndoStack<T>): UndoStack<T> {
  const nxt = s.future[0];
  return nxt === undefined ? s : { past: [...s.past, s.present], present: nxt, future: s.future.slice(1) };
}
