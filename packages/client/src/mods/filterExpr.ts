// The grid's filter row (plan docs/plans/mod-app.md 7 item 29): Generals Forge's numeric expressions (`matchNum`) and substring filters, with the same semantics.
//
//   ''                  matches everything
//   <n  >n  <=n  >=n    comparison         (spaces after the operator are fine: `< 1,000`)
//   =n  or  n           equality
//   a-b  or  a..b       inclusive range    (`a-b` takes non-negative numbers; `a..b` also negatives)
//   anything else       is not a filter: matches everything
//
// Commas between digits are thousands separators and are ignored. When an expression IS present, a cell with no number never matches. Pure.

const CMP = /^(<=|>=|<|>|=)?\s*(-?\d+\.?\d*)$/;
const RANGE_DOTS = /^(-?\d+\.?\d*)\s*\.\.\s*(-?\d+\.?\d*)$/;
const RANGE_DASH = /^(\d+\.?\d*)\s*-\s*(\d+\.?\d*)$/;

/** Does `value` pass the numeric filter `expr`? `null` (a cell the unit does not have) fails any real expression. */
export function matchNum(value: number | null | undefined, expr: string): boolean {
  const trimmed = (expr ?? '').trim();
  if (trimmed === '') return true;
  const e = trimmed.replace(/(?<=\d),(?=\d)/g, '');
  const finite = typeof value === 'number' && Number.isFinite(value);
  const cmp = CMP.exec(e);
  if (cmp !== null) {
    if (!finite) return false;
    const v = value as number;
    const n = parseFloat(cmp[2] as string);
    switch (cmp[1] ?? '=') {
      case '<': return v < n;
      case '>': return v > n;
      case '<=': return v <= n;
      case '>=': return v >= n;
      default: return v === n;
    }
  }
  const range = RANGE_DOTS.exec(e) ?? RANGE_DASH.exec(e);
  if (range !== null) {
    if (!finite) return false;
    const v = value as number;
    return v >= parseFloat(range[1] as string) && v <= parseFloat(range[2] as string);
  }
  return true;
}

/** Case-insensitive substring filter (`name`, `type`). An empty query matches everything; a missing value matches nothing else. */
export function matchText(value: string | null | undefined, query: string): boolean {
  const q = (query ?? '').trim().toLowerCase();
  if (q === '') return true;
  return (value ?? '').toLowerCase().includes(q);
}

/** True when the expression is one `matchNum` acts on (so the UI can mark a filter it ignores). */
export function isNumericExpr(expr: string): boolean {
  const e = (expr ?? '').trim().replace(/(?<=\d),(?=\d)/g, '');
  return e === '' || CMP.test(e) || RANGE_DOTS.test(e) || RANGE_DASH.test(e);
}
