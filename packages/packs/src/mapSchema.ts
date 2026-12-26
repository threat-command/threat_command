// A tiny type description used by the map-pack validators (validateMaps.ts). The same table drives the validator and
// the JSON Schema files in ../schemas (tests/mapsSchema.test.ts renders the table and compares it with the files), so
// the two cannot drift apart. Map documents are large and regular, which is why they use a table instead of the
// hand-written per-shape validators of validate.ts.
import { isSafePackPath } from './validate';
import type { ValidationIssue } from './validate';

export type T =
  | { k: 'str'; nonEmpty?: boolean }
  | { k: 'num' }
  | { k: 'int'; min?: number; max?: number }
  | { k: 'bool' }
  | { k: 'null' }
  | { k: 'const'; v: string | number | boolean }
  | { k: 'enum'; v: readonly string[] }
  | { k: 'path' }                                       // a safe pack path (isSafePackPath)
  | { k: 'arr'; of: T; min?: number; max?: number }
  | { k: 'tuple'; of: readonly T[] }
  | { k: 'obj'; props: Readonly<Record<string, T>>; optional?: readonly string[] }
  | { k: 'or'; of: readonly T[] }
  | { k: 'rec'; of: T }                                 // an object whose keys are free and whose values are all `of`
  | { k: 'any' };

export const str: T = { k: 'str' };
export const nstr: T = { k: 'or', of: [{ k: 'str' }, { k: 'null' }] };
export const num: T = { k: 'num' };
export const bool: T = { k: 'bool' };
export const int = (min?: number, max?: number): T => ({ k: 'int', ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) });
export const path: T = { k: 'path' };
export const any: T = { k: 'any' };
export const lit = (v: string | number | boolean): T => ({ k: 'const', v });
export const oneOf = (...v: string[]): T => ({ k: 'enum', v });
export const arr = (of: T, min?: number, max?: number): T => ({ k: 'arr', of, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) });
export const tuple = (...of: T[]): T => ({ k: 'tuple', of });
export const nullable = (of: T): T => ({ k: 'or', of: [of, { k: 'null' }] });
export const obj = (props: Record<string, T>): T => ({ k: 'obj', props });
export const vec = (n: number): T => tuple(...Array.from({ length: n }, () => num));

const describe = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'an array' : typeof v === 'object' ? 'an object' : JSON.stringify(v));

/** Appends every problem found in `v` against `t` to `out`; returns whether there were none. */
export function check(v: unknown, t: T, at: string, out: ValidationIssue[]): boolean {
  const before = out.length;
  const bad = (message: string): void => void out.push({ path: at, message });
  switch (t.k) {
    case 'any': break;
    case 'str': if (typeof v !== 'string') bad('expected a string'); else if (t.nonEmpty && v.length === 0) bad('must not be empty'); break;
    case 'num': if (typeof v !== 'number' || !Number.isFinite(v)) bad('expected a finite number'); break;
    case 'bool': if (typeof v !== 'boolean') bad('expected a boolean'); break;
    case 'null': if (v !== null) bad('expected null'); break;
    case 'int':
      if (typeof v !== 'number' || !Number.isInteger(v)) bad('expected an integer');
      else if (t.min !== undefined && v < t.min) bad(`must be at least ${t.min}`);
      else if (t.max !== undefined && v > t.max) bad(`must be at most ${t.max}`);
      break;
    case 'const': if (v !== t.v) bad(`expected ${JSON.stringify(t.v)}, got ${describe(v)}`); break;
    case 'enum': if (typeof v !== 'string' || !t.v.includes(v)) bad(`expected one of ${t.v.join(', ')}; got ${describe(v)}`); break;
    case 'path': if (!isSafePackPath(v)) bad(`not a safe pack path: ${describe(v)}`); break;
    case 'arr':
      if (!Array.isArray(v)) bad('expected an array');
      else {
        if (t.min !== undefined && v.length < t.min) bad(`needs at least ${t.min} items`);
        if (t.max !== undefined && v.length > t.max) bad(`allows at most ${t.max} items`);
        v.forEach((item, i) => check(item, t.of, `${at}[${i}]`, out));
      }
      break;
    case 'tuple':
      if (!Array.isArray(v)) bad('expected an array');
      else if (v.length !== t.of.length) bad(`expected ${t.of.length} items, got ${v.length}`);
      else t.of.forEach((item, i) => check(v[i], item, `${at}[${i}]`, out));
      break;
    case 'obj':
      if (typeof v !== 'object' || v === null || Array.isArray(v)) { bad('expected an object'); break; }
      for (const [key, sub] of Object.entries(t.props)) {
        const has = Object.prototype.hasOwnProperty.call(v, key) && (v as Record<string, unknown>)[key] !== undefined;
        if (!has) {
          if (!t.optional?.includes(key)) out.push({ path: `${at}.${key}`, message: 'missing required key' });
        } else check((v as Record<string, unknown>)[key], sub, `${at}.${key}`, out);
      }
      for (const key of Object.keys(v)) if (!(key in t.props)) out.push({ path: `${at}.${key}`, message: 'unknown key' });
      break;
    case 'rec':
      if (typeof v !== 'object' || v === null || Array.isArray(v)) bad('expected an object');
      else for (const [key, val] of Object.entries(v)) check(val, t.of, `${at}.${key}`, out);
      break;
    case 'or': {
      const trials = t.of.map((alt) => { const e: ValidationIssue[] = []; check(v, alt, at, e); return e; });
      if (!trials.some((e) => e.length === 0)) {
        // Report the alternative that got furthest (fewest problems); for a nullable, that is the non-null side.
        const best = trials.reduce((a, b) => (b.length < a.length ? b : a));
        out.push(...best);
      }
      break;
    }
  }
  return out.length === before;
}

/** The JSON Schema (draft 2020-12 vocabulary, no $ref) of `t`. Property order follows the table. */
export function render(t: T): Record<string, unknown> {
  switch (t.k) {
    case 'any': return {};
    case 'str': return t.nonEmpty ? { type: 'string', minLength: 1 } : { type: 'string' };
    case 'num': return { type: 'number' };
    case 'bool': return { type: 'boolean' };
    case 'null': return { type: 'null' };
    case 'int': return { type: 'integer', ...(t.min === undefined ? {} : { minimum: t.min }), ...(t.max === undefined ? {} : { maximum: t.max }) };
    case 'const': return { const: t.v };
    case 'enum': return { enum: [...t.v] };
    case 'path': return { type: 'string', 'x-pack-path': true };
    case 'arr': return { type: 'array', items: render(t.of), ...(t.min === undefined ? {} : { minItems: t.min }), ...(t.max === undefined ? {} : { maxItems: t.max }) };
    case 'tuple': return { type: 'array', prefixItems: t.of.map(render), items: false, minItems: t.of.length, maxItems: t.of.length };
    case 'obj': return {
      type: 'object',
      required: Object.keys(t.props).filter((k) => !t.optional?.includes(k)),
      properties: Object.fromEntries(Object.entries(t.props).map(([k, s]) => [k, render(s)])),
      additionalProperties: false,
    };
    case 'or': return { anyOf: t.of.map(render) };
    case 'rec': return { type: 'object', additionalProperties: render(t.of) };
  }
}
