import type { MapSource, PathProbe, Vec2 } from '@threat-command/sim';
import type { MapPaletteV0, MapSrcV0, PtV0 } from '@threat-command/packs';
export interface DerivedAi {
    /** Waypoint paths, far end first; `name` is the label the AI looks up (`Center1`). */
    paths: {
        name: string;
        role: string;
        target: number;
        points: PtV0[];
    }[];
    areas: {
        name: string;
        points: PtV0[];
    }[];
    /** Why a lane or area could not be derived exactly (the analyser turns these into findings). */
    issues: string[];
}
/** Spacing of the waypoints on a derived path, world units (the fixture's own paths are 200 apart). */
export declare const PATH_SPACING = 150;
export declare const INNER_MARGIN = 40;
export declare const OUTER_MARGIN = 200;
export declare const DEFAULT_PAD_RADIUS = 260;
export declare const labelOf: (palette: MapPaletteV0 | null, role: string) => string;
/** The clear cell centre nearest to `p` (rings of cells outward), or null when none lies within `maxCells`. */
export declare function nearestClear(probe: PathProbe, p: Vec2, maxCells?: number): Vec2 | null;
/** A regular polygon of `n` vertices around `c`, trig through the engine's own `dmath` so every engine writes the same numbers. */
export declare function circlePolygon(c: PtV0, radius: number, n?: number): PtV0[];
/** Walks the control points of one lane with the real A* and returns the joined cell-centre chain; segments that cannot be searched are reported and bridged straight. */
export declare function routeLane(probe: PathProbe, control: readonly PtV0[], issues: string[], what: string): Vec2[];
export declare function deriveAi(src: MapSrcV0, terrain: MapSource, palette: MapPaletteV0 | null): DerivedAi;
