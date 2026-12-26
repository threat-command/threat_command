// Adapters between the compiler's `RulesetInput` and the ruleset files `applyOverlays` works on (`RulesDocs`), so fixture rulesets (`kit.ruleset()`
// returns a `RulesetInput`) and real packs share one applier (plan 7.1), and `overlayRuleset` for the callers that hold a `RulesetInput` (the scenario
// runner and the sim host). Milestone 7 WP-A.
//
// `rulesetInputToDocs` puts each kind's entries (sorted by id, as a pack file is) in a doc `{ schema: 'gen.rules/3', entries }`, and supplies the
// `gen.rules/3` defaults of the fields a partial fixture entry omits (`fx.Crusader` has no `cost`), so an overlay can address them. The defaults are
// exactly the compiler's own (`?? 0`, `?? []`), so `compileContent(docsToRulesetInput(rulesetInputToDocs(x)))` equals `compileContent(x)` except for the
// content hash (which hashes the input, and the input gained the defaults); a full entry of a real pack is copied unchanged. `docsToRulesetInput` is the
// inverse (`rulesetFromFiles` semantics). Entries are shallow copies that share their untouched nested values with the input; `applyOverlays` copies what it
// patches.

import { applyOverlays } from '@threat-command/packs/sim';
import type { ApplyOverlaysResult, OverlayIssue, OverlayTrace, OverlayV1, RulesDocs } from '@threat-command/packs/sim';
import { rulesetFromFiles } from './compile';
import type { RulesetInput } from './compile';

type Rec = Record<string, unknown>;
/** The schema the docs claim: 3, 4 when the input carries a gen.rules/4 field (a power's `radiusCursorRadius`, a faction's `purchaseScienceSets`), or 5 (see below), so the overlay applier validates an entry against the shapes of its schema. */
function schemaOf(input: RulesetInput): string {
  // two-paths TP3: 6 when the game data carries `hooks` (a gen.rules/6 pack always writes it)
  if (input.gameData !== undefined && 'hooks' in (input.gameData as Rec)) return 'gen.rules/6';
  // GLA milestone: 5 when the game data carries `maxTunnelCapacity` (a gen.rules/5 pack always writes it), so the overlay applier validates against the v5 shapes
  if (input.gameData !== undefined && 'maxTunnelCapacity' in (input.gameData as Rec)) return 'gen.rules/5';
  const v4 = (input.specialPowers ?? []).some((e) => 'radiusCursorRadius' in e) || (input.factions ?? []).some((e) => 'purchaseScienceSets' in e);
  return v4 ? 'gen.rules/4' : 'gen.rules/3';
}

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function fillObject(o: Rec): Rec {
  const vision = (o.vision ?? {}) as Rec;
  const range = (vision.range as number | undefined) ?? 0;
  const cost = (o.cost ?? {}) as Rec;
  const exp = o.experience as Rec | undefined;
  const out: Rec = {
    ...o,
    cost: { ...cost, money: cost.money ?? 0, buildTimeSec: cost.buildTimeSec ?? 0, refund: cost.refund ?? 0 },
    vision: { ...vision, range, shroudClearRange: vision.shroudClearRange ?? range, revealToAllRange: vision.revealToAllRange ?? 0 },
    energy: { production: 0, bonus: 0, ...((o.energy ?? {}) as Rec) },
    experience: exp === undefined ? { value: [0, 0, 0, 0], required: [0, 0, 0, 0], trainable: false } : exp,
    transportSlots: o.transportSlots ?? 0,
    armorSets: o.armorSets ?? [],
    weaponSets: ((o.weaponSets ?? []) as Rec[]).map((s) => ({ ...s, shareReloadTime: s.shareReloadTime ?? false, lockSharedAcrossSets: s.lockSharedAcrossSets ?? false })),
    locomotorSets: o.locomotorSets ?? [],
    components: ((o.components ?? []) as Rec[]).map((c) => (c.config === undefined ? { ...c, config: {} } : c)),
  };
  return out;
}

function fillWeapon(w: Rec): Rec {
  return {
    ...w,
    minRange: w.minRange ?? 0,
    projectile: w.projectile ?? null,
    projectileSpeed: w.projectileSpeed ?? 999999,
    clipSize: w.clipSize ?? 0,
    clipReloadMs: w.clipReloadMs ?? 0,
    autoReload: w.autoReload ?? 'yes',
    preAttackDelayMs: w.preAttackDelayMs ?? 0,
    preAttackType: w.preAttackType ?? 'perShot',
    radiusDamageAffects: w.radiusDamageAffects ?? ['allies', 'enemies', 'neutrals'],
    targets: w.targets ?? ['ground'],
    bonuses: w.bonuses ?? [],
  };
}

function fillLocomotor(l: Rec): Rec {
  const speed = l.speed as number;
  const accel = (l.acceleration as number | undefined) ?? 0;
  const lift = (l.lift as number | undefined) ?? 0;
  const turn = (l.turnRateDegPerSec as number | undefined) ?? 0;
  return {
    ...l,
    speedDamaged: l.speedDamaged ?? speed,
    minSpeed: l.minSpeed ?? 0,
    minTurnSpeed: l.minTurnSpeed ?? 0,
    acceleration: accel,
    accelerationDamaged: l.accelerationDamaged ?? accel,
    braking: l.braking ?? 99999,
    lift,
    liftDamaged: l.liftDamaged ?? lift,
    turnRateDegPerSec: turn,
    turnRateDamagedDegPerSec: l.turnRateDamagedDegPerSec ?? turn,
    preferredHeight: l.preferredHeight ?? 0,
    appearance: l.appearance ?? 'other',
    zAxis: l.zAxis ?? 'noZMotiveForce',
  };
}

const FILLERS: Readonly<Record<string, (e: Rec) => Rec>> = { objects: fillObject, weapons: fillWeapon, locomotors: fillLocomotor };
const PLAIN_KINDS = ['armors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'skirmishAi'] as const;

export function rulesetInputToDocs(input: RulesetInput): RulesDocs {
  const docs: Record<string, { schema: string; entries: readonly unknown[] }> = {};
  const SCHEMA = schemaOf(input);
  const put = (kind: string, list: readonly unknown[] | undefined): void => {
    if (list === undefined) return;
    const fill = FILLERS[kind];
    const entries = (list as readonly Rec[]).map((e) => (fill === undefined ? e : fill(e))).sort((a, b) => byId(a as { id: string }, b as { id: string }));
    docs[kind] = { schema: SCHEMA, entries };
  };
  put('objects', input.objects);
  put('weapons', input.weapons);
  put('locomotors', input.locomotors);
  for (const kind of PLAIN_KINDS) put(kind, input[kind] as readonly unknown[] | undefined);
  if (input.gameData !== undefined) {
    const g = input.gameData as Rec;
    docs.gameData = { schema: SCHEMA, entries: [g.id === undefined ? { ...g, id: 'gameData' } : g] };
  }
  return docs;
}

export function docsToRulesetInput(docs: RulesDocs, roster?: RulesetInput['roster']): RulesetInput {
  return rulesetFromFiles(docs, roster);
}

/** Applies a stack to a `RulesetInput` (through the adapters). On success the caller compiles `docsToRulesetInput(result.rules)`. */
export function applyOverlaysToInput(input: RulesetInput, stack: readonly OverlayV1[]): ApplyOverlaysResult {
  return applyOverlays(rulesetInputToDocs(input), stack);
}

/**
 * The ruleset a game starts from: `input` with the pre-compile `stack` applied. An EMPTY stack is today's path, the input itself (so every existing content
 * hash and golden stays), and a failed stack is `{ ok: false, errors }` (the game does not start on a half-applied preset).
 */
export function overlayRuleset(input: RulesetInput, stack: readonly OverlayV1[], pack?: string):
  { ok: true; input: RulesetInput; result: Extract<ApplyOverlaysResult, { ok: true }> | null } | { ok: false; errors: OverlayIssue[] } {
  if (stack.length === 0) return { ok: true, input, result: null };
  const wrong = pack === undefined ? [] : packMismatches(stack, pack);
  if (wrong.length > 0) return { ok: false, errors: wrong };
  const result = applyOverlaysToInput(input, stack);
  if (!result.ok) return { ok: false, errors: result.errors };
  return { ok: true, input: docsToRulesetInput(result.rules, input.roster), result };
}

/** The overlays of `stack` made for another ruleset pack than `pack` (the one the game plays): `pack-mismatch`, one per overlay. The mod app's two games never mix through this. */
export function packMismatches(stack: readonly OverlayV1[], pack: string): OverlayIssue[] {
  const out: OverlayIssue[] = [];
  for (const ov of stack) {
    if (ov.targets.pack !== pack) {
      out.push({ severity: 'error', code: 'pack-mismatch', overlay: ov.id, patch: null, at: 'targets.pack', message: `the overlay is made for ${ov.targets.pack}, this game plays ${pack}` });
    }
  }
  return out;
}

/** The `madeAgainst` warnings (`base-changed`) of a stack against the content hash it is applied to (`applyOverlays` does not know the hash). */
export function baseChangedWarnings(stack: readonly OverlayV1[], contentHash: string): OverlayIssue[] {
  const out: OverlayIssue[] = [];
  for (const ov of stack) {
    if (ov.madeAgainst !== undefined && ov.madeAgainst.contentHash !== contentHash) {
      out.push({
        severity: 'warning', code: 'base-changed', overlay: ov.id, patch: null, at: 'madeAgainst.contentHash',
        message: `the overlay was made against content ${ov.madeAgainst.contentHash}, this is ${contentHash}`,
      });
    }
  }
  return out;
}

/**
 * The per-field trace as text, one block per field: `kind entry path`, the base value, each overlay's change in stack order, the result. `entry` limits it to
 * one entry id. The panel draws the same rows from the same `OverlayTrace`, so `npm run overlay -- explain` and the panel agree by construction.
 */
export function formatTrace(trace: OverlayTrace, entry?: string): string[] {
  const out: string[] = [];
  const show = (v: unknown): string => (v === undefined ? '(none)' : JSON.stringify(v));
  for (const [key, t] of [...trace].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const [kind, id, ...rest] = key.split('|');
    if (entry !== undefined && id !== entry) continue;
    out.push(`${kind} ${id} ${rest.join('|')}`);
    out.push(`    base    ${t.clonedFrom === undefined ? show(t.base) : `(cloned from ${t.clonedFrom})`}`);
    for (const s of t.steps) out.push(`    ${s.overlay}#${s.patch}  ${s.op} ${show(s.value)}   ${show(s.before)} -> ${show(s.after)}${s.rounded === true ? '  (rounded)' : ''}`);
    out.push(`    result  ${show(t.result)}`);
  }
  return out;
}

/** A readable one-line form of the errors of a failed stack (for thrown errors and CLI output). */
export function formatOverlayIssues(issues: readonly OverlayIssue[]): string {
  return issues.map((i) => `${i.severity} ${i.code} in ${i.overlay || '(stack)'}${i.patch === null ? '' : ` patch ${i.patch}`}${i.path === undefined ? '' : ` ${i.kind ?? ''} ${i.entry ?? ''} ${i.path}`}: ${i.message}`).join('\n');
}
