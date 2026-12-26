import type { MapBiomeV0, MapGenSettingsV0, MapPaletteV0 } from '@threat-command/packs';
import type { AnalysisHost } from '../analyze';
export interface FuzzCase {
    index: number;
    seed: number;
    settings: MapGenSettingsV0;
}
export interface FuzzOutcome {
    index: number;
    seed: number;
    settings: MapGenSettingsV0;
    /** No hard error in the final analysis. */
    ok: boolean;
    /** Passed on attempt 0. */
    firstAttempt: boolean;
    attempt: number;
    attempts: number;
    errors: string[];
    warnings: number;
    residual: number | null;
    logicHash: string;
    ms: number;
    /** The generator refused the settings (an error message), which is a failure of the sweep's own sampling. */
    threw?: string;
}
export interface FuzzSummary {
    count: number;
    passed: number;
    firstAttempt: number;
    failed: FuzzOutcome[];
    byPlayers: Record<string, {
        count: number;
        passed: number;
    }>;
    bySymmetry: Record<string, {
        count: number;
        passed: number;
    }>;
    rate: number;
    maxResidual: number;
    ms: number;
}
/** Players each size can hold with room for their bases (checked by tests/generate/fuzz.test.ts against `placeStarts`). */
export declare const PLAYERS_BY_SIZE: Record<'S' | 'M' | 'L' | 'XL', number[]>;
/** The settings of fuzz case `index` of a sweep with base seed `base`: a pure function of both. */
export declare function fuzzSettings(index: number, base: number): MapGenSettingsV0;
export declare function fuzzCase(c: FuzzCase, palette: MapPaletteV0, biome: MapBiomeV0, host?: AnalysisHost): Promise<FuzzOutcome>;
export declare function summarize(outcomes: readonly FuzzOutcome[], ms: number): FuzzSummary;
/** Runs cases `from .. from + count` of a sweep in this process. */
export declare function fuzz(count: number, base: number, palette: MapPaletteV0, biome: MapBiomeV0, host?: AnalysisHost, from?: number, onResult?: (o: FuzzOutcome) => void): Promise<FuzzSummary>;
