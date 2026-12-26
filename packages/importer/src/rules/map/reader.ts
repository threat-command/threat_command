// Typed reads over a cursor or a module's taken fields. Every read goes through `take`, so the property ledger sees it.
// Absent field: the caller's default (the value the game holds after load). Present but unreadable: an error
// diagnostic and the same default, where EA's parser would throw.
import type { IniField } from '@threat-command/formats';
import { applyBitList } from '../../ini/conditions';
import type { Diagnostic } from '../../contracts';
import type { EntryKind, MapContext } from '../contracts';
import type { NameTable } from './names';
import { fallbackName, scanBool, scanInt, scanReal, scanUnsigned } from './tokens';

/** Where a diagnostic belongs: the entry being mapped. */
export interface Where { kind: EntryKind; name: string; file: string }

export function report(ctx: MapContext, w: Where, severity: Diagnostic['severity'], code: string, message: string): void {
  ctx.diag({ severity, code, message: `${w.kind} ${w.name}: ${message}`, file: w.file });
}

export interface FieldSource { take(key: string): IniField | undefined }

export class Reader {
  constructor(readonly src: FieldSource, readonly ctx: MapContext, readonly w: Where) {}

  /** reports an unreadable token for `key` */
  bad(key: string, token: string | undefined, expected: string): void {
    report(this.ctx, this.w, 'error', 'bad-value', `${key} = ${token === undefined ? '(nothing)' : `"${token}"`} is not ${expected}`);
  }

  /** `%d` */
  int(key: string, def: number): number {
    const f = this.src.take(key);
    if (!f) return def;
    const v = scanInt(f.values[0]);
    if (v === undefined) { this.bad(key, f.values[0], 'an integer'); return def; }
    return v;
  }

  /** `%u` (durations in ms) */
  uint(key: string, def: number): number {
    const f = this.src.take(key);
    if (!f) return def;
    const v = scanUnsigned(f.values[0]);
    if (v === undefined) { this.bad(key, f.values[0], 'an unsigned integer'); return def; }
    return v;
  }

  /** `%f`; also the number before a `%` */
  real(key: string, def: number): number {
    const f = this.src.take(key);
    if (!f) return def;
    const v = scanReal(f.values[0]);
    if (v === undefined) { this.bad(key, f.values[0], 'a number'); return def; }
    return v;
  }

  bool(key: string, def: boolean): boolean {
    const f = this.src.take(key);
    if (!f) return def;
    const v = scanBool(f.values[0]);
    if (v === undefined) { this.bad(key, f.values[0], 'Yes or No'); return def; }
    return v;
  }

  /** the first token, undefined when the field is absent or has no value */
  word(key: string): string | undefined {
    return this.src.take(key)?.values[0];
  }

  /** exactly `count` integers (EA's parseIntList); anything else reports and returns `def` */
  ints(key: string, count: number, def: readonly number[]): number[] {
    const f = this.src.take(key);
    if (!f) return [...def];
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      const v = scanInt(f.values[i]);
      if (v === undefined) { this.bad(key, f.values[i], `an integer (${count} expected)`); return [...def]; }
      out.push(v);
    }
    return out;
  }

  /** a single enum token through an explicit name table (case-insensitive); unknown values warn and fall back */
  name(key: string, table: NameTable, def: string): string {
    const f = this.src.take(key);
    if (!f) return def;
    return engineName(table, f.values[0], this.ctx, this.w, key) ?? def;
  }
}

/** Engine name for one Zero Hour token. Unknown: warning, then the lower camel fallback. undefined for a missing token. */
export function engineName(table: NameTable, token: string | undefined, ctx: MapContext, w: Where, field: string): string | undefined {
  if (token === undefined) return undefined;
  const e = table.engine(token);
  if (e !== undefined) return e;
  report(ctx, w, 'warning', 'unknown-name', `${field}: "${token}" is not in the ${table.label} list`);
  return fallbackName(token);
}

/**
 * Applies flag-list fields in order the way EA's `parseBitString32` and `BitFlags::parse` do (`NONE`, a plain list
 * replaces, `+X`/`-X` modify, mixing is an error) starting from `start` (Zero Hour spellings). Returns engine names
 * in table order, then any names the table does not list (warned, fallback spelling, sorted).
 */
export function flagNames(table: NameTable, fields: readonly IniField[], start: readonly string[], ctx: MapContext, w: Where, key: string): string[] {
  let current: string[] = [...start];
  const unknown = new Set<string>();
  for (const f of fields) {
    const r = applyBitList(current, f.values, table.eaNames);
    if (r.mixedOps) report(ctx, w, 'error', 'bad-flag-list', `${key} mixes plain names with +/- in "${f.values.join(' ')}"`);
    for (const u of r.unknown) unknown.add(u);
    current = r.names;
  }
  const known = current.filter((n) => table.indexOf(n) >= 0).map((n) => table.engine(n)!);
  for (const u of [...unknown].sort()) report(ctx, w, 'warning', 'unknown-name', `${key}: "${u}" is not in the ${table.label} list`);
  const extra = current.filter((n) => table.indexOf(n) < 0).map(fallbackName).sort();
  return [...known, ...extra];
}

/** CSF text for a label key; null without a table or a key. A key the table lacks warns. */
export function labelText(key: string | undefined, ctx: MapContext, w: Where): string | null {
  if (key === undefined || ctx.text === null) return null;
  const s = ctx.text.get(key);
  if (s === undefined) { report(ctx, w, 'warning', 'missing-label', `no string for ${key}`); return null; }
  return s;
}
