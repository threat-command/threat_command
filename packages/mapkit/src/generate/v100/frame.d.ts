import type { MapGenSettingsV0 } from '@threat-command/packs';
export declare const GENERATOR_ID = "gen.mapgen/1";
export declare const GENERATOR_VERSION = "1.0.0";
export declare const BORDER = 30;
export declare const CELL = 10;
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
/** Fills every default. `{ schema, generator, seed }` alone is valid. */
export declare function resolveSettings(s: MapGenSettingsV0): ResolvedSettings;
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
/** The point under the map's 180 degree rotation. */
export declare const rot: (f: Frame, p: readonly [number, number]) => [number, number];
