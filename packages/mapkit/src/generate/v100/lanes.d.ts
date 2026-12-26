import type { MapSrcLaneV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import type { Frame } from './frame';
import type { Starts } from './starts';
/** Half the width of a lane's cleared floor, world units. Vehicles take up to a 5-cell footprint and the pathfinder grows cliffs by one cell, so 14 cells is comfortable. */
export declare const LANE_HALF = 70;
export interface LaneGraph {
    lanes: MapSrcLaneV0[];
    /** Whole routes exit to exit through their middle, for carving the terrain. */
    routes: PtV0[][];
    centre: PtV0;
    exits: PtV0[];
}
export declare function buildLanes(f: Frame, st: Starts, rng: Rng, laneCount: number): LaneGraph;
