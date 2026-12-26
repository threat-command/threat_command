import type { Deflate } from '@threat-command/formats';
import type { MapPaletteV0 } from '@threat-command/packs';
import type { MapSrcFolder } from '../source/folder';
export declare const PREVIEW_SIZE = 512;
/** A colour for a terrain type id: by the words in its name (grass, rock, sand, snow ...), else a stable hash. */
export declare function typeColour(type: string): [number, number, number];
export interface PreviewOptions {
    size?: number;
    /** Draws the palette's supply sites and tech buildings as dots. */
    palette?: MapPaletteV0;
}
/** RGB, north-first, `size * size * 3`. The playable square (or rectangle, scaled to fit) fills the image. */
export declare function renderPreviewPixels(f: MapSrcFolder, opts?: PreviewOptions): {
    width: number;
    height: number;
    data: Uint8Array;
};
/** The preview as a PNG (`deflate` compresses it; without one the PNG is stored uncompressed, valid and larger). */
export declare function renderPreview(f: MapSrcFolder, opts?: PreviewOptions & {
    deflate?: Deflate;
}): Uint8Array;
