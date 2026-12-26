// The mod app's controller: one game's mod state, the commands the screens call, undo and redo, the derived view (effective ruleset, rows, what each unit's
// restore would change, broken changes, base changes), and saving through the store (plan docs/plans/mod-app.md 3.4 to 3.7, 4 and WP-E). Every rule of an
// edit or a restore is the model's (`@threat-command/client/mods`, `@threat-command/client/tuning/model`); this file only sequences them, records History and saves.
import {
  activeProfile, addProfile, brokenReport, buildUnitRows, bulkApply, canRedo, canUndo, changeCount, columnById, createUndo, deleteProfile, displayName, dropBroken,
  duplicateProfile, editCell, effectiveOf, importProfile, profileOf, pushUndo, recordStep, redo, renameProfile, resetAll, resetFaction, resetField, resetUnit, restoreEntry,
  setActive, toggleFavorite, undo, unitChanges, useVanilla, withOverlay,
} from '@threat-command/client/mods/index';
import type {
  BrokenReport, BulkEdit, Effective, InspectorField, InspectorGroup, ModHistoryEntry, ModProfile, ModSettings, ModState, ModStore, ModWorkspace, SaveResult, SharedEdit,
  Step, UndoStack, UnitChange, UnitRow,
} from '@threat-command/client/mods/index';
import { edit, reset, rescope } from '@threat-command/client/tuning/model';
import type { EditScope } from '@threat-command/client/tuning/model';
import { baseChangedWarnings } from '@threat-command/sim';
import type { OverlayIssue, OverlayV1 } from '@threat-command/packs';

/** What the page knows about the game it edits. */
export interface GameMeta {
  /** The content set id (`?game=`). */
  id: string;
  /** The game's name as the mod app writes it. */
  label: string;
  /** `layout.rules`: every overlay's `targets.pack`. */
  rulesPack: string;
  /** `^<major>` of the loaded ruleset. */
  schema: string;
  /** The compiled base's hash (`madeAgainst.contentHash`). */
  contentHash: string;
  /** The content set's sides (key and faction id), in order. */
  sides: readonly { key: string; faction: string }[];
  /** The roster's object ids, or null for every object. */
  roster: readonly string[] | null;
}

export type Result = { ok: true; message?: string } | { ok: false; message: string };
export type SaveStatus =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; via: 'dev' | 'browser' }
  | { kind: 'conflict'; current: ModState | null; elsewhere: boolean }
  | { kind: 'unavailable'; message: string }
  | { kind: 'refused'; message: string }
  | { kind: 'readonly'; message: string };

/**
 * What undo and redo move between: which profile plays, and the profiles themselves (History, favourites and settings are not undone). `step` is the History
 * line of the step that made it, so an undo is written to History as "Undo: <that step>".
 */
interface Snapshot { active: string | null; profiles: ModProfile[]; step?: { kind: ModHistoryEntry['kind']; title: string } }
const snapshotOf = (s: ModState, step?: Snapshot['step']): Snapshot => ({ active: s.active, profiles: s.profiles, ...(step ? { step } : {}) });

export interface ChannelLike { postMessage(m: unknown): void; addEventListener(t: 'message', l: (e: MessageEvent) => void): void; close(): void }

export interface SessionDeps {
  now?: () => string;
  /** `BroadcastChannel('gen.mods')`, or null (tests, no channel support). */
  channel?: ChannelLike | null;
  /** Asks the browser to keep storage (after the first browser save). */
  persist?: () => Promise<boolean>;
  /** The store could not read what it holds: the page shows it and saves nothing. */
  readonlyReason?: string | null;
}

const OK_REPORT: BrokenReport = { ok: true, broken: [], document: [] };
export const MODS_CHANNEL = 'gen.mods';

export class ModSession {
  state: ModState;
  status: SaveStatus = { kind: 'idle' };
  /** The profile the game plays (null: Vanilla). */
  active: OverlayV1 | null = null;
  eff: Effective;
  rows: UnitRow[] = [];
  rowById = new Map<string, UnitRow>();
  changes = new Map<string, UnitChange>();
  changed = new Set<string>();
  broken: BrokenReport = OK_REPORT;
  baseChanged: OverlayIssue[] = [];
  /** Who an inspector edit of a shared definition goes to, per `kind|definition` (this session only; the default is this unit). */
  readonly scopePrefs = new Map<string, EditScope>();

  private undoStack: UndoStack<Snapshot>;
  private readonly listeners = new Set<() => void>();
  private savedRev: number;
  private inFlight = false;
  private dirty = false;
  private persisted = false;
  private derivedFor: { overlay: OverlayV1 | null; allObjects: boolean } | null = null;
  private readonly now: () => string;
  private readonly channel: ChannelLike | null;

  constructor(readonly meta: GameMeta, readonly ws: ModWorkspace, readonly labels: ReadonlyMap<string, string>, private readonly store: ModStore, initial: ModState, private readonly deps: SessionDeps = {}) {
    this.state = initial;
    this.savedRev = initial.rev;
    this.undoStack = createUndo(snapshotOf(initial));
    this.now = deps.now ?? (() => new Date().toISOString());
    this.channel = deps.channel ?? null;
    this.eff = { ok: true, docs: ws.base, ctx: ws.baseCtx, warnings: [] };
    if (deps.readonlyReason) this.status = { kind: 'readonly', message: deps.readonlyReason };
    this.channel?.addEventListener('message', (e) => {
      const m = e.data as { game?: unknown; rev?: unknown; from?: unknown };
      if (m.game !== meta.id || typeof m.rev !== 'number' || m.from === this.id) return;
      if (m.rev > this.savedRev && this.status.kind !== 'conflict') { this.status = { kind: 'conflict', current: null, elsewhere: true }; this.emit(); }
    });
    this.derive();
  }

  /** This tab's id on the channel (its own messages are ignored). */
  private readonly id = Math.random().toString(36).slice(2);

  on(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit(): void { for (const fn of [...this.listeners]) fn(); }

  get settings(): ModSettings { return this.state.settings; }
  /** Field changes the active profile makes (the header's "N modified"). */
  get modifiedCount(): number { return this.active === null ? 0 : changeCount(this.active); }
  get canUndo(): boolean { return canUndo(this.undoStack); }
  get canRedo(): boolean { return canRedo(this.undoStack); }
  get undoDepth(): number { return this.undoStack.past.length; }
  get profiles(): readonly ModProfile[] { return this.state.profiles; }
  nameOf = (id: string): string => this.rowById.get(id)?.name ?? displayName(id, this.labels);

  // ── derived view ──────────────────────────────────────────────────────────────────────────────────────

  private derive(force = false): void {
    const p = activeProfile(this.state);
    const overlay = p?.overlay ?? null;
    const allObjects = this.state.settings.allObjects;
    if (!force && this.derivedFor !== null && this.derivedFor.overlay === overlay && this.derivedFor.allObjects === allObjects) return;
    this.derivedFor = { overlay, allObjects };
    this.active = overlay;
    this.broken = overlay === null ? OK_REPORT : brokenReport(this.ws, overlay);
    // a profile that no longer applies is drawn over the base (its report says why) until its broken changes are dropped
    this.eff = effectiveOf(this.ws, this.broken.ok ? overlay : null);
    const effCtx = this.eff.ok ? this.eff.ctx : this.ws.baseCtx;
    this.rows = buildUnitRows({ effective: effCtx, base: this.ws.baseCtx, roster: this.meta.roster, allObjects, labels: this.labels });
    this.rowById = new Map(this.rows.map((r) => [r.id, r]));
    this.changes = this.broken.ok ? unitChanges(this.ws, overlay) : new Map();
    this.changed = new Set(this.changes.keys());
    this.baseChanged = overlay === null ? [] : baseChangedWarnings([overlay], this.meta.contentHash);
  }

  // ── committing ────────────────────────────────────────────────────────────────────────────────────────

  private commit(next: ModState, o: { step?: Step; undoable?: boolean } = {}): void {
    let s = next;
    if (o.step) s = recordStep(s, o.step, this.now());
    const last = s.history.length > this.state.history.length ? s.history[s.history.length - 1] : undefined;
    if (o.undoable !== false && (s.active !== this.state.active || s.profiles !== this.state.profiles)) this.undoStack = pushUndo(this.undoStack, snapshotOf(s, last ? { kind: last.kind, title: last.title } : undefined));
    this.state = s;
    this.derive();
    this.emit();
    void this.flush();
  }

  /** The overlay edits go to; Vanilla starts a new profile (`<game> mod`), made active, in the state returned (not committed yet). */
  private ensureActive(): { state: ModState; overlay: OverlayV1; created: boolean } {
    const p = activeProfile(this.state);
    if (p !== null) return { state: this.state, overlay: p.overlay, created: false };
    const now = this.now();
    let s = addProfile(this.state, `${this.meta.label} mod`, this.meta.rulesPack, this.meta.schema, now);
    const made = activeProfile(s) as ModProfile;
    const overlay: OverlayV1 = { ...made.overlay, madeAgainst: { contentHash: this.meta.contentHash } };
    s = withOverlay(s, overlay, now);
    return { state: s, overlay, created: true };
  }

  private applyEdit(base: { state: ModState; overlay: OverlayV1; created: boolean }, next: OverlayV1, step: Omit<Step, 'profile' | 'overlay'>): Result {
    if (next === base.overlay && !base.created) return { ok: true };
    if (next === base.overlay && base.created) return { ok: true }; // nothing changed: do not start a profile for it
    this.commit(withOverlay(base.state, next, this.now()), { step: { ...step, profile: next.id, overlay: next } });
    return { ok: true, ...(base.created ? { message: `Started a new mod, "${next.label}". The game plays it from the next match.` } : {}) };
  }

  private refuseWhenBroken(): Result | null {
    if (this.broken.ok) return null;
    return { ok: false, message: `"${this.active?.label ?? ''}" has changes that no longer apply. Drop them first (the red bar above).` };
  }

  // ── edits ─────────────────────────────────────────────────────────────────────────────────────────────

  /** A typed cell (inline in the grid). */
  editCell(unitId: string, columnId: string, value: number): Result {
    const blocked = this.refuseWhenBroken();
    if (blocked) return blocked;
    const col = columnById(columnId);
    if (col === undefined) return { ok: false, message: `unknown column ${columnId}` };
    const base = this.ensureActive();
    const r = editCell(this.ws, base.overlay, unitId, columnId, value);
    if (!r.ok) return { ok: false, message: r.message };
    const before = this.rowById.get(unitId)?.values[columnId]?.value;
    return this.applyEdit(base, r.overlay, { kind: 'edit', title: `${this.nameOf(unitId)} ${col.label.toLowerCase()} ${before ?? '?'} → ${value}`, detail: 'Cell edit', changes: r.changed });
  }

  /** An inspector field: `edit` of the tuning model with the group's scope; a value equal to where the field started drops its patch instead. */
  editField(unitId: string, group: InspectorGroup, field: InspectorField, value: number): Result {
    const blocked = this.refuseWhenBroken();
    if (blocked) return blocked;
    const base = this.ensureActive();
    const start = field.view.base !== undefined ? field.view.base : field.view.steps[0]?.before;
    let next: OverlayV1;
    try {
      next = typeof start === 'number' && start === value && field.patch !== null
        ? reset(base.overlay, { ...field.target, entry: field.patch.entry })
        : edit(base.overlay, field.target, value, 'set', group.scope);
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
    const eff = effectiveOf(this.ws, next);
    if (!eff.ok) return { ok: false, message: eff.message };
    const changes = Math.abs(changeCount(next) - changeCount(base.overlay)) || 1;
    return this.applyEdit(base, next, { kind: 'edit', title: `${this.nameOf(unitId)} ${field.label.toLowerCase()} ${String(field.value)} → ${value}`, detail: group.title, changes });
  }

  /** Switches who an inspector group's edits apply to, moving its patches (`rescope`). */
  setScope(unitId: string, group: InspectorGroup, scope: EditScope): Result {
    this.scopePrefs.set(`${group.kind}|${group.clonedFrom ?? group.entry}`, scope);
    const p = activeProfile(this.state);
    if (p === null || group.entry === null) { this.emit(); return { ok: true }; }
    const users = group.clonedFrom !== null ? (this.ws.baseCtx.users[group.kind as 'weapons' | 'armors' | 'locomotors']?.get(group.clonedFrom) ?? group.users) : group.users;
    let next: OverlayV1;
    try {
      next = rescope(p.overlay, { kind: group.kind as 'weapons' | 'armors' | 'locomotors', entry: group.entry, template: unitId, sites: group.sites, users, siblings: group.siblings }, scope, group.fields.map((f) => f.view.path));
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
    if (next === p.overlay) { this.emit(); return { ok: true }; }
    const eff = effectiveOf(this.ws, next);
    if (!eff.ok) return { ok: false, message: eff.message };
    const who = scope === 'all' ? `all ${group.shared?.users ?? ''} users`.replace('  ', ' ') : 'this unit only';
    this.commit(withOverlay(this.state, next, this.now()), { step: { kind: 'edit', title: `${group.title} of ${this.nameOf(unitId)}: ${who}`, detail: group.shared?.id ?? '', changes: 0, profile: next.id, overlay: next } });
    return { ok: true };
  }

  /** Bulk edit over the selected units, one undo step. */
  bulk(unitIds: readonly string[], edits: readonly BulkEdit[], title: string): Result & { changed?: number; skipped?: number } {
    const blocked = this.refuseWhenBroken();
    if (blocked) return blocked;
    if (unitIds.length === 0 || edits.length === 0) return { ok: false, message: 'Check units and enter a value first.' };
    const base = this.ensureActive();
    const r = bulkApply(this.ws, base.overlay, unitIds, edits);
    if (!r.ok) return { ok: false, message: r.message };
    const skippedUnits = new Set(r.skipped.map((s) => s.unit)).size;
    const res = this.applyEdit(base, r.overlay, { kind: 'bulk', title, detail: `${r.changed.length} of ${unitIds.length} units changed`, changes: Math.max(0, changeCount(r.overlay) - changeCount(base.overlay)) || r.changed.length });
    return { ...res, changed: r.changed.length, skipped: skippedUnits };
  }

  // ── restores (plan 4) ─────────────────────────────────────────────────────────────────────────────────

  /** One cell back to default. */
  resetCell(unitId: string, columnId: string): Result {
    const p = activeProfile(this.state);
    const col = columnById(columnId);
    if (p === null || col === undefined) return { ok: true };
    const r = resetField(this.ws, p.overlay, unitId, columnId);
    if (!r.ok) return { ok: false, message: r.message };
    if (r.overlay === p.overlay || r.overlay.patches.length === p.overlay.patches.length) return { ok: true };
    this.commit(withOverlay(this.state, r.overlay, this.now()), { step: { kind: 'reset', title: `Reset ${col.label.toLowerCase()} of ${this.nameOf(unitId)}`, detail: 'Back to default', changes: r.changed, profile: p.overlay.id, overlay: r.overlay } });
    return { ok: true };
  }

  /** One inspector field back to default. */
  resetInspectorField(unitId: string, group: InspectorGroup, field: InspectorField): Result {
    const p = activeProfile(this.state);
    if (p === null || field.patch === null) return { ok: true };
    const next = reset(p.overlay, { kind: field.target.kind, entry: field.patch.entry, path: field.target.path, template: unitId, ...(group.siblings.length > 0 ? { siblings: group.siblings } : {}) });
    if (next.patches.length === p.overlay.patches.length) return { ok: true };
    this.commit(withOverlay(this.state, next, this.now()), { step: { kind: 'reset', title: `Reset ${field.label.toLowerCase()} of ${this.nameOf(unitId)}`, detail: group.title, changes: 1, profile: p.overlay.id, overlay: next } });
    return { ok: true };
  }

  /** What Reset unit would do: the changes it removes and the shared edits it would keep (the dialog offers to include them). */
  unitResetPlan(unitId: string): { own: number; shared: SharedEdit[] } {
    const c = this.changes.get(unitId);
    return { own: c?.own ?? 0, shared: c?.shared ?? [] };
  }

  /** One unit back to default (solar.io's ask). `shared` names the shared edits to drop too. Returns how many field changes went. */
  resetUnit(unitId: string, shared: readonly SharedEdit[] = []): Result & { removed?: number } {
    const p = activeProfile(this.state);
    if (p === null) return { ok: true, removed: 0 };
    const next = resetUnit(this.ws, p.overlay, unitId, shared);
    const removed = changeCount(p.overlay) - changeCount(next);
    if (next === p.overlay) return { ok: true, removed: 0 };
    this.commit(withOverlay(this.state, next, this.now()), { step: { kind: 'reset', title: `Reset ${this.nameOf(unitId)} to default`, detail: `${removed} ${removed === 1 ? 'change' : 'changes'} removed${shared.length > 0 ? `, shared definitions included` : ''}`, changes: removed, profile: p.overlay.id, overlay: next } });
    return { ok: true, removed };
  }

  /** The ids of every object of a base side (null: the objects with no faction), not only the roster's. */
  unitsOfSide(side: string | null): string[] {
    const all = buildUnitRows({ effective: this.ws.baseCtx, base: this.ws.baseCtx, roster: null, labels: this.labels, columns: [] });
    return all.filter((r) => r.side === side).map((r) => r.id);
  }

  /** How many field changes a faction reset would remove. */
  factionResetCount(side: string | null): number {
    const p = activeProfile(this.state);
    if (p === null) return 0;
    return changeCount(p.overlay) - changeCount(resetFaction(this.ws, p.overlay, this.unitsOfSide(side)));
  }

  resetFaction(side: string | null, label: string): Result & { removed?: number } {
    const p = activeProfile(this.state);
    if (p === null) return { ok: true, removed: 0 };
    const next = resetFaction(this.ws, p.overlay, this.unitsOfSide(side));
    const removed = changeCount(p.overlay) - changeCount(next);
    if (next === p.overlay) return { ok: true, removed: 0 };
    this.commit(withOverlay(this.state, next, this.now()), { step: { kind: 'reset', title: `Reset ${label} to default`, detail: `${removed} ${removed === 1 ? 'change' : 'changes'} removed`, changes: removed, profile: p.overlay.id, overlay: next } });
    return { ok: true, removed };
  }

  /** The whole game back to default (solar.io's ask): the active profile keeps its name, its changes go. */
  resetAll(): Result & { removed?: number } {
    const p = activeProfile(this.state);
    if (p === null) return { ok: true, removed: 0 };
    const next = resetAll(p.overlay);
    const removed = changeCount(p.overlay);
    if (next === p.overlay) return { ok: true, removed: 0 };
    this.commit(withOverlay(this.state, next, this.now()), { step: { kind: 'reset', title: `Reset all of ${this.meta.label} to default`, detail: `${removed} ${removed === 1 ? 'change' : 'changes'} removed from "${p.overlay.label}"`, changes: removed, profile: p.overlay.id, overlay: next } });
    return { ok: true, removed };
  }

  /** Play Vanilla: no profile is played; every profile is kept. */
  useVanilla(): Result {
    if (this.state.active === null) return { ok: true };
    const was = this.active?.label ?? '';
    this.commit(useVanilla(this.state), { step: { kind: 'profile', title: `Playing Vanilla ${this.meta.label}`, detail: `"${was}" kept in Profiles`, changes: 0, profile: null } });
    return { ok: true };
  }

  // ── profiles ──────────────────────────────────────────────────────────────────────────────────────────

  newProfile(label: string): Result {
    const now = this.now();
    let s = addProfile(this.state, label, this.meta.rulesPack, this.meta.schema, now);
    const made = activeProfile(s) as ModProfile;
    s = withOverlay(s, { ...made.overlay, madeAgainst: { contentHash: this.meta.contentHash } }, now);
    this.commit(s);
    return { ok: true, message: `"${made.overlay.label}" is now the mod the game plays.` };
  }

  load(id: string): Result {
    if (profileOf(this.state, id) === null) return { ok: false, message: 'That profile is gone.' };
    this.commit(setActive(this.state, id, this.now()));
    return { ok: true };
  }

  duplicate(id: string): Result {
    try { this.commit(duplicateProfile(this.state, id, this.now())); return { ok: true }; } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
  }

  rename(id: string, label: string): Result {
    try { this.commit(renameProfile(this.state, id, label, this.now())); return { ok: true }; } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
  }

  deleteProfile(id: string): Result {
    this.commit(deleteProfile(this.state, id, this.now()));
    return { ok: true };
  }

  /** Adds an imported overlay as a new profile (not made active). */
  importOverlay(overlay: OverlayV1): Result & { id?: string } {
    const r = importProfile(this.state, overlay, this.now());
    this.commit(r.state);
    return { ok: true, id: r.id };
  }

  /** Adds every profile of a `gen.modstate/0` backup of this game, and its favourites. */
  importBackup(backup: ModState): Result & { ids?: string[] } {
    if (backup.game !== this.meta.id) return { ok: false, message: `This backup holds mods for another game (${backup.game}).` };
    let s = this.state;
    const ids: string[] = [];
    for (const p of backup.profiles) {
      const r = importProfile(s, p.overlay, this.now());
      s = r.state;
      ids.push(r.id);
    }
    s = { ...s, favorites: [...new Set([...s.favorites, ...backup.favorites])] };
    this.commit(s);
    return { ok: true, ids };
  }

  /** Records an export in History (the Export screen's recent list reads it back). */
  recordExport(file: string, overlay: OverlayV1 | null): void {
    const s = recordStep(this.state, { kind: 'export', title: `Exported ${file}`, detail: overlay === null ? 'Full backup' : `${changeCount(overlay)} changes`, changes: overlay === null ? 0 : changeCount(overlay), profile: overlay?.id ?? null, ...(overlay ? { overlay } : {}) }, this.now());
    this.state = s;
    this.emit();
    void this.flush();
  }

  restore(entry: ModHistoryEntry): Result {
    const next = restoreEntry(this.state, entry, this.now());
    if (next === null) return { ok: false, message: 'That version is no longer kept.' };
    this.commit(next);
    return { ok: true };
  }

  toggleFavorite(id: string): void {
    this.state = toggleFavorite(this.state, id);
    this.emit();
    void this.flush();
  }

  updateSettings(patch: Partial<ModSettings>): void {
    this.state = { ...this.state, settings: { ...this.state.settings, ...patch } };
    this.derive();
    this.emit();
    void this.flush();
  }

  // ── broken and changed bases (WP-E) ───────────────────────────────────────────────────────────────────

  dropBroken(): Result & { dropped?: number } {
    const p = activeProfile(this.state);
    if (p === null) return { ok: true, dropped: 0 };
    const d = dropBroken(this.ws, p.overlay);
    if (!d.ok) return { ok: false, message: d.message };
    this.commit(withOverlay(this.state, d.overlay, this.now()), { step: { kind: 'reset', title: `Dropped ${d.dropped.length} ${d.dropped.length === 1 ? 'change' : 'changes'} that no longer apply`, detail: `"${p.overlay.label}"`, changes: d.dropped.length, profile: p.overlay.id, overlay: d.overlay } });
    return { ok: true, dropped: d.dropped.length };
  }

  /** The player checked a profile made on an earlier ruleset: it now records this one. */
  markBaseChecked(): void {
    const p = activeProfile(this.state);
    if (p === null) return;
    const next: OverlayV1 = { ...p.overlay, madeAgainst: { contentHash: this.meta.contentHash } };
    this.commit(withOverlay(this.state, next, this.now()), { step: { kind: 'profile', title: 'Checked against this version of the rules', detail: `"${p.overlay.label}"`, changes: 0, profile: p.overlay.id }, undoable: false });
  }

  /** A profile's report (the Profiles screen marks profiles that no longer apply). */
  reportOf(overlay: OverlayV1): BrokenReport { return brokenReport(this.ws, overlay); }

  // ── undo ──────────────────────────────────────────────────────────────────────────────────────────────

  /** Undoes the last step; returns its History title, or null when there is nothing to undo. */
  undo(): string | null {
    if (!this.canUndo) return null;
    const undone = this.undoStack.present.step;
    this.undoStack = undo(this.undoStack);
    this.restoreSnapshot(this.undoStack.present, undone ? { kind: undone.kind, title: `Undo: ${undone.title}` } : null);
    return undone?.title ?? '';
  }

  /** Redoes the step undone last; returns its History title, or null. */
  redo(): string | null {
    if (!this.canRedo) return null;
    this.undoStack = redo(this.undoStack);
    const step = this.undoStack.present.step;
    this.restoreSnapshot(this.undoStack.present, step ? { kind: step.kind, title: `Redo: ${step.title}` } : null);
    return step?.title ?? '';
  }

  private restoreSnapshot(s: Snapshot, line: { kind: ModHistoryEntry['kind']; title: string } | null): void {
    const active = s.active !== null && s.profiles.some((p) => p.overlay.id === s.active) ? s.active : null;
    let next: ModState = { ...this.state, active, profiles: s.profiles };
    const overlay = active === null ? undefined : s.profiles.find((p) => p.overlay.id === active)?.overlay;
    if (line !== null) next = recordStep(next, { kind: line.kind, title: line.title, detail: line.title.startsWith('Undo') ? 'Undone' : 'Redone', changes: 0, profile: active, ...(overlay ? { overlay } : {}) }, this.now());
    this.state = next;
    this.derive();
    this.emit();
    void this.flush();
  }

  // ── saving (MOD-D6: a save is rev + 1; a conflict or an unreachable store is shown, never hidden) ────────

  get unsaved(): boolean { return this.inFlight || this.dirty || this.state.rev !== this.savedRev || ['conflict', 'unavailable', 'refused'].includes(this.status.kind); }

  private async flush(): Promise<void> {
    if (this.status.kind === 'readonly' || this.status.kind === 'conflict') return;
    if (this.inFlight) { this.dirty = true; return; }
    this.inFlight = true;
    this.dirty = false;
    this.status = { kind: 'saving' };
    const snapshot = this.state;
    let r: SaveResult;
    try {
      r = await this.store.save(snapshot, this.savedRev);
    } catch (e) {
      r = { ok: false, reason: 'unavailable', message: e instanceof Error ? e.message : String(e) };
    }
    this.inFlight = false;
    if (r.ok) {
      this.savedRev = r.state.rev;
      this.state = { ...this.state, rev: r.state.rev };
      this.status = { kind: 'saved', via: r.via };
      this.channel?.postMessage({ game: this.meta.id, rev: r.state.rev, from: this.id });
      if (r.via === 'browser' && !this.persisted) { this.persisted = true; void this.deps.persist?.(); }
      if (this.dirty) { void this.flush(); return; }
    } else if (r.reason === 'conflict') {
      this.status = { kind: 'conflict', current: r.current, elsewhere: false };
    } else {
      this.status = { kind: r.reason, message: r.message };
      this.dirty = true;
    }
    this.emit();
  }

  /** Tries the save again (after `unavailable` or `refused`). */
  retrySave(): void { if (this.status.kind !== 'conflict' && this.status.kind !== 'readonly') { this.status = { kind: 'idle' }; void this.flush(); } }

  /** Conflict: throw this tab's state away and take what the store holds. */
  async reloadFromStore(): Promise<Result> {
    let stored: ModState | null;
    try { stored = await this.store.load(this.meta.id); } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
    const next = stored ?? { ...this.state, rev: 0 };
    this.state = next;
    this.savedRev = next.rev;
    this.undoStack = createUndo(snapshotOf(next));
    this.status = { kind: 'idle' };
    this.derive(true);
    this.emit();
    return { ok: true };
  }

  /** Conflict: keep this tab's state and write it over what the store holds. */
  async keepMine(): Promise<Result> {
    let stored: ModState | null = null;
    if (this.status.kind === 'conflict' && this.status.current !== null) stored = this.status.current;
    else { try { stored = await this.store.load(this.meta.id); } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; } }
    this.savedRev = stored?.rev ?? 0;
    this.status = { kind: 'idle' };
    await this.flush();
    const after = this.status as SaveStatus; // flush() moved it on
    return after.kind === 'saved' ? { ok: true } : { ok: false, message: 'The save did not go through.' };
  }
}
