// Saving and opening tuning overlays (Milestone 7 WP-B, plan 9.3). Three paths:
// - File System Access (Chrome): `showSaveFilePicker` / `showOpenFilePicker`, one file per preset.
// - Fallback (other browsers, or `?fsa=0`): `<a download="<id>.json">` to save, `<input type="file" accept=".json" multiple>` to open.
// - The dev endpoint (`?dev-data=1` and the server says `overlays: true`): `GET /__gen/overlays/` lists, `GET` / `PUT /__gen/overlays/<id>.json`
//   read and write inside `GEN_OVERLAY_DIR` (`dev/overlayStorePlugin.ts`).
// Every opened document goes through `validateOverlay` (@threat-command/packs); every save writes `stableJson` in the documented key order.
// The browser objects are reached through `StorageEnv` so the tests drive both the picker and the fallback paths.

import { OVERLAY_ID_PATTERN, OVERLAY_SCHEMA, stableJson, validateOverlay } from '@threat-command/packs';
import type { OverlayIssue, OverlayPatchV1, OverlayV1 } from '@threat-command/packs';

export const OVERLAY_ENDPOINT = '/__gen/overlays/';
export const OVERLAY_WRITE_HEADER = 'X-Gen-Overlay-Write';
/** The dev store refuses bodies above this (plan 9.4). */
export const OVERLAY_MAX_BYTES = 256 * 1024;

export const overlayFileName = (o: Pick<OverlayV1, 'id'>): string => `${o.id}.json`;

// ---------------------------------------------------------------------------------------------------------
// Serialising

function canonicalPatch(p: OverlayPatchV1): OverlayPatchV1 {
  return p.op === 'clone' ? { op: p.op, kind: p.kind, entry: p.entry, from: p.from } : ({ op: p.op, kind: p.kind, entry: p.entry, path: p.path, value: p.value } as OverlayPatchV1);
}

/** The document in the key order of docs/formats/overlay.md (schema, id, label, description, targets, madeAgainst, source, patches). */
export function canonicalOverlay(o: OverlayV1): OverlayV1 {
  return {
    schema: o.schema, id: o.id, label: o.label,
    ...(o.description !== undefined ? { description: o.description } : {}),
    targets: { pack: o.targets.pack, schema: o.targets.schema },
    ...(o.madeAgainst !== undefined ? { madeAgainst: { contentHash: o.madeAgainst.contentHash } } : {}),
    ...(o.source !== undefined ? { source: { tool: o.source.tool, ref: o.source.ref, exportedAt: o.source.exportedAt } } : {}),
    patches: o.patches.map(canonicalPatch),
  };
}

/** What every save writes: `stableJson` of the canonical document (2-space indent, one trailing newline). */
export const serializeOverlay = (o: OverlayV1): string => stableJson(canonicalOverlay(o));

// ---------------------------------------------------------------------------------------------------------
// Opening

export type ParsedOverlay =
  | { ok: true; overlay: OverlayV1; warnings: OverlayIssue[]; note: string | null }
  | { ok: false; message: string; issues: OverlayIssue[] };

export type OverlayValidator = (doc: unknown) => OverlayIssue[];

/** The structural minimum checked before `validateOverlay`, so a file that is not an overlay at all gets a plain message. */
export function shapeIssues(doc: unknown): OverlayIssue[] {
  const issue = (code: OverlayIssue['code'], at: string | undefined, message: string, overlay = ''): OverlayIssue => ({ severity: 'error', code, overlay, patch: null, ...(at ? { at } : {}), message });
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return [issue('bad-document', undefined, 'not a JSON object')];
  const d = doc as Partial<OverlayV1>;
  const id = typeof d.id === 'string' ? d.id : '';
  const out: OverlayIssue[] = [];
  if (d.schema !== OVERLAY_SCHEMA) out.push(issue('bad-document', 'schema', `schema is not ${OVERLAY_SCHEMA}`, id));
  if (!OVERLAY_ID_PATTERN.test(id)) out.push(issue('bad-id', 'id', `id "${id}" is not lowercase letters, digits and hyphens`, id));
  if (typeof d.label !== 'string' || d.label === '') out.push(issue('bad-document', 'label', 'label is missing', id));
  if (typeof d.targets !== 'object' || d.targets === null || typeof d.targets.pack !== 'string' || typeof d.targets.schema !== 'string') out.push(issue('bad-document', 'targets', 'targets is missing', id));
  if (!Array.isArray(d.patches)) out.push(issue('bad-document', 'patches', 'patches is not a list', id));
  return out;
}

/**
 * Parses and validates one overlay file (`validateOverlay`, @threat-command/packs). A document with errors is refused with its issues; one with warnings
 * (`repeated-path` ...) opens, with a `note` that names them. The game's `applyOverlays` still checks every patch against the ruleset before
 * anything runs.
 */
export function parseOverlayText(text: string, validate: OverlayValidator = validateOverlay): ParsedOverlay {
  let doc: unknown;
  try { doc = JSON.parse(text); } catch (e) { return { ok: false, message: `not JSON: ${e instanceof Error ? e.message : String(e)}`, issues: [] }; }
  const shape = shapeIssues(doc);
  if (shape.length > 0) return { ok: false, message: shape.map((i) => i.message).join('; '), issues: shape };
  let issues: OverlayIssue[];
  try { issues = validate(doc); } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e), issues: [] }; }
  const errors = issues.filter((i) => i.severity === 'error');
  if (errors.length > 0) return { ok: false, message: errors.map((i) => `${i.code}${i.at ? ` at ${i.at}` : ''}: ${i.message}`).join('; '), issues: errors };
  const warnings = issues.filter((i) => i.severity === 'warning');
  const note = warnings.length === 0 ? null : `${(doc as OverlayV1).id}.json opened with ${warnings.length === 1 ? 'a warning' : `${warnings.length} warnings`}: ${warnings.map((w) => `${w.code}${w.at ? ` at ${w.at}` : ''}`).join(', ')}.`;
  return { ok: true, overlay: doc as OverlayV1, warnings, note };
}

// ---------------------------------------------------------------------------------------------------------
// The browser side, behind an interface

/** The two File System Access calls the panel uses (Chrome), typed to what it needs. */
export interface WritableLike { write(data: string): Promise<void>; close(): Promise<void> }
export interface FileHandleLike { name: string; getFile(): Promise<{ text(): Promise<string> }>; createWritable?(): Promise<WritableLike> }
export interface PickerOptions { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[]; multiple?: boolean }

export interface StorageEnv {
  showSaveFilePicker?: (opts: PickerOptions) => Promise<FileHandleLike>;
  showOpenFilePicker?: (opts: PickerOptions) => Promise<FileHandleLike[]>;
  /** `<a download>`: hands the file to the browser's downloads. */
  download(name: string, text: string): void;
  /** `<input type="file" accept=".json" multiple>`: the chosen files' names and text ([] when cancelled). */
  pickFiles(): Promise<{ name: string; text: string }[]>;
}

const JSON_TYPES = [{ description: 'Tuning overlay (gen.overlay/1)', accept: { 'application/json': ['.json'] } }];
const isAbort = (e: unknown): boolean => e instanceof Error && e.name === 'AbortError';

export type SaveResult = { saved: true; via: 'picker' | 'download' | 'dev'; name: string } | { saved: false; cancelled: boolean; message: string };

/** Saves through the save picker when the browser has one, else as a download (plan 9.3 fallback). */
export async function saveToFile(o: OverlayV1, env: StorageEnv): Promise<SaveResult> {
  const name = overlayFileName(o);
  const text = serializeOverlay(o);
  if (env.showSaveFilePicker) {
    try {
      const handle = await env.showSaveFilePicker({ suggestedName: name, types: JSON_TYPES });
      if (!handle.createWritable) throw new Error('this file cannot be written');
      const w = await handle.createWritable();
      await w.write(text);
      await w.close();
      return { saved: true, via: 'picker', name: handle.name };
    } catch (e) {
      if (isAbort(e)) return { saved: false, cancelled: true, message: 'save cancelled' };
      return { saved: false, cancelled: false, message: e instanceof Error ? e.message : String(e) };
    }
  }
  env.download(name, text);
  return { saved: true, via: 'download', name };
}

export interface OpenResult { overlays: OverlayV1[]; problems: { name: string; message: string }[]; notes: string[] }

/** Opens one or more overlay files through the open picker, or the file input when the browser has none. */
export async function openFromFiles(env: StorageEnv, validate: OverlayValidator = validateOverlay): Promise<OpenResult> {
  let files: { name: string; text: string }[];
  if (env.showOpenFilePicker) {
    try {
      const handles = await env.showOpenFilePicker({ types: JSON_TYPES, multiple: true });
      files = await Promise.all(handles.map(async (h) => ({ name: h.name, text: await (await h.getFile()).text() })));
    } catch (e) {
      if (isAbort(e)) return { overlays: [], problems: [], notes: [] };
      throw e;
    }
  } else {
    files = await env.pickFiles();
  }
  return parseMany(files, validate);
}

function parseMany(files: readonly { name: string; text: string }[], validate: OverlayValidator): OpenResult {
  const out: OpenResult = { overlays: [], problems: [], notes: [] };
  for (const f of files) {
    const r = parseOverlayText(f.text, validate);
    if (r.ok) { out.overlays.push(r.overlay); if (r.note) out.notes.push(r.note); } else out.problems.push({ name: f.name, message: r.message });
  }
  return out;
}

/** The real browser env. `fsa: false` (`?fsa=0`) hides the pickers so the fallback can be tested in Chrome (plan 11.2 step 3). */
export function browserStorageEnv(win: Window & typeof globalThis, fsa = true): StorageEnv {
  const w = win as unknown as { showSaveFilePicker?: StorageEnv['showSaveFilePicker']; showOpenFilePicker?: StorageEnv['showOpenFilePicker'] };
  return {
    ...(fsa && typeof w.showSaveFilePicker === 'function' ? { showSaveFilePicker: (o) => (w.showSaveFilePicker as NonNullable<StorageEnv['showSaveFilePicker']>).call(win, o) } : {}),
    ...(fsa && typeof w.showOpenFilePicker === 'function' ? { showOpenFilePicker: (o) => (w.showOpenFilePicker as NonNullable<StorageEnv['showOpenFilePicker']>).call(win, o) } : {}),
    download(name, text) {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = win.document.createElement('a');
      a.href = url;
      a.download = name;
      a.hidden = true;
      win.document.body.append(a);
      a.click();
      a.remove();
      win.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    pickFiles() {
      return new Promise((resolve) => {
        const input = win.document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.multiple = true;
        input.hidden = true;
        input.addEventListener('change', () => {
          const list = [...(input.files ?? [])];
          input.remove();
          void Promise.all(list.map(async (f) => ({ name: f.name, text: await f.text() }))).then(resolve);
        });
        input.addEventListener('cancel', () => { input.remove(); resolve([]); });
        win.document.body.append(input);
        input.click();
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------------------
// The dev endpoint (GEN_OVERLAY_DIR on the dev server)

export interface DevOverlayFile { id: string; name: string; size: number; modified: string }
type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/** The client of `dev/overlayStorePlugin.ts`. `available()` is false when the server has no overlays directory (or is a build). */
export class DevOverlayStore {
  constructor(private readonly fetchFn: FetchLike, private readonly base = OVERLAY_ENDPOINT) {}

  async available(): Promise<boolean> {
    try {
      const r = await this.fetchFn(`${this.base}status`);
      if (!r.ok) return false;
      const s = JSON.parse(await r.text()) as { overlays?: unknown };
      return s.overlays === true;
    } catch {
      return false;
    }
  }

  async list(): Promise<DevOverlayFile[]> {
    const r = await this.fetchFn(this.base);
    if (!r.ok) throw new Error(`overlay store: list failed (${r.status})`);
    return JSON.parse(await r.text()) as DevOverlayFile[];
  }

  async read(id: string, validate: OverlayValidator = validateOverlay): Promise<ParsedOverlay> {
    if (!OVERLAY_ID_PATTERN.test(id)) return { ok: false, message: `bad overlay id ${id}`, issues: [] };
    const r = await this.fetchFn(`${this.base}${id}.json`);
    if (!r.ok) return { ok: false, message: `overlay store: ${id}.json: ${r.status}`, issues: [] };
    return parseOverlayText(await r.text(), validate);
  }

  async write(o: OverlayV1): Promise<SaveResult> {
    const body = serializeOverlay(o);
    const r = await this.fetchFn(`${this.base}${overlayFileName(o)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', [OVERLAY_WRITE_HEADER]: '1' }, body });
    if (r.ok) return { saved: true, via: 'dev', name: overlayFileName(o) };
    return { saved: false, cancelled: false, message: `overlay store: ${r.status} ${(await r.text()).slice(0, 200)}` };
  }
}
