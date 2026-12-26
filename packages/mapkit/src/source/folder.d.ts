import type { Deflate } from '@threat-command/formats';
import type { MapSrcV0 } from '@threat-command/packs';
export interface MapSrcFolder {
    doc: MapSrcV0;
    /** 16-bit height, `samplesX * samplesY`; world units = value / 256 * 0.625. */
    height: Uint16Array;
    /** Texture index per height sample into `doc.textures`; 255 = none. `samplesX * samplesY`. */
    paint: Uint8Array;
    /** Per cell, `(samplesX - 1) * (samplesY - 1)`: 0 derive, 1 force impassable, 2 force passable. */
    passability: Uint8Array;
}
export declare const SRC_FILES: {
    readonly doc: 'map.json';
    readonly height: 'height.png';
    readonly paint: 'paint.png';
    readonly passability: 'passability.png';
};
export declare const NO_PAINT = 255;
export declare const PASS_DERIVE = 0;
export declare const PASS_BLOCK = 1;
export declare const PASS_OPEN = 2;
/** World units per 16-bit height step: a runtime byte is `round(v / 256)` and one byte is 0.625 units. */
export declare const HEIGHT_UNIT: number;
export declare function sourceDims(doc: MapSrcV0): {
    sx: number;
    sy: number;
    cx: number;
    cy: number;
};
/** The files of a source folder. `deflate` compresses the PNGs (the CLI passes zlib; without it they are stored uncompressed, valid and larger). */
export declare function encodeFolder(f: MapSrcFolder, opts?: {
    deflate?: Deflate;
}): Record<string, Uint8Array>;
/** Reads a source folder. Rejects (with the file named) a raster whose size does not match `grid`. */
export declare function decodeFolder(files: Readonly<Record<string, Uint8Array>>): Promise<MapSrcFolder>;
/** A deep copy (the editor's undo and the tests compare copies). */
export declare function cloneFolder(f: MapSrcFolder): MapSrcFolder;
