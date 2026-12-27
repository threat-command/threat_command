// Patches: what a command changed, in a form that undoes and redoes it exactly (docs/plans/maps-2050.md 5.2: "Raster commands record the dirty 32 x 32 tiles before and after, so
// their memory is bounded"). A `Recorder` is handed to a command while it applies; every write to the document goes through it. `applyPatch` replays the before side (undo) or the
// after side (redo). Nothing here knows what a command means.

import type { MapSrcV0 } from '@threat-command/packs';
import { cloneFolder } from '../source/folder';
import type { MapSrcFolder } from '../source/folder';
import type { DocChange, DocKey, EntityList, Layer } from './types';

export const TILE = 32;

type Raster = Uint8Array | Uint16Array;

export interface TilePatch { layer: Layer; tx: number; ty: number; before: Raster; after: Raster }
export type ListOp =
  | { list: EntityList; kind: 'insert' | 'remove'; index: number; value: unknown }
  | { list: EntityList; kind: 'replace'; index: number; before: unknown; after: unknown };
export interface KeyPatch { key: DocKey; before: unknown; after: unknown }

export interface Patch {
  tiles: TilePatch[];
  keys: KeyPatch[];
  lists: ListOp[];
  /** A command that rebuilds the whole folder (resize, symmetry): the folders before and after. */
  whole: { before: MapSrcFolder; after: MapSrcFolder } | null;
  /** Memory the patch holds, for the history budget. */
  bytes: number;
}

/** Sample dimensions of a layer's raster. */
export function layerDims(f: MapSrcFolder, layer: Layer): { w: number; h: number } {
  const { samplesX: sx, samplesY: sy } = f.doc.grid;
  return layer === 'passability' ? { w: sx - 1, h: sy - 1 } : { w: sx, h: sy };
}

export function rasterOf(f: MapSrcFolder, layer: Layer): Raster {
  return layer === 'height' ? f.height : layer === 'paint' ? f.paint : f.passability;
}

function tileRows(f: MapSrcFolder, layer: Layer, tx: number, ty: number): { x0: number; y0: number; w: number; h: number } {
  const d = layerDims(f, layer);
  const x0 = tx * TILE;
  const y0 = ty * TILE;
  return { x0, y0, w: Math.min(TILE, d.w - x0), h: Math.min(TILE, d.h - y0) };
}

function readTile(f: MapSrcFolder, layer: Layer, tx: number, ty: number): Raster {
  const r = rasterOf(f, layer);
  const { x0, y0, w, h } = tileRows(f, layer, tx, ty);
  const dw = layerDims(f, layer).w;
  const out = new (r.constructor as new (n: number) => Raster)(w * h);
  for (let y = 0; y < h; y++) out.set(r.subarray((y0 + y) * dw + x0, (y0 + y) * dw + x0 + w), y * w);
  return out;
}

function writeTile(f: MapSrcFolder, layer: Layer, tx: number, ty: number, data: Raster): void {
  const r = rasterOf(f, layer);
  const { x0, y0, w, h } = tileRows(f, layer, tx, ty);
  const dw = layerDims(f, layer).w;
  for (let y = 0; y < h; y++) r.set(data.subarray(y * w, (y + 1) * w), (y0 + y) * dw + x0);
}

/** Collects what a command writes. Raster writes snapshot their 32 x 32 tile the first time; list and key changes are logged. */
export class Recorder {
  private readonly tiles = new Map<string, { layer: Layer; tx: number; ty: number; before: Raster }>();
  private readonly bounds = new Map<Layer, [number, number, number, number]>();
  private readonly keys = new Map<DocKey, unknown>();
  private readonly lists: ListOp[] = [];
  private whole: { before: MapSrcFolder } | null = null;

  constructor(readonly folder: MapSrcFolder) {}

  get doc(): MapSrcV0 { return this.folder.doc; }

  private touch(layer: Layer, i: number, j: number): void {
    const tx = Math.floor(i / TILE);
    const ty = Math.floor(j / TILE);
    const k = `${layer}:${tx}:${ty}`;
    if (!this.tiles.has(k)) this.tiles.set(k, { layer, tx, ty, before: readTile(this.folder, layer, tx, ty) });
    const b = this.bounds.get(layer);
    if (b === undefined) this.bounds.set(layer, [i, j, i, j]);
    else { if (i < b[0]) b[0] = i; if (j < b[1]) b[1] = j; if (i > b[2]) b[2] = i; if (j > b[3]) b[3] = j; }
  }

  setHeight(i: number, j: number, v: number): void {
    const idx = j * this.folder.doc.grid.samplesX + i;
    const c = Math.min(65535, Math.max(0, Math.round(v)));
    if (this.folder.height[idx] === c) return;
    this.touch('height', i, j);
    this.folder.height[idx] = c;
  }

  setPaint(i: number, j: number, v: number): void {
    const idx = j * this.folder.doc.grid.samplesX + i;
    if (this.folder.paint[idx] === v) return;
    this.touch('paint', i, j);
    this.folder.paint[idx] = v;
  }

  setPass(i: number, j: number, v: number): void {
    const idx = j * (this.folder.doc.grid.samplesX - 1) + i;
    if (this.folder.passability[idx] === v) return;
    this.touch('passability', i, j);
    this.folder.passability[idx] = v;
  }

  /** Marks a top-level key as about to change (call before mutating it). */
  key(k: DocKey): void {
    if (!this.keys.has(k)) this.keys.set(k, structuredClone(this.folder.doc[k]));
  }

  insert(list: EntityList, index: number, value: unknown): void {
    (this.folder.doc[list] as unknown[]).splice(index, 0, value);
    this.lists.push({ list, kind: 'insert', index, value: structuredClone(value) });
  }

  remove(list: EntityList, index: number): unknown {
    const [value] = (this.folder.doc[list] as unknown[]).splice(index, 1);
    this.lists.push({ list, kind: 'remove', index, value });
    return value;
  }

  replace(list: EntityList, index: number, value: unknown): void {
    const arr = this.folder.doc[list] as unknown[];
    const before = structuredClone(arr[index]);
    arr[index] = value;
    this.lists.push({ list, kind: 'replace', index, before, after: structuredClone(value) });
  }

  /** Swaps the whole folder (resize, symmetry): the folder object keeps its identity, its contents are replaced. */
  replaceAll(next: MapSrcFolder): void {
    this.whole ??= { before: cloneFolder(this.folder) };
    Object.assign(this.folder, cloneFolder(next));
  }

  /** The dirty boxes so far, for a view that follows a stroke. */
  dirty(): DocChange[] {
    const out: DocChange[] = [];
    for (const [layer, b] of this.bounds) out.push({ kind: 'raster', layer, x0: b[0], y0: b[1], x1: b[2], y1: b[3] });
    return out;
  }

  finish(): Patch {
    const tiles: TilePatch[] = [];
    let bytes = 0;
    for (const t of this.tiles.values()) {
      const after = readTile(this.folder, t.layer, t.tx, t.ty);
      let same = true;
      for (let i = 0; i < after.length; i++) if (after[i] !== t.before[i]) { same = false; break; }
      if (same) continue;
      tiles.push({ layer: t.layer, tx: t.tx, ty: t.ty, before: t.before, after });
      bytes += t.before.byteLength + after.byteLength;
    }
    const keys: KeyPatch[] = [];
    for (const [key, before] of this.keys) {
      const after = structuredClone(this.folder.doc[key]);
      const a = JSON.stringify(after);
      if (a === JSON.stringify(before)) continue;
      if (key === 'meta') {
        // only the properties that changed: the map's id and lineage are its identity and belong to no command, so an undo never reaches them (Save as changes them between commands)
        const b = before as Record<string, unknown>;
        const n = after as Record<string, unknown>;
        const pb: Record<string, unknown> = {};
        const pa: Record<string, unknown> = {};
        // a property that comes or goes (`season`) is undefined on the side that lacks it, and `applyPatch` takes it away there
        for (const f of new Set([...Object.keys(b), ...Object.keys(n)])) if (JSON.stringify(n[f]) !== JSON.stringify(b[f])) { pb[f] = b[f]; pa[f] = n[f]; }
        keys.push({ key, before: pb, after: pa });
        bytes += JSON.stringify(pa).length * 4;
        continue;
      }
      keys.push({ key, before, after });
      bytes += a.length * 2;
    }
    for (const l of this.lists) bytes += JSON.stringify(l).length * 2 + 32;
    let whole: Patch['whole'] = null;
    if (this.whole !== null) {
      whole = { before: this.whole.before, after: cloneFolder(this.folder) };
      bytes += (whole.before.height.byteLength + whole.before.paint.byteLength + whole.before.passability.byteLength) * 2;
    }
    return { tiles, keys, lists: this.lists.slice(), whole, bytes };
  }
}

/** What a patch changes, as view events. */
export function changesOf(p: Patch): DocChange[] {
  if (p.whole !== null) return [{ kind: 'reset' }];
  const out: DocChange[] = [];
  const box = new Map<Layer, [number, number, number, number]>();
  for (const t of p.tiles) {
    const x0 = t.tx * TILE;
    const y0 = t.ty * TILE;
    const x1 = x0 + TILE - 1;
    const y1 = y0 + TILE - 1;
    const b = box.get(t.layer);
    if (b === undefined) box.set(t.layer, [x0, y0, x1, y1]);
    else { b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.max(b[2], x1); b[3] = Math.max(b[3], y1); }
  }
  for (const [layer, b] of box) out.push({ kind: 'raster', layer, x0: b[0], y0: b[1], x1: b[2], y1: b[3] });
  if (p.lists.length > 0) out.push({ kind: 'entities', lists: [...new Set(p.lists.map((l) => l.list))] });
  if (p.keys.length > 0) out.push({ kind: 'keys', keys: p.keys.map((k) => k.key) });
  return out;
}

/** Replays one side of a patch: `'before'` undoes it, `'after'` redoes it. */
export function applyPatch(folder: MapSrcFolder, p: Patch, side: 'before' | 'after'): void {
  if (p.whole !== null) {
    const { id, lineage } = folder.doc.meta;
    Object.assign(folder, cloneFolder(p.whole[side]));
    folder.doc.meta.id = id;
    folder.doc.meta.lineage = lineage;
    return;
  }
  const doc = folder.doc;
  const ops = side === 'before' ? [...p.lists].reverse() : p.lists;
  for (const op of ops) {
    const arr = doc[op.list] as unknown[];
    if (op.kind === 'replace') arr[op.index] = structuredClone(side === 'before' ? op.before : op.after);
    else if ((op.kind === 'insert') === (side === 'after')) arr.splice(op.index, 0, structuredClone(op.value));
    else arr.splice(op.index, 1);
  }
  for (const k of p.keys) {
    const v = structuredClone(side === 'before' ? k.before : k.after);
    if (k.key === 'meta') {
      const meta = doc.meta as unknown as Record<string, unknown>;
      for (const [f, x] of Object.entries(v as Record<string, unknown>)) if (x === undefined) delete meta[f]; else meta[f] = x;
    }
    else (doc as unknown as Record<string, unknown>)[k.key] = v;
  }
  for (const t of p.tiles) writeTile(folder, t.layer, t.tx, t.ty, side === 'before' ? t.before : t.after);
}
