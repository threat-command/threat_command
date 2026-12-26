import type { PtV0 } from '@threat-command/packs';
import type { Frame } from './frame';
export interface HeightFields {
    height: Uint16Array;
    passability: Uint8Array;
    /** Per sample: distance to the nearest lane route and to the nearest start, and the massif weight (0..1). Symmetric like the rest. */
    laneDist: Float64Array;
    padDist: Float64Array;
    massif: Float64Array;
}
/** Makes an array 180 degree symmetric: each sample takes the value of its image when the image has the lower index. */
export declare function symmetrize<T extends Uint8Array | Uint16Array | Float64Array>(a: T, w: number, h: number): T;
export declare function buildHeight(f: Frame, routes: readonly PtV0[][], starts: readonly PtV0[], padRadius: number, seed: number, relief: number, cliffs: number, baseLevel: number): HeightFields;
