// The in-game balance panel (Milestone 7 WP-B, plan 9): a right-side drawer opened with `T` or the HUD "Tuning" button.
//
//   header   what the game runs now, the preset stack (Vanilla, one chip per overlay, the top one is where edits go), Presets, Open, New,
//            Save, Save as
//   unit     the selected object's template (first of the selection) or one found by name
//   groups   Cost and build, Body, one block per weapon, Armour, Movement, Vision; each row: base -> result, the overlays' steps under a changed
//            row (the provenance view, plan 8), an op (=, +, x) and value, and a reset. A shared weapon, armour or locomotor has a scope switch,
//            "This unit" (default, decision M7-S1: a clone) or "All N users".
//   footer   status (not in the game yet / pending / applied / refused / needs a restart), Pause while tuning, Apply
//
// The panel holds no rules: edits go through `@threat-command/client/tuning/model`, the stack through `presets`, the rows through `provenance`; the
// worker's tuning host answers `tuning.preview` / `tuning.describe` (`hooks`). Plain DOM, no framework, like the rest of the HUD.

import { activeContentSet } from '@threat-command/client/content/contentSet';
import type { OverlayClassification, OverlayIssue, OverlayV1 } from '@threat-command/packs';
import type { SimEvent } from '@threat-command/sim';
import { DEFAULT_SCOPE, changeCount, cloneIdFor, edit as editOverlay, isOwnClone, patchFor, rescope, reset as resetField } from '@threat-command/client/tuning/model';
import type { EditOp, EditScope, EditTarget } from '@threat-command/client/tuning/model';
import { StackController, loadLastStack, loadPausePreference, saveLastStack, savePausePreference, stackLabel, vanillaLabel } from '@threat-command/client/tuning/presets';
import type { KeyValueStore } from '@threat-command/client/tuning/presets';
import { derivedOf, formatNumber, formatValue, groupFieldViews, provenanceOf } from '@threat-command/client/tuning/provenance';
import type { ViewGroup } from '@threat-command/client/tuning/provenance';
import { shortId } from '@threat-command/client/tuning/catalog';
import { DevOverlayStore, browserStorageEnv, openFromFiles, saveToFile } from '@threat-command/client/tuning/storage';
import type { DevOverlayFile, SaveResult, StorageEnv } from '@threat-command/client/tuning/storage';
import type { TuningDescribe, TuningFieldView, TuningPreview } from '../sim/protocol';

/** What the panel asks of the app (each is one line in `app.ts`, over `SimClient` and the HUD). The optional ones degrade quietly. */
export interface TuningPanelHooks {
  /** Asks the worker for a template's tunable fields (`SimClient.tuningDescribe`); returns the id its answer carries. */
  describe(template: string, stack?: readonly OverlayV1[]): number;
  /** Asks the worker what a stack would do (`SimClient.tuningPreview`); returns the id its answer carries. */
  preview(stack: readonly OverlayV1[], templates?: readonly string[]): number;
  /** Sends `overlay.apply` with the whole desired stack (`SimClient.applyOverlayStack`); `[]` is Vanilla. */
  apply(stack: readonly OverlayV1[]): void;
  /** The HUD's stack chip (plan 9.5): `Vanilla` or the label of the stack in the game. */
  stackLabel?(label: string): void;
  /** Pause while tuning. */
  setPaused?(paused: boolean): void;
  isPaused?(): boolean;
  /** The templates of the running game with their labels, for "find a unit". */
  templates?(): readonly { id: string; label: string }[];
  /** Restarts the match with this stack applied before compile (a stack with restart-only changes). Absent: the panel only explains. */
  restart?(stack: readonly OverlayV1[]): void;
}

type Tone = 'quiet' | 'info' | 'good' | 'warn' | 'bad';
type El = HTMLElement;

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = String(v);
    else if (k === 'text') e.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v as EventListener);
    else if (k.startsWith('aria-') || k.startsWith('data-') || k === 'role' || k === 'for' || k === 'list' || k === 'spellcheck') e.setAttribute(k, v === true ? 'true' : String(v));
    else (e as unknown as Record<string, unknown>)[k] = v;
  }
  for (const kid of kids) if (kid !== null && kid !== false) e.append(kid);
  return e;
};

const OPS: { op: EditOp; text: string; name: string }[] = [
  { op: 'set', text: '=', name: 'set to' },
  { op: 'add', text: '+', name: 'add' },
  { op: 'mul', text: '×', name: 'multiply by' },
];

const REFUSAL_TEXT: Record<string, string> = {
  overlaysDisabled: 'The game refused the change: this game does not take live tuning (overlaysDisabled).',
  overlayNotAllowed: 'The game refused the change: computer players cannot tune.',
  overlayInvalid: 'The game refused the change: the stack does not apply.',
  overlayNotLive: 'The game refused the change: part of it needs a restart.',
};

function safeStorage(): KeyValueStore | null {
  try { return window.localStorage; } catch { return null; }
}

/** A field's stable key across stacks (a clone swap changes the entry, never the group ordinal, the row or the path). */
const fieldKey = (g: ViewGroup<TuningFieldView>, v: TuningFieldView): string => `${g.key}|${v.row}|${v.path}`;

export class TuningPanel {
  readonly root: HTMLElement;
  private opened = false;
  /** The game being tuned, as its values are called. */
  private readonly game = activeContentSet().id === 'zh' ? 'Zero Hour' : activeContentSet().label;
  private readonly ctrl = new StackController({ pack: activeContentSet().layout.rules, schema: '^3' });
  private readonly store = safeStorage();
  private readonly env: StorageEnv;
  private readonly dev: DevOverlayStore;
  private devAvailable = false;
  private devFiles: DevOverlayFile[] = [];
  private devChecked = false;

  /** The template shown: the first selected object's, or one found by name (the next selection change takes over again). */
  private template: string | null = null;
  private templateLabel: string | null = null;
  private views: TuningFieldView[] = [];
  /** `preview`: the views carry the stack's results. `base`: the preview failed, the views are base values and edits are shown as pending. */
  private viewMode: 'preview' | 'base' = 'preview';
  private viewNote: string | null = null;
  private classification: OverlayClassification | null = null;
  private warnings: OverlayIssue[] = [];
  private previewIssues: OverlayIssue[] = [];
  private waitingId = -1;
  private waitingKind: 'preview' | 'describe' | null = null;
  /** A background `describe(template, [])` that only fills `sharedUsers`; -1 when none is out. */
  private usersProbeId = -1;
  private readonly probed = new Set<string>();
  /** Users of a shared definition seen before it was cloned, so "All N users" keeps its count after the switch to this unit's copy. */
  private readonly sharedUsers = new Map<string, string[]>();
  /** The scope new edits of a shared definition get, per template and definition (default M7-S1: this unit). */
  private readonly scopes = new Map<string, EditScope>();
  private readonly unfolded = new Set<string>();
  /** The stack in the game (confirmed by `overlayApplied`), and the one sent and not yet confirmed. */
  private inForce: readonly OverlayV1[] = [];
  private pending: readonly OverlayV1[] | null = null;
  private status: { text: string; tone: Tone } | null = null;
  private pausedByPanel = false;
  private pauseWhileTuning: boolean;
  private saveAsOpen = false;

  // fixed parts
  private readonly inForceEl = h('span', { class: 'tn-inforce', id: 'tuning-inforce', 'aria-live': 'polite' });
  private readonly stackEl = h('div', { class: 'tn-stack', role: 'toolbar', 'aria-label': 'Preset stack' });
  private readonly presetSelect = h('select', { class: 'tn-select', id: 'tuning-presets', 'aria-label': 'Switch to a preset' });
  private readonly saveBtn = h('button', { type: 'button', class: 'tn-btn', id: 'tuning-save', text: 'Save' });
  private readonly saveAsBtn = h('button', { type: 'button', class: 'tn-btn', id: 'tuning-save-as', title: 'Save the values you have changed as a named preset you can load again.', text: 'Save as…', 'aria-expanded': 'false', 'aria-controls': 'tuning-save-form' });
  private readonly saveForm = h('form', { class: 'tn-saveform', id: 'tuning-save-form', hidden: true });
  private readonly saveName = h('input', { type: 'text', class: 'tn-input', id: 'tuning-save-name', autocomplete: 'off', spellcheck: 'false', maxLength: 64 });
  private readonly saveToStoreBtn = h('button', { type: 'submit', class: 'tn-btn tn-primary-quiet', id: 'tuning-save-store', text: 'Save preset' });
  private readonly unitEl = h('section', { class: 'tn-unit', 'aria-label': 'Unit' });
  private readonly findInput = h('input', { type: 'search', class: 'tn-input tn-find', id: 'tuning-find', placeholder: 'Find a unit by name', autocomplete: 'off', spellcheck: 'false', list: 'tuning-templates' });
  private readonly findList = h('datalist', { id: 'tuning-templates' });
  private readonly body = h('div', { class: 'tn-body', id: 'tuning-body', tabIndex: -1 });
  private readonly statusEl = h('div', { class: 'tn-status', id: 'tuning-status', role: 'status', 'aria-live': 'polite' });
  private readonly applyBtn = h('button', { type: 'button', class: 'tn-apply', id: 'tuning-apply', text: 'Apply', title: 'Apply the stack to the game (Ctrl+Enter)' });
  private readonly restartBtn = h('button', { type: 'button', class: 'tn-btn', id: 'tuning-restart', text: 'Restart with this stack', hidden: true });
  private readonly pauseBox = h('input', { type: 'checkbox', id: 'tuning-pause', title: 'Pause the game while you tune its values.' });
  private readonly heading = h('h2', { class: 'tn-title', id: 'tuning-title', tabIndex: -1, text: 'Tuning' });
  private readonly fileHint = h('div', { class: 'tn-hint', id: 'tuning-file-hint', hidden: true });

  constructor(parent: HTMLElement, private readonly hooks: TuningPanelHooks) {
    const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
    this.env = browserStorageEnv(window, params.get('fsa') !== '0');
    this.dev = new DevOverlayStore((url, init) => fetch(url, init));
    this.pauseWhileTuning = loadPausePreference(this.store);
    this.pauseBox.checked = this.pauseWhileTuning;
    this.ctrl.stack = loadLastStack(this.store);

    this.root = h('aside', { class: 'panel tuning', id: 'tuning-panel', 'aria-labelledby': 'tuning-title', hidden: true });
    const close = h('button', { type: 'button', class: 'tn-icon', id: 'tuning-close', 'aria-label': 'Close tuning (T)', title: 'Close (T)', text: '×', onclick: () => this.close() });
    const open = h('button', { type: 'button', class: 'tn-btn', id: 'tuning-open', text: 'Open…', title: 'Open overlay files (.json)', onclick: () => void this.openFiles() });
    const create = h('button', { type: 'button', class: 'tn-btn', id: 'tuning-new', text: 'New', title: 'A new empty overlay on top of the stack', onclick: () => this.newOverlay() });
    this.saveBtn.addEventListener('click', () => void this.save(false));
    this.saveAsBtn.addEventListener('click', () => this.toggleSaveAs());
    this.presetSelect.addEventListener('change', () => void this.onPresetChosen());
    const saveFile = h('button', { type: 'button', class: 'tn-btn', id: 'tuning-save-file', text: 'Save file…', onclick: () => void this.saveAs(true) });
    const cancel = h('button', { type: 'button', class: 'tn-btn tn-ghost', text: 'Cancel', onclick: () => this.toggleSaveAs(false) });
    this.saveForm.addEventListener('submit', (e) => { e.preventDefault(); void this.saveAs(false); });
    this.saveForm.append(h('label', { class: 'tn-label', for: 'tuning-save-name', text: 'Preset name' }), h('div', { class: 'tn-saverow' }, this.saveName, this.saveToStoreBtn, saveFile, cancel));
    this.findInput.addEventListener('change', () => this.onFind());
    this.findInput.addEventListener('focus', () => this.fillTemplates());
    this.applyBtn.addEventListener('click', () => this.applyNow());
    this.restartBtn.addEventListener('click', () => { this.status = { text: 'Restarting the match with this stack…', tone: 'info' }; this.hooks.restart?.(this.ctrl.send()); this.renderFoot(); });
    this.pauseBox.addEventListener('change', () => this.onPauseToggle());

    const head = h('header', { class: 'tn-head' },
      h('div', { class: 'tn-titlerow' }, this.heading, this.inForceEl, close),
      this.stackEl,
      h('div', { class: 'tn-actions' }, this.presetSelect, open, create, this.saveBtn, this.saveAsBtn),
      this.saveForm,
      this.fileHint,
    );
    const foot = h('footer', { class: 'tn-foot' },
      this.statusEl,
      h('div', { class: 'tn-footrow' }, h('label', { class: 'tn-check', for: 'tuning-pause' }, this.pauseBox, 'Pause while tuning'), this.restartBtn, this.applyBtn),
    );
    this.root.append(head, this.unitEl, this.body, foot, this.findList);
    // keys typed into the panel's fields must not reach the game's hotkeys (window listeners: groups 0-9, A, G, S, Space ...)
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('resize', () => { if (this.opened) this.placeBelowBar(); });
    parent.append(this.root);
    this.hooks.stackLabel?.(stackLabel(this.inForce));
    this.render();
    void this.checkDevStore(); // the preset folder's list is ready by the time the panel opens
  }

  get isOpen(): boolean { return this.opened; }

  open(): void {
    if (this.opened) return;
    this.opened = true;
    this.root.hidden = false;
    this.placeBelowBar();
    if (this.pauseWhileTuning && this.hooks.isPaused && this.hooks.setPaused && !this.hooks.isPaused()) { this.hooks.setPaused(true); this.pausedByPanel = true; }
    void this.checkDevStore();
    this.refresh();
    this.heading.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.root.hidden = true;
    if (this.pausedByPanel && this.hooks.isPaused?.() === true) this.hooks.setPaused?.(false);
    this.pausedByPanel = false;
    document.getElementById('btn-tuning')?.focus({ preventScroll: true });
  }

  toggle(): void { if (this.opened) this.close(); else this.open(); }

  /** The HUD's top bar wraps on narrow screens, and the match's music buttons hold the top right corner: the drawer starts below whichever reaches lower. */
  private placeBelowBar(): void {
    const over = [this.root.parentElement?.querySelector('.bar'), document.querySelector('#music-player .mp-bar')];
    const bottom = Math.max(0, ...over.map((e) => e?.getBoundingClientRect().bottom ?? 0));
    this.root.style.setProperty('--tn-top', `${Math.round(bottom + 6)}px`);
  }

  /** The template id of the first selected object, or null; the app calls it when the selection changes. */
  setSelection(template: string | null): void {
    // a cleared selection keeps the last unit on show: deselecting to reach a button must not blank the panel
    if (template === null) return;
    if (template === this.template) return;
    this.showTemplate(template);
  }

  /** A new world started on `stack` (the setup's overlays): that is what the game runs now. */
  worldStarted(stack: readonly OverlayV1[] = []): void {
    this.inForce = [...stack];
    this.pending = null;
    this.ctrl.worldStarted(stack);
    this.status = null;
    this.hooks.stackLabel?.(stackLabel(this.inForce));
    if (this.opened) this.refresh();
    else this.renderFoot();
  }

  /**
   * A stack that comes from outside the panel (the mod app's saved mod, applied live): sent and tracked like Apply, so the chip and the status follow the sim's answer
   * (`overlayApplied`, or the refusal, which leaves the stack in force as it was).
   */
  applyExternal(stack: readonly OverlayV1[]): void {
    this.ctrl.sent = [...stack];
    this.send(stack);
    if (this.opened) { this.renderHead(); this.renderFoot(); }
  }

  /** The sim's events the app forwards: `overlayApplied`, and `commandRejected` of an `overlay.apply`. */
  onSimEvent(e: SimEvent): void {
    if (e.type === 'overlayApplied') {
      if (this.pending !== null) this.inForce = this.pending;
      this.pending = null;
      this.status = this.inForce.length === 0
        ? { text: `${vanillaLabel(this.game)} is in the game (tick ${e.tick}).`, tone: 'good' }
        : { text: `Applied at tick ${e.tick}: ${e.live} live${e.newObjects > 0 ? `, ${e.newObjects} for new units` : ''}.`, tone: 'good' };
      this.hooks.stackLabel?.(stackLabel(this.inForce));
      this.renderHead();
      this.renderFoot();
    } else if (e.type === 'commandRejected' && e.commandType === 'overlay.apply') {
      this.pending = null;
      this.ctrl.sent = this.inForce;
      const detail = e.detail && 'notLive' in e.detail ? ` Restart-only: ${e.detail.notLive.map((c) => `${shortId(c.entry)} ${c.path}`).join(', ')}.` : e.detail && 'issues' in e.detail ? ` ${e.detail.issues.map((i) => `${i.code}: ${i.message}`).join('; ')}` : '';
      this.status = { text: `${REFUSAL_TEXT[e.reason] ?? `The game refused the change (${e.reason}).`}${detail}`, tone: 'bad' };
      this.hooks.stackLabel?.(stackLabel(this.inForce));
      this.renderHead();
      this.renderFoot();
    }
  }

  /** The answers the app routes from `SimClient.onTuning` / `onTuningPreview`. */
  onDescribe(id: number, result: TuningDescribe): void {
    if (result.ok) this.rememberShared(result.fields); // any answer, a stale one or the users probe too, says who shares what
    if (id === this.usersProbeId) { this.usersProbeId = -1; this.renderBody(); return; }
    if (id !== this.waitingId || this.waitingKind !== 'describe') return;
    this.waitingId = -1;
    this.waitingKind = null;
    if (!result.ok) { this.views = []; this.viewNote = result.message; this.renderBody(); return; }
    this.templateLabel = result.label;
    this.views = result.fields;
    this.renderUnit();
    this.renderBody();
    this.renderFoot();
  }

  onPreview(id: number, result: TuningPreview): void {
    if (result.ok) for (const views of Object.values(result.templates)) this.rememberShared(views);
    if (id !== this.waitingId || this.waitingKind !== 'preview') return;
    this.waitingId = -1;
    this.waitingKind = null;
    if (!result.ok) {
      // the stack does not apply (or the applier is not in this build): show the base values, mark the edits as not previewed
      this.previewIssues = result.issues;
      this.classification = null;
      this.warnings = [];
      this.viewMode = 'base';
      if (this.template !== null) { this.waitingKind = 'describe'; this.waitingId = this.hooks.describe(this.template, []); }
      this.renderFoot();
      return;
    }
    this.previewIssues = [];
    this.viewMode = 'preview';
    this.viewNote = null;
    this.classification = result.classification;
    this.warnings = result.warnings;
    if (this.template !== null) this.views = result.templates[this.template] ?? [];
    this.probeSharedUsers();
    this.renderBody();
    this.renderFoot();
  }

  // ── requests ─────────────────────────────────────────────────────────────────────────────────────────────

  private showTemplate(template: string): void {
    this.template = template;
    this.templateLabel = null;
    this.views = [];
    this.viewNote = null;
    this.findInput.value = '';
    this.renderUnit();
    if (this.opened) this.request();
  }

  /** Re-asks the worker for the shown template under the working stack. */
  private refresh(): void {
    this.render();
    if (this.template !== null) this.request();
  }

  private request(): void {
    if (this.template === null) return;
    this.waitingKind = 'preview';
    this.waitingId = this.hooks.preview(this.ctrl.working, [this.template]);
    this.body.setAttribute('aria-busy', 'true');
  }

  private rememberShared(views: readonly TuningFieldView[]): void {
    for (const v of views) if (v.kind !== 'objects' && v.users.length > 1 && !v.entry.startsWith('ov.')) this.sharedUsers.set(`${v.kind}|${v.entry}`, v.users);
  }

  /** This unit runs its own copy of a definition whose users the panel has not seen (a preset opened with the clone in it): ask for the stock answer once. */
  private probeSharedUsers(): void {
    if (this.template === null || this.usersProbeId >= 0) return;
    const unknown = this.views.some((v) => v.clonedFrom !== null && v.entry.startsWith('ov.') && !this.sharedUsers.has(`${v.kind}|${v.clonedFrom}`));
    if (unknown && !this.probed.has(this.template)) { this.probed.add(this.template); this.usersProbeId = this.hooks.describe(this.template, []); }
  }

  // ── edits ────────────────────────────────────────────────────────────────────────────────────────────────

  private scopeKey(g: ViewGroup<TuningFieldView>): string { return `${this.template}|${g.kind}|${g.clonedFrom ?? g.entry}`; }

  /** The scope a shared group is in: this unit's own copy is `unit`; edits on the shared id are `all`; otherwise the preference. */
  private scopeOf(g: ViewGroup<TuningFieldView>): EditScope {
    if (g.entry === null || this.template === null) return 'all';
    if (isOwnClone(g.entry, this.template)) return 'unit';
    const active = this.ctrl.active;
    if (active && g.fields.some((f) => patchFor(active, g.kind, g.entry as string, f.view.path) !== null)) {
      // in base mode an edit of "this unit" sits on the clone id while the view still names the shared id
      return 'all';
    }
    if (active && this.viewMode === 'base' && g.fields.some((f) => patchFor(active, g.kind, cloneIdFor(g.entry as string, this.template as string), f.view.path) !== null)) return 'unit';
    return this.scopes.get(this.scopeKey(g)) ?? DEFAULT_SCOPE;
  }

  private targetOf(g: ViewGroup<TuningFieldView>, f: ViewGroup<TuningFieldView>['fields'][number]): EditTarget {
    return {
      template: this.template as string, kind: f.view.kind as EditTarget['kind'], entry: f.view.entry, path: f.view.path, sites: g.sites, users: g.users, integer: f.integer,
      // movement: every locomotor at the set takes the edit (solar.io, 2026-10-19)
      ...(g.siblings.length > 0 ? { siblings: g.siblings } : {}),
    };
  }

  /** Base mode (no preview): the rows still name the shared ids while this unit's edits sit on its clones; the id an edit of `entry` lives in. */
  private liveEntry(entry: string): string {
    const active = this.ctrl.active;
    if (this.viewMode !== 'base' || !active || this.template === null || isOwnClone(entry, this.template)) return entry;
    const clone = cloneIdFor(entry, this.template);
    return active.patches.some((p) => p.op === 'clone' && p.entry === clone) ? clone : entry;
  }

  private commitEdit(g: ViewGroup<TuningFieldView>, f: ViewGroup<TuningFieldView>['fields'][number], raw: string, op: EditOp): void {
    const target = this.targetOf(g, f);
    const text = raw.trim();
    const active = this.ctrl.active;
    const existing = active ? this.patchOfField(g, f) : null;
    if (text === '') {
      if (existing && active) this.ctrl.setActive(resetField(active, { ...target, entry: existing.entry }));
      else return;
    } else {
      const value = Number(text);
      try {
        const next = editOverlay(this.ctrl.ensureActive(), target, value, op, this.scopeOf(g));
        this.ctrl.setActive(next);
      } catch (e) {
        this.status = { text: `${f.label}: ${e instanceof Error ? e.message : String(e)}.`, tone: 'warn' };
        this.renderFoot();
        return;
      }
    }
    this.afterStackChange();
  }

  /** The active overlay's patch for a row: on the entry the row shows, or (base mode) on this unit's clone of it. */
  private patchOfField(g: ViewGroup<TuningFieldView>, f: ViewGroup<TuningFieldView>['fields'][number]): ReturnType<typeof patchFor> {
    const active = this.ctrl.active;
    if (!active || this.template === null) return null;
    return patchFor(active, f.view.kind, f.view.entry, f.view.path)
      ?? (g.entry !== null && !isOwnClone(g.entry, this.template) ? patchFor(active, f.view.kind, cloneIdFor(g.entry, this.template), f.view.path) : null);
  }

  private resetRow(g: ViewGroup<TuningFieldView>, f: ViewGroup<TuningFieldView>['fields'][number]): void {
    const active = this.ctrl.active;
    const p = this.patchOfField(g, f);
    if (!active || !p) return;
    this.ctrl.setActive(resetField(active, { kind: f.view.kind as EditTarget['kind'], entry: p.entry, path: p.path, template: this.template as string, siblings: g.siblings }));
    this.afterStackChange();
  }

  private setScope(g: ViewGroup<TuningFieldView>, scope: EditScope): void {
    this.scopes.set(this.scopeKey(g), scope);
    const active = this.ctrl.active;
    if (active && g.entry !== null && this.template !== null) {
      const users = g.clonedFrom ? (this.sharedUsers.get(`${g.kind}|${g.clonedFrom}`) ?? g.users) : g.users;
      const siblings = g.siblings.map((x) => ({ entry: this.liveEntry(x.entry), users: x.users }));
      const next = rescope(active, { kind: g.kind as EditTarget['kind'], entry: this.liveEntry(g.entry), template: this.template, sites: g.sites, users, siblings }, scope, g.fields.map((f) => f.view.path));
      if (next !== active) { this.ctrl.setActive(next); this.afterStackChange(); return; }
    }
    this.renderBody();
  }

  private afterStackChange(): void {
    saveLastStack(this.store, this.ctrl.stack);
    this.status = null;
    this.renderHead();
    this.request();
    this.renderFoot();
  }

  // ── stack, presets, files ───────────────────────────────────────────────────────────────────────────────

  private send(stack: readonly OverlayV1[]): void {
    this.hooks.apply(stack);
    this.pending = [...stack];
    const paused = this.hooks.isPaused?.() === true;
    this.status = { text: paused ? 'Sent: applies when the game resumes (or on Step).' : 'Sent: applies on the next tick.', tone: 'info' };
    this.hooks.stackLabel?.(stackLabel(stack));
  }

  private applyNow(): void {
    if (this.restartOnly().length > 0) return;
    this.send(this.ctrl.send());
    this.renderHead();
    this.renderFoot();
  }

  private vanilla(): void {
    this.send(this.ctrl.vanilla());
    saveLastStack(this.store, this.ctrl.stack);
    this.refresh();
  }

  private async onPresetChosen(): Promise<void> {
    const v = this.presetSelect.value;
    this.presetSelect.value = '';
    if (v === '') return;
    if (v === 'vanilla') { this.vanilla(); return; }
    const id = v.slice(v.indexOf(':') + 1);
    if (v.startsWith('dev:') && !this.ctrl.library.has(id)) {
      const r = await this.dev.read(id);
      if (!r.ok) { this.status = { text: `${id}: ${r.message}`, tone: 'bad' }; this.renderFoot(); return; }
      this.ctrl.remember(r.overlay);
      if (r.note) this.showFileHint(r.note);
    }
    this.send(this.ctrl.switchTo(id));
    saveLastStack(this.store, this.ctrl.stack);
    this.refresh();
  }

  private newOverlay(): void {
    this.ctrl.create();
    this.afterStackChange();
  }

  private async openFiles(): Promise<void> {
    const r = await openFromFiles(this.env);
    for (const o of r.overlays) this.ctrl.open(o);
    if (r.problems.length > 0) this.status = { text: r.problems.map((p) => `${p.name}: ${p.message}`).join(' '), tone: 'bad' };
    if (r.notes.length > 0) this.showFileHint(r.notes.join(' '));
    if (r.overlays.length > 0) this.afterStackChange();
    else this.renderFoot();
  }

  private showFileHint(text: string): void {
    this.fileHint.textContent = text;
    this.fileHint.hidden = false;
  }

  private toggleSaveAs(open = !this.saveAsOpen): void {
    this.saveAsOpen = open && this.ctrl.active !== null;
    this.saveForm.hidden = !this.saveAsOpen;
    this.saveAsBtn.setAttribute('aria-expanded', String(this.saveAsOpen));
    if (this.saveAsOpen) {
      const a = this.ctrl.active as OverlayV1;
      this.saveName.value = a.id.startsWith('untitled') ? '' : a.label;
      this.saveName.placeholder = 'Crusader buff';
      this.saveToStoreBtn.textContent = this.devAvailable ? 'Save preset' : 'Save';
      this.saveName.focus();
    }
  }

  /** Save: to the preset folder (dev store) when the server has one, else through the save picker or a download. An untitled overlay asks for a name first. */
  private async save(toFile: boolean): Promise<void> {
    const a = this.ctrl.active;
    if (!a) return;
    if (a.id.startsWith('untitled')) { this.toggleSaveAs(true); return; }
    const r: SaveResult = this.devAvailable && !toFile ? await this.dev.write(a) : await saveToFile(a, this.env);
    if (r.saved) {
      this.ctrl.remember(a);
      this.status = { text: r.via === 'dev' ? `Saved ${r.name} to the preset folder.` : r.via === 'picker' ? `Saved ${r.name}.` : `Downloaded ${r.name}.`, tone: 'good' };
      if (r.via === 'dev') await this.loadDevList();
    } else if (!r.cancelled) this.status = { text: `Not saved: ${r.message}`, tone: 'bad' };
    saveLastStack(this.store, this.ctrl.stack);
    this.renderHead();
    this.renderFoot();
  }

  private async saveAs(toFile: boolean): Promise<void> {
    const name = this.saveName.value.trim();
    if (name === '' || !/[a-z0-9]/i.test(name)) { this.saveName.focus(); this.status = { text: 'Give the preset a name (letters or digits).', tone: 'warn' }; this.renderFoot(); return; }
    this.ctrl.renameActive(name);
    this.toggleSaveAs(false);
    await this.save(toFile);
    this.request();
  }

  /** Asks once whether the server has a preset folder; after that each opening re-reads its list (a file saved elsewhere shows up). */
  private async checkDevStore(): Promise<void> {
    if (this.devChecked) { if (this.devAvailable) await this.loadDevList(); return; }
    this.devChecked = true;
    this.devAvailable = await this.dev.available();
    if (this.devAvailable) await this.loadDevList();
  }

  private async loadDevList(): Promise<void> {
    try { this.devFiles = await this.dev.list(); } catch { this.devFiles = []; }
    this.renderHead();
  }

  private restartOnly(): OverlayClassification['restart'] { return this.classification?.restart ?? []; }

  // ── keys and pause ──────────────────────────────────────────────────────────────────────────────────────

  private onKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null;
    const typing = t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); if (!this.applyBtn.disabled) this.applyNow(); return; }
    if (e.key === 'Escape') {
      if (t instanceof HTMLInputElement && t.dataset.key && t.value !== (t.dataset.initial ?? '')) { t.value = t.dataset.initial ?? ''; e.stopPropagation(); return; }
      if (this.saveAsOpen) { this.toggleSaveAs(false); e.stopPropagation(); return; }
      e.stopPropagation();
      this.close();
      return;
    }
    if (!typing && (e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.stopPropagation(); this.close(); return; }
    // the game's hotkeys stay off while a field has the keyboard, and Space / Enter on a panel button only press the button
    if (typing || ((e.key === ' ' || e.key === 'Enter') && t instanceof HTMLButtonElement)) e.stopPropagation();
  }

  private onPauseToggle(): void {
    this.pauseWhileTuning = this.pauseBox.checked;
    savePausePreference(this.store, this.pauseWhileTuning);
    if (this.opened && this.pauseWhileTuning && this.hooks.isPaused?.() === false) { this.hooks.setPaused?.(true); this.pausedByPanel = true; }
    this.renderFoot();
  }

  private fillTemplates(): void {
    const list = this.hooks.templates?.() ?? [];
    if (list.length === this.findList.childElementCount) return;
    this.findList.replaceChildren(...list.map((t) => h('option', { value: t.label === t.id ? t.id : `${t.label} — ${t.id}` })));
  }

  private onFind(): void {
    const v = this.findInput.value.trim();
    const id = /(\S+\.\S+)$/.exec(v)?.[1] ?? v;
    const list = this.hooks.templates?.() ?? [];
    const hit = list.find((t) => t.id === id) ?? list.find((t) => t.label.toLowerCase() === v.toLowerCase());
    if (!hit) return;
    this.showTemplate(hit.id);
  }

  // ── rendering ───────────────────────────────────────────────────────────────────────────────────────────

  private render(): void {
    this.renderHead();
    this.renderUnit();
    this.renderBody();
    this.renderFoot();
  }

  private renderHead(): void {
    const inGame = this.inForce;
    this.inForceEl.replaceChildren('In game: ', h('b', { text: inGame.length === 0 ? vanillaLabel(this.game) : stackLabel(inGame) }));
    const layers = this.ctrl.stack.layers;
    const vanillaOn = layers.filter((l) => l.enabled).length === 0;
    const chips: Node[] = [h('button', { type: 'button', class: `tn-chip tn-vanilla${vanillaOn ? ' on' : ''}`, id: 'tuning-vanilla', 'aria-pressed': String(vanillaOn), title: `Back to stock ${this.game} values, at once`, text: 'Vanilla', onclick: () => this.vanilla() })];
    layers.forEach((l, i) => {
      const top = i === layers.length - 1;
      const n = changeCount(l.overlay);
      const chip = h('div', { class: `tn-chip tn-layer${top ? ' active' : ''}${l.enabled ? '' : ' off'}`, 'data-id': l.overlay.id },
        h('input', { type: 'checkbox', checked: l.enabled, 'aria-label': `${l.overlay.label}: apply`, title: l.enabled ? 'Applies (uncheck to leave it out)' : 'Left out', onchange: (e: Event) => { this.ctrl.setEnabled(l.overlay.id, (e.target as HTMLInputElement).checked); this.afterStackChange(); } }),
        h('span', { class: 'tn-chip-label', title: `${l.overlay.id}.json${top ? ' (edits go here)' : ''}`, text: l.overlay.label }),
        h('span', { class: 'tn-chip-count', text: n === 1 ? '1 change' : `${n} changes` }),
        top ? h('span', { class: 'tn-chip-edit', text: 'editing' }) : null,
        layers.length > 1 ? h('button', { type: 'button', class: 'tn-mini', 'aria-label': `Move ${l.overlay.label} up (applies later)`, title: 'Apply later (up)', text: '▲', disabled: top, onclick: () => { this.ctrl.move(l.overlay.id, 1); this.afterStackChange(); } }) : null,
        layers.length > 1 ? h('button', { type: 'button', class: 'tn-mini', 'aria-label': `Move ${l.overlay.label} down (applies earlier)`, title: 'Apply earlier (down)', text: '▼', disabled: i === 0, onclick: () => { this.ctrl.move(l.overlay.id, -1); this.afterStackChange(); } }) : null,
        h('button', { type: 'button', class: 'tn-mini', 'aria-label': `Remove ${l.overlay.label} from the stack`, title: 'Remove from the stack (it stays in Presets)', text: '×', onclick: () => { this.ctrl.remove(l.overlay.id); this.afterStackChange(); } }),
      );
      chips.push(chip);
    });
    this.stackEl.replaceChildren(...chips);
    // presets: Vanilla, the dev store's files, then what this session opened or saved
    const known = new Map<string, string>();
    for (const f of this.devFiles) known.set(`dev:${f.id}`, this.ctrl.library.get(f.id)?.label ?? f.id);
    for (const [id, o] of this.ctrl.library) if (!known.has(`dev:${id}`)) known.set(`lib:${id}`, o.label);
    this.presetSelect.replaceChildren(
      h('option', { value: '', text: 'Presets…' }),
      h('option', { value: 'vanilla', text: vanillaLabel(this.game) }),
      ...[...known].map(([value, label]) => h('option', { value, text: value.startsWith('dev:') ? `${label}  (preset folder)` : label })),
    );
    const active = this.ctrl.active;
    this.saveBtn.disabled = active === null;
    this.saveAsBtn.disabled = active === null;
    this.saveBtn.title = this.devAvailable ? 'Save to the preset folder' : 'Save as a file';
  }

  private renderUnit(): void {
    if (this.template === null) {
      this.unitEl.replaceChildren(h('p', { class: 'tn-empty', text: 'Select a unit to tune it, or find one by name.' }), this.findInput);
      return;
    }
    const template = this.template;
    const name = this.templateLabel ?? this.hooks.templates?.().find((t) => t.id === template)?.label ?? shortId(template);
    this.unitEl.replaceChildren(
      h('div', { class: 'tn-unitrow' }, h('span', { class: 'tn-unitname', id: 'tuning-unit', text: name }), h('code', { class: 'tn-id', text: this.template })),
      this.findInput,
    );
  }

  private renderBody(): void {
    this.body.removeAttribute('aria-busy');
    const focused = document.activeElement instanceof HTMLElement && this.body.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = focused?.dataset.key ?? null;
    const focusRole = focused?.dataset.role ?? null;
    const editingValue = focused instanceof HTMLInputElement && focused.value !== (focused.dataset.initial ?? '') ? focused.value : null;

    if (this.template === null) { this.body.replaceChildren(); return; }
    if (this.views.length === 0) {
      this.body.replaceChildren(h('p', { class: 'tn-empty', text: this.viewNote ?? (this.waitingId >= 0 ? 'Reading the unit…' : 'Nothing to tune on this unit.') }));
      return;
    }
    const groups = groupFieldViews(this.views);
    this.body.replaceChildren(...groups.map((g) => this.renderGroup(g)));
    if (focusKey !== null) {
      const again = this.body.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"][data-role="${focusRole ?? ''}"]`);
      if (again) {
        again.focus({ preventScroll: true });
        if (editingValue !== null && again instanceof HTMLInputElement) again.value = editingValue;
      }
    }
  }

  private renderGroup(g: ViewGroup<TuningFieldView>): El {
    const tag = g.live === 'newObjects' ? h('span', { class: 'tn-tag new', title: 'Only units made after the change get it; units on the field keep theirs', text: 'NEW UNITS' })
      : g.live === 'live' ? h('span', { class: 'tn-tag live', title: 'Units on the field pick it up at once', text: 'LIVE' }) : null;
    const head = h('div', { class: 'tn-ghead' }, h('h3', { class: 'tn-gtitle', text: g.title }), tag);
    const parts: Node[] = [head];
    const unfold = this.unfolded.has(g.key);
    // movement sets other than normal (panic, wander, upgraded ...) start folded: one line until asked for
    const changedHere = g.fields.some((f) => provenanceOf(f.view, f.unit).changed);
    if (g.group === 'movement' && !g.key.endsWith('|normal') && !unfold && !changedHere) {
      parts.push(h('button', { type: 'button', class: 'tn-more', 'aria-expanded': 'false', title: `Show all ${g.fields.length} fields of this movement set, not only the changed ones.`, text: `Show ${g.fields.length} fields`, onclick: () => { this.unfolded.add(g.key); this.renderBody(); } }));
      return h('section', { class: `tn-group g-${g.group} folded`, 'data-group': g.key, 'aria-label': g.title }, ...parts);
    }
    if (g.entry !== null) parts.push(this.renderDefLine(g));
    const table = h('table', { class: 'tn-rows' });
    const caption = h('caption', { class: 'tn-sr', text: g.title });
    // one column grid for every group, so values and inputs line up down the whole drawer
    const cols = h('colgroup', {}, h('col', { class: 'tn-c-label' }), h('col', { class: 'tn-c-val' }), h('col', { class: 'tn-c-edit' }), h('col', { class: 'tn-c-reset' }));
    table.append(caption, cols);
    const tbody = h('tbody');
    let folded = 0;
    for (const f of g.fields) {
      const p = provenanceOf(f.view, f.unit, this.labels());
      const pending = this.viewMode === 'base' ? this.patchOfField(g, f) : null;
      const changed = p.changed || pending !== null;
      if (!unfold && !f.core && !changed && (f.view.result === 0 || f.view.result === undefined)) { folded++; continue; }
      if (!unfold && g.group === 'armor' && !f.core && !changed) { folded++; continue; }
      tbody.append(...this.renderRow(g, f, p, pending));
    }
    table.append(tbody);
    parts.push(table);
    if (folded > 0 || unfold) {
      const label = unfold ? 'Show fewer' : g.group === 'armor' ? `Show ${folded} more damage types` : `Show ${folded} more ${folded === 1 ? 'field' : 'fields'} (at 0)`;
      const more = unfold ? 'Fold away the fields that are still at 0.' : g.group === 'armor' ? 'Show the damage types this armour is still at 0 for.' : 'Show the fields that are still at 0 as well.';
      parts.push(h('button', { type: 'button', class: 'tn-more', 'aria-expanded': String(unfold), title: more, text: label, onclick: () => { if (unfold) this.unfolded.delete(g.key); else this.unfolded.add(g.key); this.renderBody(); } }));
    }
    return h('section', { class: `tn-group g-${g.group}`, 'data-group': g.key, 'aria-label': g.title }, ...parts);
  }

  /** The definition line of a shared group: its id, who uses it, and the scope switch. */
  private renderDefLine(g: ViewGroup<TuningFieldView>): El {
    const template = this.template as string;
    const own = isOwnClone(g.entry as string, template);
    const sourceUsers = own && g.clonedFrom ? this.sharedUsers.get(`${g.kind}|${g.clonedFrom}`) ?? null : g.users;
    const others = (sourceUsers ?? []).filter((u) => u !== template);
    const shared = own || others.length > 0;
    const many = g.siblings.length > 0;
    const sources: { entry: string; clonedFrom: string | null }[] = [{ entry: g.entry as string, clonedFrom: g.clonedFrom }, ...g.fields.flatMap((f) => f.others).filter((v, i, a) => a.findIndex((x) => x.entry === v.entry) === i)];
    const names = many ? sources.map((v) => this.defName(v.entry, v.clonedFrom)) : [g.entry as string];
    const def = h('div', { class: 'tn-def' },
      h('code', { class: 'tn-id', title: g.via ?? '', text: names.join(', ') }),
      own ? h('span', { class: 'tn-dim', text: many ? `this unit's own copies, edited together` : `this unit's copy of ${g.clonedFrom ?? 'a shared definition'}` })
        : others.length > 0 ? h('span', { class: 'tn-dim', text: `shared with ${others.length} other ${others.length === 1 ? 'unit' : 'units'}${many ? `, ${names.length} locomotors edited together` : ''}` })
          : h('span', { class: 'tn-dim', text: many ? `${names.length} locomotors, edited together` : 'only this unit uses it' }),
    );
    if (many) def.append(h('span', { class: 'tn-note', text: `Values shown are ${names[0]}'s; ${names.slice(1).join(', ')} ${names.length > 2 ? 'take' : 'takes'} the same change.` }));
    if (!shared) return def;
    const scope = this.scopeOf(g);
    const total = sourceUsers === null ? null : sourceUsers.filter((u) => !u.includes(':')).length;
    const canAll = !own || this.ctrl.active?.patches.some((p) => p.op === 'clone' && p.entry === g.entry) === true;
    const seg = (s: EditScope, text: string, disabled: boolean): El => h('button', {
      type: 'button', class: `tn-seg${scope === s ? ' on' : ''}`, 'aria-pressed': String(scope === s), disabled,
      title: disabled ? 'This unit runs its own copy from a lower preset; edit that preset to change it for everyone' : s === 'unit' ? 'Change this value for this unit only.' : 'Change this value for every unit that uses this definition.',
      text, onclick: () => { if (scope !== s) this.setScope(g, s); },
    });
    const switcher = h('div', { class: 'tn-scope', role: 'group', 'aria-label': `${g.title}: who a change applies to` },
      seg('unit', 'This unit', false),
      seg('all', total === null ? 'All users' : `All ${total} users`, !canAll),
    );
    const list = (sourceUsers ?? []).map((u) => (u.includes(':') ? `${u} (fires it)` : shortId(u)));
    const users = list.length > 0 ? h('details', { class: 'tn-users' }, h('summary', { title: 'The units that use this definition, and what fires it.', text: 'Who uses it' }), h('p', { text: list.join(', ') }), g.via ? h('p', { class: 'tn-via' }, h('span', { class: 'tn-dim', text: 'via ' }), h('code', { text: g.via })) : null) : null;
    return h('div', { class: 'tn-defblock' }, def, switcher, users);
  }

  private renderRow(g: ViewGroup<TuningFieldView>, f: ViewGroup<TuningFieldView>['fields'][number], p: ReturnType<typeof provenanceOf>, pending: ReturnType<typeof patchFor>): Node[] {
    const key = fieldKey(g, f.view);
    const patch = this.patchOfField(g, f);
    const changed = p.changed || pending !== null;
    const id = `tn-f-${key.replace(/[^a-zA-Z0-9]+/g, '-')}`;
    const rowTag = g.live === 'mixed' ? h('span', { class: `tn-tag ${f.view.live === 'live' ? 'live' : 'new'}`, text: f.view.live === 'live' ? 'LIVE' : 'NEW UNITS' }) : null;
    const value = h('td', { class: 'tn-val' });
    if (changed) {
      const shownResult = pending !== null ? (pending.op === 'set' ? formatValue(pending.value, f.unit) : `${p.result} ${pending.op === 'mul' ? '×' : '+'} ${formatNumber(pending.value as number)}`) : p.result;
      value.append(h('span', { class: 'tn-base', text: p.start }), h('span', { class: 'tn-arrow', 'aria-hidden': 'true', text: '→' }), h('span', { class: 'tn-sr', text: ' becomes ' }), h('span', { class: 'tn-result', text: shownResult }));
    } else {
      value.append(h('span', { class: 'tn-now', text: p.result }));
    }
    const derived = derivedOf(f.view.row, f.view.result);
    if (derived) value.append(h('span', { class: 'tn-derived', text: derived }));


    const op = h('select', { class: 'tn-op', 'aria-label': `${f.label}: how to change it`, 'data-key': key, 'data-role': 'op' });
    for (const o of OPS) op.append(h('option', { value: o.op, text: o.text, title: o.name, selected: (patch?.op ?? 'set') === o.op }));
    const initial = patch ? formatNumber(patch.value as number) : '';
    const input = h('input', {
      type: 'number', class: 'tn-num', id, inputMode: 'decimal', step: f.integer && (patch?.op ?? 'set') === 'set' ? '1' : 'any',
      value: initial, 'aria-label': `${f.label}${f.unit ? ` (${f.unit})` : ''}: new value`,
      'data-key': key, 'data-role': 'value', 'data-initial': initial,
    });
    const commit = (): void => { if (input.value !== (input.dataset.initial ?? '') || op.value !== (patch?.op ?? 'set')) this.commitEdit(g, f, input.value, op.value as EditOp); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); commit(); } });
    input.addEventListener('change', commit);
    op.addEventListener('change', () => { if (input.value.trim() !== '') commit(); input.step = f.integer && op.value === 'set' ? '1' : 'any'; });
    const reset = h('button', { type: 'button', class: 'tn-reset', 'aria-label': `Reset ${f.label}`, title: 'Reset: remove this change from the overlay you are editing', text: '↺', disabled: patch === null, 'data-key': key, 'data-role': 'reset', onclick: () => this.resetRow(g, f) });

    const tr = h('tr', { class: `tn-row${changed ? ' changed' : ''}` },
      h('th', { scope: 'row' }, h('label', { for: id, text: f.label }), rowTag),
      value,
      h('td', { class: 'tn-edit' }, op, input),
      h('td', { class: 'tn-resetcell' }, reset),
    );
    const out: Node[] = [tr];
    if (changed) {
      const steps = h('ol', { class: 'tn-steps', 'aria-label': `${f.label}: where the value comes from` });
      steps.append(h('li', { class: 'tn-step base' }, h('span', { class: 'tn-step-who', text: p.origin.kind === 'clone' ? `copy of ${shortId(p.origin.from)}` : this.game }), h('span', { class: 'tn-step-what', text: p.start })));
      for (const s of p.steps) steps.append(h('li', { class: 'tn-step' }, h('span', { class: 'tn-step-who', text: s.label }), h('span', { class: 'tn-step-what', text: `${s.opText}${s.op === 'set' ? '' : ` → ${s.after}`}${s.rounded ? ' (rounded)' : ''}` })));
      // the other locomotors at the set took the same change from their own values
      for (const o of f.others) {
        const q = provenanceOf(o, f.unit, this.labels());
        if (q.changed) steps.append(h('li', { class: 'tn-step' }, h('span', { class: 'tn-step-who', text: this.defName(o.entry, o.clonedFrom) }), h('span', { class: 'tn-step-what', text: `${q.start} → ${q.result}` })));
      }
      if (pending !== null) steps.append(h('li', { class: 'tn-step pending' }, h('span', { class: 'tn-step-who', text: this.ctrl.active?.label ?? 'this overlay' }), h('span', { class: 'tn-step-what', text: `${pending.op === 'set' ? '=' : pending.op === 'add' ? '+' : '×'} ${formatNumber(pending.value as number)} (not previewed)` })));
      out.push(h('tr', { class: 'tn-steprow' }, h('td', { colSpan: 4 }, steps)));
    }
    return out;
  }

  /** A definition's name for people: this unit's copy reads as the one it was copied from, without the namespace. */
  private defName(entry: string, clonedFrom: string | null | undefined): string {
    return shortId(this.template !== null && isOwnClone(entry, this.template) && clonedFrom ? clonedFrom : entry);
  }

  private labels(): Map<string, string> {
    const m = new Map<string, string>();
    for (const l of this.ctrl.stack.layers) m.set(l.overlay.id, l.overlay.label);
    for (const [id, o] of this.ctrl.library) if (!m.has(id)) m.set(id, o.label);
    return m;
  }

  private renderFoot(): void {
    const restart = this.restartOnly();
    const dirty = this.ctrl.dirty;
    let text: string;
    let tone: Tone;
    if (restart.length > 0) {
      text = `${restart.length === 1 ? 'One change needs' : `${restart.length} changes need`} a restart and cannot apply live: ${restart.slice(0, 4).map((c) => `${shortId(c.entry)} ${c.path || '(clone)'}`).join(', ')}${restart.length > 4 ? '…' : ''}.`;
      tone = 'warn';
    } else if (this.status !== null) {
      ({ text, tone } = this.status);
    } else if (this.previewIssues.length > 0 && this.ctrl.working.length > 0) {
      text = `Preview unavailable: ${this.previewIssues.map((i) => i.message).join('; ')}`;
      tone = 'warn';
    } else if (dirty) {
      const n = this.ctrl.working.reduce((a, o) => a + changeCount(o), 0);
      text = this.ctrl.working.length === 0 ? 'Vanilla is not in the game yet.' : n === 0 ? 'No changes yet: edit a field below.' : `${n === 1 ? '1 change' : `${n} changes`} not in the game yet. Apply to send ${n === 1 ? 'it' : 'them'}.`;
      tone = n === 0 && this.ctrl.working.length > 0 ? 'quiet' : 'info';
    } else {
      text = this.ctrl.working.length === 0 ? `The game runs stock ${this.game} values.` : 'The game runs this stack.';
      tone = 'quiet';
    }
    this.statusEl.textContent = text;
    this.statusEl.dataset.tone = tone;
    this.applyBtn.disabled = restart.length > 0 || !dirty;
    this.restartBtn.hidden = !(restart.length > 0 && this.hooks.restart);
    this.restartBtn.textContent = this.ctrl.working.length === 0 ? 'Restart as Vanilla' : 'Restart with this stack';
    const live = this.classification ? this.classification.live.length : 0;
    const fresh = this.classification ? this.classification.newObjects.length : 0;
    this.applyBtn.title = this.classification && (live > 0 || fresh > 0) ? `Apply (Ctrl+Enter): ${live} live${fresh > 0 ? `, ${fresh} for new units` : ''}` : 'Apply the stack to the game (Ctrl+Enter)';
    if (this.warnings.length > 0) this.statusEl.title = this.warnings.map((w) => `${w.code}: ${w.message}`).join('\n');
    else this.statusEl.removeAttribute('title');
  }
}
