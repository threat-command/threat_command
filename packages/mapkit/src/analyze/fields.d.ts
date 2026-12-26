import type { PathProbe } from '@threat-command/sim';
/** A binary min-heap of (cost, cell) pairs in typed arrays. */
export declare class Heap {
    private cost;
    private cell;
    size: number;
    constructor(cap: number);
    push(c: number, v: number): void;
    popCost: number;
    pop(): number;
}
export declare const INF = 1000000000;
/** Whether a ground cell can be walked (clear and inside the playable extent). */
export declare function walkable(probe: PathProbe, cell: number): boolean;
/**
 * Path length from `source` (a cell) to every ground cell over clear ground, `INF` where unreachable. The pathfinder's A* costs 10 per orthogonal and 14 per diagonal step, which
 * lengthens a path in a direction 22 degrees off the axes by 8%; a metric with that bias would call a rotated map unfair against itself (docs/components/map-analyser.md, "Distances").
 * So the field takes the knight moves too, with their Euclidean lengths, and no step may cut a corner (every cell the step passes beside is clear). `block` marks extra walls.
 */
export declare function distanceField(probe: PathProbe, source: number, block?: Uint8Array): Float64Array;
/**
 * Clearance: for every walkable ground cell the distance in cells to the nearest cell that is not walkable (a two-pass 3-4 chamfer transform, integer arithmetic then one division).
 * A corridor `W` cells wide has clearance `(W + 1) / 2` on its middle line, so its width in cells is `2 * clearance - 1`.
 */
export declare function clearance(probe: PathProbe): Float64Array;
