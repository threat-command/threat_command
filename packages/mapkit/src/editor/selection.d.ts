import type { MapSrcV0 } from '@threat-command/packs';
import type { Pt } from './types';
export type EntityRef = {
    kind: 'object';
    uid: string;
} | {
    kind: 'road';
    uid: string;
} | {
    kind: 'bridge';
    uid: string;
} | {
    kind: 'water';
    uid: string;
} | {
    kind: 'start';
    index: number;
} | {
    kind: 'aiPath';
    label: string;
    target: number;
    index: number;
} | {
    kind: 'aiArea';
    name: string;
};
export type EntityKind = EntityRef['kind'];
export declare const refKey: (r: EntityRef) => string;
export interface Hit {
    ref: EntityRef;
    distance: number;
}
export interface PickOptions {
    kinds?: readonly EntityKind[];
    /** Waypoints of the paths that are derived (not stored in the source), so they can be picked too: from the last compile. */
    derivedPaths?: readonly {
        label: string;
        target: number;
        points: readonly Pt[];
    }[];
}
/** Everything within `radius` of `p`, nearest first. Areas and water count when `p` is inside them (distance 0 plus a small bias so a point on top wins). */
export declare function pickAll(doc: MapSrcV0, p: Pt, radius: number, opts?: PickOptions): Hit[];
export declare function pick(doc: MapSrcV0, p: Pt, radius: number, opts?: PickOptions): EntityRef | null;
/** Objects, starts and waypoints inside a rectangle. */
export declare function pickInRect(doc: MapSrcV0, a: Pt, b: Pt): EntityRef[];
/** The set of selected things. Listeners hear every change. */
export declare class Selection {
    private items;
    private readonly listeners;
    get refs(): EntityRef[];
    get size(): number;
    has(r: EntityRef): boolean;
    set(refs: readonly EntityRef[]): void;
    add(r: EntityRef): void;
    toggle(r: EntityRef): void;
    clear(): void;
    onChange(fn: () => void): () => void;
    private fire;
    /** Drops references to things that no longer exist (after an undo or a delete). */
    prune(doc: MapSrcV0): void;
}
