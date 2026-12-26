// Stage 12, retries (docs/plans/maps-2050.md 4.3): an attempt is built from attempt-keyed streams, compiled and analysed; the first attempt with no hard finding wins, so the result is
// still a pure function of (version, seed, settings). If every attempt fails the best one (fewest errors, then fewest warnings, then the earliest) is returned with its report, and the
// caller (the editor, the CLI) decides what to do with it. The bound is a COUNT of attempts (8, or 32 for Wild), never wall-clock time: a time cap would make the result depend on
// the machine.

import type { MapAnalysis } from '../analyze';
import type { MapSrcFolder } from '../source/folder';

export interface Attempt {
  folder: MapSrcFolder;
  report: MapAnalysis;
  errors: number;
  warnings: number;
}

export interface RetryOutcome extends Attempt {
  /** The attempt that was used (0 = the first try) and how many were made. */
  attempt: number;
  attempts: number;
  /** True when it passed (no error). */
  passed: boolean;
  /** Errors of each attempt in order, for the fuzz report. */
  history: number[];
}

export interface RetryHooks {
  build(attempt: number): MapSrcFolder;
  /** Compile and analyse. May return a changed folder (the walled-off land filled in). */
  evaluate(folder: MapSrcFolder): { folder: MapSrcFolder; report: MapAnalysis };
}

export function runAttempts(maxAttempts: number, hooks: RetryHooks): RetryOutcome {
  let best: (Attempt & { attempt: number }) | null = null;
  const history: number[] = [];
  let made = 0;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let built: MapSrcFolder;
    try { built = hooks.build(attempt); } catch (e) {
      // a layout that cannot be built (a start the pad does not fit around) counts as a failed attempt; the last one's error is reported if none succeeds
      if (attempt === maxAttempts - 1 && best === null) throw e;
      history.push(Number.MAX_SAFE_INTEGER);
      made++;
      continue;
    }
    made++;
    const { folder, report } = hooks.evaluate(built);
    const a = { folder, report, errors: report.errors.length, warnings: report.warnings.length, attempt };
    history.push(a.errors);
    if (best === null || a.errors < best.errors || (a.errors === best.errors && a.warnings < best.warnings)) best = a;
    if (a.errors === 0) return { ...a, attempts: made, passed: true, history };
  }
  if (best === null) throw new Error('the generator could not build any attempt');
  return { ...best, attempts: made, passed: best.errors === 0, history };
}
