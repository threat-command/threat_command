import type { Rng } from '@threat-command/sim';
import type { SymGroup } from './symmetry';
export interface ErosionInput {
    /** Heights in world units, south-first, `sx * sy`; changed in place. */
    h: Float64Array;
    sx: number;
    sy: number;
    border: number;
    g: SymGroup;
    rng: Rng;
    /** 0..1 per sample; 1 = never touched (pads, lane floors, cliff rims). */
    protect: Float64Array;
    /** Droplets in total (the group's replication is accounted for inside). */
    droplets: number;
}
/** Thermal relaxation: material slides from a sample to a lower neighbour wherever the drop exceeds the talus. Jacobi: reads the old field, so the order cannot matter. */
export declare function thermal(h: Float64Array, sx: number, sy: number, protect: Float64Array, iterations: number): void;
export declare function erode(inp: ErosionInput): void;
