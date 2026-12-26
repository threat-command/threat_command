import type { MapSrcFolder } from '../source/folder';
import type { Deflate } from '@threat-command/formats';
import type { CommandResult, StrokeCommand } from './commands';
import type { Patch } from './patch';
import type { DocChange, EditCommand, Pt } from './types';
export interface HistoryEntry {
    cmd: EditCommand;
    patch: Patch;
}
export interface DocOptions {
    /** Most commands kept for undo (the plan: 200). */
    maxDepth?: number;
    /** Most patch memory kept, bytes (the plan: 256 MB). */
    maxBytes?: number;
}
export type ChangeListener = (changes: DocChange[]) => void;
/** A brush gesture in progress: the points arrive as the button is held, and it ends as one history entry. */
export declare class Stroke {
    private readonly doc;
    private readonly header;
    private readonly rec;
    private readonly all;
    private open;
    constructor(doc: MapDoc, header: StrokeCommand);
    get points(): readonly Pt[];
    /** Applies more points of the stroke now and tells the listeners which samples changed. */
    add(points: readonly Pt[]): void;
    private boxOf;
    /** Ends the stroke as one command. Null (and no history entry) when it changed nothing. */
    commit(): (CommandResult & {
        cmd: EditCommand;
    }) | null;
    /** Puts everything back as it was. */
    cancel(): void;
}
export declare class MapDoc {
    /** The folder being edited. Its identity never changes (a whole-folder command swaps its contents), so a view can hold it. */
    readonly folder: MapSrcFolder;
    private entries;
    private cursor;
    /** Entries dropped from the front of the history; `base + cursor` is the position in the document's life. */
    private base;
    private savedAt;
    private bytes;
    private stroking;
    private rev;
    private readonly listeners;
    private readonly maxDepth;
    private readonly maxBytes;
    constructor(folder: MapSrcFolder, opts?: DocOptions);
    /** Counts every change, undo and redo included: a cache keyed on it is never stale. */
    get revision(): number;
    /** True while a brush stroke is open (the live check waits for it to end). */
    get inStroke(): boolean;
    get canUndo(): boolean;
    get canRedo(): boolean;
    get undoDepth(): number;
    get redoDepth(): number;
    get historyBytes(): number;
    /** True when the document differs from the last `markSaved` (or from how it was opened). */
    get dirty(): boolean;
    /** The commands applied so far, oldest first (those still in the history). */
    commands(): EditCommand[];
    onChange(fn: ChangeListener): () => void;
    /** @internal */
    notify(changes: DocChange[]): void;
    /** @internal */
    endStroke(): void;
    private guard;
    /** @internal Adds an applied command to the history, dropping what could be redone and what the budget no longer holds. */
    push(e: HistoryEntry): void;
    /** Applies a command. On an error the document is exactly as it was and the error is thrown. */
    apply(cmd: EditCommand): CommandResult;
    /** Starts a brush stroke (`height.brush`, `paint.brush` or `pass.brush`, with no points yet). */
    beginStroke(header: StrokeCommand): Stroke;
    undo(): boolean;
    redo(): boolean;
    /** Records that the document as it is now has been saved. */
    markSaved(): void;
    /** Replaces the whole document (Revert, Open): the history is cleared. */
    reset(next: MapSrcFolder): void;
    /**
     * Save as: the document becomes another map. A map's id and lineage are its identity and no command touches them (a patch of `meta.set` carries only the properties it changed, and
     * a whole-map command keeps the id), so an undo after this never brings the old id back. Not a history entry.
     */
    setIdentity(id: string, from: {
        id: string;
        logicHash: string;
    } | null, title?: string): void;
    /** Height at a world point in world units (nearest sample). */
    heightAt(x: number, y: number): number;
    /** Texture index at a world point (nearest sample); 255 = none. */
    paintAt(x: number, y: number): number;
    /** Playable extent in world units. */
    get extent(): {
        w: number;
        h: number;
    };
}
/** Applies a list of commands to a copy of a folder and returns the result (what `map apply` does). The first command that fails stops the run and is named. */
export declare function applyEdits(folder: MapSrcFolder, commands: readonly EditCommand[]): {
    folder: MapSrcFolder;
    doc: MapDoc;
    results: CommandResult[];
};
/** The files of an autosave: the source folder as the editor has it now (PNG bytes are the codec's; the identity is decided on decoded content, never on these). */
export declare function autosavePayload(doc: MapDoc, opts?: {
    deflate?: Deflate;
}): Record<string, Uint8Array>;
