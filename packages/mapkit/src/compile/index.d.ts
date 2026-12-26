import type { Deflate } from '@threat-command/formats';
import type { MapLookV1, MapPaletteV0, MapRoadV3, MapSrcRoadV0, MapV4, PtV0, RoadTypesV0 } from '@threat-command/packs';
import type { MapPackInput } from '@threat-command/sim';
import { encodeFolder } from '../source/folder';
import type { MapSrcFolder } from '../source/folder';
import type { DerivedAi } from './ai';
import type { PaintStats } from './paint';
export declare const CLIFF_SLOPE_LIMIT = 9.8;
export declare const HEIGHT_STEP = 0.625;
export interface CompileOptions {
    /** The game's palette: needed to derive the AI data (its path labels and build-list radius). Without one, an `ai.auto` map keeps only what its `ai` lists hold. */
    palette?: MapPaletteV0;
    /** The world pack's `roads.json`: the road and bridge templates the map's roads name. Without it each used road type gets a texture-less entry of the default width. */
    roadTypes?: RoadTypesV0;
}
/** Width of a road type the compiler had to make up (world units): the world pack's own entry replaces it. */
export declare const DEFAULT_ROAD_WIDTH = 30;
export interface CompiledMap {
    id: string;
    /** The runtime `map.json` (gen.map/4). */
    map: MapV4;
    look: MapLookV1;
    /** North-first, `samplesX * samplesY`, as the runtime images. */
    heights: Uint8Array;
    cliffs: Uint8Array;
    /** RGBA16, north-first, `(samplesX - 1) * (samplesY - 1) * 4` samples. */
    cells: Uint16Array;
    roads: RoadTypesV0;
    logicHash: string;
    lookHash: string;
    sourceHash: string;
    paint: PaintStats;
    ai: DerivedAi;
    /** What `fromMapPack` / `SimSetup.map` take. */
    mapInput(): MapPackInput;
    /** The pack files at their pack paths (`maps/<id>/map.json` ...), for a `PackSource`. */
    packFiles(opts?: {
        deflate?: Deflate;
    }): Record<string, Uint8Array>;
}
/** The height byte of a 16-bit source sample: `clamp(round(v / 256), 0, 255)`. */
export declare const heightByte: (v: number) => number;
/** The pack directory name of a map id: ids are `a.b-c`, directories are the part after the first dot (or the whole id). */
export declare const slugOf: (id: string) => string;
/**
 * Road polylines to the runtime's segment pairs (docs/plans/maps-2050.md 3.3): every consecutive pair of points is a segment; a corner that turns the road by more than 60 degrees
 * is `angled` at both of its segments; an end that meets another road (a point or a segment of a DIFFERENT polyline, within 2 units) gets `join`. `roadJunctions.ts` then draws
 * them as EA does.
 */
export declare function roadSegments(roads: readonly MapSrcRoadV0[]): MapRoadV3[];
/** The fields of the compiled document the logic identity covers: everything the sim can see, never `meta` or the label (a rename keeps a replay valid). */
export declare function logicFields(map: MapV4): unknown;
/** `logicHash`: SHA-256 over `"gen.map-logic/0\n"`, the sorted-key JSON of the logic fields, the decoded height bytes and the decoded cliff bits. */
export declare function logicHashOf(map: MapV4, heights: Uint8Array, cliffs: Uint8Array): Promise<string>;
/** The hash of a source folder: the sorted file names, lengths and bytes of the document and the three rasters as they are in memory (not as PNG bytes). */
export declare function sourceHashOf(f: MapSrcFolder): Promise<string>;
/**
 * The cliff bit of every cell, south-first, in the layout of `cliffs.png` (one byte per SAMPLE: cell (i, j) is at `j * samplesX + i`, 255 = cliff): forced impassable, else (not forced
 * passable and the corner spread of the RUNTIME heights exceeds the EA limit). The compiler and the generator's passability pass share it, so the generator sees exactly what the sim will.
 */
export declare function cliffBits(height: Uint16Array, passability: Uint8Array, sx: number, sy: number): Uint8Array;
/** Compiles a source folder. Throws with the fault paths when the document does not validate. */
export declare function compile(folder: MapSrcFolder, opts?: CompileOptions): Promise<CompiledMap>;
/**
 * The compiler without the hashes (synchronous: SHA-256 is the only asynchronous step). The generator's retry loop and the analyser use it; `logicHash`, `lookHash` and
 * `sourceHash` are empty strings until `compile` fills them.
 */
export declare function compileCore(folder: MapSrcFolder, opts?: CompileOptions): CompiledMap;
export { encodeFolder };
export type { PtV0 };
