// Token scanners that read an INI token exactly as EA's parsers do (INI.cpp scanInt/scanUnsignedInt/scanReal/
// scanBool; plan section 6.4). No unit conversion and no float32 rounding: a native number is the decimal value the
// token spells. Every scanner returns undefined where EA's parser throws, and the caller reports it.

const REAL = /^[ \t]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;
const INT = /^[ \t]*([+-]?\d+)/;
const UINT = /^[ \t]*(\+?\d+)/;

const noNegativeZero = (n: number): number => (n === 0 ? 0 : n);

/** `sscanf("%d")`: the leading integer, so "250.0" reads as 250 and "2000.5" as 2000. */
export function scanInt(token: string | undefined): number | undefined {
  if (token === undefined) return undefined;
  const m = INT.exec(token);
  return m ? noNegativeZero(parseInt(m[1]!, 10)) : undefined;
}

/** `sscanf("%u")` for the values EA keeps unsigned (durations in ms, counts): a leading non-negative integer. */
export function scanUnsigned(token: string | undefined): number | undefined {
  if (token === undefined) return undefined;
  const m = UINT.exec(token);
  return m ? noNegativeZero(parseInt(m[1]!, 10)) : undefined;
}

/** `sscanf("%f")`: the leading real, so "1.5x" reads as 1.5 and "50%" as 50. */
export function scanReal(token: string | undefined): number | undefined {
  if (token === undefined) return undefined;
  const m = REAL.exec(token);
  return m ? noNegativeZero(Number(m[1])) : undefined;
}

/** `Yes` / `No`, case-insensitive. Anything else makes EA throw. */
export function scanBool(token: string | undefined): boolean | undefined {
  if (token === undefined) return undefined;
  const t = token.toLowerCase();
  return t === 'yes' ? true : t === 'no' ? false : undefined;
}

/** EA treats the token `None` (any case) as "no object" in reference and list fields. */
export function isNone(token: string | undefined): boolean {
  return token !== undefined && token.toLowerCase() === 'none';
}

/** One INI field written back as a single line of tokens, the encoding of `UnmappedEntryV0` strings. */
export function fieldLine(key: string, values: readonly string[]): string {
  return values.length === 0 ? key : `${key} ${values.join(' ')}`;
}

/**
 * Lower camel case of a SNAKE_CASE or glued name. Only the fallback for a value an explicit name table does not
 * list (the mapper warns when it uses it); tables never use it.
 */
export function fallbackName(name: string): string {
  const parts = name.split(/[^A-Za-z0-9]+/).filter((p) => p.length > 0);
  const camel = parts.map((p, i) => {
    const lower = p.toLowerCase();
    return i === 0 ? lower : lower.charAt(0).toUpperCase() + lower.slice(1);
  }).join('');
  return /^[a-z]/.test(camel) ? camel : `x${camel}`;
}
