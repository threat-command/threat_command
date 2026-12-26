import type { PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import type { Frame, ResolvedSettings } from './frame';
import type { LaneGraph } from './lanes';
import type { SymGroup } from './symmetry';
import type { Starts } from './starts';
/** Height of one plateau tier, world units (docs/plans/maps-2050.md 4.3: levels 30-40 apart). */
export declare const STEP = 30;
export declare const MASSIF_HEIGHT = 40;
export declare const HUB_RADIUS = 200;
export declare const TERRACE_RADIUS = 190;
export interface Terrain {
    /** Heights in world units, south-first. */
    h: Float64Array;
    laneDist: Float64Array;
    padDist: Float64Array;
    /** 0..1: how far inside a cliff-walled massif the sample is. */
    massif: Float64Array;
    /** 0..1: how firmly the designed height is kept against erosion and water. */
    protect: Float64Array;
    /** Weight of the lane floor over the plain, 0..1 (1 on the floor). */
    laneWeight: Float64Array;
    /** The plain's level (tier 0) and the tier step. */
    base: number;
    lp: number;
    terraces: {
        c: PtV0;
        r: number;
    }[];
}
/** The base level that keeps the highest point of the map under the 159-unit height range (MAP-Q11) for these settings. */
export declare function baseLevelFor(biomeBase: number, s: Pick<ResolvedSettings, 'plateaus' | 'relief'>): number;
export interface HeightInputs {
    g: SymGroup;
    f: Frame;
    s: ResolvedSettings;
    st: Starts;
    lg: LaneGraph;
    seed: number;
    attempt: number;
    base: number;
    rng: Rng;
    erosionRng: Rng;
}
export declare function buildTerrain(inp: HeightInputs): Terrain;
