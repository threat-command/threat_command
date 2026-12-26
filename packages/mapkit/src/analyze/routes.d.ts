import type { PathProbe, Vec2 } from '@threat-command/sim';
export declare const BLOCK = 4;
/** A corridor at least this many cells wide is a usable route (the least width the plan allows a lane). */
export declare const MIN_ROUTE_WIDTH_CELLS = 4;
export declare const MAX_ROUTES = 4;
export interface RouteInfo {
    length: number;
    narrowest: number; /** World centre of the block where the route is narrowest. */
    at: Vec2;
}
/** Width in cells of a corridor whose middle has this clearance. */
export declare const widthOfClearance: (c: number) => number;
export declare function findRoutes(probe: PathProbe, clear: Float64Array, a: Vec2, b: Vec2, padRadius: number): RouteInfo[];
