// The tuning panel's edit model (Milestone 7 WP-B, plan 9.2): turns one edit of one field into the active overlay (`gen.overlay/1`). Pure, no DOM.
//
// Rules:
// - One patch per (kind, entry, path) in the active overlay: a second edit replaces the patch in place, a reset removes it (the panel never
//   writes `repeated-path`).
// - A field of a SHARED definition (a weapon, armour or locomotor with more than one user) is edited for "this unit only" by default
//   (decision M7-S1, plan 9.1 item 5): the model emits `clone ov.<From>_MOD_<Object> from <From>`, then a `set` of every reference site of the
//   template that names the definition, then the field patch, in that order and idempotently. Scope "all users" patches the shared id.
// - Clone ids are `ov.<FromName>_MOD_<ObjectName>` (`OVERLAY_CLONE_PREFIX`, `OVERLAY_CLONE_INFIX`), the id the Forge exporter writes for the
//   same intent, so the two editors stack (`clone-reused`).
// - A reset that leaves a clone with no patch removes the clone and its reference sets, so the unit goes back to the shared definition.
// - Movement edits every locomotor the template holds at that set (solar.io, decisions 2026-10-19 "Every locomotor is supported and edited"): the
//   other locomotors at the set are the target's `siblings`, and one edit patches (or clones) each of them, with one `set` of the refs list.

import { OVERLAY_CLONE_INFIX, OVERLAY_CLONE_PREFIX, OVERLAY_SCHEMA } from '@threat-command/packs';
import type { OverlayJson, OverlayPatchV1, OverlayV1 } from '@threat-command/packs';
import { shortId } from './catalog';
import type { RefSite, SharedKind, TuningKind } from './catalog';

export type EditOp = 'set' | 'add' | 'mul';
/** `unit`: only the selected template (a clone); `all`: every user of the shared definition. */
export type EditScope = 'unit' | 'all';
/** M7-S1: an edit to a shared definition changes the selected unit only. */
export const DEFAULT_SCOPE: EditScope = 'unit';

/** Where an edited value lives and how the template reaches it (built by the panel from a `tuning.describe` answer). */
export interface EditTarget {
  /** The template being tuned (`pk.AmericaTankCrusader`). */
  template: string;
  /** Where the value lives in the effective ruleset (after the stack): the template itself, a shared id, or a clone. */
  kind: TuningKind;
  entry: string;
  /** Canonical path (`formatPath`). */
  path: string;
  /** The template's reference sites that name `entry` (empty for the template's own fields). */
  sites: readonly RefSite[];
  /** The objects that use `entry` (empty for the template's own fields). */
  users: readonly string[];
  /** The ruleset type is an integer (`cost.money`, `clipSize`, `*Ms`). */
  integer?: boolean;
  /** Movement: the other locomotors at the same set, edited with this one (each with its own users). */
  siblings?: readonly { entry: string; users: readonly string[] }[];
}

/** `ov.<FromName>_MOD_<ObjectName>`. */
export const cloneIdFor = (from: string, template: string): string => `${OVERLAY_CLONE_PREFIX}${shortId(from)}${OVERLAY_CLONE_INFIX}${shortId(template)}`;

/** True when `entry` is the template's own copy (`ov.*_MOD_<Object>`): edits patch it directly. */
export const isOwnClone = (entry: string, template: string): boolean => entry.startsWith(OVERLAY_CLONE_PREFIX) && entry.endsWith(`${OVERLAY_CLONE_INFIX}${shortId(template)}`);

/** A field of a definition other objects use too: the scope switch applies. */
export const isShared = (t: Pick<EditTarget, 'kind' | 'entry' | 'template' | 'users'>): boolean =>
  t.kind !== 'objects' && !isOwnClone(t.entry, t.template) && t.users.filter((u) => u !== t.template).length > 0;

/** A new, empty overlay of the panel (`source.tool` `game-panel`). */
export function newOverlay(id: string, label: string, pack: string, schema: string, now: () => string = () => new Date().toISOString()): OverlayV1 {
  return { schema: OVERLAY_SCHEMA, id, label, targets: { pack, schema }, source: { tool: 'game-panel', ref: null, exportedAt: now() }, patches: [] };
}

const sameField = (p: OverlayPatchV1, kind: string, entry: string, path: string): boolean => p.op !== 'clone' && p.kind === kind && p.entry === entry && p.path === path;

/** The active overlay's patch for a field (to fill the panel's input and op), or null. */
export function patchFor(active: OverlayV1 | null, kind: string, entry: string, path: string): Extract<OverlayPatchV1, { op: EditOp }> | null {
  const p = active?.patches.find((q) => sameField(q, kind, entry, path));
  return (p as Extract<OverlayPatchV1, { op: EditOp }> | undefined) ?? null;
}

function checkValue(value: number, op: EditOp, integer: boolean): void {
  if (!Number.isFinite(value)) throw new RangeError('enter a number');
  if (op === 'set' && integer && !Number.isInteger(value)) throw new RangeError('this field takes whole numbers');
}

/** Replaces the patch on the same (kind, entry, path) in place, or appends it. */
function upsert(patches: readonly OverlayPatchV1[], next: OverlayPatchV1): OverlayPatchV1[] {
  if (next.op === 'clone') return patches.some((p) => p.op === 'clone' && p.kind === next.kind && p.entry === next.entry) ? [...patches] : [...patches, next];
  const i = patches.findIndex((p) => sameField(p, next.kind, next.entry, next.path));
  if (i < 0) return [...patches, next];
  const out = [...patches];
  out[i] = next;
  return out;
}

const fieldPatch = (op: EditOp, kind: TuningKind, entry: string, path: string, value: number): OverlayPatchV1 => ({ op, kind, entry, path, value });

/** The `set` that points one reference site at the clones in `to` (from id -> clone id); a list keeps its other items and its order. */
function refSet(template: string, site: RefSite, to: ReadonlyMap<string, string>): OverlayPatchV1 {
  const value: OverlayJson = typeof site.value === 'string' ? (to.get(site.value) ?? site.value) : site.value.map((r) => to.get(r) ?? r);
  return { op: 'set', kind: 'objects', entry: template, path: site.path, value };
}

/** The target's entry and its siblings, each as an edit target of its own. */
const targetsOf = <T extends Pick<EditTarget, 'entry' | 'users' | 'siblings'>>(t: T): T[] => [t, ...(t.siblings ?? []).map((s) => ({ ...t, entry: s.entry, users: s.users }))];

/**
 * One edit. Returns the new active overlay (the input is never changed). `scope` matters only for a shared definition: `unit` (the default)
 * clones it for this template; `all` patches the shared id. A field of the template's own clone, or of a definition only this template uses,
 * is patched where it lives. Siblings (the other locomotors at a set) get the same edit. Order in the overlay: clones, then reference sets,
 * then the field patches.
 */
export function edit(active: OverlayV1, target: EditTarget, value: number, op: EditOp = 'set', scope: EditScope = DEFAULT_SCOPE): OverlayV1 {
  checkValue(value, op, target.integer === true);
  let patches: OverlayPatchV1[] = [...active.patches];
  if (target.kind === 'objects') return { ...active, patches: upsert(patches, fieldPatch(op, target.kind, target.entry, target.path, value)) };
  const kind = target.kind as SharedKind;
  const clones = new Map<string, string>();
  const where: string[] = [];
  for (const t of targetsOf(target)) {
    if (isShared(t) && scope === 'unit') {
      const clone = cloneIdFor(t.entry, t.template);
      clones.set(t.entry, clone);
      patches = upsert(patches, { op: 'clone', kind, entry: clone, from: t.entry });
      where.push(clone);
    } else {
      where.push(t.entry);
    }
  }
  if (clones.size > 0) for (const site of target.sites) patches = upsert(patches, refSet(target.template, site, clones));
  for (const entry of where) patches = upsert(patches, fieldPatch(op, kind, entry, target.path, value));
  return { ...active, patches };
}

/** Removes the active overlay's patch for the field; a clone left with no field patch goes too, with the reference sets that pointed at it. */
export function reset(active: OverlayV1, target: Pick<EditTarget, 'kind' | 'entry' | 'path' | 'template' | 'siblings'>): OverlayV1 {
  const entries = new Set<string>();
  for (const e of [target.entry, ...(target.siblings ?? []).map((x) => x.entry)]) {
    entries.add(e);
    if (target.kind !== 'objects' && !isOwnClone(e, target.template)) entries.add(cloneIdFor(e, target.template));
  }
  const patches = active.patches.filter((p) => !(p.op !== 'clone' && p.kind === target.kind && entries.has(p.entry) && p.path === target.path));
  return { ...active, patches: dropUnusedClones(patches) };
}

/**
 * Removes clones (made by this overlay) that no longer carry a field patch, and points the reference `set`s that name them back at what they were
 * cloned from; a reference `set` left with no clone in it is dropped (it would only restate the base).
 */
function dropUnusedClones(patches: readonly OverlayPatchV1[]): OverlayPatchV1[] {
  const unused = patches.filter((c): c is Extract<OverlayPatchV1, { op: 'clone' }> => c.op === 'clone' && !patches.some((p) => p.op !== 'clone' && p.kind === c.kind && p.entry === c.entry));
  if (unused.length === 0) return [...patches];
  const back = new Map(unused.map((c) => [c.entry, c.from]));
  const live = new Set(patches.filter((c) => c.op === 'clone' && !back.has(c.entry)).map((c) => c.entry));
  return patches.flatMap((p): OverlayPatchV1[] => {
    if (p.op === 'clone') return back.has(p.entry) ? [] : [p];
    if (p.op === 'set' && p.kind === 'objects') {
      if (typeof p.value === 'string' && back.has(p.value)) return [];
      if (Array.isArray(p.value) && p.value.some((v) => typeof v === 'string' && back.has(v))) {
        const list = p.value.map((v) => (typeof v === 'string' ? (back.get(v) ?? v) : v));
        return list.some((v) => typeof v === 'string' && live.has(v)) ? [{ ...p, value: list }] : [];
      }
    }
    return [p];
  });
}

/**
 * Moves this template's edits of one definition between scopes. `unit` -> `all`: the field patches on the template's clone move to the
 * definition it was cloned from (when the clone was made by this overlay), and the clone and its reference sets go. `all` -> `unit`: the
 * field patches on the shared id (for the given paths) move onto a clone for this template. Returns the overlay unchanged when there is
 * nothing to move.
 */
export function rescope(active: OverlayV1, target: Pick<EditTarget, 'kind' | 'entry' | 'template' | 'sites' | 'users' | 'siblings'>, scope: EditScope, paths: readonly string[]): OverlayV1 {
  if (target.kind === 'objects') return active;
  const kind = target.kind as SharedKind;
  const all = targetsOf(target);
  if (scope === 'all') {
    // each of this unit's own copies that THIS overlay made goes back to its source, with its field patches
    const mine = all.map((t) => active.patches.find((p): p is Extract<OverlayPatchV1, { op: 'clone' }> => p.op === 'clone' && p.kind === kind && p.entry === t.entry && isOwnClone(t.entry, t.template)))
      .filter((c): c is Extract<OverlayPatchV1, { op: 'clone' }> => c !== undefined);
    if (mine.length === 0) return active; // the copies came from a lower overlay: this overlay cannot undo them
    const back = new Map(mine.map((c) => [c.entry, c.from]));
    const moved = active.patches.flatMap((p): OverlayPatchV1[] => {
      if (p.op === 'clone') return back.has(p.entry) ? [] : [p];
      if (p.kind === kind && back.has(p.entry)) return [{ ...p, entry: back.get(p.entry) as string } as OverlayPatchV1];
      if (p.op === 'set' && p.kind === 'objects' && p.entry === target.template) {
        if (typeof p.value === 'string' && back.has(p.value)) return [];
        if (Array.isArray(p.value) && p.value.some((v) => typeof v === 'string' && back.has(v))) {
          const list = p.value.map((v) => (typeof v === 'string' ? (back.get(v) ?? v) : v));
          return list.some((v) => typeof v === 'string' && v.startsWith(OVERLAY_CLONE_PREFIX)) ? [{ ...p, value: list }] : [];
        }
      }
      return [p];
    });
    // one patch per field: a source that already had the same field patched keeps the moved (later) one
    const seen = new Set<string>();
    const deduped = moved.reverse().filter((p) => {
      if (p.op === 'clone') return true;
      const k = `${p.kind}|${p.entry}|${p.path}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).reverse();
    return { ...active, patches: deduped };
  }
  if (!all.some((t) => isShared(t))) return active;
  const entries = new Set(all.map((t) => t.entry));
  const onShared = active.patches.filter((p): p is Extract<OverlayPatchV1, { op: EditOp }> => p.op !== 'clone' && p.kind === kind && entries.has(p.entry) && paths.includes(p.path));
  if (onShared.length === 0) return active;
  let next: OverlayV1 = { ...active, patches: active.patches.filter((p) => !onShared.includes(p as never)) };
  const done = new Set<string>();
  for (const p of onShared) {
    if (done.has(p.path)) continue; // siblings carry the same edit: one re-edit covers them all
    done.add(p.path);
    next = edit(next, { ...target, kind, path: p.path }, p.value as number, p.op, 'unit');
  }
  return next;
}

/** How many field changes an overlay makes (clones and reference sets are the plumbing of "only this unit", not changes of their own). */
export function changeCount(overlay: OverlayV1): number {
  const clones = new Set(overlay.patches.filter((p) => p.op === 'clone').map((p) => p.entry));
  return overlay.patches.filter((p) => p.op !== 'clone' && !(p.op === 'set' && p.kind === 'objects' && (typeof p.value === 'string' ? clones.has(p.value) : Array.isArray(p.value) && p.value.some((v) => typeof v === 'string' && clones.has(v))))).length;
}

/** `owner-crusader-buff` from `Owner crusader buff!`: a valid overlay id (`OVERLAY_ID_PATTERN`), or '' when nothing usable is left. */
export function slugId(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/, '');
}
