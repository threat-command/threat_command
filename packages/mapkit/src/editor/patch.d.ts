import type { MapSrcV0 } from '@threat-command/packs';
import type { MapSrcFolder } from '../source/folder';
import type { DocChange, DocKey, EntityList, Layer } from './types';
export declare const TILE = 32;
type Raster = Uint8Array | Uint16Array;
export interface TilePatch {
    layer: Layer;
    tx: number;
    ty: number;
    before: Raster;
    after: Raster;
}
export type ListOp = {
    list: EntityList;
    kind: 'insert' | 'remove';
    index: number;
    value: unknown;
} | {
    list: EntityList;
    kind: 'replace';
    index: number;
    before: unknown;
    after: unknown;
};
export interface KeyPatch {
    key: DocKey;
    before: unknown;
    after: unknown;
}
export interface Patch {
    tiles: TilePatch[];
    keys: KeyPatch[];
    lists: ListOp[];
    /** A command that rebuilds the whole folder (resize, symmetry): the folders before and after. */
    whole: {
        before: MapSrcFolder;
        after: MapSrcFolder;
    } | null;
    /** Memory the patch holds, for the history budget. */
    bytes: number;
}
/** Sample dimensions of a layer's raster. */
export declare function layerDims(f: MapSrcFolder, layer: Layer): {
    w: number;
    h: number;
};
export declare function rasterOf(f: MapSrcFolder, layer: Layer): Raster;
/** Collects what a command writes. Raster writes snapshot their 32 x 32 tile the first time; list and key changes are logged. */
export declare class Recorder {
    readonly folder: MapSrcFolder;
    private readonly tiles;
    private readonly bounds;
    private readonly keys;
    private readonly lists;
    private whole;
    constructor(folder: MapSrcFolder);
    get doc(): MapSrcV0;
    private touch;
    setHeight(i: number, j: number, v: number): void;
    setPaint(i: number, j: number, v: number): void;
    setPass(i: number, j: number, v: number): void;
    /** Marks a top-level key as about to change (call before mutating it). */
    key(k: DocKey): void;
    insert(list: EntityList, index: number, value: unknown): void;
    remove(list: EntityList, index: number): unknown;
    replace(list: EntityList, index: number, value: unknown): void;
    /** Swaps the whole folder (resize, symmetry): the folder object keeps its identity, its contents are replaced. */
    replaceAll(next: MapSrcFolder): void;
    /** The dirty boxes so far, for a view that follows a stroke. */
    dirty(): DocChange[];
    finish(): Patch;
}
/** What a patch changes, as view events. */
export declare function changesOf(p: Patch): DocChange[];
/** Replays one side of a patch: `'before'` undoes it, `'after'` redoes it. */
export declare function applyPatch(folder: MapSrcFolder, p: Patch, side: 'before' | 'after'): void;
export {};
