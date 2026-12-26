import type { Rng } from '@threat-command/sim';
/** The stages, in append-only order. The index is part of the stream's identity: never reorder, only append. */
export declare const STAGES: readonly ['frame', 'starts', 'lanes', 'height', 'water', 'paint', 'roads', 'resources', 'tech', 'props', 'ai', 'retry', 'erosion', 'fuzz'];
export type Stage = (typeof STAGES)[number];
/** SplitMix32-style avalanche of a 32-bit word. */
export declare function mix32(x: number): number;
/** The stream of a stage for a seed and an attempt (attempt 0 is the first try). */
export declare function stageRng(seed: number, stage: Stage, attempt?: number): Rng;
/** A pure hash of a lattice point in [-1, 1). */
export declare function latticeValue(seed: number, ix: number, iy: number): number;
/** Value noise in [-1, 1] at world (x, y) with lattice spacing `scale`. */
export declare function valueNoise(seed: number, x: number, y: number, scale: number): number;
/** Fractal noise: `octaves` octaves, each half the amplitude and scale; normalised to [-1, 1]. */
export declare function fractalNoise(seed: number, x: number, y: number, scale: number, octaves: number): number;
export declare const smoothstep: (a: number, b: number, x: number) => number;
