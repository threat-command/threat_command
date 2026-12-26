import type { MapBiomeV0, MapGenSettingsV0, MapPaletteV0, MapSrcV0 } from '@threat-command/packs';
import type { MapSrcFolder } from '../source/folder';
import type { MapAnalysis } from '../analyze';
export interface GenerateInputs {
    settings: MapGenSettingsV0;
    palette: MapPaletteV0;
    biome: MapBiomeV0;
    /** `meta.id`, `title`, `author`; defaults are derived from the settings. */
    id?: string;
    title?: string;
    author?: string;
    /** The algorithm version to run (a lineage names it): default the current. */
    version?: string;
    /** Fewer attempts than the setting's (8, or 32 for Wild); 1 builds one attempt and does not check it. */
    maxAttempts?: number;
}
export interface GenerateResult {
    folder: MapSrcFolder;
    /** The analysis of the attempt used (without the ruleset), or null when the map was not checked. */
    report: MapAnalysis | null;
    attempt: number;
    attempts: number;
    passed: boolean;
    /** Errors of every attempt, in order. */
    history: number[];
    /** What the water stage made, for the report line. */
    features: string[];
}
/** The (symmetry, players) a generated map records in its lineage: what the analyser measures the symmetry residual against. */
export declare function symmetryOf(doc: MapSrcV0): {
    symmetry: string;
    players: number;
} | null;
export declare function generateChecked(inp: GenerateInputs): GenerateResult;
export declare function generateMap(inp: GenerateInputs): MapSrcFolder;
