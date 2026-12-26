// Live content (Milestone 7, plan 7.2; docs/components/live-content.md): the body of `overlay.apply`.
//
//   1. `applyOverlays(baseDocs, stack)` against the world's own start ruleset (`world.live.ruleset`, held as docs);
//   2. the changed leaves against the start ruleset are classified by the registry (`liveFields.ts`); any `restart` leaf refuses the whole command;
//   3. an incremental compile of the entries that differ from the last accepted state (`compileWeapon`, `compileArmor`, `compileLocomotor`;
//      `compileTemplate` then `live.prepare` for changed objects), equal to a full compile (a property test);
//   4. the compiled definitions are updated IN PLACE (identity kept: `Object.assign` on the old object, new clone ids into the same Map);
//   5. `onContentChanged` on every live object's components, ascending id, module order;
//   6. the live diff and its hash (`World.hash()` writes `u32 fnv(liveDiff)` only when the diff is non-empty: decision M7-D4, so no golden hash moves
//      and apply-then-revert in one tick gives the base hashes), `contentState()`;
//   7. the `overlayApplied` event.
// `planStack` is the pure first half (1 + 2) that the worker's preview (`tuning.preview`) shares. No clock, no I/O: the sim stays pure.

import { applyOverlays, formatPath, arrayKeyRow, parsePath, patternOf, stackHash } from '@threat-command/packs/sim';
import type { ApplyOverlaysResult, OverlayChange, OverlayClassification, OverlayIssue, OverlayJson, OverlayLiveClass, OverlayTrace, OverlayV1, PathStep, RulesDocs } from '@threat-command/packs/sim';
import { DEFAULT_GAME_DATA } from '../contracts';
import type { ArmorDef, Command, CommandRejectDetail, CommandRejectReason, ContentChange, ContentState, LiveConfig, LocomotorDef, ScienceDef, SimContent, SimObject, SpecialPowerDef, TemplateDef, WeaponDef, World } from '../contracts';
import type { ScienceInput, SpecialPowerInput } from './economy';
import { createHashWriter } from '../math/hash';
import { canonicalJson } from './compile';
import { classifyClone, classifyLiveField } from './liveFields';
import { rulesetInputToDocs } from './overlays';
import { compileSciences, compileSpecialPowers } from './economy';
import { compileGameData } from './gameData';
import type { GameDataInput } from './gameData';
import { compileArmor, compileLocomotor, compileTemplate, compileWeapon } from './templates';
import type { ArmorInput, LocomotorInput, ObjectInput, WeaponInput } from './templates';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const sameJson = (a: unknown, b: unknown): boolean => a === b || canonicalJson(a) === canonicalJson(b);
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------------------------------------
// The changed leaves

/** A leaf of the effective ruleset that differs from the start ruleset. A clone is one leaf with path '' and the whole entry as its value. */
export interface LiveLeaf { kind: string; entry: string; path: string; value: unknown }

function diffValue(kind: string, entry: string, a: unknown, b: unknown, steps: readonly PathStep[], out: LiveLeaf[]): void {
  if (a === undefined && b === undefined) return;
  if ((a === undefined) !== (b === undefined)) {
    out.push({ kind, entry, path: formatPath(steps), value: b });
    return;
  }
  if (sameJson(a, b)) return;
  if (isRec(a) && isRec(b)) {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort(cmp)) {
      diffValue(kind, entry, a[key], b[key], [...steps, { name: key, selectors: [] }], out);
    }
    return;
  }
  if (Array.isArray(a) && Array.isArray(b) && steps.length > 0) {
    const row = arrayKeyRow(kind, patternOf(steps));
    const itemKey = (it: unknown): string | null => (row !== undefined && isRec(it) ? row.keys.map((k) => String(it[k])).join('\u0000') : null);
    const keysA = a.map(itemKey);
    const keysB = b.map(itemKey);
    if (row !== undefined && keysA.every((k) => k !== null) && keysB.length === keysA.length && keysB.every((k, i) => k === keysA[i])) {
      // the same items in the same order: descend by key
      b.forEach((item, i) => {
        const last = steps[steps.length - 1] as PathStep;
        const pairs = row.keys.map((k) => ({ key: k, value: String((item as Rec)[k]) }));
        diffValue(kind, entry, a[i], item, [...steps.slice(0, -1), { name: last.name, selectors: [pairs] }], out);
      });
      return;
    }
  }
  out.push({ kind, entry, path: formatPath(steps), value: b });
}

/** The leaves of `rules` that differ from `base`, over the entries the stack touched; sorted by (kind, entry, path). */
export function diffRules(base: RulesDocs, rules: RulesDocs, touched: ReadonlyMap<string, ReadonlySet<string>>): LiveLeaf[] {
  const out: LiveLeaf[] = [];
  for (const [kind, ids] of touched) {
    const baseById = new Map((base[kind]?.entries ?? []).filter((e) => ids.has((e as { id: string }).id)).map((e) => [(e as { id: string }).id, e] as const));
    const nowById = new Map((rules[kind]?.entries ?? []).filter((e) => ids.has((e as { id: string }).id)).map((e) => [(e as { id: string }).id, e] as const));
    for (const id of ids) {
      const was = baseById.get(id);
      const now = nowById.get(id);
      if (now === undefined) continue;
      if (was === undefined) out.push({ kind, entry: id, path: '', value: now });
      else diffValue(kind, id, was, now, [], out);
    }
  }
  return out.sort((x, y) => cmp(x.kind, y.kind) || cmp(x.entry, y.entry) || cmp(x.path, y.path));
}

/** The `type` of the component a `components[key=K].config.*` leaf goes into (the registry's body rows cover `body.*` only). */
function componentTypeOf(rules: RulesDocs, leaf: LiveLeaf, steps: readonly PathStep[]): string | undefined {
  if (leaf.kind !== 'objects' || steps[0]?.name !== 'components') return undefined;
  const key = steps[0].selectors[0]?.find((p) => p.key === 'key')?.value;
  const entry = (rules.objects?.entries ?? []).find((e) => (e as { id: string }).id === leaf.entry) as { components?: { key: string; type: string }[] } | undefined;
  return entry?.components?.find((c) => c.key === key)?.type;
}

/** The class of one changed leaf. */
export function classifyLeaf(rules: RulesDocs, leaf: LiveLeaf): OverlayLiveClass {
  if (leaf.path === '') return classifyClone(leaf.kind);
  const steps = parsePath(leaf.path);
  if (!Array.isArray(steps)) return 'restart';
  return classifyLiveField(leaf.kind, patternOf(steps), componentTypeOf(rules, leaf, steps));
}

export interface StackPlan {
  rules: RulesDocs;
  touched: ReadonlyMap<string, ReadonlySet<string>>;
  trace: OverlayTrace;
  warnings: OverlayIssue[];
  /** The leaves that differ from the base, sorted. */
  leaves: LiveLeaf[];
  /** The same leaves by class. */
  classification: OverlayClassification;
}

const asChange = (l: LiveLeaf): OverlayChange => ({ kind: l.kind, entry: l.entry, path: l.path });

/**
 * The ruleset a world started on: the stock `base` with its pre-compile overlays applied (`docs`), and the entries those overlays touched. With no start
 * stack that is `base` itself. The live diff, and so the hash, is measured from this.
 */
export interface StartState { docs: RulesDocs; touched: ReadonlyMap<string, ReadonlySet<string>> }

export function startStateOf(base: RulesDocs, startStack: readonly OverlayV1[] | undefined): { ok: true; start: StartState } | { ok: false; errors: OverlayIssue[] } {
  if (startStack === undefined || startStack.length === 0) return { ok: true, start: { docs: base, touched: new Map() } };
  const r = applyOverlays(base, startStack);
  return r.ok ? { ok: true, start: { docs: r.rules, touched: r.touched } } : { ok: false, errors: r.errors };
}

const unionTouched = (a: ReadonlyMap<string, ReadonlySet<string>>, b: ReadonlyMap<string, ReadonlySet<string>>): Map<string, Set<string>> => {
  const out = new Map<string, Set<string>>();
  for (const m of [a, b]) for (const [kind, ids] of m) for (const id of ids) (out.get(kind) ?? out.set(kind, new Set()).get(kind) as Set<string>).add(id);
  return out;
};

/**
 * `applyOverlays` plus the liveness classification of every changed leaf (the first half of an `overlay.apply`, and the worker's preview). `base` is the
 * stock ruleset the stack is applied to; the leaves are measured from `start` (default: `base`, no pre-compile overlays). Pure.
 */
export function planStack(base: RulesDocs, stack: readonly OverlayV1[], start: StartState = { docs: base, touched: new Map() }): { ok: true; plan: StackPlan } | { ok: false; errors: OverlayIssue[] } {
  const r: ApplyOverlaysResult = applyOverlays(base, stack);
  if (!r.ok) return { ok: false, errors: r.errors };
  const leaves = diffRules(start.docs, r.rules, unionTouched(r.touched, start.touched));
  const classification: OverlayClassification = { live: [], newObjects: [], restart: [] };
  for (const leaf of leaves) classification[classifyLeaf(r.rules, leaf)].push(asChange(leaf));
  return { ok: true, plan: { rules: r.rules, touched: r.touched, trace: r.trace, warnings: r.warnings, leaves, classification } };
}

// ---------------------------------------------------------------------------------------------------------
// Per-world state

/** What the world remembers between `overlay.apply` commands. Held per `LiveConfig` (one per world). */
interface LiveState {
  /** The stock ruleset (before the pre-compile overlays) as files, and the state the world started on; built on the first apply. */
  base: RulesDocs | null;
  start: StartState | null;
  /** The entries (by `kind|id`) the start stack and then the last accepted stack touched, as they are in the world's content now. */
  applied: Map<string, unknown>;
  stackHash: string | null;
  /** FNV-1a 32 of the live diff, or null while the diff is empty. */
  diffWord: number | null;
  applies: number;
  /** Save/load stage 2: the last accepted stack (what a checkpoint re-applies to a fresh world's content), or null before any. */
  stack: readonly OverlayV1[] | null;
}

// persist: explicit - the live content of a world: liveCheckpointOf / restoreLiveCheckpoint
const states = new WeakMap<LiveConfig, LiveState>();

function stateOf(live: LiveConfig): LiveState {
  let s = states.get(live);
  if (s === undefined) {
    s = { base: null, start: null, applied: new Map(), stackHash: null, diffWord: null, applies: 0, stack: null };
    states.set(live, s);
  }
  return s;
}

/** The word `World.hash()` appends: the hash of the live diff, or null while the diff is empty (then no bytes are written: decision M7-D4). */
export function liveHashWord(live: LiveConfig | undefined | null): number | null {
  return live === undefined || live === null ? null : (states.get(live)?.diffWord ?? null);
}

/** `World.contentState()`. */
export function liveContentState(live: LiveConfig | undefined | null, startContentHash: string): ContentState {
  const s = live === undefined || live === null ? undefined : states.get(live);
  return {
    startContentHash,
    stackHash: s?.stackHash ?? null,
    liveDiffHash: s?.diffWord == null ? null : s.diffWord.toString(16).padStart(8, '0'),
    applies: s?.applies ?? 0,
  };
}

/** Content may be shared between worlds only when neither has `live`: a live world claims its content, and a second world over the same content is refused. */
// persist: setup - which world claimed a content object, recorded when the world is made
const owners = new WeakMap<object, 'live' | 'shared'>();
export function claimLiveContent(content: SimContent, live: LiveConfig | undefined): void {
  const key = content.weapons ?? content.templates; // the compiled Maps (or, for hand-built content, the template list) are what a live apply updates in place
  const prev = owners.get(key);
  if (live === undefined) {
    if (prev === 'live') throw new Error('createWorld: this content belongs to a world with live content (overlay.apply updates it in place); compile content for each world (plan 7.2)');
    if (prev === undefined) owners.set(key, 'shared');
    return;
  }
  if (prev !== undefined) throw new Error('createWorld: this content is already used by another world; a world with live content needs a private compile (plan 7.2)');
  owners.set(key, 'live');
}

// ---------------------------------------------------------------------------------------------------------
// The command

const refuse = (world: World, command: Command, reason: CommandRejectReason, detail?: CommandRejectDetail): void => {
  world.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: [], reason, ...(detail === undefined ? {} : { detail }) });
};

function assignInPlace(old: object, next: object): void {
  const o = old as Rec;
  const n = next as Rec;
  for (const k of Object.keys(o)) if (!(k in n)) delete o[k];
  for (const k of Object.keys(n)) o[k] = n[k];
}

/** Template fields an `overlay.apply` may change in place; `index`, `kinds`, `geometry` and `layer` never change live. */
const TEMPLATE_LIVE_FIELDS = ['cost', 'visionRange', 'shroudClearRange', 'experience', 'weaponSets', 'armorSets', 'locomotorSets', 'components'] as const;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** Applies the stack of an accepted-so-far `overlay.apply` to `world` (which has `live`), or emits the refusal. */
export function applyLiveStack(world: World, command: Extract<Command, { type: 'overlay.apply' }>): void {
  const live = world.live as LiveConfig;
  const st = stateOf(live);
  const base = (st.base ??= rulesetInputToDocs(live.ruleset));
  if (st.start === null) {
    const s = startStateOf(base, live.startStack);
    if (!s.ok) throw new Error(`overlay.apply: the world's own start stack no longer applies: ${s.errors.map((e) => e.message).join('; ')}`);
    st.start = s.start;
    for (const [kind, ids] of s.start.touched) {
      for (const e of s.start.docs[kind]?.entries ?? []) if (ids.has((e as { id: string }).id)) st.applied.set(`${kind}|${(e as { id: string }).id}`, e);
    }
  }

  const planned = planStack(base, command.stack, st.start);
  if (!planned.ok) return refuse(world, command, 'overlayInvalid', { issues: planned.errors });
  const { plan } = planned;
  if (plan.classification.restart.length > 0) return refuse(world, command, 'overlayNotLive', { notLive: plan.classification.restart });

  // ---- which compiled definitions differ from the world's current ones: the entries of the last stack and of this one
  const content = world.content as Mutable<SimContent>;
  const baseEntry = (kind: string, id: string): unknown => (base[kind]?.entries ?? []).find((e) => (e as { id: string }).id === id);
  const nowEntries = new Map<string, unknown>();
  for (const [kind, ids] of plan.touched) {
    for (const e of plan.rules[kind]?.entries ?? []) if (ids.has((e as { id: string }).id)) nowEntries.set(`${kind}|${(e as { id: string }).id}`, e);
  }
  const keys = new Set([...st.applied.keys(), ...nowEntries.keys()]);
  const change = { weapons: new Set<string>(), armors: new Set<string>(), locomotors: new Set<string>(), templates: new Set<string>() };
  const removed: { kind: 'weapons' | 'armors' | 'locomotors'; id: string }[] = [];
  const updates: { kind: string; id: string; entry: unknown }[] = [];
  for (const key of [...keys].sort(cmp)) {
    const sep = key.indexOf('|');
    const kind = key.slice(0, sep);
    const id = key.slice(sep + 1);
    if (kind !== 'weapons' && kind !== 'armors' && kind !== 'locomotors' && kind !== 'objects' && kind !== 'sciences' && kind !== 'specialPowers' && kind !== 'gameData') continue; // other kinds have no live fields
    const was = st.applied.get(key) ?? baseEntry(kind, id);
    const now = nowEntries.get(key) ?? baseEntry(kind, id); // an entry the new stack no longer touches is back to the start ruleset
    if (now === undefined) {
      if (kind !== 'objects' && kind !== 'sciences' && kind !== 'specialPowers' && kind !== 'gameData' && was !== undefined) removed.push({ kind, id });
      continue;
    }
    if (was !== undefined && sameJson(was, now)) continue;
    updates.push({ kind, id, entry: now });
  }

  // ---- weapons, armours, locomotors: in place; clones are new entries in the same Map (combat's captured maps see them)
  const mapOf = <T>(name: 'weapons' | 'armors' | 'locomotors'): Map<string, T> => {
    let m = content[name] as Map<string, T> | undefined;
    if (m === undefined) {
      m = new Map<string, T>();
      (content as Rec)[name] = m;
    }
    return m;
  };
  const put = <T extends object>(map: Map<string, T>, id: string, next: T, set: Set<string>): void => {
    const old = map.get(id);
    if (old === undefined) map.set(id, next);
    else assignInPlace(old, next);
    set.add(id);
  };
  for (const u of updates) {
    if (u.kind === 'weapons') put<WeaponDef>(mapOf('weapons'), u.id, compileWeapon(u.entry as WeaponInput), change.weapons);
    else if (u.kind === 'armors') put<ArmorDef>(mapOf('armors'), u.id, compileArmor(u.entry as ArmorInput), change.armors);
    else if (u.kind === 'locomotors') put<LocomotorDef>(mapOf('locomotors'), u.id, compileLocomotor(u.entry as LocomotorInput), change.locomotors);
  }

  // ---- sciences and special powers (Milestone 6b): in place, read at the next purchase / the next recharge, so no component has anything to rebind
  for (const u of updates) {
    if (u.kind === 'sciences') {
      const next = compileSciences([u.entry as ScienceInput]).get(u.id) as ScienceDef;
      const map = content.sciences as Map<string, ScienceDef>;
      const old = map.get(u.id);
      if (old === undefined) map.set(u.id, next); else assignInPlace(old, next);
    } else if (u.kind === 'specialPowers') {
      const next = compileSpecialPowers([u.entry as SpecialPowerInput]).get(u.id) as SpecialPowerDef;
      const map = content.specialPowers as Map<string, SpecialPowerDef>;
      const old = map.get(u.id);
      if (old === undefined) map.set(u.id, next); else assignInPlace(old, next);
    }
  }

  // ---- game data (GLA milestone): `maxTunnelCapacity` is the one live field; the tunnel networks read it at the next enter. The shared default object is never written.
  for (const u of updates) {
    if (u.kind !== 'gameData' || content.gameData === DEFAULT_GAME_DATA) continue;
    (content.gameData as { maxTunnelCapacity?: number }).maxTunnelCapacity = compileGameData(u.entry as GameDataInput).maxTunnelCapacity;
  }

  // ---- templates: compile, run the engine parts' transform on the changed ones, assign the live fields into the existing objects
  for (const u of updates) {
    if (u.kind !== 'objects') continue;
    const existing = content.template(u.id) as Mutable<TemplateDef> | undefined;
    if (existing === undefined) continue; // a new object id is restart-only and was refused above
    const next = compileTemplate(u.entry as ObjectInput, existing.index);
    const prepared = live.prepare({ ...content, templates: [next] }).templates[0] as TemplateDef;
    for (const field of TEMPLATE_LIVE_FIELDS) (existing as Rec)[field] = (prepared as unknown as Rec)[field];
    change.templates.add(u.id);
  }

  // ---- rebind: every live object, ascending id, each component in module order
  if (change.weapons.size + change.armors.size + change.locomotors.size + change.templates.size > 0) {
    const contentChange: ContentChange = change;
    for (const obj of world.objects() as readonly SimObject[]) {
      const ctx = { tick: world.tick, world, self: obj };
      for (const c of obj.components) c.onContentChanged?.(ctx, contentChange);
    }
  }
  // a clone the new stack no longer carries goes after the rebind, so a ref that pointed at it has already gone back
  for (const r of removed) mapOf(r.kind).delete(r.id);

  // ---- state, hash word, event
  st.applied = nowEntries;
  st.stackHash = stackHash(command.stack);
  st.applies++;
  st.stack = command.stack;
  if (plan.leaves.length === 0) st.diffWord = null;
  else {
    const h = createHashWriter();
    h.str(canonicalJson(plan.leaves));
    st.diffWord = h.digest();
  }
  world.emit({
    type: 'overlayApplied', stackHash: st.stackHash, changed: plan.leaves.length,
    live: plan.classification.live.length, newObjects: plan.classification.newObjects.length,
  });
}

// ---------------------------------------------------------------------------------------------------------
// Save/load stage 2: the live content of a checkpoint

/** What a checkpoint keeps of a world's live content: the last accepted stack and the counters (the content itself follows from the stack). */
export interface LiveCheckpoint { stack: readonly OverlayV1[] | null; stackHash: string | null; diffWord: number | null; applies: number }

export function liveCheckpointOf(live: LiveConfig): LiveCheckpoint {
  const s = states.get(live);
  return { stack: s?.stack ?? null, stackHash: s?.stackHash ?? null, diffWord: s?.diffWord ?? null, applies: s?.applies ?? 0 };
}

/**
 * Brings a fresh world's content to a checkpoint's: the last accepted stack applied again (a stack is a whole stack over the start ruleset, so the
 * content after it does not depend on the stacks before), then the counters. Called before the load rebuilds the objects; the fresh world's own
 * objects and the event it emits are dropped by the restore.
 */
export function restoreLiveCheckpoint(world: World, cp: LiveCheckpoint): void {
  const live = world.live;
  if (live === null) throw new Error('restoreLiveCheckpoint: the world has no live content');
  if (cp.stack !== null) {
    applyLiveStack(world, { type: 'overlay.apply', player: 0, stack: [...cp.stack] });
    if (stateOf(live).stackHash !== cp.stackHash) throw new Error(`restoreLiveCheckpoint: the saved stack no longer applies the same way (stack ${stateOf(live).stackHash ?? 'refused'}, saved ${cp.stackHash ?? 'none'})`);
  }
  const st = stateOf(live);
  st.stackHash = cp.stackHash;
  st.diffWord = cp.diffWord;
  st.applies = cp.applies;
}

// Re-exported for the worker's preview and the CLI (one function draws the table in the panel and prints it).
export type { OverlayJson };
