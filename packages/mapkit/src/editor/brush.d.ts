import type { Recorder } from './patch';
import type { BrushArgs, Falloff, HeightMode, Pt, Shape } from './types';
export declare const CELL = 10;
/** Weight of the brush at an offset from its centre: 1 at the centre, 0 at and beyond the edge. */
export declare function brushWeight(shape: Shape, falloff: Falloff, dx: number, dy: number, size: number): number;
/** True inside the brush shape (the hard edge the texture and passability brushes use). */
export declare function insideBrush(shape: Shape, dx: number, dy: number, size: number): boolean;
export interface Win {
    i0: number;
    j0: number;
    i1: number;
    j1: number;
}
/** The samples a brush at `p` can touch, clipped to a grid of `w` x `h` samples (inclusive). */
export declare function windowOf(p: Pt, size: number, border: number, w: number, h: number, cell?: boolean): Win;
export declare const sampleX: (i: number, border: number) => number;
export declare function checkPoints(op: string, pts: unknown): asserts pts is Pt[];
export declare function checkBrush(op: string, a: BrushArgs): void;
/** Smooth value noise in [-1, 1] at sample coordinates, lattice spacing `scale` samples. */
export declare function noiseAt(i: number, j: number, seed: number, scale?: number): number;
export declare function sampleHeightAt(rec: Pick<Recorder, 'folder'>, x: number, y: number): number;
export interface HeightBrushArgs extends BrushArgs {
    mode: HeightMode;
    target?: number;
    level?: number;
    seed?: number;
}
/** Applies the height brush at each point in turn (a stroke is those points, in order). */
export declare function heightBrush(rec: Recorder, a: HeightBrushArgs, points: readonly Pt[]): void;
export interface RampArgs {
    from: Pt;
    to: Pt;
    width: number;
}
/** A ramp: the ground between two points slopes from the height at the first to the height at the second, across `width` units. */
export declare function heightRamp(rec: Recorder, a: RampArgs): void;
export interface PaintBrushArgs extends BrushArgs {
    texture: number;
}
export declare function paintBrush(rec: Recorder, a: PaintBrushArgs, points: readonly Pt[]): void;
/** The steepest height step to a 4-neighbour of a sample, in world units. */
export declare function slopeAt(rec: Pick<Recorder, 'folder'>, i: number, j: number): number;
export declare function paintFill(rec: Recorder, a: {
    at: Pt;
    texture: number;
    by?: 'type' | 'slope';
    slopeMin?: number;
    slopeMax?: number;
}): void;
export declare function paintReplace(rec: Recorder, a: {
    from: number;
    to: number;
    center?: Pt;
    radius?: number;
}): void;
/** Re-runs simple biome rules over the map or a disc: steep ground is `rock`, the rest mixes the `ground` types by a moisture noise. */
export declare function paintAuto(rec: Recorder, a: {
    ground: number[];
    rock: number;
    slope: number;
    seed?: number;
    center?: Pt;
    radius?: number;
}): void;
export interface PassBrushArgs extends BrushArgs {
    value: 0 | 1 | 2;
}
export declare function passBrush(rec: Recorder, a: PassBrushArgs, points: readonly Pt[]): void;
