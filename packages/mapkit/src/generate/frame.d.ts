import type { MapGenSettingsV0 } from '@threat-command/packs';
export declare const GENERATOR_ID = "gen.mapgen/1";
/** The current algorithm. A change that changes output is a new minor version; 1.0.0 (Gate S1) stays in `v100/` while a core map's lineage names it. */
export declare const GENERATOR_VERSION = "1.1.0";
export declare const GENERATOR_VERSIONS: readonly ['1.0.0', '1.1.0'];
export declare const BORDER = 30;
export declare const CELL = 10;
/** Retries (docs/plans/maps-2050.md 4.3 stage 12): 8 for a symmetric map, 32 for Wild. They are counts, never wall-clock, so the result stays a pure function of the inputs. */
export declare const MAX_ATTEMPTS = 8;
export declare const MAX_ATTEMPTS_WILD = 32;
/** Playable cells per side of the size presets (MAP-Q1: 2,000 / 2,800 / 3,600 / 4,800 world units square). */
export declare const SIZE_CELLS: {
    readonly S: 200;
    readonly M: 280;
    readonly L: 360;
    readonly XL: 480;
};
export type ResolvedSettings = Required<Omit<MapGenSettingsV0, 'teams' | 'size'>> & {
    teams: number[][] | null;
    size: keyof typeof SIZE_CELLS | {
        cells: [number, number];
    };
};
/** Fills every default and refuses what cannot be built, naming the setting. `{ schema, generator, seed }` alone is valid. */
export declare function resolveSettings(s: MapGenSettingsV0): ResolvedSettings;
export declare const isWild: (s: Pick<ResolvedSettings, 'symmetry'>) => boolean;
export declare const attemptsFor: (s: Pick<ResolvedSettings, 'symmetry'>) => number;
export interface Frame {
    cellsX: number;
    cellsY: number;
    /** Playable world extent. */
    w: number;
    h: number;
    sx: number;
    sy: number;
    border: number;
}
export declare function frameOf(size: ResolvedSettings['size']): Frame;
export declare const sizeClassOf: (size: ResolvedSettings['size']) => 'S' | 'M' | 'L' | 'XL' | 'custom';
/** World position of sample (i, j). */
export declare const sampleX: (f: Pick<Frame, 'border'>, i: number) => number;
