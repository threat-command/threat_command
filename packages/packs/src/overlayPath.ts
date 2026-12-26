// The overlay path grammar (docs/formats/overlay.md "Paths", plan section 6.3) and the tables that go with it. Real code from phase 0:
// every package codes against this exact grammar. Owner: M7 phase 0 (frozen). Pure.
//
//   path     := step ('.' step)*
//   step     := name selector*
//   name     := [A-Za-z_][A-Za-z0-9_]*
//   selector := '[' key '=' value (',' key '=' value)* ']'
//   key      := name
//   value    := any characters; ']' ',' and '\' are escaped with '\'; may be empty
//
// A path never uses an array index: arrays are addressed by key (`OVERLAY_ARRAY_KEYS`). The applier (WP-A) resolves a step with a
// selector by requiring that the array has a row in the table, that the selector names every key field of the row (and no other),
// that exactly one item matches, and that the step carries a single selector group; all of that is resolution, not syntax.

import type { RulesKindV3 } from './rules';
import type { OverlayIssue } from './overlay';

export interface PathPair { readonly key: string; readonly value: string }
/** One `[k=v,k=v]` group, pairs in written order. */
export type PathSelector = readonly PathPair[];
export interface PathStep { readonly name: string; readonly selectors: readonly PathSelector[] }

const NAME = /[A-Za-z_][A-Za-z0-9_]*/y;
const ESCAPABLE = new Set([']', ',', '\\']);

function pathIssue(path: string, message: string): OverlayIssue {
  return { severity: 'error', code: 'bad-path', overlay: '', patch: null, path, message };
}

/**
 * Parses a path. Returns the steps, or a `bad-path` issue (with `overlay: ''` and `patch: null`; the caller fills them in) whose
 * message gives the offset of the first problem. An empty path, a leading, trailing or doubled '.', an empty name, an unclosed
 * selector, a missing '=', a repeated key inside one selector, a bad escape and trailing characters after a selector are errors.
 */
export function parsePath(path: string): PathStep[] | OverlayIssue {
  if (path === '') return pathIssue(path, 'empty path');
  const steps: PathStep[] = [];
  let i = 0;
  const name = (what: string): string | OverlayIssue => {
    NAME.lastIndex = i;
    const m = NAME.exec(path);
    if (m === null) return pathIssue(path, `expected ${what} at offset ${i}${i >= path.length ? ' (end of path)' : ` (found ${JSON.stringify(path[i])})`}`);
    i += m[0].length;
    return m[0];
  };
  for (;;) {
    const stepName = name('a field name');
    if (typeof stepName !== 'string') return stepName;
    const selectors: PathSelector[] = [];
    while (path[i] === '[') {
      i++;
      const pairs: PathPair[] = [];
      for (;;) {
        const key = name('a selector key');
        if (typeof key !== 'string') return key;
        if (path[i] !== '=') return pathIssue(path, `expected '=' after selector key "${key}" at offset ${i}`);
        if (pairs.some((p) => p.key === key)) return pathIssue(path, `selector key "${key}" is repeated at offset ${i - key.length}`);
        i++;
        let value = '';
        for (;;) {
          const c = path[i];
          if (c === undefined) return pathIssue(path, `unclosed selector (missing ']') at offset ${i}`);
          if (c === '\\') {
            const next = path[i + 1];
            if (next === undefined || !ESCAPABLE.has(next)) return pathIssue(path, `bad escape at offset ${i}: '\\' must be followed by ']', ',' or '\\'`);
            value += next;
            i += 2;
          } else if (c === ']' || c === ',') {
            break;
          } else {
            value += c;
            i++;
          }
        }
        pairs.push({ key, value });
        if (path[i] === ',') { i++; continue; }
        i++; // the ']'
        break;
      }
      selectors.push(pairs);
    }
    steps.push({ name: stepName, selectors });
    if (i >= path.length) return steps;
    if (path[i] !== '.') return pathIssue(path, `unexpected ${JSON.stringify(path[i])} at offset ${i}: expected '.', '[' or the end of the path`);
    i++;
  }
}

const escapeValue = (v: string): string => v.replace(/[\\\],]/g, (c) => `\\${c}`);

/** The canonical text of steps: the inverse of `parsePath` (`formatPath(parsePath(p))` is `p` for every canonical `p`). */
export function formatPath(steps: readonly PathStep[]): string {
  return steps.map((s) => s.name + s.selectors.map((sel) => `[${sel.map((p) => `${p.key}=${escapeValue(p.value)}`).join(',')}]`).join('')).join('.');
}

/** A selector group as one step of a path would write it, for editors building paths from data: `selector([['key', ''], ...])`. */
export const selectorText = (pairs: readonly (readonly [string, string])[]): string => `[${pairs.map(([k, v]) => `${k}=${escapeValue(v)}`).join(',')}]`;

/**
 * The pattern of a path: step names joined by '.', with `[]` after every selector group. `weaponSets[key=].weapons[slot=primary].ref`
 * is `weaponSets[].weapons[].ref`. The tables below are written in patterns.
 */
export function patternOf(steps: readonly PathStep[]): string {
  return steps.map((s) => s.name + '[]'.repeat(s.selectors.length)).join('.');
}

export interface OverlayArrayKey {
  kind: RulesKindV3;
  /** The array's pattern (`weaponSets[].weapons` is the weapons array inside a selected weapon set). */
  array: string;
  /** Every key field of an item; a selector must name all of them, once each. */
  keys: readonly string[];
}

/** Every array a path can descend into. Any other array can only be the end of a path, with `set` (the whole list). */
export const OVERLAY_ARRAY_KEYS: readonly OverlayArrayKey[] = [
  { kind: 'objects', array: 'weaponSets', keys: ['key'] },
  { kind: 'objects', array: 'weaponSets[].weapons', keys: ['slot'] },
  { kind: 'objects', array: 'armorSets', keys: ['key'] },
  { kind: 'objects', array: 'locomotorSets', keys: ['set'] },
  { kind: 'objects', array: 'components', keys: ['key'] },
  { kind: 'objects', array: 'components[].config.turrets', keys: ['slot'] },
  { kind: 'weapons', array: 'bonuses', keys: ['condition', 'field'] },
  { kind: 'gameData', array: 'weaponBonuses', keys: ['condition', 'field'] },
  { kind: 'gameData', array: 'ranks', keys: ['level'] },
];

/** The table row for an array of a kind (by pattern), or undefined when that array is not addressable. */
export const arrayKeyRow = (kind: string, arrayPattern: string): OverlayArrayKey | undefined =>
  OVERLAY_ARRAY_KEYS.find((r) => r.kind === kind && r.array === arrayPattern);

export interface OverlayRefField {
  kind: RulesKindV3;
  /** The field's pattern. */
  path: string;
  /** The kind the referenced id belongs to. */
  target: RulesKindV3;
  /** True when the field is a list of ids (`locomotorSets[].refs`), false for one id (a null id is allowed where the ruleset allows it). */
  list: boolean;
}

/** Reference fields an overlay may change. After the stack is applied every one of them must name an existing entry (`dangling-ref`). */
export const OVERLAY_REF_FIELDS: readonly OverlayRefField[] = [
  { kind: 'objects', path: 'weaponSets[].weapons[].ref', target: 'weapons', list: false },
  { kind: 'objects', path: 'armorSets[].armor', target: 'armors', list: false },
  { kind: 'objects', path: 'locomotorSets[].refs', target: 'locomotors', list: true },
];

export const refFieldRow = (kind: string, pattern: string): OverlayRefField | undefined => OVERLAY_REF_FIELDS.find((r) => r.kind === kind && r.path === pattern);

/** `id` (the entry's own, first step) and every `unmapped` field are never patchable (`immutable-field`). */
export function isImmutablePath(steps: readonly PathStep[]): boolean {
  return steps[0]?.name === 'id' || steps.some((s) => s.name === 'unmapped');
}
