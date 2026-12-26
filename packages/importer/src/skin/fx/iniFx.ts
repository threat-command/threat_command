// Shared INI value readers of the FX importers (WP-A). Each one ports the EA reader of the same name (INI.cpp) for the value shapes ParticleSystem.ini, FXList.ini, DamageFX.ini,
// Weapon.ini and the object FX modules use: `parseGameClientRandomVariable`, `parseCoord3D`, `parseRGBColor`, `parseBool`, `parseDurationUnsignedInt`, `parseAngleReal`.
import type { FxRangeV0, FxRgbV0, FxVec3V0 } from '@threat-command/packs';

/** What the importer found wrong in a file; `error` stops the build, `warning` is kept for the report. */
export interface FxIssue { severity: 'error' | 'warning'; code: string; message: string; file: string; line: number }

export class FxIssues {
  readonly list: FxIssue[] = [];
  error(code: string, message: string, file: string, line: number): void { this.list.push({ severity: 'error', code, message, file, line }); }
  warning(code: string, message: string, file: string, line: number): void { this.list.push({ severity: 'warning', code, message, file, line }); }
  get errors(): FxIssue[] { return this.list.filter((i) => i.severity === 'error'); }
  /** Throws the errors, if any: a builder that cannot read its own source does not write a half document. */
  throwIfErrors(what: string): void {
    const e = this.errors;
    if (e.length > 0) throw new Error(`${what}: ${e.length} error${e.length === 1 ? '' : 's'}:\n${e.slice(0, 12).map((i) => `  ${i.file}:${i.line} ${i.code} ${i.message}`).join('\n')}`);
  }
}

/** `LOGICFRAMES_PER_MSEC_REAL` (GameCommon.h:83) in 32-bit float, as EA computes it. */
const PER_MSEC = Math.fround(30 / 1000);
/** `ceilf(ConvertDurationFromMsecsToFrames(ms))` (INI::parseDurationUnsignedInt): the ticks of a duration in milliseconds, rounded up. */
export const msToTicksCeil = (ms: number): number => Math.ceil(Math.fround(Math.fround(ms) * PER_MSEC));
/** `ConvertDurationFromMsecsToFrames(ms)` without the rounding (INI::parseDurationReal). */
export const msToTicks = (ms: number): number => Math.fround(Math.fround(ms) * PER_MSEC);

/** `INI::scanReal`: a plain decimal; anything else is NaN (the caller reports it). */
export function real(token: string | undefined): number {
  if (token === undefined || token === '') return Number.NaN;
  return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(token) ? Number(token) : Number.NaN;
}

/** `INI::scanBool`: Yes/No (case-insensitive), also the numeric spelling EA accepts. */
export function bool(token: string | undefined): boolean | null {
  if (token === undefined) return null;
  const t = token.toLowerCase();
  if (t === 'yes' || t === 'true' || t === '1') return true;
  if (t === 'no' || t === 'false' || t === '0') return false;
  return null;
}

/**
 * `INI::parseGameClientRandomVariable`: `low high [DISTRIBUTION]`. The stock files write UNIFORM and CONSTANT (CONSTANT yields `low`: GameClientRandomVariable::getValue); another
 * distribution is an error, since the runtime draws uniformly (decision L-P0-5 in docs/decisions.md says ranges may be inverted, and are kept as written).
 */
export function randomRange(values: readonly string[], onBad: (code: string, message: string) => void): FxRangeV0 {
  const lo = real(values[0]);
  const hi = real(values[1]);
  if (Number.isNaN(lo) || Number.isNaN(hi)) { onBad('bad-range', `expected "low high", got "${values.join(' ')}"`); return [0, 0]; }
  const dist = values[2]?.toUpperCase();
  if (dist === undefined || dist === 'UNIFORM') return [lo, hi];
  if (dist === 'CONSTANT') return [lo, lo];
  onBad('unsupported-distribution', `the random distribution ${dist} is not ported (the stock data uses UNIFORM and CONSTANT)`);
  return [lo, hi];
}

/**
 * EA reads `Label:Value` with ':' as a separator, so a space after the colon is the same line (`x: -7.869 y:.07`). Joins a label that ends in ':' with the token after it, except `Loc:`,
 * which has no value of its own.
 */
export function joinLabels(values: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as string;
    if (/^[A-Za-z]+:$/.test(v) && v.toLowerCase() !== 'loc:' && i + 1 < values.length) { out.push(v + (values[i + 1] as string)); i++; } else out.push(v);
  }
  return out;
}

/** `INI::parseCoord3D`: `X:1 Y:2 Z:3`. */
export function coord3(values: readonly string[], onBad: (code: string, message: string) => void): FxVec3V0 {
  const out: FxVec3V0 = [0, 0, 0];
  let seen = 0;
  for (const v of joinLabels(values)) {
    const m = /^([XYZxyz]):(.*)$/.exec(v);
    if (m === null) continue;
    // EA reads the number up to the next separator, and ':' is one: a stray "Y:15:" (FXList.ini:2590) reads as 15
    const n = real((m[2] as string).replace(/:+$/, ''));
    if (Number.isNaN(n)) { onBad('bad-coord', `not a number in "${v}"`); continue; }
    out[(m[1] as string).toUpperCase() === 'X' ? 0 : (m[1] as string).toUpperCase() === 'Y' ? 1 : 2] = n;
    seen++;
  }
  if (seen !== 3) onBad('bad-coord', `expected X:.. Y:.. Z:.., got "${values.join(' ')}"`);
  return out;
}

/** `INI::parseRGBColor`: `R:255 G:128 B:0`, integers 0..255 (EA stores them divided by 255). */
export function rgb(values: readonly string[], onBad: (code: string, message: string) => void): FxRgbV0 {
  const out: FxRgbV0 = [0, 0, 0];
  let seen = 0;
  for (const v of joinLabels(values)) {
    const m = /^([RGBrgb]):(.*)$/.exec(v);
    if (m === null) continue;
    const n = real(m[2]);
    if (Number.isNaN(n)) { onBad('bad-color', `not a number in "${v}"`); continue; }
    out[(m[1] as string).toUpperCase() === 'R' ? 0 : (m[1] as string).toUpperCase() === 'G' ? 1 : 2] = Math.min(255, Math.max(0, Math.round(n)));
    seen++;
  }
  if (seen !== 3) onBad('bad-color', `expected R:.. G:.. B:.., got "${values.join(' ')}"`);
  return out;
}

/** `INI::parseAngleReal`: degrees in the file, radians in the engine. */
export const degToRad = (deg: number): number => (deg * Math.PI) / 180;

/** `INI::parsePercentToReal`: `50%` or `0.5%` to a fraction. */
export function percentToReal(token: string | undefined): number {
  if (token === undefined) return Number.NaN;
  const t = token.endsWith('%') ? token.slice(0, -1) : token;
  const n = real(t);
  return Number.isNaN(n) ? Number.NaN : n / 100;
}

/** The index of `name` in a list of INI names (case-insensitive), or -1 (`INI::scanIndexList`). */
export function indexOfName(list: readonly string[], name: string | undefined): number {
  if (name === undefined) return -1;
  const n = name.toUpperCase();
  return list.findIndex((x) => x.toUpperCase() === n);
}

/** `Key:Value` tokens of a module line (`bone:Smoke RandomBone:Yes PSys:Name`), keys lowercase. A token without a colon is a positional value. */
export function keyedTokens(values: readonly string[]): { keyed: Map<string, string>; positional: string[] } {
  const keyed = new Map<string, string>();
  const positional: string[] = [];
  for (const v of joinLabels(values)) {
    const i = v.indexOf(':');
    if (i > 0) keyed.set(v.slice(0, i).toLowerCase(), v.slice(i + 1));
    else positional.push(v);
  }
  return { keyed, positional };
}

/** Case-insensitive "None" and the empty string: INI's spelling of no reference. */
export const isNone = (name: string | undefined | null): boolean => name === undefined || name === null || name === '' || name.toLowerCase() === 'none';
