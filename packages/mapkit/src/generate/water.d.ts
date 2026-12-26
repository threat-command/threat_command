import type { MapSrcWaterV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import type { Frame, ResolvedSettings } from './frame';
import type { SymGroup } from './symmetry';
import type { Terrain } from './height';
import type { Starts } from './starts';
export interface WaterResult {
    water: MapSrcWaterV0[];
    /** 1 where the sample is under water. */
    wet: Uint8Array;
    /** The water height, world units. */
    level: number;
    /** Lake and river centres, for the report. */
    features: string[];
}
export declare const waterLevelFor: (base: number) => number;
/** Closed contours of `value > 0` over a (W x H) field, by marching squares with the edge crossings linearly interpolated. Points are in field index units. */
export declare function contours(field: Float64Array, W: number, H: number): PtV0[][];
export interface WaterInputs {
    g: SymGroup;
    f: Frame;
    s: ResolvedSettings;
    st: Starts;
    t: Terrain;
    rng: Rng;
    uidStart: number;
}
/** Carves the terrain `t.h` (in place) and returns the water polygons. */
export declare function buildWater(inp: WaterInputs): WaterResult;
