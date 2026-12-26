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
    evaluate(folder: MapSrcFolder): {
        folder: MapSrcFolder;
        report: MapAnalysis;
    };
}
export declare function runAttempts(maxAttempts: number, hooks: RetryHooks): RetryOutcome;
