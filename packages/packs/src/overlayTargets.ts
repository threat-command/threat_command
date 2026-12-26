// `targets.schema` of an overlay: a range over the ruleset's schema integer (docs/formats/overlay.md "Document", plan 6.1).
// Real code from phase 0. Owner: M7 phase 0 (frozen). Pure.
//
// Accepted, and nothing else:
//   "3"        exactly schema 3
//   "^3"       the same as "3" (integer schemas have no minor version)
//   ">=2"      schema 2 or later
//   "2 - 3"    2 through 3 inclusive (spaces around the hyphen)
//   unions of these joined by "||"  ("2 || >=4")
// Whitespace around a term is ignored. Integers are decimal with no sign and no leading zeros (except "0").

import type { OverlayIssue } from './overlay';

export type TargetsTerm = { lo: number; hi: number };

const INT = '(0|[1-9][0-9]{0,8})';
const EXACT = new RegExp(`^\\^?${INT}$`);
const AT_LEAST = new RegExp(`^>=${INT}$`);
const SPAN = new RegExp(`^${INT}\\s+-\\s+${INT}$`);

function targetsIssue(range: string, message: string): OverlayIssue {
  return { severity: 'error', code: 'bad-document', overlay: '', patch: null, at: 'targets.schema', message: `${message} (range ${JSON.stringify(range)})` };
}

/** The terms of a range, or a `bad-document` issue (`overlay: ''`, `patch: null`, `at: 'targets.schema'`). */
export function parseTargetsRange(range: string): TargetsTerm[] | OverlayIssue {
  if (typeof range !== 'string' || range.trim() === '') return targetsIssue(String(range), 'expected a non-empty range such as "^3", ">=2" or "2 - 3"');
  const terms: TargetsTerm[] = [];
  for (const raw of range.split('||')) {
    const t = raw.trim();
    let m: RegExpExecArray | null;
    if ((m = EXACT.exec(t)) !== null) terms.push({ lo: Number(m[1]), hi: Number(m[1]) });
    else if ((m = AT_LEAST.exec(t)) !== null) terms.push({ lo: Number(m[1]), hi: Number.POSITIVE_INFINITY });
    else if ((m = SPAN.exec(t)) !== null) {
      const lo = Number(m[1]);
      const hi = Number(m[2]);
      if (lo > hi) return targetsIssue(range, `the span "${t}" runs backwards`);
      terms.push({ lo, hi });
    } else return targetsIssue(range, `"${t}" is not a schema range: use "N", "^N", ">=N", "A - B" or a union with "||"`);
  }
  return terms;
}

/** True when `schemaMajor` is inside the range; a malformed range is a `bad-document` issue. The caller turns a `false` into `targets-mismatch`. */
export function targetsMatch(range: string, schemaMajor: number): boolean | OverlayIssue {
  const terms = parseTargetsRange(range);
  if (!Array.isArray(terms)) return terms;
  return terms.some((t) => schemaMajor >= t.lo && schemaMajor <= t.hi);
}

/** The schema integer of a ruleset schema id: `gen.rules/3` is 3. Null for anything else. */
export function schemaMajorOf(schemaId: string): number | null {
  const m = /^gen\.rules\/(0|[1-9][0-9]{0,8})$/.exec(schemaId);
  return m === null ? null : Number(m[1]);
}
