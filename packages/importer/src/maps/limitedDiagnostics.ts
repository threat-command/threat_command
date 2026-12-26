import type { Diagnostic } from '../contracts';
import { diagError, diagInfo, diagWarning } from '../diagnostics';

/**
 * Collects per-cell or per-object diagnostics without letting one bad map flood the report: the first `limit` of
 * each code are kept in full (with their coordinates), and one `<code>-total` line states how many there were.
 */
export class LimitedDiagnostics {
  readonly list: Diagnostic[] = [];
  private readonly counts = new Map<string, number>();
  private readonly severities = new Map<string, Diagnostic['severity']>();

  constructor(private readonly limit = 5) {}

  add(severity: Diagnostic['severity'], code: string, message: string): void {
    const n = (this.counts.get(code) ?? 0) + 1;
    this.counts.set(code, n);
    this.severities.set(code, severity);
    if (n <= this.limit) this.list.push(severity === 'error' ? diagError(code, message) : severity === 'warning' ? diagWarning(code, message) : diagInfo(code, message));
  }

  count(code: string): number {
    return this.counts.get(code) ?? 0;
  }

  /** The kept diagnostics, then one summary per code that exceeded the limit. */
  finish(): Diagnostic[] {
    const out = [...this.list];
    for (const [code, n] of [...this.counts].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      if (n <= this.limit) continue;
      const sev = this.severities.get(code)!;
      const message = `${n} occurrences of ${code} in total (the first ${this.limit} are listed)`;
      out.push(sev === 'error' ? diagError(`${code}-total`, message) : sev === 'warning' ? diagWarning(`${code}-total`, message) : diagInfo(`${code}-total`, message));
    }
    return out;
  }
}
