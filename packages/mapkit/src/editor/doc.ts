// MapDoc: the open map of the editor (docs/plans/maps-2050.md 5.2 "Document"). It owns a source folder, applies JSON commands to it, keeps the undo and redo history as patches
// (so undo restores the exact bytes, and so the exact `logicHash`), and tells listeners what changed so a view can redraw only that. No DOM, no Babylon.

import { cloneFolder, encodeFolder, HEIGHT_UNIT } from '../source/folder';
import type { MapSrcFolder } from '../source/folder';
import type { Deflate } from '@threat-command/formats';
import { CELL, windowOf } from './brush';
import { applyStrokePoints, isStrokeOp, runCommand } from './commands';
import type { CommandResult, StrokeCommand } from './commands';
import { applyPatch, changesOf, Recorder } from './patch';
import type { Patch } from './patch';
import { EditError } from './types';
import type { DocChange, EditCommand, Layer, Pt } from './types';

export interface HistoryEntry { cmd: EditCommand; patch: Patch }

export interface DocOptions {
  /** Most commands kept for undo (the plan: 200). */
  maxDepth?: number;
  /** Most patch memory kept, bytes (the plan: 256 MB). */
  maxBytes?: number;
}

export type ChangeListener = (changes: DocChange[]) => void;

/** A brush gesture in progress: the points arrive as the button is held, and it ends as one history entry. */
export class Stroke {
  private readonly rec: Recorder;
  private readonly all: Pt[] = [];
  private open = true;

  constructor(private readonly doc: MapDoc, private readonly header: StrokeCommand) {
    this.rec = new Recorder(doc.folder);
  }

  get points(): readonly Pt[] { return this.all; }

  /** Applies more points of the stroke now and tells the listeners which samples changed. */
  add(points: readonly Pt[]): void {
    if (!this.open) throw new EditError(this.header.op, 'the stroke has ended');
    if (points.length === 0) return;
    try {
      applyStrokePoints(this.rec, this.header, points);
    } catch (e) {
      this.cancel();
      throw e;
    }
    this.all.push(...points.map((p) => [p[0], p[1]] as Pt));
    this.doc.notify(this.boxOf(points));
  }

  private boxOf(points: readonly Pt[]): DocChange[] {
    const g = this.doc.folder.doc.grid;
    const layer: Layer = this.header.op === 'height.brush' ? 'height' : this.header.op === 'paint.brush' ? 'paint' : 'passability';
    const w = layer === 'passability' ? g.samplesX - 1 : g.samplesX;
    const h = layer === 'passability' ? g.samplesY - 1 : g.samplesY;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) {
      const win = windowOf(p, this.header.args.size, g.border, w, h, layer === 'passability');
      x0 = Math.min(x0, win.i0); y0 = Math.min(y0, win.j0); x1 = Math.max(x1, win.i1); y1 = Math.max(y1, win.j1);
    }
    return [{ kind: 'raster', layer, x0, y0, x1, y1 }];
  }

  /** Ends the stroke as one command. Null (and no history entry) when it changed nothing. */
  commit(): (CommandResult & { cmd: EditCommand }) | null {
    if (!this.open) throw new EditError(this.header.op, 'the stroke has ended');
    this.open = false;
    const patch = this.rec.finish();
    this.doc.endStroke();
    if (patch.tiles.length === 0) return null;
    const cmd = { op: this.header.op, args: { ...this.header.args, points: this.all } } as EditCommand;
    this.doc.push({ cmd, patch });
    return { uids: [], cmd };
  }

  /** Puts everything back as it was. */
  cancel(): void {
    if (!this.open) return;
    this.open = false;
    const patch = this.rec.finish();
    applyPatch(this.doc.folder, patch, 'before');
    this.doc.endStroke();
    this.doc.notify(changesOf(patch));
  }
}

export class MapDoc {
  /** The folder being edited. Its identity never changes (a whole-folder command swaps its contents), so a view can hold it. */
  readonly folder: MapSrcFolder;
  private entries: HistoryEntry[] = [];
  private cursor = 0;
  /** Entries dropped from the front of the history; `base + cursor` is the position in the document's life. */
  private base = 0;
  private savedAt = 0;
  private bytes = 0;
  private stroking = false;
  private rev = 0;
  private readonly listeners = new Set<ChangeListener>();
  private readonly maxDepth: number;
  private readonly maxBytes: number;

  constructor(folder: MapSrcFolder, opts: DocOptions = {}) {
    this.folder = folder;
    this.maxDepth = opts.maxDepth ?? 200;
    this.maxBytes = opts.maxBytes ?? 256 * 1024 * 1024;
  }

  /** Counts every change, undo and redo included: a cache keyed on it is never stale. */
  get revision(): number { return this.rev; }
  /** True while a brush stroke is open (the live check waits for it to end). */
  get inStroke(): boolean { return this.stroking; }
  get canUndo(): boolean { return this.cursor > 0 && !this.stroking; }
  get canRedo(): boolean { return this.cursor < this.entries.length && !this.stroking; }
  get undoDepth(): number { return this.cursor; }
  get redoDepth(): number { return this.entries.length - this.cursor; }
  get historyBytes(): number { return this.bytes; }
  /** True when the document differs from the last `markSaved` (or from how it was opened). */
  get dirty(): boolean { return this.base + this.cursor !== this.savedAt; }

  /** The commands applied so far, oldest first (those still in the history). */
  commands(): EditCommand[] { return this.entries.slice(0, this.cursor).map((e) => e.cmd); }

  onChange(fn: ChangeListener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** @internal */
  notify(changes: DocChange[]): void {
    this.rev++;
    for (const fn of [...this.listeners]) fn(changes);
  }

  /** @internal */
  endStroke(): void { this.stroking = false; }

  private guard(op: string): void {
    if (this.stroking) throw new EditError(op, 'a brush stroke is in progress: end it first');
  }

  /** @internal Adds an applied command to the history, dropping what could be redone and what the budget no longer holds. */
  push(e: HistoryEntry): void {
    if (this.cursor < this.entries.length) {
      for (const dropped of this.entries.splice(this.cursor)) this.bytes -= dropped.patch.bytes;
      if (this.savedAt > this.base + this.cursor) this.savedAt = -1; // the saved state was in the redo branch
    }
    this.entries.push(e);
    this.bytes += e.patch.bytes;
    this.cursor = this.entries.length;
    while (this.entries.length > 1 && (this.entries.length > this.maxDepth || this.bytes > this.maxBytes)) {
      const old = this.entries.shift() as HistoryEntry;
      this.bytes -= old.patch.bytes;
      this.base++;
      this.cursor--;
    }
    this.notify(changesOf(e.patch));
  }

  /** Applies a command. On an error the document is exactly as it was and the error is thrown. */
  apply(cmd: EditCommand): CommandResult {
    this.guard(String((cmd as { op?: unknown })?.op));
    const rec = new Recorder(this.folder);
    let result: CommandResult;
    try {
      result = runCommand(rec, cmd);
    } catch (e) {
      applyPatch(this.folder, rec.finish(), 'before');
      throw e;
    }
    const patch = rec.finish();
    if (patch.tiles.length === 0 && patch.keys.length === 0 && patch.lists.length === 0 && patch.whole === null) return result; // it changed nothing
    this.push({ cmd: structuredClone(cmd), patch });
    return result;
  }

  /** Starts a brush stroke (`height.brush`, `paint.brush` or `pass.brush`, with no points yet). */
  beginStroke(header: StrokeCommand): Stroke {
    this.guard(header.op);
    if (!isStrokeOp(header.op)) throw new EditError(header.op, 'is not a stroke command');
    this.stroking = true;
    return new Stroke(this, { op: header.op, args: { ...header.args, points: [] } } as StrokeCommand);
  }

  undo(): boolean {
    if (!this.canUndo) return false;
    const e = this.entries[this.cursor - 1] as HistoryEntry;
    applyPatch(this.folder, e.patch, 'before');
    this.cursor--;
    this.notify(changesOf(e.patch));
    return true;
  }

  redo(): boolean {
    if (!this.canRedo) return false;
    const e = this.entries[this.cursor] as HistoryEntry;
    applyPatch(this.folder, e.patch, 'after');
    this.cursor++;
    this.notify(changesOf(e.patch));
    return true;
  }

  /** Records that the document as it is now has been saved. */
  markSaved(): void { this.savedAt = this.base + this.cursor; }

  /** Replaces the whole document (Revert, Open): the history is cleared. */
  reset(next: MapSrcFolder): void {
    this.guard('reset');
    Object.assign(this.folder, cloneFolder(next));
    this.entries = [];
    this.cursor = 0;
    this.base = 0;
    this.savedAt = 0;
    this.bytes = 0;
    this.notify([{ kind: 'reset' }]);
  }

  /**
   * Save as: the document becomes another map. A map's id and lineage are its identity and no command touches them (a patch of `meta.set` carries only the properties it changed, and
   * a whole-map command keeps the id), so an undo after this never brings the old id back. Not a history entry.
   */
  setIdentity(id: string, from: { id: string; logicHash: string } | null, title?: string): void {
    this.guard('setIdentity');
    const m = this.folder.doc.meta;
    m.id = id;
    m.lineage = { ...m.lineage, from };
    if (title !== undefined) m.title = title;
    this.notify([{ kind: 'keys', keys: ['meta'] }]);
  }

  // ── reads the tools and the view use

  /** Height at a world point in world units (nearest sample). */
  heightAt(x: number, y: number): number {
    const g = this.folder.doc.grid;
    const i = Math.min(g.samplesX - 1, Math.max(0, Math.round(x / CELL + g.border)));
    const j = Math.min(g.samplesY - 1, Math.max(0, Math.round(y / CELL + g.border)));
    return (this.folder.height[j * g.samplesX + i] as number) * HEIGHT_UNIT;
  }

  /** Texture index at a world point (nearest sample); 255 = none. */
  paintAt(x: number, y: number): number {
    const g = this.folder.doc.grid;
    const i = Math.min(g.samplesX - 1, Math.max(0, Math.round(x / CELL + g.border)));
    const j = Math.min(g.samplesY - 1, Math.max(0, Math.round(y / CELL + g.border)));
    return this.folder.paint[j * g.samplesX + i] as number;
  }

  /** Playable extent in world units. */
  get extent(): { w: number; h: number } {
    const g = this.folder.doc.grid;
    return { w: (g.samplesX - 1 - 2 * g.border) * CELL, h: (g.samplesY - 1 - 2 * g.border) * CELL };
  }
}

/** Applies a list of commands to a copy of a folder and returns the result (what `map apply` does). The first command that fails stops the run and is named. */
export function applyEdits(folder: MapSrcFolder, commands: readonly EditCommand[]): { folder: MapSrcFolder; doc: MapDoc; results: CommandResult[] } {
  const doc = new MapDoc(cloneFolder(folder), { maxDepth: Math.max(200, commands.length + 1), maxBytes: Infinity });
  const results: CommandResult[] = [];
  commands.forEach((c, i) => {
    try { results.push(doc.apply(c)); } catch (e) { throw new EditError(`commands[${i}] ${String((c as { op?: unknown })?.op)}`, e instanceof EditError ? e.message.replace(/^[^:]*: /, '') : String(e)); }
  });
  return { folder: doc.folder, doc, results };
}

/** The files of an autosave: the source folder as the editor has it now (PNG bytes are the codec's; the identity is decided on decoded content, never on these). */
export function autosavePayload(doc: MapDoc, opts: { deflate?: Deflate } = {}): Record<string, Uint8Array> {
  return encodeFolder(doc.folder, opts);
}
