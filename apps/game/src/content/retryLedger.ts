// How long to wait before asking again for a thing that failed to load, and when to stop. One ledger per kind of request (the unit art of a match); `clear` starts a new match.
export class RetryLedger {
  private readonly used = new Map<string, number>();
  /**
   * @param delaysMs the pauses before each retry after the first failure.
   * @param opts.repeatMs once the listed pauses are spent, keep returning this pause (a match keeps asking for its art while it runs); absent, the key stops after its list.
   */
  constructor(private readonly delaysMs: readonly number[], private readonly opts: { repeatMs?: number } = {}) {}

  /** The pause before the next try of `key`, or null once every try is spent. Counts the try. */
  next(key: string): number | null {
    const n = this.used.get(key) ?? 0;
    if (n < this.delaysMs.length) {
      this.used.set(key, n + 1);
      return this.delaysMs[n] as number;
    }
    return this.opts.repeatMs ?? null;
  }

  /** `key` loaded: its count starts again. */
  forget(key: string): void { this.used.delete(key); }

  clear(): void { this.used.clear(); }
}
