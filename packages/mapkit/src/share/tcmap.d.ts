import type { MapShareV0 } from '@threat-command/packs';
import type { MapPaletteV0 } from '@threat-command/packs';
import type { TarLimits } from './tar';
export declare const TCMAP_MEMBERS: readonly ['tcmap.json', 'map.json', 'height.png', 'paint.png', 'passability.png', 'preview.png'];
/** The least engine version that reads this format (the library compares it to its own). */
export declare const ENGINE_MIN = "0.1.0";
/** Largest grid an imported map may claim, samples a side: far above the XL preset (541), far below a decompression bomb. */
export declare const MAX_GRID = 1100;
export declare class ShareError extends Error {
    constructor(message: string);
}
/** What this game has: an import naming anything else is refused as made for another game or a newer version. */
export interface ShareContext {
    templates?: ReadonlySet<string>;
    terrainTypes?: ReadonlySet<string>;
    /** The palette ids this game offers; a map requiring another is refused. */
    palettes?: ReadonlySet<string>;
    limits?: TarLimits;
}
/** Width and height of a PNG from its header, or null when the bytes do not start like one. */
export declare function pngSize(b: Uint8Array): {
    width: number;
    height: number;
} | null;
export interface PackInput {
    /** The source folder's files: map.json, height.png, paint.png, passability.png. */
    files: Readonly<Record<string, Uint8Array>>;
    title: string;
    logicHash: string;
    sourceHash: string;
    /** For the preview's supply and tech dots. */
    palette?: MapPaletteV0;
    deflate?: (b: Uint8Array) => Uint8Array;
}
/** Packs a source folder into `.tcmap` bytes (the same files always give the same bytes, apart from the preview's compression). */
export declare function packTcmap(inp: PackInput): Promise<Uint8Array>;
export interface Unpacked {
    manifest: MapShareV0;
    /** map.json and the three rasters, as written. */
    files: Record<string, Uint8Array>;
    title: string;
    preview: Uint8Array | null;
}
/** Validates untrusted `.tcmap` bytes and returns the source files. Throws a `ShareError` (or `TarError`) with a message the player can read; nothing is written anywhere. */
export declare function unpackTcmap(bytes: Uint8Array, ctx?: ShareContext): Promise<Unpacked>;
/** The codec the player map library (`packages/client/src/store/maps.ts`, `MapShareCodec`) takes. */
export interface LibraryEntryLike {
    title: string;
    logicHash: string;
    sourceHash: string;
}
export declare function createShareCodec(ctx?: ShareContext & {
    palette?: MapPaletteV0;
    deflate?: (b: Uint8Array) => Uint8Array;
}): {
    pack(id: string, files: Record<string, Uint8Array>, entry: LibraryEntryLike & {
        id: string;
    }): Promise<Uint8Array>;
    unpack(bytes: Uint8Array): Promise<{
        files: Record<string, Uint8Array>;
        title: string;
    }>;
};
