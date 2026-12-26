import type { MapSource, PathProbe, World } from '@threat-command/sim';
import type { MapPaletteV0, MapReportV0, MapV4, PtV0 } from '@threat-command/packs';
/** Hard bars of the plan's table (4.5). */
export declare const BARS: {
    readonly distanceHard: 1.1;
    readonly distanceSoft: 1.05;
    readonly resourceHard: 0.15;
    readonly resourceSoft: 0.05;
    readonly pathCellsSoft: 20000;
    readonly objectsHard: 4000;
    readonly objectsSoft: 2000;
    readonly slotsHard: 32;
    readonly slotsSoft: 12;
    readonly walledRegion: 50;
    readonly pathStretch: 1.4;
    readonly techSoft: 0.1;
    readonly chokeSoft: 0.1;
    readonly symmetrySoft: 0.01;
    readonly routeWidthHard: 4;
    readonly supplyNear: 1200;
    readonly tie: 30;
};
/** What the analyser needs from the game: a world over a map, with the game's ruleset and engine parts, with no objects spawned. */
export interface AnalysisHost {
    world(map: MapSource): World;
}
export interface AnalyzeInput {
    map: MapV4;
    heights: Uint8Array;
    cliffs: Uint8Array;
    logicHash: string;
    /** Texture slot count of the look document. */
    textureCount?: number;
}
export interface AnalyzeOptions {
    palette: MapPaletteV0;
    /** Without a host the checks that need the ruleset (content roles, build-list fit) are skipped and named in `skipped`. */
    host?: AnalysisHost;
    /** The symmetry the map was made with (a generated map records it in its lineage): the residual is measured against it. */
    symmetry?: {
        symmetry: string;
        players: number;
    } | null;
}
export interface MapAnalysis extends MapReportV0 {
    skipped: string[];
    /** Path length (world units) from each start to each other start, by start order. */
    startDistances: number[][];
    /** World centres of the clear cells in regions the starts cannot reach and that are bigger than `BARS.walledRegion` (the generator fills them in). */
    walledCells: PtV0[];
}
/** Analyses a compiled map. */
export declare function analyze(input: AnalyzeInput, opts: AnalyzeOptions): MapAnalysis;
export type { PathProbe };
