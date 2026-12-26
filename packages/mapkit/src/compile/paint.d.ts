import type { CellLayer } from '@threat-command/packs';
/** The 12 corner masks EA's blend shapes can produce: 4 singles, 4 adjacent pairs, 4 triples (bit i = corner i). */
export declare const LEGAL_MASKS: readonly number[];
/** The triangle split a layer of this shape uses. Singles and triples take the diagonal that EA's table gives their single (a single or its inverse triple share it); pairs use 0-2. */
export declare function flipOf(mask: number): boolean;
export interface PaintStats {
    approximated: number;
    dropped: number;
}
/** The layers of one cell from its four corner slots, or null for a single-type cell. `stats` counts cells that could not be drawn exactly. */
export declare function layersOf(corners: readonly [number, number, number, number], stats: PaintStats): {
    base: number;
    layers: CellLayer[];
};
/** The cells image (RGBA16, `cx * cy * 4` samples, SOUTH-first) from the paint raster and the 8-bit heights (for `geomFlip`). */
export declare function deriveCells(paint: Uint8Array, heights8: Uint8Array, sx: number, sy: number, textureCount: number, stats: PaintStats): Uint16Array;
