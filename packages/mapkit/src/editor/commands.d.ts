import type { Recorder } from './patch';
import type { EditCommand } from './types';
export interface CommandResult {
    uids: string[];
}
/** Ops that are a stroke: they take a `points` list and can be applied a few points at a time while the button is held. */
export declare const STROKE_OPS: readonly ['height.brush', 'paint.brush', 'pass.brush'];
export type StrokeOp = (typeof STROKE_OPS)[number];
export type StrokeCommand = Extract<EditCommand, {
    op: StrokeOp;
}>;
export declare function isStrokeOp(op: string): op is StrokeOp;
export declare function applyStrokePoints(rec: Recorder, cmd: StrokeCommand, points: readonly [number, number][]): void;
/** Applies one command through the recorder. Throws `EditError` for a command that cannot be applied. */
export declare function runCommand(rec: Recorder, cmd: EditCommand): CommandResult;
/** Every op the model knows (the command-line tool lists them). */
export declare const ALL_OPS: readonly string[];
