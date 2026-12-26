import type { MapDoc } from './doc';
import type { EntityRef, PickOptions } from './selection';
import type { EditCommand, Falloff, Pt, Shape } from './types';
export type ToolId = 'select' | 'raise' | 'lower' | 'smooth' | 'flatten' | 'plateau' | 'noise' | 'ramp' | 'eyedropper' | 'paint' | 'fill' | 'replace' | 'autopaint' | 'pass-block' | 'pass-open' | 'pass-clear' | 'object-place' | 'object-move' | 'object-rotate' | 'object-delete' | 'object-duplicate' | 'object-scatter' | 'object-erase' | 'road' | 'bridge' | 'water-polygon' | 'water-river' | 'water-flood' | 'start-add' | 'start-move' | 'start-remove' | 'start-team' | 'ai-waypoint-add' | 'ai-waypoint-move' | 'ai-waypoint-remove' | 'ai-area' | 'ai-lane';
export declare const TOOL_GROUPS: Record<string, readonly ToolId[]>;
export declare const ALL_TOOLS: readonly ToolId[];
export interface ToolOptions {
    size: number;
    strength: number;
    falloff: Falloff;
    shape: Shape;
    /** Flatten: the height to flatten to (world units); null flattens to the height under the first click. Plateau: the level step. */
    flattenHeight: number | null;
    level: number;
    texture: number;
    fillBy: 'type' | 'slope';
    slopeMin: number;
    slopeMax: number;
    replaceInBrush: boolean;
    autoGround: number[];
    autoRock: number;
    autoSlope: number;
    template: string;
    owner: string;
    angle: number;
    snap: number;
    scatterTemplates: string[];
    scatterSpacing: number;
    scatterCount: number;
    seed: number;
    roadType: string;
    bridgeTemplate: string;
    waterHeight: number;
    riverWidth: number;
    team: number | null;
    aiLabel: string;
    aiTarget: number;
    areaName: string;
}
export declare function defaultToolOptions(): ToolOptions;
/** What the view draws for the tool in use. */
export type ToolPreview = {
    kind: 'brush';
    center: Pt;
    radius: number;
    shape: Shape;
} | {
    kind: 'polyline';
    points: Pt[];
    closed: boolean;
} | {
    kind: 'line';
    a: Pt;
    b: Pt;
    width: number;
} | {
    kind: 'ghost';
    at: Pt;
    angle: number;
    ref: EntityRef | null;
} | {
    kind: 'point';
    at: Pt;
};
export interface ToolEnv {
    /** Paths the compiler derives (not stored in the source), so the waypoint tools can start from them. */
    derivedPaths?: () => PickOptions['derivedPaths'];
    /** Called with a message when a command is refused (the status line shows it). */
    onError?: (message: string) => void;
    /** Called with the thing the select tool picked. */
    onPick?: (ref: EntityRef | null, additive: boolean) => void;
    /** Called after a command went through, with what it made (a new object's uid, for example). */
    onApplied?: (cmd: EditCommand, uids: string[]) => void;
    /** Called by the eyedropper with what it read. */
    onSample?: (s: {
        height: number;
        texture: number;
    }) => void;
}
export interface Tool {
    readonly id: ToolId;
    options: ToolOptions;
    /** A short hint for the status line. */
    readonly hint: string;
    readonly preview: ToolPreview | null;
    hover(p: Pt): void;
    down(p: Pt, modifiers?: {
        shift?: boolean;
    }): void;
    move(p: Pt): void;
    up(p: Pt): void;
    /** Ends a polyline gesture (double click or Enter). */
    commit(): void;
    /** Throws away a gesture in progress (Escape). */
    cancel(): void;
}
/** The outline of a river of `width` along a course: the left bank forward, the right bank back. Null for a course of fewer than 2 points. */
export declare function riverPolygon(course: readonly Pt[], width: number): Pt[] | null;
export declare function createTool(id: ToolId, doc: MapDoc, options?: ToolOptions, env?: ToolEnv): Tool;
