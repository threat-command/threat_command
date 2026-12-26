import type { Pt } from './types';
/** True when the closed polygon crosses or touches itself (the source validator's rule for water). */
export declare function polygonSelfIntersects(pts: readonly Pt[]): boolean;
export declare const dist: (a: Pt, b: Pt) => number;
/** Distance from p to the segment ab. */
export declare function distToSegment(p: Pt, a: Pt, b: Pt): number;
/** Distance from p to a polyline (open) or polygon outline (closed). */
export declare function distToPath(p: Pt, pts: readonly Pt[], closed: boolean): number;
export declare function pointInPolygon(p: Pt, poly: readonly Pt[]): boolean;
/** Douglas-Peucker simplification of an open run of points. */
export declare function simplify(pts: readonly Pt[], tolerance: number): Pt[];
export declare const clamp: (v: number, lo: number, hi: number) => number;
export declare const round3: (v: number) => number;
