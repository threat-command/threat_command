// The worker side of the tuning panel (Milestone 7 WP-B, plan 7.4 and 8). Answers `tuning.describe` and `tuning.preview` without touching the
// sim, over the same stock docs the world's live content applies stacks to:
// - a stack is always a FULL stack over the STOCK ruleset (what `overlay.apply` carries); it is planned with `planStack` (@threat-command/sim, WP-A), which
//   applies it (`applyOverlays`, with the trace) and classifies every leaf that differs from the world's START state (`startStateOf` of the
//   start stack) by the sim's registry. `[]` is Vanilla: when the start stack changed a restart-only field, its plan lists that field as
//   `restart`, and the panel offers "Restart as Vanilla".
// - `describe`: the catalogue fields of one template (`fieldSlotsOf`, @threat-command/client/tuning/catalog) with base, steps and result, resolved through
//   the template's set references AFTER the stack (a Crusader's gun fields are the fields of the weapon its set names, which is the clone once
//   "only this unit" has run), plus the template's reference fields (the panel's model reads them to clone).
// - `preview`: the same field views for the requested templates, the classification, the warnings and the stack hash.
// Users of shared definitions come from `referenceIndexFromRuleset` (@threat-command/importer/forge, WP-C), built once per world; a stack's own reference
// changes (clones, ref sets) are folded in from the touched objects. An index's `other` uses (a creation list or a death weapon firing it) are
// listed as `<kind>:<id>` users, so a definition anything else fires is always treated as shared and "only this unit" clones it (M7-D6).

import { stackHash as packsStackHash, traceKey } from '@threat-command/packs';
import type { OverlayClassification, OverlayIssue, OverlayJson, OverlayTrace, OverlayV1, RulesDocs } from '@threat-command/packs';
import { classifyLivePath, planStack, startStateOf } from '@threat-command/sim';
import type { Command, StartState, World } from '@threat-command/sim';
import type { ReferenceIndex } from '@threat-command/importer/forge';
import { defUsesOf, entryIndex, fieldSlotsOf, localUsersIndex, readPath, viaOf } from '@threat-command/client/tuning/catalog';
import type { SharedKind, UsersIndex } from '@threat-command/client/tuning/catalog';
import type { FromSim, ToSim, TuningFieldView } from './protocol';

/** What `simHost.init` hands the host once the world exists. */
export interface TuningHostContext {
  /**
   * The world's STOCK ruleset as docs (`rulesetInputToDocs` of `LiveConfig.ruleset`, before any overlay): the base every stack is applied to, as
   * the world's live content does (WP-A). May be a lazy getter.
   */
  readonly base: RulesDocs;
  /** `SimSetup.overlays`, the pre-compile stack the world started on (the stack in force until the first `overlay.apply`). */
  readonly startStack: readonly OverlayV1[];
  /** The running world, or null before the first `init`. */
  world(): World | null;
}

/** Seams for the tests (the defaults are the real planner, index and hash). */
export interface TuningHostOptions {
  plan?: typeof planStack;
  referenceIndex?: (rules: RulesDocs) => ReferenceIndex;
  stackHash?: (stack: readonly OverlayV1[]) => string;
}

type Resolved =
  | { ok: true; rules: RulesDocs; trace: OverlayTrace; warnings: OverlayIssue[]; classification: OverlayClassification; touched: ReadonlyMap<string, ReadonlySet<string>> }
  | { ok: false; issues: OverlayIssue[]; message: string };

const issue = (message: string): OverlayIssue => ({ severity: 'error', code: 'bad-document', overlay: '', patch: null, message });
const issueText = (issues: readonly OverlayIssue[]): string => issues.map((e) => `${e.code}${e.overlay ? ` (${e.overlay}${e.patch !== null ? ` #${e.patch}` : ''})` : ''}: ${e.message}`).join('; ');

/** `referenceIndexFromRuleset`'s answer as users per definition: set-slot objects, then `<kind>:<id>` for every other use. */
export function usersFromReferenceIndex(idx: ReferenceIndex): UsersIndex {
  const out: UsersIndex = { weapons: new Map(), armors: new Map(), locomotors: new Map() };
  for (const kind of ['weapons', 'armors', 'locomotors'] as const) {
    for (const [id, uses] of Object.entries(idx[kind])) {
      const objects = [...new Set(uses.flatMap((u) => (u.via === 'other' ? [] : [u.object])))].sort();
      const others = [...new Set(uses.flatMap((u) => (u.via === 'other' ? [u.from] : [])))].sort();
      out[kind].set(id, [...objects, ...others]);
    }
  }
  return out;
}

/**
 * The users index of a stack's result: the base index with the touched objects' set references moved to what they name after the stack (a clone gets
 * its one user, the shared id loses it). Copy-on-write: the base index is never changed.
 */
export function usersAfter(base: UsersIndex, before: RulesDocs, after: RulesDocs, touched: ReadonlyMap<string, ReadonlySet<string>>): UsersIndex {
  const ids = touched.get('objects');
  if (!ids || ids.size === 0) return base;
  const out: UsersIndex = { weapons: new Map(base.weapons), armors: new Map(base.armors), locomotors: new Map(base.locomotors) };
  const was = entryIndex(before, 'objects');
  const now = entryIndex(after, 'objects');
  const refsOf = (e: Record<string, unknown> | undefined): [SharedKind, string][] => (e ? defUsesOf(e).map((d) => [d.kind, d.id]) : []);
  for (const id of ids) {
    for (const [kind, def] of refsOf(was.get(id))) out[kind].set(def, (out[kind].get(def) ?? []).filter((u) => u !== id));
    for (const [kind, def] of refsOf(now.get(id))) {
      const list = out[kind].get(def) ?? [];
      if (list.includes(id)) continue;
      const objects = list.filter((u) => !u.includes(':'));
      const others = list.filter((u) => u.includes(':'));
      out[kind].set(def, [...[...objects, id].sort(), ...others]);
    }
  }
  return out;
}

export class TuningHost {
  private ctx: TuningHostContext | null = null;
  /** The stack in force: the start stack, then the stack of the last `overlay.apply` the host saw (it is the full desired stack, so it replaces). */
  private stack: readonly OverlayV1[] = [];
  private start: { ok: true; start: StartState } | { ok: false; errors: OverlayIssue[] } | null = null;
  private baseUsers: UsersIndex | null = null;
  /** Where the users index came from (the panel's footnote, the tests). */
  usersSource: 'reference-index' | 'local' = 'local';
  private last: { key: string; resolved: Resolved; users: UsersIndex | null } | null = null;
  private readonly plan: typeof planStack;
  private refIndex: NonNullable<TuningHostOptions['referenceIndex']>;
  /** The Forge bridge (a slice of the importer) is loaded on the first tuning question, never at start-up: the play path loads no importer code until the Tuning panel is used. */
  private forge: Promise<void> | null;
  private forgeReady: boolean;
  private readonly hashOf: NonNullable<TuningHostOptions['stackHash']>;

  constructor(private readonly post: (message: FromSim) => void, opts: TuningHostOptions = {}) {
    this.plan = opts.plan ?? planStack;
    this.refIndex = opts.referenceIndex ?? ((): never => { throw new Error('the Forge bridge is not loaded yet'); });
    this.forge = opts.referenceIndex === undefined ? null : Promise.resolve();
    this.forgeReady = opts.referenceIndex !== undefined;
    this.hashOf = opts.stackHash ?? packsStackHash;
  }

  /** `simHost.init` calls this with the new world's context. */
  bind(ctx: TuningHostContext | null): void {
    this.ctx = ctx;
    this.stack = ctx?.startStack ?? [];
    this.start = null;
    this.baseUsers = null;
    this.last = null;
  }

  /** `simHost` forwards every command it enqueues so the host knows the stack in force. */
  noteCommand(command: Command): void {
    if (command.type === 'overlay.apply') this.stack = command.stack;
  }

  get stackInForce(): readonly OverlayV1[] { return this.stack; }
  get isBound(): boolean { return this.ctx !== null; }

  /** Runs `work` now when the reference index is ready (always, when one was injected), else after the Forge bridge has loaded. */
  private whenForge(work: () => void): void {
    if (this.forgeReady) { work(); return; }
    this.forge ??= import('@threat-command/importer/forge').then((m) => { this.refIndex = m.referenceIndexFromRuleset; this.forgeReady = true; });
    void this.forge.then(work, () => { this.forgeReady = true; work(); }); // a bridge that cannot load leaves the local users index, as a throwing one already did
  }

  /** Loads the Forge bridge now (tests and a caller that wants the first answer without the wait). */
  whenReady(): Promise<void> {
    if (this.forgeReady) return Promise.resolve();
    this.forge ??= import('@threat-command/importer/forge').then((m) => { this.refIndex = m.referenceIndexFromRuleset; this.forgeReady = true; });
    return this.forge.catch(() => { this.forgeReady = true; });
  }

  describe(msg: Extract<ToSim, { t: 'tuning.describe' }>): void { this.whenForge(() => this.describeNow(msg)); }
  preview(msg: Extract<ToSim, { t: 'tuning.preview' }>): void { this.whenForge(() => this.previewNow(msg)); }

  private describeNow(msg: Extract<ToSim, { t: 'tuning.describe' }>): void {
    const ctx = this.ctx;
    if (!ctx) { this.post({ t: 'tuning', id: msg.id, result: { ok: false, message: 'No game is running.' } }); return; }
    const stack = msg.stack ?? this.stack;
    const r = this.resolve(ctx, stack);
    if (!r.ok) { this.post({ t: 'tuning', id: msg.id, result: { ok: false, message: r.message } }); return; }
    const template = entryIndex(r.rules, 'objects').get(msg.template);
    if (!template) { this.post({ t: 'tuning', id: msg.id, result: { ok: false, message: `${msg.template} is not in this ruleset` } }); return; }
    const fields = this.views(ctx, msg.template, r, stack);
    this.post({ t: 'tuning', id: msg.id, result: { ok: true, template: msg.template, label: typeof template.label === 'string' ? template.label : null, fields } });
  }

  private previewNow(msg: Extract<ToSim, { t: 'tuning.preview' }>): void {
    const ctx = this.ctx;
    if (!ctx) { this.post({ t: 'tuningPreview', id: msg.id, result: { ok: false, issues: [issue('No game is running.')] } }); return; }
    const r = this.resolve(ctx, msg.stack);
    if (!r.ok) { this.post({ t: 'tuningPreview', id: msg.id, result: { ok: false, issues: r.issues } }); return; }
    const templates: Record<string, TuningFieldView[]> = {};
    for (const t of msg.templates ?? []) templates[t] = this.views(ctx, t, r, msg.stack);
    this.post({ t: 'tuningPreview', id: msg.id, result: { ok: true, stackHash: this.hashOf(msg.stack), classification: r.classification, warnings: r.warnings, templates } });
  }

  private startState(ctx: TuningHostContext): { ok: true; start: StartState } | { ok: false; errors: OverlayIssue[] } {
    return (this.start ??= startStateOf(ctx.base, ctx.startStack));
  }

  /** Plans a stack over the stock docs, measured from the world's start state; the last answer is kept (describe and preview of one stack plan once). */
  private resolve(ctx: TuningHostContext, stack: readonly OverlayV1[]): Resolved {
    const key = JSON.stringify(stack);
    if (this.last?.key === key) return this.last.resolved;
    const start = this.startState(ctx);
    let resolved: Resolved;
    if (!start.ok) {
      resolved = { ok: false, issues: start.errors, message: `the game's start overlays do not apply: ${issueText(start.errors)}` };
    } else {
      const p = this.plan(ctx.base, stack, start.start);
      resolved = p.ok
        ? { ok: true, rules: p.plan.rules, trace: p.plan.trace, warnings: p.plan.warnings, classification: p.plan.classification, touched: p.plan.touched }
        : { ok: false, issues: p.errors, message: issueText(p.errors) };
    }
    this.last = { key, resolved, users: null };
    return resolved;
  }

  private usersOfBase(ctx: TuningHostContext): UsersIndex {
    if (this.baseUsers) return this.baseUsers;
    try {
      this.baseUsers = usersFromReferenceIndex(this.refIndex(ctx.base));
      this.usersSource = 'reference-index';
    } catch {
      this.baseUsers = localUsersIndex(ctx.base);
      this.usersSource = 'local';
    }
    return this.baseUsers;
  }

  private usersFor(ctx: TuningHostContext, r: Extract<Resolved, { ok: true }>): UsersIndex {
    const base = this.usersOfBase(ctx);
    if (!this.last || this.last.resolved !== r) return usersAfter(base, ctx.base, r.rules, r.touched);
    return (this.last.users ??= usersAfter(base, ctx.base, r.rules, r.touched));
  }

  /** The panel's field views of one template under a stack. */
  private views(ctx: TuningHostContext, templateId: string, r: Extract<Resolved, { ok: true }>, stack: readonly OverlayV1[]): TuningFieldView[] {
    const users = this.usersFor(ctx, r);
    const clonedFrom = cloneSources(stack);
    const byKind = new Map<string, Map<string, Record<string, unknown>>>();
    const entryOf = (kind: string, id: string): Record<string, unknown> | undefined => {
      let m = byKind.get(kind);
      if (!m) { m = entryIndex(r.rules, kind); byKind.set(kind, m); }
      return m.get(id);
    };
    const out: TuningFieldView[] = [];
    for (const slot of fieldSlotsOf(templateId, r.rules)) {
      const live = classifyLivePath(slot.kind, slot.path, slot.componentType ?? undefined);
      if (live === 'restart') continue; // the catalogue test keeps this from happening; never offer a restart-only field
      const value = readPath(entryOf(slot.kind, slot.entry), slot.path);
      const t = r.trace.get(traceKey(slot.kind, slot.entry, slot.path));
      const from = t?.clonedFrom ?? clonedFrom.get(`${slot.kind}|${slot.entry}`) ?? null;
      out.push({
        row: slot.row.id,
        kind: slot.kind,
        entry: slot.entry,
        path: slot.path,
        via: viaOf(slot),
        base: t ? t.base : from !== null ? undefined : value,
        clonedFrom: from,
        steps: t ? [...t.steps] : [],
        result: t ? t.result : (value as OverlayJson | undefined),
        live,
        users: slot.def ? [...(users[slot.def.kind].get(slot.def.id) ?? [])] : [],
      });
    }
    return out;
  }
}

/** `kind|clone id` -> the id it was cloned from, for every `clone` in the stack (the first wins: a later one is `clone-reused`). */
function cloneSources(stack: readonly OverlayV1[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const o of stack) for (const p of o.patches) if (p.op === 'clone' && !m.has(`${p.kind}|${p.entry}`)) m.set(`${p.kind}|${p.entry}`, p.from);
  return m;
}
