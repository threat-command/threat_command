// Applying a stack of overlays to the ruleset files (docs/formats/overlay.md, plan 6.5-6.7 and 8): one pure function shared by the game, the
// sim, the CLI and the Forge bundle. Patches apply in stack order, each seeing everything before it. The whole stack applies or nothing does
// (any error: `{ ok: false, errors }`). Copy-on-write: only touched entries are copied; `base` is never mutated (a test freezes it). `touched`
// lists changed and cloned ids by kind; `trace` is the per-field history of section 8. Targets are checked per overlay against the base's schema
// number (`targets-mismatch`); duplicate ids in one stack are `duplicate-overlay`.
//
// How a path is resolved: the entry is walked with a type cursor. For the ruleset's own shapes the type comes from the validator's `FIELDS`
// table (the same table that renders the ruleset schemas), for `components[key=X].config.*` from the component descriptor of that
// component's `type`. An array is entered with a selector that names every key field of its row in `OVERLAY_ARRAY_KEYS`. The grammar and the
// tables are overlayPath.ts and overlayTargets.ts. Pure; no DOM, no fs.

import type {
  ApplyOverlaysResult, OverlayIssue, OverlayIssueCode, OverlayJson, OverlayPatchV1, OverlayTraceEntry, OverlayTraceStep, OverlayV1, RulesDocs,
} from './overlay.ts';
import { traceKey } from './overlay.ts';
import { arrayKeyRow, formatPath, isImmutablePath, parsePath, selectorText } from './overlayPath.ts';
import type { PathStep } from './overlayPath.ts';
import { schemaMajorOf, targetsMatch } from './overlayTargets.ts';
import { validateOverlay } from './validateOverlay.ts';
import { COMPONENT_CONFIG_DESCRIPTORS, isSimComponentType } from './simComponents.ts';
import type { Desc } from './simComponents.ts';
import { COMPONENT_CONFIG_DESCRIPTORS_V2, isSimComponentTypeV2 } from './simComponentsV2.ts';
import { COMPONENT_CONFIG_DESCRIPTORS_V3, isSimComponentTypeV3 } from './simComponentsV3.ts';
import { COMPONENT_CONFIG_DESCRIPTORS_V4, isSimComponentTypeV4 } from './simComponentsV4.ts';
import { COMPONENT_CONFIG_DESCRIPTORS_V5, isSimComponentTypeV5 } from './simComponentsV5.ts';
import { COMPONENT_CONFIG_DESCRIPTORS_U2050, isSimComponentTypeU2050 } from './simComponents2050.ts';
import { COMPONENT_CONFIG_DESCRIPTORS_ENGINE, isSimComponentTypeEngine } from './simComponentsEngine.ts';
import { canonicalComponentType } from './simAliases.ts';
import { ENTRY_SHAPE, ENTRY_SHAPE_V2, ENTRY_SHAPE_V3, ENTRY_SHAPE_V4, ENTRY_SHAPE_V5, ENTRY_SHAPE_V6, FIELDS, validateRulesFile } from './validateRules.ts';
import { migrateOverlay, readsForward } from './migrateOverlay.ts';
import type { FieldType } from './validateRules.ts';
import type { ShapeName } from './validate.ts';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

// ---------------------------------------------------------------------------------------------------------
// Helpers

/** Number noise from binary floats (`350 * 1.15` is `402.49999999999994`) is cleaned to 12 significant digits, so the documented values come out. */
export const cleanNumber = (x: number): number => Number(x.toPrecision(12));
/** Round half away from zero (`995.5` is `996`, `-995.5` is `-996`). */
export const roundHalfAway = (x: number): number => (x < 0 ? -Math.round(-x) : Math.round(x));

function deepCopy<T>(v: T): T {
  if (Array.isArray(v)) return v.map(deepCopy) as unknown as T;
  if (isRec(v)) {
    const out: Rec = {};
    for (const [k, x] of Object.entries(v)) out[k] = deepCopy(x);
    return out as T;
  }
  return v;
}

/** JSON with object keys sorted (`undefined` members dropped): the bytes `stackHash` hashes. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isRec(value)) {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const sameJson = (a: unknown, b: unknown): boolean => a === b || canonical(a) === canonical(b);

/**
 * FNV-1a 32 over the canonical JSON of the stack (object keys sorted, arrays in order, as `canonicalJson` in the sim writes it), 8
 * lowercase hex digits. The empty stack has a defined hash like any other. Labels, descriptions and `source` are part of the JSON, so
 * two stacks that differ only in a label differ.
 */
export function stackHash(stack: readonly OverlayV1[]): string {
  let h = 0x811c9dc5;
  const feed = (byte: number): void => {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const ch of canonical(stack)) {
    // UTF-8 bytes of each code point (the package has no TextEncoder in its lib)
    const c = ch.codePointAt(0) as number;
    if (c < 0x80) feed(c);
    else if (c < 0x800) { feed(0xc0 | (c >> 6)); feed(0x80 | (c & 0x3f)); }
    else if (c < 0x10000) { feed(0xe0 | (c >> 12)); feed(0x80 | ((c >> 6) & 0x3f)); feed(0x80 | (c & 0x3f)); }
    else { feed(0xf0 | (c >> 18)); feed(0x80 | ((c >> 12) & 0x3f)); feed(0x80 | ((c >> 6) & 0x3f)); feed(0x80 | (c & 0x3f)); }
  }
  return h.toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------------------------------------------------
// Type cursors

/** What a node of an entry is: a field type of the ruleset's own shapes, or a component-config descriptor. */
type TypeNode = { f: FieldType } | { d: Desc };

const entryShapes = (major: number): Readonly<Record<string, ShapeName>> => (major >= 6 ? ENTRY_SHAPE_V6 : major >= 5 ? ENTRY_SHAPE_V5 : major >= 4 ? ENTRY_SHAPE_V4 : major === 3 ? ENTRY_SHAPE_V3 : major === 2 ? ENTRY_SHAPE_V2 : ENTRY_SHAPE);

function descriptorFor(rawType: string, major: number): Desc | undefined {
  const type = major >= 6 ? canonicalComponentType(rawType) : rawType; // a gen.rules/6 ruleset may write the neutral name (simAliases.ts)
  if (major >= 6 && isSimComponentTypeU2050(type)) return COMPONENT_CONFIG_DESCRIPTORS_U2050[type];
  if (major >= 5 && isSimComponentTypeEngine(type)) return COMPONENT_CONFIG_DESCRIPTORS_ENGINE[type];
  if (major >= 5 && isSimComponentTypeV5(type)) return COMPONENT_CONFIG_DESCRIPTORS_V5[type];
  if (major >= 4 && isSimComponentTypeV4(type)) return COMPONENT_CONFIG_DESCRIPTORS_V4[type];
  if (isSimComponentTypeV3(type)) return COMPONENT_CONFIG_DESCRIPTORS_V3[type];
  if (isSimComponentTypeV2(type)) return COMPONENT_CONFIG_DESCRIPTORS_V2[type];
  if (isSimComponentType(type)) return COMPONENT_CONFIG_DESCRIPTORS[type];
  return undefined;
}

/** Whether a component type's config can be patched by an overlay (`no-descriptor` otherwise). The Forge bridge asks before it writes a patch, for the schema its mapping was written for (3 until Milestone 6b); a gen.rules/4 type is patchable only at `major` 4. */
export function hasConfigDescriptor(type: string, major = 3): boolean {
  return descriptorFor(type, major) !== undefined;
}

interface Failure { code: OverlayIssueCode; at: 'path' | 'value' | 'entry' | 'from'; message: string }
const fail = (code: OverlayIssueCode, message: string, at: Failure['at'] = 'path'): Failure => ({ code, at, message });
const isFailure = (v: Leaf | Failure): v is Failure => 'at' in v;

interface Leaf {
  /** The record or array holding the field, and its key or index. */
  parent: Rec | unknown[];
  key: string | number;
  value: unknown;
  type: TypeNode;
  /** The field sits in a record map (`damagePercent.*`): a new key may be created. */
  recordMap: boolean;
  canonicalPath: string;
}

const stepText = (s: PathStep): string => s.name + s.selectors.map((g) => selectorText(g.map((p) => [p.key, p.value] as const))).join('');

/** The type of a child field named `name` under a node of type `t`, or why there is none. */
function childType(t: TypeNode, node: Rec, name: string, where: string, up: string): { child: TypeNode; recordMap: boolean } | Failure {
  if ('f' in t) {
    const f: FieldType = t.f;
    if (f.t === 'obj') {
      const fields = FIELDS[f.shape];
      const ft: FieldType | undefined = fields?.[name];
      if (ft === undefined) return fail('unknown-field', `${where}: ${name} is not a field of ${f.shape}`);
      if (name === 'config' && (f.shape === 'component' || f.shape === 'componentV2' || f.shape === 'componentV3' || f.shape === 'componentV4' || f.shape === 'componentV5')) {
        const ctype = node.type;
        const desc = typeof ctype === 'string' ? descriptorFor(ctype, f.shape === 'componentV5' ? 5 : f.shape === 'componentV4' ? 4 : 3) : undefined;
        if (desc === undefined) return fail('no-descriptor', `${where}: component type ${JSON.stringify(ctype)} has no config descriptor, so its config cannot be patched`);
        return { child: { d: desc }, recordMap: false };
      }
      return { child: { f: ft }, recordMap: false };
    }
    if (f.t === 'recordNum') return { child: { f: { t: 'num' } }, recordMap: true };
    if (f.t === 'recordJson') return fail('no-descriptor', `${where}: a free-form record cannot be patched`);
    return fail('not-addressable', `${where}: ${up} is ${f.t === 'array' ? 'an array; address an item with a selector' : `a ${f.t}`}, not a record`);
  }
  const d: Desc = t.d;
  if (d.k !== 'obj') return fail('unknown-field', `${where}: ${up} is not a record`);
  const pd: Desc | undefined = d.props[name];
  if (pd === undefined) return fail('unknown-field', `${where}: ${name} is not a field of this component's config`);
  return { child: { d: pd }, recordMap: false };
}

/** A nullable type unwrapped (the caller has checked the node is not null). */
function unwrap(t: TypeNode): TypeNode {
  if ('f' in t) return t.f.t === 'nullable' ? { f: t.f.of } : t;
  return t.d.k === 'nullable' ? { d: t.d.of } : t;
}

const isNullable = (t: TypeNode): boolean => ('f' in t ? t.f.t === 'nullable' : t.d.k === 'nullable');

/** The item type of an array type (a nullable array is unwrapped), or null when `t` is no array. */
function itemType(t: TypeNode): TypeNode | null {
  const u = unwrap(t);
  if ('f' in u) return u.f.t === 'array' ? { f: u.f.of } : null;
  return u.d.k === 'arr' ? { d: u.d.of } : null;
}

/** Resolves `steps` against `root` (an entry of `kind`). Never mutates; the returned `parent` is part of `root`. */
function resolve(kind: string, root: unknown, steps: readonly PathStep[], major: number): Leaf | Failure {
  const shape = entryShapes(major)[kind];
  if (shape === undefined) return fail('bad-kind', `${kind} is not a ruleset kind`);
  let node: unknown = root;
  let type: TypeNode = { f: { t: 'obj', shape } };
  let parent: Rec | unknown[] = [];
  let key: string | number = '';
  let recordMap = false;
  let pattern = '';
  const done: string[] = [];
  for (const step of steps) {
    const where = [...done, stepText(step)].join('.');
    const up = done.join('.') || 'the entry';
    // ---- the plain part of the step: a field name
    if (isNullable(type)) {
      if (node === null) return fail('unknown-field', `${where}: ${up} is null: it has no field "${step.name}"`);
      type = unwrap(type);
    }
    if (Array.isArray(node)) return fail('not-addressable', `${where}: ${up} is an array; arrays are addressed by key, with a selector (never by index)`);
    if (!isRec(node)) return fail('unknown-field', `${where}: ${up} is not an object with fields`);
    const found = childType(type, node, step.name, where, up);
    if ('code' in found) return found;
    recordMap = found.recordMap;
    parent = node;
    key = step.name;
    node = node[step.name];
    type = found.child;
    pattern += (pattern === '' ? '' : '.') + step.name;
    done.push(stepText(step));

    // ---- the selector part
    if (step.selectors.length > 0) {
      const item = itemType(type);
      const here = stepText(step);
      if (item === null) return fail('not-addressable', `${where}: ${step.name} is not an array`);
      const row = arrayKeyRow(kind, pattern);
      if (row === undefined) return fail('not-addressable', `${where}: ${pattern} is not addressable by key; it can only be the end of a path, set as a whole`);
      if (step.selectors.length !== 1) return fail('not-addressable', `${where}: one selector group per step`);
      const pairs = step.selectors[0] ?? [];
      const names = pairs.map((p) => p.key);
      if (names.length !== row.keys.length || !row.keys.every((k) => names.includes(k))) {
        return fail('not-addressable', `${where}: ${pattern} is addressed by ${row.keys.join(', ')}; the selector names ${names.join(', ')}`);
      }
      if (!Array.isArray(node)) return fail('unknown-field', `${where}: ${step.name} is not present in this entry`);
      const matches = node.map((it, i) => ({ it, i })).filter(({ it }) => isRec(it) && pairs.every((p) => String(it[p.key]) === p.value));
      if (matches.length === 0) {
        const have = node.map((it) => (isRec(it) ? (row.keys.length === 1 ? JSON.stringify(String(it[row.keys[0] as string])) : `{${row.keys.map((k) => `${k}=${String(it[k])}`).join(',')}}`) : '?'));
        return fail('no-such-item', `${here}: no item with ${pairs.map((p) => `${p.key} ${JSON.stringify(p.value)}`).join(' and ')} (have ${have.length === 0 ? 'none' : have.join(', ')})`);
      }
      if (matches.length > 1) return fail('ambiguous-key', `${here}: ${matches.length} items match (the base is corrupt)`);
      const hit = matches[0] as { it: unknown; i: number };
      parent = node;
      key = hit.i;
      node = hit.it;
      type = item;
      recordMap = false;
      pattern += '[]';
    }
  }
  const last = steps[steps.length - 1] as PathStep;
  if (last.selectors.length > 0) return fail('not-addressable', `${stepText(last)}: the path ends at an array item; address one of its fields`);
  return { parent, key, value: node, type, recordMap, canonicalPath: formatPath(steps) };
}

// ---------------------------------------------------------------------------------------------------------
// Value checks (leaf level; whole-entry rules are the validator's, run on the result)

function checkField(t: FieldType, v: unknown): string | null {
  switch (t.t) {
    case 'str': return typeof v !== 'string' ? 'expected a string' : t.nonEmpty === true && v === '' ? 'expected a non-empty string' : null;
    case 'num': return typeof v !== 'number' || !Number.isFinite(v) ? 'expected a number' : null;
    case 'int':
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'expected an integer';
      if (!Number.isInteger(v)) return `expected an integer, got ${v}`;
      return t.min !== undefined && v < t.min ? `must be >= ${t.min}` : null;
    case 'bool': return typeof v !== 'boolean' ? 'expected true or false' : null;
    case 'enum': return typeof v === 'string' && t.values.includes(v) ? null : `expected one of ${t.values.join(', ')}`;
    case 'literal': return v === t.value ? null : `expected ${JSON.stringify(t.value)}`;
    case 'nullable': return v === null ? null : checkField(t.of, v);
    case 'array': {
      if (!Array.isArray(v)) return 'expected a list';
      if (t.length !== undefined && v.length !== t.length) return `expected exactly ${t.length} items`;
      for (const [i, x] of v.entries()) {
        const e = checkField(t.of, x);
        if (e !== null) return `item ${i}: ${e}`;
      }
      return null;
    }
    case 'obj': case 'union': case 'tagged': return isRec(v) ? null : 'expected an object';
    case 'recordNum': return isRec(v) && Object.values(v).every((x) => typeof x === 'number' && Number.isFinite(x)) ? null : 'expected an object of numbers';
    case 'recordJson': case 'json': return isRec(v) || t.t === 'json' ? null : 'expected an object';
    case 'unmapped': case 'entries': case 'entriesV2': case 'entriesV3': case 'entriesV4': case 'entriesV5': case 'entriesV6': return 'this field cannot be patched';
  }
}

function checkDesc(d: Desc, v: unknown): string | null {
  switch (d.k) {
    case 'num': return typeof v !== 'number' || !Number.isFinite(v) ? 'expected a number' : null;
    case 'bool': return typeof v !== 'boolean' ? 'expected true or false' : null;
    case 'str': return typeof v !== 'string' ? 'expected a string' : null;
    case 'enum': return typeof v === 'string' && d.values.includes(v) ? null : `expected one of ${d.values.join(', ')}`;
    case 'nullable': return v === null ? null : checkDesc(d.of, v);
    case 'arr': {
      if (!Array.isArray(v)) return 'expected a list';
      for (const [i, x] of v.entries()) {
        const e = checkDesc(d.of, x);
        if (e !== null) return `item ${i}: ${e}`;
      }
      return null;
    }
    case 'obj': {
      if (!isRec(v)) return 'expected an object';
      for (const [k, x] of Object.entries(v)) {
        const pd = d.props[k];
        if (pd === undefined) return `unknown field "${k}"`;
        const e = checkDesc(pd, x);
        if (e !== null) return `${k}: ${e}`;
      }
      return null;
    }
  }
}

const checkNode = (t: TypeNode, v: unknown): string | null => ('f' in t ? checkField(t.f, v) : checkDesc(t.d, v));

/** The number kind of a leaf: 'int', 'num', or null when `add` / `mul` do not apply to it. */
function numberKind(t: TypeNode): 'int' | 'num' | null {
  if ('f' in t) {
    const f = t.f.t === 'nullable' ? t.f.of : t.f;
    return f.t === 'int' ? 'int' : f.t === 'num' ? 'num' : null;
  }
  const d = t.d.k === 'nullable' ? t.d.of : t.d;
  return d.k === 'num' ? 'num' : null;
}

// ---------------------------------------------------------------------------------------------------------
// Whole-entry checks

interface EntryError { key: string; path: string; message: string }
const baselineCache = new WeakMap<object, Set<string>>();

function entryErrors(kind: string, entry: unknown, major: number): EntryError[] {
  const file = { schema: `gen.rules/${major}`, kind, entries: [entry] };
  const r = validateRulesFile(file);
  return r.errors.map((e) => {
    const path = e.path.replace(/^\$\.entries\[0\]\.?/, '');
    return { key: `${path}\u0000${e.message}`, path, message: e.message };
  });
}

interface RefUse { path: string; ref: string; target: 'weapons' | 'armors' | 'locomotors' }

/** The references of an object that an overlay may change (`OVERLAY_REF_FIELDS`), each with the path that writes it. */
function refsOf(entry: unknown): RefUse[] {
  const out: RefUse[] = [];
  if (!isRec(entry)) return out;
  if (Array.isArray(entry.weaponSets)) {
    for (const s of entry.weaponSets) {
      if (!isRec(s) || !Array.isArray(s.weapons)) continue;
      for (const w of s.weapons) if (isRec(w) && typeof w.ref === 'string') out.push({ path: `weaponSets${selectorText([['key', String(s.key)]])}.weapons${selectorText([['slot', String(w.slot)]])}.ref`, ref: w.ref, target: 'weapons' });
    }
  }
  if (Array.isArray(entry.armorSets)) {
    for (const s of entry.armorSets) if (isRec(s) && typeof s.armor === 'string') out.push({ path: `armorSets${selectorText([['key', String(s.key)]])}.armor`, ref: s.armor, target: 'armors' });
  }
  if (Array.isArray(entry.locomotorSets)) {
    for (const s of entry.locomotorSets) {
      if (!isRec(s) || !Array.isArray(s.refs)) continue;
      for (const r of s.refs) if (typeof r === 'string') out.push({ path: `locomotorSets${selectorText([['set', String(s.set)]])}.refs`, ref: r, target: 'locomotors' });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// The working state of one `applyOverlays`

const indexCache = new WeakMap<object, Map<string, unknown>>();

function baseIndex(file: { entries: readonly unknown[] } | undefined): Map<string, unknown> {
  if (file === undefined) return new Map();
  let idx = indexCache.get(file);
  if (idx === undefined) {
    idx = new Map();
    for (const e of file.entries) if (isRec(e) && typeof e.id === 'string') idx.set(e.id, e);
    indexCache.set(file, idx);
  }
  return idx;
}

interface Touch { overlay: string; patch: number; kind: string; entry: string; path?: string }

class Work {
  readonly errors: OverlayIssue[] = [];
  readonly warnings: OverlayIssue[] = [];
  readonly trace = new Map<string, { base: OverlayJson | undefined; clonedFrom?: string; steps: OverlayTraceStep[]; result: OverlayJson | undefined }>();
  /** Mutable copies by kind then id: patched entries and clones. */
  private readonly copies = new Map<string, Map<string, Rec>>();
  private readonly created = new Map<string, Set<string>>();
  private readonly cloneOrigin = new Map<string, string>();
  private readonly cloneSnapshot = new Map<string, unknown>();
  private readonly lastTouch = new Map<string, Touch>();
  private readonly lastWrite = new Map<string, Touch>();

  constructor(private readonly base: RulesDocs, readonly major: number) {}

  effective(kind: string, id: string): unknown {
    return this.copies.get(kind)?.get(id) ?? baseIndex(this.base[kind]).get(id);
  }

  private copyFor(kind: string, id: string): Rec {
    let byId = this.copies.get(kind);
    if (byId === undefined) this.copies.set(kind, (byId = new Map()));
    let c = byId.get(id);
    if (c === undefined) {
      c = deepCopy(baseIndex(this.base[kind]).get(id)) as Rec;
      byId.set(id, c);
    }
    return c;
  }

  private issue(ov: OverlayV1, i: number, p: OverlayPatchV1, f: Failure | { code: OverlayIssueCode; at: string; message: string }, severity: 'error' | 'warning' = 'error'): void {
    const out: OverlayIssue = {
      severity, code: f.code, overlay: ov.id, patch: i, at: `patches[${i}].${f.at}`, kind: p.kind, entry: p.entry,
      ...('path' in p ? { path: p.path } : {}), message: f.message,
    };
    (severity === 'error' ? this.errors : this.warnings).push(out);
  }

  private touch(ov: OverlayV1, i: number, p: OverlayPatchV1, path?: string): void {
    const t: Touch = { overlay: ov.id, patch: i, kind: p.kind, entry: p.entry, ...(path === undefined ? {} : { path }) };
    this.lastTouch.set(`${p.kind}|${p.entry}`, t);
    if (path !== undefined) this.lastWrite.set(`${p.kind}|${p.entry}|${path}`, t);
  }

  apply(ov: OverlayV1, i: number, p: OverlayPatchV1): void {
    if (p.op === 'clone') return this.clone(ov, i, p);
    const existing = this.effective(p.kind, p.entry);
    if (existing === undefined) return this.issue(ov, i, p, { code: 'unknown-entry', at: 'entry', message: `no ${p.kind} entry "${p.entry}"` });
    const parsed = parsePath(p.path);
    if (!Array.isArray(parsed)) return this.issue(ov, i, p, { code: 'bad-path', at: 'path', message: parsed.message });
    if (isImmutablePath(parsed)) return this.issue(ov, i, p, { code: 'immutable-field', at: 'path', message: `${p.path}: ${parsed[0]?.name === 'id' ? 'an entry\'s id' : 'an unmapped block'} cannot be patched` });

    const leaf = resolve(p.kind, existing, parsed, this.major);
    if (isFailure(leaf)) return this.issue(ov, i, p, leaf);

    // ---- the new value
    let next: unknown;
    let rounded = false;
    if (p.op === 'set') {
      const bad = checkNode(leaf.type, p.value);
      if (bad !== null) return this.issue(ov, i, p, { code: 'bad-value', at: 'value', message: `${p.path}: ${bad}` });
      next = deepCopy(p.value);
    } else {
      const nk = numberKind(leaf.type);
      if (nk === null || typeof leaf.value !== 'number') {
        return this.issue(ov, i, p, { code: 'not-a-number', at: 'path', message: `${p.path}: ${p.op} applies to number fields only (this one is ${leaf.value === undefined ? 'absent' : leaf.value === null ? 'null' : Array.isArray(leaf.value) ? 'a list' : typeof leaf.value})` });
      }
      const raw = p.op === 'add' ? leaf.value + p.value : leaf.value * p.value;
      let x = cleanNumber(raw);
      if (!Number.isFinite(x)) return this.issue(ov, i, p, { code: 'bad-value', at: 'value', message: `${p.path}: the result is not a finite number` });
      if (nk === 'int') {
        const r = roundHalfAway(x);
        rounded = r !== x;
        x = r === 0 ? 0 : r; // no negative zero
        const bad = checkNode(leaf.type, x);
        if (bad !== null) return this.issue(ov, i, p, { code: 'bad-value', at: 'value', message: `${p.path}: result ${x}: ${bad}` });
      }
      next = x;
    }

    // ---- write it on the copy
    const copy = this.copyFor(p.kind, p.entry);
    const target = resolve(p.kind, copy, parsed, this.major) as Leaf;
    const before = target.value;
    if (Array.isArray(target.parent)) target.parent[target.key as number] = next;
    else {
      target.parent[target.key as string] = next;
      if (target.recordMap && before === undefined) {
        // a new key in a record map keeps the map sorted (the validator requires it)
        const entries = Object.entries(target.parent).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        for (const [k] of entries) delete target.parent[k];
        for (const [k, v] of entries) target.parent[k] = v;
      }
    }
    this.touch(ov, i, p, target.canonicalPath);

    // ---- the trace
    const key = traceKey(p.kind, p.entry, target.canonicalPath);
    let t = this.trace.get(key);
    if (t === undefined) {
      const origin = this.cloneOrigin.get(`${p.kind}|${p.entry}`);
      const baseEntry = baseIndex(this.base[p.kind]).get(p.entry);
      let baseValue: unknown;
      if (baseEntry !== undefined) {
        const b = resolve(p.kind, baseEntry, parsed, this.major);
        baseValue = isFailure(b) ? undefined : b.value;
      }
      t = { base: baseValue as OverlayJson | undefined, ...(origin === undefined ? {} : { clonedFrom: origin }), steps: [], result: undefined };
      this.trace.set(key, t);
    }
    t.steps.push({
      overlay: ov.id, patch: i, op: p.op, value: deepCopy(p.value) as OverlayJson, before: (before === undefined ? null : deepCopy(before)) as OverlayJson,
      after: deepCopy(next) as OverlayJson, ...(rounded ? { rounded: true } : {}),
    });
    t.result = deepCopy(next) as OverlayJson;
  }

  private clone(ov: OverlayV1, i: number, p: Extract<OverlayPatchV1, { op: 'clone' }>): void {
    const from = this.effective(p.kind, p.from);
    if (from === undefined) return this.issue(ov, i, p, { code: 'unknown-entry', at: 'from', message: `no ${p.kind} entry "${p.from}" to clone` });
    const exists = this.effective(p.kind, p.entry);
    if (exists !== undefined) {
      if (this.cloneOrigin.get(`${p.kind}|${p.entry}`) === p.from) {
        this.issue(ov, i, p, { code: 'clone-reused', at: 'entry', message: `${p.entry} is already a clone of ${p.from}; reusing it` }, 'warning');
        this.touch(ov, i, p);
        return;
      }
      return this.issue(ov, i, p, { code: 'clone-exists', at: 'entry', message: `${p.entry} already exists${this.cloneOrigin.has(`${p.kind}|${p.entry}`) ? ` (a clone of ${this.cloneOrigin.get(`${p.kind}|${p.entry}`)})` : ''}` });
    }
    const copy = deepCopy(from) as Rec;
    copy.id = p.entry;
    let byId = this.copies.get(p.kind);
    if (byId === undefined) this.copies.set(p.kind, (byId = new Map()));
    byId.set(p.entry, copy);
    let made = this.created.get(p.kind);
    if (made === undefined) this.created.set(p.kind, (made = new Set()));
    made.add(p.entry);
    this.cloneOrigin.set(`${p.kind}|${p.entry}`, p.from);
    this.cloneSnapshot.set(`${p.kind}|${p.entry}`, deepCopy(copy));
    this.touch(ov, i, p);
  }

  /** The checks that need the whole stack applied: references that name nothing, and entries the validator now rejects. */
  finish(): void {
    const lastOf = (kind: string, id: string): Touch | undefined => this.lastTouch.get(`${kind}|${id}`);
    for (const [kind, byId] of this.copies) {
      for (const [id, entry] of byId) {
        const t = lastOf(kind, id);
        if (t === undefined) continue;
        const baseline = this.cloneSnapshot.get(`${kind}|${id}`) ?? baseIndex(this.base[kind]).get(id);
        const at = (field: string): string => `patches[${t.patch}].${field}`;
        // ---- references
        if (kind === 'objects') {
          const before = new Set(refsOf(baseline).map((r) => `${r.path}\u0000${r.ref}`));
          for (const r of refsOf(entry)) {
            if (this.effective(r.target, r.ref) !== undefined || before.has(`${r.path}\u0000${r.ref}`)) continue;
            const w = this.lastWrite.get(`${kind}|${id}|${r.path}`) ?? t;
            this.errors.push({
              severity: 'error', code: 'dangling-ref', overlay: w.overlay, patch: w.patch, at: `patches[${w.patch}].value`, kind, entry: id,
              ...(w.path === undefined ? {} : { path: w.path }), message: `${r.path} names ${r.target} "${r.ref}", which does not exist`,
            });
          }
        }
        // ---- the validator, for what this stack introduced
        let known = baselineCache.get(baseline as object);
        if (known === undefined && isRec(baseline)) {
          known = new Set(entryErrors(kind, baseline, this.major).map((e) => e.key));
          baselineCache.set(baseline, known);
        }
        for (const e of entryErrors(kind, entry, this.major)) {
          if (known?.has(e.key) === true) continue;
          this.errors.push({
            severity: 'error', code: 'invalid-result', overlay: t.overlay, patch: t.patch, at: at('path'), kind, entry: id,
            ...(t.path === undefined ? {} : { path: t.path }), message: `${e.path === '' ? '(entry)' : e.path}: ${e.message}`,
          });
        }
      }
    }
  }

  result(): { rules: RulesDocs; touched: Map<string, Set<string>> } {
    const rules: Record<string, { schema: string; entries: readonly unknown[] }> = { ...this.base };
    const touched = new Map<string, Set<string>>();
    for (const [kind, byId] of this.copies) {
      const file = this.base[kind];
      if (file === undefined || byId.size === 0) continue;
      const entries = file.entries.map((e) => (isRec(e) && typeof e.id === 'string' ? byId.get(e.id) ?? e : e));
      const made = this.created.get(kind);
      if (made !== undefined) {
        for (const id of made) entries.push(byId.get(id));
        entries.sort((a, b) => ((a as Rec).id as string < ((b as Rec).id as string) ? -1 : (a as Rec).id as string > ((b as Rec).id as string) ? 1 : 0));
      }
      rules[kind] = { schema: file.schema, entries };
      touched.set(kind, new Set(byId.keys()));
    }
    return { rules, touched };
  }
}

// ---------------------------------------------------------------------------------------------------------

/** The schema number of a ruleset's files (`gen.rules/3` is 3); 3 when the files carry no readable schema. */
function majorOfDocs(base: RulesDocs): number {
  for (const kind of ['objects', ...Object.keys(base)]) {
    const m = base[kind] === undefined ? null : schemaMajorOf(base[kind].schema);
    if (m !== null) return m;
  }
  return 3;
}

export function applyOverlays(base: RulesDocs, stack: readonly OverlayV1[]): ApplyOverlaysResult {
  const major = majorOfDocs(base);
  const errors: OverlayIssue[] = [];
  const warnings: OverlayIssue[] = [];
  const ids = new Set<string>();

  // ---- the documents: structure, duplicate ids, targets
  // Milestone 6b (decision M6b-D4): an overlay written for an earlier schema is READ for this one through `migrateOverlay` (`^3` is read as `^3 || ^4`: a bump that
  // moves no touched path only widens `targets`). An overlay that starts after this schema, or whose range is malformed, is `targets-mismatch` as before.
  const readStack: OverlayV1[] = [];
  for (const ov of stack) {
    const found = validateOverlay(ov);
    for (const issue of found) (issue.severity === 'error' ? errors : warnings).push(issue);
    if (found.some((x) => x.severity === 'error')) continue;
    if (ids.has(ov.id)) errors.push({ severity: 'error', code: 'duplicate-overlay', overlay: ov.id, patch: null, at: 'id', message: `the overlay id "${ov.id}" appears twice in the stack` });
    ids.add(ov.id);
    const m = targetsMatch(ov.targets.schema, major);
    if (m === true) {
      readStack.push(ov);
      continue;
    }
    const carried = typeof m === 'boolean' && readsForward(ov.targets.schema, major) ? migrateOverlay(ov, major) : null;
    if (carried !== null && !('error' in carried)) {
      readStack.push(carried.doc);
      continue;
    }
    errors.push({
      severity: 'error', code: 'targets-mismatch', overlay: ov.id, patch: null, at: 'targets.schema',
      message: `the overlay targets ${JSON.stringify(ov.targets.schema)}, the ruleset is gen.rules/${major}`,
    });
  }
  if (errors.length > 0) return { ok: false, errors };

  // ---- the patches
  const work = new Work(base, major);
  for (const ov of readStack) ov.patches.forEach((p, i) => work.apply(ov, i, p));
  work.finish();
  if (work.errors.length > 0) return { ok: false, errors: [...errors, ...work.errors] };

  const { rules, touched } = work.result();
  const trace = new Map<string, OverlayTraceEntry>();
  for (const [k, v] of work.trace) trace.set(k, { base: v.base, ...(v.clonedFrom === undefined ? {} : { clonedFrom: v.clonedFrom }), steps: v.steps, result: v.result });
  return { ok: true, rules, touched, trace, warnings: [...warnings, ...work.warnings] };
}
