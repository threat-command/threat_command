// Structural validation of an overlay document (docs/formats/overlay.md, plan 6.6): needs no ruleset. Returns every problem (errors and
// warnings; `[]` for a valid document), each with its `overlay`, `patch`, `at` and, for a patch, `kind`, `entry` and the `path` string as
// written. The cases and their exact codes, patch indexes and `at` values are the table "Structural level" of docs/formats/overlay.md, and
// `tests/overlay.validate.test.ts` compares them literally. Codes that need the ruleset belong to `applyOverlays`.
// Used by the panel's file open, Forge's export test, the dev store's PUT and the CLI. Also renders `schemas/overlay.schema.json`
// (`renderOverlaySchema`, checked by `tests/schemaSync.test.ts`). Pure; no import but the overlay tables.

import type { OverlayIssue, OverlayIssueCode } from './overlay.ts';
import { OVERLAY_CLONE_KINDS, OVERLAY_CLONE_PREFIX, OVERLAY_ID_PATTERN, OVERLAY_KINDS, OVERLAY_OPS, OVERLAY_SCHEMA, OVERLAY_SOURCE_TOOLS } from './overlay.ts';
import { formatPath, parsePath } from './overlayPath.ts';
import { parseTargetsRange } from './overlayTargets.ts';

const DOCUMENT_KEYS = ['schema', 'id', 'label', 'description', 'targets', 'madeAgainst', 'source', 'patches'] as const;
const FIELD_PATCH_KEYS = ['op', 'kind', 'entry', 'path', 'value'] as const;
const CLONE_PATCH_KEYS = ['op', 'kind', 'entry', 'from'] as const;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** True when `v` is a JSON value (finite numbers only). */
export function isOverlayJson(v: unknown): boolean {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isOverlayJson);
  if (isRecord(v)) return Object.values(v).every(isOverlayJson);
  return false;
}

export function validateOverlay(doc: unknown): OverlayIssue[] {
  const issues: OverlayIssue[] = [];
  if (!isRecord(doc)) {
    issues.push({ severity: 'error', code: 'bad-document', overlay: '', patch: null, message: 'expected an overlay document (an object)' });
    return issues;
  }
  const overlay = typeof doc.id === 'string' ? doc.id : '';
  const doc_ = (code: OverlayIssueCode, at: string, message: string): void => {
    issues.push({ severity: 'error', code, overlay, patch: null, at, message });
  };

  if (doc.schema !== OVERLAY_SCHEMA) doc_('bad-document', 'schema', `expected "${OVERLAY_SCHEMA}", got ${JSON.stringify(doc.schema)}`);
  if (typeof doc.id !== 'string' || !OVERLAY_ID_PATTERN.test(doc.id)) doc_('bad-id', 'id', `an overlay id is 1 to 64 of a-z, 0-9 and "-", not starting with "-" (got ${JSON.stringify(doc.id)})`);
  if (typeof doc.label !== 'string' || doc.label === '') doc_('bad-document', 'label', 'expected a non-empty label');
  if (doc.description !== undefined && typeof doc.description !== 'string') doc_('bad-document', 'description', 'expected a string');
  for (const key of Object.keys(doc)) if (!(DOCUMENT_KEYS as readonly string[]).includes(key)) doc_('unknown-key', key, `unknown key "${key}"`);

  // targets
  if (!isRecord(doc.targets)) doc_('bad-document', 'targets', 'expected { pack, schema }');
  else {
    if (typeof doc.targets.pack !== 'string' || doc.targets.pack === '') doc_('bad-document', 'targets.pack', 'expected a non-empty pack id (zh-rules, or fixture:<name>)');
    if (typeof doc.targets.schema !== 'string') doc_('bad-document', 'targets.schema', 'expected a schema range such as "^3"');
    else {
      const terms = parseTargetsRange(doc.targets.schema);
      if (!Array.isArray(terms)) issues.push({ ...terms, overlay });
    }
    for (const key of Object.keys(doc.targets)) if (key !== 'pack' && key !== 'schema') doc_('unknown-key', `targets.${key}`, `unknown key "${key}"`);
  }

  // madeAgainst
  if (doc.madeAgainst !== undefined) {
    if (!isRecord(doc.madeAgainst)) doc_('bad-document', 'madeAgainst', 'expected { contentHash }');
    else {
      if (typeof doc.madeAgainst.contentHash !== 'string' || doc.madeAgainst.contentHash === '') doc_('bad-document', 'madeAgainst.contentHash', 'expected a content hash string');
      for (const key of Object.keys(doc.madeAgainst)) if (key !== 'contentHash') doc_('unknown-key', `madeAgainst.${key}`, `unknown key "${key}"`);
    }
  }

  // source
  if (doc.source !== undefined) {
    const s = doc.source;
    if (!isRecord(s)) doc_('bad-document', 'source', 'expected { tool, ref, exportedAt }');
    else {
      if (!(OVERLAY_SOURCE_TOOLS as readonly unknown[]).includes(s.tool)) doc_('bad-document', 'source.tool', `expected one of ${OVERLAY_SOURCE_TOOLS.join(', ')}`);
      if (s.ref !== null && typeof s.ref !== 'string') doc_('bad-document', 'source.ref', 'expected a string or null');
      if (typeof s.exportedAt !== 'string' || !ISO_TIME.test(s.exportedAt) || Number.isNaN(Date.parse(s.exportedAt))) doc_('bad-document', 'source.exportedAt', 'expected an ISO 8601 time string');
      for (const key of Object.keys(s)) if (key !== 'tool' && key !== 'ref' && key !== 'exportedAt') doc_('unknown-key', `source.${key}`, `unknown key "${key}"`);
    }
  }

  // patches
  if (!Array.isArray(doc.patches)) {
    doc_('bad-document', 'patches', 'expected a list of patches');
    return issues;
  }
  const seen = new Map<string, number>();
  doc.patches.forEach((p: unknown, i) => {
    const at = (field: string): string => `patches[${i}].${field}`;
    if (!isRecord(p)) {
      issues.push({ severity: 'error', code: 'bad-document', overlay, patch: i, at: `patches[${i}]`, message: 'expected a patch object' });
      return;
    }
    const where = {
      ...(typeof p.kind === 'string' ? { kind: p.kind } : {}),
      ...(typeof p.entry === 'string' ? { entry: p.entry } : {}),
      ...(typeof p.path === 'string' ? { path: p.path } : {}),
    };
    const err = (code: OverlayIssueCode, field: string, message: string): void => {
      issues.push({ severity: 'error', code, overlay, patch: i, at: at(field), ...where, message });
    };
    const op = p.op;
    if (!(OVERLAY_OPS as readonly unknown[]).includes(op)) err('bad-op', 'op', `expected one of ${OVERLAY_OPS.join(', ')}${op === 'remove' ? ' ("remove" is not in gen.overlay/1)' : ''}`);
    if (typeof p.kind !== 'string' || !(OVERLAY_KINDS as readonly string[]).includes(p.kind)) err('bad-kind', 'kind', `expected one of ${OVERLAY_KINDS.join(', ')}`);
    const allowed: readonly string[] = op === 'clone' ? CLONE_PATCH_KEYS : FIELD_PATCH_KEYS;
    for (const key of Object.keys(p)) if (!allowed.includes(key)) err('unknown-key', key, `unknown key "${key}" for a ${typeof op === 'string' ? op : 'patch'} patch`);
    if (typeof p.entry !== 'string' || p.entry === '') err('bad-value', 'entry', 'expected the id of the entry');

    if (op === 'clone') {
      if (typeof p.kind === 'string' && (OVERLAY_KINDS as readonly string[]).includes(p.kind) && !(OVERLAY_CLONE_KINDS as readonly string[]).includes(p.kind)) {
        err('clone-kind', 'kind', `a clone copies one of ${OVERLAY_CLONE_KINDS.join(', ')}, not ${p.kind}`);
      }
      if (typeof p.from !== 'string' || p.from === '') err('bad-value', 'from', 'expected the id of the entry to copy');
      if (typeof p.entry === 'string' && p.entry !== '' && !p.entry.startsWith(OVERLAY_CLONE_PREFIX)) err('bad-value', 'entry', `a clone's id starts with "${OVERLAY_CLONE_PREFIX}"`);
      return;
    }
    if (op !== 'set' && op !== 'add' && op !== 'mul') return;

    // path
    let canonical: string | null = null;
    if (typeof p.path !== 'string') err('bad-path', 'path', 'expected a field path');
    else {
      const steps = parsePath(p.path);
      if (!Array.isArray(steps)) issues.push({ ...steps, overlay, patch: i, at: at('path'), ...where, message: steps.message });
      else canonical = formatPath(steps);
    }
    // value
    if (op === 'set') {
      if (!('value' in p)) err('bad-value', 'value', 'a set patch needs a value');
      else if (!isOverlayJson(p.value)) err('bad-value', 'value', 'expected a JSON value (finite numbers only)');
    } else if (typeof p.value !== 'number' || !Number.isFinite(p.value)) {
      err('not-a-number', 'value', `${op} needs a finite number, got ${JSON.stringify(p.value) ?? 'nothing'}`);
    }
    // a second patch on the same field
    if (canonical !== null && typeof p.kind === 'string' && typeof p.entry === 'string') {
      const key = `${p.kind}|${p.entry}|${canonical}`;
      const first = seen.get(key);
      if (first !== undefined) {
        issues.push({
          severity: 'warning', code: 'repeated-path', overlay, patch: i, at: at('path'), ...where,
          message: `patches[${first}] already patches this field; both apply in order`,
        });
      } else seen.set(key, i);
    }
  });
  return issues;
}

// ---------------------------------------------------------------------------------------------------------
// JSON Schema (schemas/overlay.schema.json), rendered from the vocabulary tables

type Json = { [key: string]: unknown };

/** The text of `schemas/overlay.schema.json`. Path validity and per-field value types need a ruleset and are not expressible here. */
export function renderOverlaySchema(): string {
  const entry: Json = { type: 'string', minLength: 1 };
  const fieldPatch = (ops: readonly string[], value: Json | null): Json => ({
    type: 'object',
    required: value === null ? ['op', 'kind', 'entry', 'path', 'value'] : ['op', 'kind', 'entry', 'path', 'value'],
    properties: {
      op: { enum: [...ops] },
      kind: { enum: [...OVERLAY_KINDS] },
      entry,
      path: { type: 'string', minLength: 1 },
      value: value ?? true,
    },
    additionalProperties: false,
  });
  const cloneBase: Json = {
    type: 'object',
    required: ['op', 'kind', 'entry', 'from'],
    properties: {
      op: { const: 'clone' },
      kind: { enum: [...OVERLAY_CLONE_KINDS] },
      entry: { type: 'string', pattern: `^${OVERLAY_CLONE_PREFIX.replace('.', '\\.')}.+` },
      from: entry,
    },
    additionalProperties: false,
  };
  const schema: Json = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: OVERLAY_SCHEMA,
    type: 'object',
    required: ['schema', 'id', 'label', 'targets', 'patches'],
    properties: {
      schema: { const: OVERLAY_SCHEMA },
      id: { type: 'string', pattern: OVERLAY_ID_PATTERN.source },
      label: { type: 'string', minLength: 1 },
      description: { type: 'string' },
      targets: {
        type: 'object',
        required: ['pack', 'schema'],
        properties: { pack: { type: 'string', minLength: 1 }, schema: { type: 'string', minLength: 1 } },
        additionalProperties: false,
      },
      madeAgainst: { type: 'object', required: ['contentHash'], properties: { contentHash: { type: 'string', minLength: 1 } }, additionalProperties: false },
      source: {
        type: 'object',
        required: ['tool', 'ref', 'exportedAt'],
        properties: { tool: { enum: [...OVERLAY_SOURCE_TOOLS] }, ref: { type: ['string', 'null'] }, exportedAt: { type: 'string', format: 'date-time' } },
        additionalProperties: false,
      },
      patches: {
        type: 'array',
        items: {
          oneOf: [
            fieldPatch(['set'], null),
            fieldPatch(['add', 'mul'], { type: 'number' }),
            cloneBase,
          ],
        },
      },
    },
    additionalProperties: false,
    $comment: 'Rendered from the tables in overlay.ts by renderOverlaySchema (validateOverlay.ts); tests/schemaSync.test.ts checks it. Path validity and per-field value types need a ruleset and are checked by applyOverlays (docs/formats/overlay.md).',
  };
  return JSON.stringify(schema, null, 2) + '\n';
}
