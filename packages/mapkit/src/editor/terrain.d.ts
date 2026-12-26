import type { MapSrcFolder } from '../source/folder';
import type { PaintStats } from '../compile/paint';
export interface SampleBox {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
/** Runtime height bytes, south-first, one per sample. */
export declare function heightBytes(f: MapSrcFolder, into?: Uint8Array): Uint8Array;
/** The same bytes for a box of samples, written into `into` (the whole-map array the view keeps). */
export declare function heightBytesRegion(f: MapSrcFolder, box: SampleBox, into: Uint8Array): void;
/** The blend data (RGBA16 per cell, south-first) of the whole map. */
export declare function cellData(f: MapSrcFolder, h8: Uint8Array): {
    cells: Uint16Array;
    stats: PaintStats;
};
/**
 * Recomputes the blend data of the cells that have a corner in `box`, in place in `cells` (the whole-map array). Cell derivation reads a cell's four corners only, so a crop of the
 * grid one cell wider on each side gives exactly the cells the whole-map pass would.
 */
export declare function cellDataRegion(f: MapSrcFolder, h8: Uint8Array, box: SampleBox, cells: Uint16Array): {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
};
export declare const CELL_OPEN = 0;
export declare const CELL_CLIFF = 1;
export declare const CELL_FORCED_BLOCK = 2;
export declare const CELL_FORCED_OPEN = 3;
/** What the compiler will make of each cell, south-first: open ground, a derived cliff, a forced-impassable cell, or a steep cell forced passable (a ramp). */
export declare function cellClasses(f: MapSrcFolder, h8: Uint8Array, box?: SampleBox, into?: Uint8Array): Uint8Array;
