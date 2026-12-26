import type { MapSrcLaneV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import type { Frame, ResolvedSettings } from './frame';
import type { SymGroup } from './symmetry';
import type { Starts } from './starts';
/** Half the width of a lane's cleared floor, world units. Vehicles take up to a 5-cell footprint and the pathfinder grows cliffs by one cell, so 14 cells is comfortable. */
export declare const LANE_HALF = 70;
/** Lanes and arcs stay inside this fraction of the half-extent from the centre (a circle, so the limit itself is symmetric under every group). */
export declare const RING_LIMIT = 0.84;
export interface Exits {
    center: PtV0;
    next: PtV0;
    prev: PtV0;
}
export interface Route {
    kind: 'center' | 'inner' | 'outer' | 'spur';
    pts: PtV0[];
    /** The start the route belongs to (centre routes and spurs) or its first start (arcs). */
    from: number;
}
export interface ArcPair {
    from: number;
    to: number;
    inner: PtV0[];
    outer: PtV0[] | null;
}
export interface LaneGraph {
    lanes: MapSrcLaneV0[];
    /** Everything the terrain is carved along. */
    routes: Route[];
    centre: PtV0;
    exits: Exits[];
    /** Per start: [exit, bend, centre]. */
    centerRoutes: PtV0[][];
    /** One per ring pair, in ring order of the first start. */
    arcs: ArcPair[];
    /** Ring neighbours by start index. */
    next: number[];
    prev: number[];
    /** Whether the exit of that side exists (`baseExits`). */
    hasNext: boolean;
    hasPrev: boolean;
}
/** Length of a polyline. */
export declare function lengthOf(pts: readonly PtV0[]): number;
/** The point `d` along a polyline from its first point and the unit tangent there. */
export declare function along(poly: readonly PtV0[], d: number): {
    p: PtV0;
    t: PtV0;
};
export declare function buildLanes(g: SymGroup, f: Frame, st: Starts, rng: Rng, s: Pick<ResolvedSettings, 'lanes' | 'baseExits'>): LaneGraph;
