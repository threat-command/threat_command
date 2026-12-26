import type { PtV0 } from '@threat-command/packs';
/** One element of G: (u, v) -> (a u + b v, c u + d v), with how it turns a heading (radians). */
export interface SymElem {
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly mirror: boolean;
    /** Rotation about the centre (radians) for a rotation; the angle of the mirror line for a mirror. */
    readonly angle: number;
}
export type GroupName = 'none' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6' | 'c7' | 'd4' | 'mx' | 'my' | 'md' | 'mxy';
export interface SymGroup {
    readonly name: GroupName;
    readonly order: number;
    /** True when every element maps the sample grid onto itself (so a copy is exact, not an interpolation). */
    readonly exact: boolean;
    readonly cx: number;
    readonly cy: number;
    /** Elements, the identity first. */
    readonly elems: readonly SymElem[];
    /** Number of rotations in G (1 for a pure mirror) and the angle of one mirror line (null without mirrors): the data an invariant curve needs. */
    readonly fold: number;
    readonly mirrorAxis: number | null;
    /** The fundamental domain's representative of a point. */
    canon(p: Readonly<PtV0>): PtV0;
    /** The image of a point under element `k`. */
    apply(k: number, p: Readonly<PtV0>): PtV0;
    /** A heading (radians) after element `k`. */
    heading(k: number, h: number): number;
}
export declare function makeGroup(name: GroupName, w: number, h: number): SymGroup;
export interface SymmetrySpec {
    symmetry: string;
    players: number;
}
export declare const SYMMETRIES: readonly ['auto', 'rotate', 'mirror-x', 'mirror-y', 'mirror-diag', 'mirror-xy', 'none'];
/** The group a (symmetry, players) pair names, or an Error that says which combinations exist. */
export declare function groupNameOf(symmetry: string, players: number): GroupName;
export declare function groupOf(symmetry: string, players: number, w: number, h: number): SymGroup;
/** The element of `g` and the index it sends point `p` to: the index in `pts` of the nearest point to the image, within `tol` (else -1). */
export declare function imageIndex(g: SymGroup, k: number, p: Readonly<PtV0>, pts: readonly PtV0[], tol?: number): number;
/** The distinct images of a point under G (the orbit), in element order, with the element that made each. */
export declare function orbitOf(g: SymGroup, p: Readonly<PtV0>, snap?: (q: PtV0) => PtV0): {
    p: PtV0;
    k: number;
}[];
/** Rounds to a whole world unit when the group is not grid-exact (an exact group keeps what the arithmetic gave, which is already whole for whole input). */
export declare const snapFor: (g: SymGroup) => ((p: PtV0) => PtV0);
export interface GridShape {
    sx: number;
    sy: number;
    border: number;
}
type Field = Float64Array | Float32Array | Uint16Array | Uint8Array;
/**
 * Makes a per-sample field G-invariant: each sample takes the value at its canonical point. Where the group is grid-exact the canonical point is a sample and the copy is exact;
 * otherwise the value is interpolated bilinearly (`nearest` for index fields such as paint). A field is computed on the whole grid first, so the wedge values are the real ones.
 */
export declare function symmetrize<T extends Field>(g: SymGroup, s: GridShape, field: T, nearest?: boolean): T;
/**
 * The same for a per-cell field (cell (i, j) has its centre at ((i + 0.5 - border) * 10, ...)). Always nearest: cell classes are not interpolated.
 */
export declare function symmetrizeCells<T extends Uint8Array>(g: SymGroup, s: GridShape, field: T): T;
export {};
