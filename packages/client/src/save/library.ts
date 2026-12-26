// The player's saved games (docs/plans/save-load.md section 7), in the same content store as the map library (the folder the player chose, or the browser's private storage):
//
//   saves/library.json       gen.save-library/0: id -> the metadata the lists show (no save is read to list them)
//   saves/<id>/save.json     the save (gen.save/1 or 2), gzip of its JSON (older saves are plain JSON and still read)
//   saves/<id>/thumb.jpg     its thumbnail, when it has one
//
// ATOMICITY, as maps.ts: the save and its thumbnail are written first and the index last, so a crash leaves the old index entry (or none), never an entry without its save.
// Autosaves rotate through three slots (`autosave-1..5`, the oldest is overwritten); the quicksave is one slot.
//
// PRIVACY (TP-D5): no network API here; apps/game/tests/privacy.test.ts scans this folder.

import type { ContentStore } from '../store/contentStore';
import { acquireLock } from '../store/lock';
import { gunzipIfGzip, gzipText } from './pack';
import { SAVE_SCHEMA, SaveFormatError, parseSave } from './format';
import type { SaveFileV1, SaveKind, SaveMetaV1, SaveV1 } from './format';

export const SAVES_DIR = 'saves';
export const SAVE_LIBRARY_FILE = `${SAVES_DIR}/library.json`;
export const AUTOSAVE_SLOTS = 5;
export const QUICKSAVE_ID = 'quicksave';
export const autosaveId = (n: number): string => `autosave-${n}`;
/** Autosave cadence: every 5 game-minutes. */
export const AUTOSAVE_EVERY_TICKS = 5 * 60 * 30;

/** Whether an autosave is due at `tick` when the last one (or the start, or the load) was at `since`. */
export function autosaveDue(since: number, tick: number, every: number = AUTOSAVE_EVERY_TICKS): boolean {
  return tick > 0 && tick - since >= every;
}

export interface SaveEntry extends SaveMetaV1 { id: string; bytes: number; thumb: boolean }

interface SaveLibraryDocV0 { schema: 'gen.save-library/0'; saves: Record<string, Omit<SaveEntry, 'id'>> }

export class SaveLibraryError extends Error {
  constructor(message: string) { super(message); this.name = 'SaveLibraryError'; }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

const safeId = (id: string): void => {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(id) || id.includes('..') || id.length > 80) throw new SaveLibraryError(`"${id}" is not a save id`);
};

export interface SaveLibraryOptions {
  now?: () => number;
  /** Names this writer in the store's lock. */
  owner?: string;
  random?: (n: number) => Uint8Array;
}

/** `data:image/jpeg;base64,...` from bytes, and back (the export file carries the thumbnail inline). */
export function bytesToDataUrl(bytes: Uint8Array, mime = 'image/jpeg'): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}
export function dataUrlToBytes(url: string): Uint8Array | null {
  const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (m === null) return null;
  const bin = atob(m[1] as string);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class SaveLibrary {
  private readonly now: () => number;
  private readonly owner: string;
  private readonly random: (n: number) => Uint8Array;

  constructor(readonly store: ContentStore, opts: SaveLibraryOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.owner = opts.owner ?? 'save-library';
    this.random = opts.random ?? ((n) => crypto.getRandomValues(new Uint8Array(n)));
  }

  get writable(): boolean { return this.store.writable; }

  private async readIndex(): Promise<SaveLibraryDocV0> {
    const b = await this.store.read(SAVE_LIBRARY_FILE);
    if (b === null) return { schema: 'gen.save-library/0', saves: {} };
    let v: unknown;
    try { v = JSON.parse(dec.decode(b)); } catch { throw new SaveLibraryError('saves/library.json is not valid JSON'); }
    const o = v as Partial<SaveLibraryDocV0>;
    if (o.schema !== 'gen.save-library/0' || typeof o.saves !== 'object' || o.saves === null) throw new SaveLibraryError('saves/library.json is not a gen.save-library/0 document');
    return o as SaveLibraryDocV0;
  }

  private async writeIndex(i: SaveLibraryDocV0): Promise<void> {
    await this.store.write(SAVE_LIBRARY_FILE, enc.encode(`${JSON.stringify(i, null, 2)}\n`));
  }

  private async locked<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.store.writable) throw new SaveLibraryError(`${this.store.label} is read-only: games cannot be saved there`);
    const got = await acquireLock(this.store, this.owner, this.now);
    if (!got.ok) throw new SaveLibraryError(`the library is in use by another window (${got.owner}); try again in a moment`);
    try { return await fn(); } finally { await got.lock.release(); }
  }

  /** A new id for a save: `s-<yyyymmddhhmmss>-<4 hex>`. */
  newId(): string {
    const d = new Date(this.now()).toISOString().replace(/[-:T]/g, '').slice(0, 14);
    return `s-${d}-${[...this.random(2)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  }

  /** Every save, newest first; `game` lists one game's only. */
  async list(game?: string): Promise<SaveEntry[]> {
    const idx = await this.readIndex();
    return Object.entries(idx.saves).map(([id, m]) => ({ ...m, id }))
      .filter((e) => game === undefined || e.game === game)
      .sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : a.id < b.id ? -1 : 1));
  }

  /** The save, parsed and checked; null when there is no such save. A save whose file is broken throws `SaveFormatError`. */
  async read(id: string): Promise<SaveV1 | null> {
    safeId(id);
    const b = await this.store.read(`${SAVES_DIR}/${id}/save.json`);
    if (b === null) return null;
    let json: Uint8Array;
    try { json = await gunzipIfGzip(b); } catch (e) { throw e instanceof SaveFormatError ? e : new SaveFormatError('this is not a saved game (the file is damaged)'); }
    return parseSave(json);
  }

  async thumbnail(id: string): Promise<Uint8Array | null> {
    safeId(id);
    return this.store.read(`${SAVES_DIR}/${id}/thumb.jpg`);
  }

  /** Writes a save under `id` (a new id when absent; an existing one is replaced). */
  async write(save: SaveV1, thumb: Uint8Array | null, id: string = this.newId()): Promise<SaveEntry> {
    safeId(id);
    const doc = parseSave(save); // never write what would not load
    const bytes = await gzipText(JSON.stringify(doc));
    return this.locked(async () => {
      await this.store.write(`${SAVES_DIR}/${id}/save.json`, bytes);
      if (thumb !== null) await this.store.write(`${SAVES_DIR}/${id}/thumb.jpg`, thumb);
      else await this.store.remove(`${SAVES_DIR}/${id}/thumb.jpg`);
      const idx = await this.readIndex();
      const entry: SaveEntry = { ...doc.meta, id, bytes: bytes.byteLength, thumb: thumb !== null };
      const { id: _id, ...rest } = entry;
      void _id;
      idx.saves[id] = rest;
      await this.writeIndex(idx);
      return entry;
    });
  }

  /** The autosave slot the next autosave of `game` takes: an empty slot first, else the oldest. */
  async nextAutosaveSlot(game: string): Promise<string> {
    const idx = await this.readIndex();
    let pick: { id: string; at: string } | null = null;
    for (let n = 1; n <= AUTOSAVE_SLOTS; n++) {
      const id = `${game}-${autosaveId(n)}`;
      const e = idx.saves[id];
      if (e === undefined) return id;
      if (pick === null || e.savedAt < pick.at) pick = { id, at: e.savedAt };
    }
    return (pick as { id: string }).id;
  }

  /** An autosave (kind `autosave`) into the next slot of its game: five per game, the oldest replaced. */
  async autosave(save: SaveV1, thumb: Uint8Array | null): Promise<SaveEntry> {
    return this.write(withKind(save, 'autosave'), thumb, await this.nextAutosaveSlot(save.meta.game));
  }

  /** The quicksave of a game: one slot, replaced every time. */
  async quicksave(save: SaveV1, thumb: Uint8Array | null): Promise<SaveEntry> {
    return this.write(withKind(save, 'quicksave'), thumb, `${save.meta.game}-${QUICKSAVE_ID}`);
  }

  async quicksaveOf(game: string): Promise<SaveV1 | null> { return this.read(`${game}-${QUICKSAVE_ID}`); }

  async rename(id: string, title: string): Promise<SaveEntry> {
    const t = title.trim();
    if (t === '') throw new SaveLibraryError('a save needs a title');
    const save = await this.read(id);
    if (save === null) throw new SaveLibraryError(`there is no save "${id}"`);
    const thumb = await this.thumbnail(id);
    return this.write({ ...save, meta: { ...save.meta, title: t } }, thumb, id);
  }

  async remove(id: string): Promise<void> {
    safeId(id);
    await this.locked(async () => {
      const idx = await this.readIndex();
      delete idx.saves[id];
      await this.writeIndex(idx);
      await this.store.remove(`${SAVES_DIR}/${id}`);
    });
  }

  /** The `.tcsave` file of a save: gzip of one JSON document with the thumbnail inline. */
  async exportFile(id: string): Promise<Uint8Array> {
    const save = await this.read(id);
    if (save === null) throw new SaveLibraryError(`there is no save "${id}"`);
    const thumb = await this.thumbnail(id);
    const file: SaveFileV1 = { ...save, thumbnail: thumb === null ? null : bytesToDataUrl(thumb) };
    return gzipText(JSON.stringify(file));
  }

  /** A `.tcsave` file into the library as a new manual save. Throws `SaveFormatError` for a file that is not a save this build reads. */
  async importFile(bytes: Uint8Array): Promise<SaveEntry> {
    const { save, thumb } = readSaveFile(await decodeFile(bytes));
    return this.write(save, thumb);
  }

  /** Every save of a game as one file (gzip of `gen.save-backup/1`, each member a `.tcsave` document). A save that cannot be read is named in `skipped`, not fatal. */
  async backup(game?: string): Promise<{ bytes: Uint8Array; saved: number; skipped: string[] }> {
    const saves: SaveFileV1[] = [];
    const skipped: string[] = [];
    for (const e of await this.list(game)) {
      try { saves.push(await decodeFile(await this.exportFile(e.id)) as SaveFileV1); } catch (err) { skipped.push(`${e.title}: ${err instanceof Error ? err.message : String(err)}`); }
    }
    return { bytes: await gzipText(JSON.stringify({ schema: SAVE_BACKUP_SCHEMA, saves })), saved: saves.length, skipped };
  }

  /** A `.tcsave` file or a backup into the library. The whole file is checked before anything is written. */
  async importAll(bytes: Uint8Array): Promise<SaveEntry[]> {
    const v = await decodeFile(bytes);
    const o = v as { schema?: unknown; saves?: unknown } | null;
    const many = o !== null && typeof o === 'object' && o.schema === SAVE_BACKUP_SCHEMA;
    if (many && !Array.isArray(o.saves)) throw new SaveFormatError('this backup is damaged (no list of saves)');
    const read = (many ? o.saves as unknown[] : [v]).map(readSaveFile);
    const out: SaveEntry[] = [];
    for (const { save, thumb } of read) out.push(await this.write(save, thumb));
    return out;
  }
}

export const SAVE_BACKUP_SCHEMA = 'gen.save-backup/1';

async function decodeFile(bytes: Uint8Array): Promise<unknown> {
  try { return JSON.parse(dec.decode(await gunzipIfGzip(bytes))) as unknown; } catch (e) { if (e instanceof SaveFormatError) throw e; throw new SaveFormatError('this is not a saved game (not JSON)'); }
}

/** One `.tcsave` document: the save (imported as a manual one) and its thumbnail. */
function readSaveFile(v: unknown): { save: SaveV1; thumb: Uint8Array | null } {
  const thumbUrl = typeof (v as { thumbnail?: unknown } | null)?.thumbnail === 'string' ? (v as { thumbnail: string }).thumbnail : null;
  if (typeof v === 'object' && v !== null) delete (v as { thumbnail?: unknown }).thumbnail;
  return { save: withKind(parseSave(v), 'manual'), thumb: thumbUrl === null ? null : dataUrlToBytes(thumbUrl) };
}

export function withKind(save: SaveV1, kind: SaveKind): SaveV1 {
  return { ...save, meta: { ...save.meta, kind } };
}

export { SAVE_SCHEMA };
