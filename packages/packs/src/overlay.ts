// gen.overlay/1: the tuning overlay (Milestone 7, plan docs/plans/milestone-7.md section 6; spec docs/formats/overlay.md).
// Owner: M7 phase 0 (types, vocabulary and the helpers every package shares). The validator, the applier and the converter are
// WP-A's (validateOverlay.ts, applyOverlay.ts, migrateOverlay.ts); this file is frozen, and a change goes through the orchestrator.
//
// An overlay is a small JSON patch on the `zh-rules` ruleset files. It addresses an entry by kind and id, a field by engine
// path (overlayPath.ts) and carries values in ruleset units (the unit is in the field name). Pure: type-only imports, so the
// file loads in the browser, in the sim worker, in Node and in the Forge bridge bundle.

import type { JsonValueV0, RulesKindV3 } from './rules';

export const OVERLAY_SCHEMA = 'gen.overlay/1' as const;

/** Any JSON value (the ruleset's own type). */
export type OverlayJson = JsonValueV0;

/** The kinds a patch can name: the `gen.rules/3` kinds (a test pins this list to `RULES_KINDS_V3`). */
export const OVERLAY_KINDS = [
  'objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands',
  'objectCreationLists', 'factions', 'gameData', 'crates', 'skirmishAi',
] as const satisfies readonly RulesKindV3[];

export const OVERLAY_OPS = ['set', 'add', 'mul', 'clone'] as const;
export type OverlayOp = (typeof OVERLAY_OPS)[number];

/** The kinds `clone` can copy (the ones other entries reference by id, plus whole objects). */
export const OVERLAY_CLONE_KINDS = ['weapons', 'armors', 'locomotors', 'objects'] as const;
export type OverlayCloneKind = (typeof OVERLAY_CLONE_KINDS)[number];

/** `source.tool` values. */
export const OVERLAY_SOURCE_TOOLS = ['game-panel', 'generals-forge', 'mod-app', 'hand'] as const;
export type OverlaySourceTool = (typeof OVERLAY_SOURCE_TOOLS)[number];

/** `id` of an overlay; the file is `<id>.json`. */
export const OVERLAY_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Entries an overlay creates (`clone`) live in this namespace, never in a ruleset pack's (`zh.`). */
export const OVERLAY_CLONE_PREFIX = 'ov.';
/** Suffix both editors write after the source name: `ov.<FromName>_MOD_<ObjectName>` (Forge's `.big` export uses the same). */
export const OVERLAY_CLONE_INFIX = '_MOD_';

export interface OverlaySource {
  tool: OverlaySourceTool;
  /** The Forge profile id, or null. */
  ref: string | null;
  /** ISO 8601 time string. */
  exportedAt: string;
}

export type OverlayPatchV1 =
  | { op: 'set'; kind: RulesKindV3; entry: string; path: string; value: OverlayJson }
  | { op: 'add' | 'mul'; kind: RulesKindV3; entry: string; path: string; value: number }
  | { op: 'clone'; kind: OverlayCloneKind; entry: string; from: string };

export interface OverlayV1 {
  schema: typeof OVERLAY_SCHEMA;
  id: string;
  label: string;
  description?: string;
  /** `pack` is `zh-rules` or `fixture:<name>`; `schema` is a range over the ruleset schema integer (overlayTargets.ts). */
  targets: { pack: string; schema: string };
  /** The compiled base this overlay was made on. A mismatch is the warning `base-changed`, never an error. */
  madeAgainst?: { contentHash: string };
  source?: OverlaySource;
  /** Applied in order. May be empty (a no-op overlay is valid). */
  patches: OverlayPatchV1[];
}

// ---------------------------------------------------------------------------------------------------------
// Issues

/** Codes that reject a stack (nothing is applied). */
export const OVERLAY_ERROR_CODES = [
  'bad-document', 'bad-id', 'unknown-key', 'bad-op', 'bad-kind', 'bad-path', 'unknown-entry', 'unknown-field', 'no-such-item',
  'ambiguous-key', 'not-addressable', 'no-descriptor', 'immutable-field', 'bad-value', 'not-a-number', 'clone-exists', 'clone-kind',
  'dangling-ref', 'invalid-result', 'targets-mismatch', 'duplicate-overlay', 'pack-mismatch',
] as const;
/** Codes that never reject. */
export const OVERLAY_WARNING_CODES = ['repeated-path', 'base-changed', 'clone-reused'] as const;
export type OverlayErrorCode = (typeof OVERLAY_ERROR_CODES)[number];
export type OverlayWarningCode = (typeof OVERLAY_WARNING_CODES)[number];
export type OverlayIssueCode = OverlayErrorCode | OverlayWarningCode;

/**
 * One problem. `overlay` is the overlay id ('' when unknown, as `parsePath` and `parseTargetsRange` report it), `patch` the patch index
 * or null for a document-level problem, `at` the JSON path inside the overlay document of the offending value (`id`, `targets.schema`,
 * `patches[2].op`, `patches[0].value`; absent when the whole document is at fault), `kind` and `entry` the patch's, and `path` the
 * patch's full field path STRING AS WRITTEN (`weaponSets[key=upgraded].weapons[slot=primary].ref`), never a JSON path. `message` names the
 * failing step, for example `weaponSets[key=upgraded]: no item with key "upgraded" (have "", "playerUpgrade")`. Tests compare these
 * fields literally.
 */
export interface OverlayIssue {
  severity: 'error' | 'warning';
  code: OverlayIssueCode;
  overlay: string;
  patch: number | null;
  at?: string;
  kind?: string;
  entry?: string;
  path?: string;
  message: string;
}

// ---------------------------------------------------------------------------------------------------------
// Application

/** Ruleset files by kind, as `rulesetFromFiles` reads them (`{ schema, entries }` each); never mutated by the applier. */
export type RulesDocs = Readonly<Record<string, { schema: string; entries: readonly unknown[] }>>;

/** The entries the applied stack touched, by kind: ids of changed entries and of clones. */
export type TouchedEntries = ReadonlyMap<string, ReadonlySet<string>>;

/** One patch's effect on one field. `rounded` is set when an integer field was rounded half away from zero after `add` or `mul`. */
export interface OverlayTraceStep {
  overlay: string;
  patch: number;
  op: 'set' | 'add' | 'mul';
  value: OverlayJson;
  before: OverlayJson;
  after: OverlayJson;
  rounded?: boolean;
}

/** A field's history. `base` is the value in the stack's base ruleset, undefined for a clone's fields (`clonedFrom` names the source). */
export interface OverlayTraceEntry {
  base: OverlayJson | undefined;
  clonedFrom?: string;
  steps: readonly OverlayTraceStep[];
  result: OverlayJson | undefined;
}

/** Keyed by `traceKey(kind, entry, path)`. Steps are in stack order. */
export type OverlayTrace = ReadonlyMap<string, OverlayTraceEntry>;

/** The key of a trace entry: `kind|entry|path` (the path is the canonical text, see `formatPath`). */
export const traceKey = (kind: string, entry: string, path: string): string => `${kind}|${entry}|${path}`;

export type ApplyOverlaysResult =
  | { ok: true; rules: RulesDocs; touched: TouchedEntries; trace: OverlayTrace; warnings: OverlayIssue[] }
  | { ok: false; errors: OverlayIssue[] };

// ---------------------------------------------------------------------------------------------------------
// Liveness (decided by the sim's registry, `liveFields.ts`; the types are shared so the worker, the panel and the CLI agree)

/** `live`: existing objects use the new value from their next read. `newObjects`: only objects created afterwards. `restart`: not changeable in a running game. */
export type OverlayLiveClass = 'live' | 'newObjects' | 'restart';

/** A changed leaf of the effective ruleset. `path` is canonical (`formatPath`); a `clone` is reported with path '' . */
export interface OverlayChange { kind: string; entry: string; path: string }

export interface OverlayClassification {
  live: OverlayChange[];
  newObjects: OverlayChange[];
  restart: OverlayChange[];
}
