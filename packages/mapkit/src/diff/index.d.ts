import type { Deflate } from '@threat-command/formats';
import type { MapSrcFolder } from '../source/folder';
export interface RasterDiff {
    name: string;
    changed: number;
    bbox: [number, number, number, number] | null;
}
export interface MapDiff {
    /** Lines of map.json only in `a`, and only in `b`. */
    removed: string[];
    added: string[];
    rasters: RasterDiff[];
    same: boolean;
    /** Present when the grids match: one pixel per height sample, north-first, red = height, blue = paint, yellow = passability (a cell is drawn at its south-west sample). */
    image: {
        width: number;
        height: number;
        data: Uint8Array;
    } | null;
}
export declare function diffFolders(a: MapSrcFolder, b: MapSrcFolder): MapDiff;
export declare function diffImagePng(d: MapDiff, deflate?: Deflate): Uint8Array | null;
