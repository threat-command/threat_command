// The player's map library (docs/plans/maps-2050.md section 7, MK-6 first part): map source folders in the content store, and the operations on them. Save, load, rename, duplicate,
// delete (to a trash that keeps a week), drafts for the editor's autosave, and sharing: `.tcmap` export and import through the share codec of `@threat-command/mapkit` (handed in
// as `MapShareCodec`; the editor's session passes `createShareCodec`), and a backup of every map in one `.tcbackup` file (mapBackup.ts).
//
//   maps/library.json            gen.map-library/0: id -> { title, logicHash, sourceHash, updatedAt }
//   maps/<id>/                   the source folder: map.json, height.png, paint.png, passability.png
//   maps/.drafts/<uuid>/         autosaves of the editor
//   maps/.trash/<id>-<time>/     deleted maps, removed after 7 days
//
// ATOMICITY. A store writes whole files or nothing (contentStore.ts). A folder is several files, so a save writes the rasters first, `map.json` next, and `library.json` last: a crash
// leaves the old library entry, whose `sourceHash` no longer matches the folder, and `check` reports it instead of the map being silently half old and half new.
//
// PRIVACY (TP-D5): this file, like the rest of packages/client/src/store, calls no network API; apps/game/tests/privacy.test.ts scans it.

import type { MapLibraryV0 } from '@threat-command/packs';
import type { ContentStore } from './contentStore';
import { acquireLock } from './lock';
import { readMapBackup, writeMapBackup } from './mapBackup';
import type { BackupInput } from './mapBackup';

export const MAPS_DIR = 'maps';
export const MAP_LIBRARY_FILE = `${MAPS_DIR}/library.json`;
export const TRASH_DAYS = 7;
const SRC = ['height.png', 'paint.png', 'passability.png', 'map.json'] as const;
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface MapLibraryEntry { id: string; title: string; logicHash: string; sourceHash: string; updatedAt: string }
export type MapFiles = Record<string, Uint8Array>;

/** The `.tcmap` codec (`createShareCodec` of `@threat-command/mapkit`: a ustar of `tcmap.json`, the source files and `preview.png`). A library made without one cannot share, and says so. */
export interface MapShareCodec {
  pack(id: string, files: MapFiles, entry: MapLibraryEntry): Promise<Uint8Array>;
  /** Validates untrusted bytes and returns the source files; throws a message the player can read. */
  unpack(bytes: Uint8Array): Promise<{ files: MapFiles; title: string }>;
}

export type HashOf = (files: MapFiles) => Promise<{ logicHash: string; sourceHash: string }>;
/** Writes a new id into a map's own `map.json` (the caller owns the document format) and returns the files with their new `sourceHash`. */
export type RewriteId = (files: MapFiles, id: string) => Promise<{ files: MapFiles; sourceHash: string }>;
export interface ImportResult { entry: MapLibraryEntry; duplicate: boolean }
/** What became of one map of a restored backup: added, already here (same `logicHash`; `entry` is the map already here), or refused with the reason. */
export interface RestoreLine { file: string; title: string; result: 'added' | 'duplicate' | 'refused'; reason: string; entry: MapLibraryEntry | null }

export class MapLibraryError extends Error {
  constructor(message: string) { super(message); this.name = 'MapLibraryError'; }
}

export interface MapLibraryOptions {
  now?: () => number;
  /** Names this writer in the library lock. */
  owner?: string;
  share?: MapShareCodec;
}

/** A new id for a player's map: `user.<slug>-<6 hex>`. */
export function newMapId(title: string, random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'map';
  const hex = [...random(3)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `user.${slug}-${hex}`;
}

const safeId = (id: string): void => {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(id) || id.includes('..')) throw new MapLibraryError(`"${id}" is not a map id`);
};
/** A trash folder is `<id>-<ISO time with : and . as ->`, so it has upper-case T and Z. */
const safeTrashName = (name: string): void => {
  if (!/^[a-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) throw new MapLibraryError(`"${name}" is not a trash folder`);
};

export class MapLibrary {
  private readonly now: () => number;
  private readonly owner: string;

  constructor(readonly store: ContentStore, private readonly opts: MapLibraryOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.owner = opts.owner ?? 'map-library';
  }

  get writable(): boolean { return this.store.writable; }

  /** Whether `.tcmap` export and import, and the backup, work (the library was given the share codec). */
  get canShare(): boolean { return this.opts.share !== undefined; }

  private async readIndex(): Promise<MapLibraryV0> {
    const b = await this.store.read(MAP_LIBRARY_FILE);
    if (b === null) return { schema: 'gen.map-library/0', maps: {} };
    let v: unknown;
    try { v = JSON.parse(dec.decode(b)); } catch { throw new MapLibraryError('maps/library.json is not valid JSON'); }
    const o = v as Partial<MapLibraryV0>;
    if (o.schema !== 'gen.map-library/0' || typeof o.maps !== 'object' || o.maps === null) throw new MapLibraryError('maps/library.json is not a gen.map-library/0 document');
    return o as MapLibraryV0;
  }

  private async writeIndex(i: MapLibraryV0): Promise<void> {
    await this.store.write(MAP_LIBRARY_FILE, enc.encode(`${JSON.stringify(i, null, 2)}\n`));
  }

  /** One writer at a time: the library lock (lock.json) is taken for the length of an operation. */
  private async locked<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.store.writable) throw new MapLibraryError(`${this.store.label} is read-only: maps cannot be saved there`);
    const got = await acquireLock(this.store, this.owner, this.now);
    if (!got.ok) throw new MapLibraryError(`the library is in use by another window (${got.owner}); try again in a moment`);
    try { return await fn(); } finally { await got.lock.release(); }
  }

  async list(): Promise<MapLibraryEntry[]> {
    const idx = await this.readIndex();
    return Object.entries(idx.maps).map(([id, m]) => ({ id, ...m })).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id < b.id ? -1 : 1));
  }

  async has(id: string): Promise<boolean> { return (await this.readIndex()).maps[id] !== undefined; }

  /** Writes a source folder and records it. Replaces a map with the same id. */
  async save(id: string, files: MapFiles, meta: { title: string; logicHash: string; sourceHash: string }): Promise<MapLibraryEntry> {
    safeId(id);
    for (const f of SRC) if (files[f] === undefined) throw new MapLibraryError(`a map source needs ${f}`);
    return this.locked(async () => {
      for (const f of SRC) await this.store.write(`${MAPS_DIR}/${id}/${f}`, files[f] as Uint8Array);
      const idx = await this.readIndex();
      const entry: MapLibraryEntry = { id, title: meta.title, logicHash: meta.logicHash, sourceHash: meta.sourceHash, updatedAt: new Date(this.now()).toISOString() };
      idx.maps[id] = { title: entry.title, logicHash: entry.logicHash, sourceHash: entry.sourceHash, updatedAt: entry.updatedAt };
      await this.writeIndex(idx);
      return entry;
    });
  }

  /** The files of a saved map, or null when there is no such map. */
  async load(id: string): Promise<MapFiles | null> {
    safeId(id);
    if (!(await this.has(id))) return null;
    const out: MapFiles = {};
    for (const f of SRC) {
      const b = await this.store.read(`${MAPS_DIR}/${id}/${f}`);
      if (b === null) throw new MapLibraryError(`map ${id} is missing ${f}: it needs repair`);
      out[f] = b;
    }
    return out;
  }

  /**
   * Changes the title only. The id stays, so replays that name it still resolve, and `logicHash` is unchanged (a rename is not in it). `rewrite` makes the new `map.json` text and
   * `sourceHash` from the old files (the caller owns the document format).
   */
  async rename(id: string, title: string, rewrite: (files: MapFiles, title: string) => Promise<{ mapJson: Uint8Array; sourceHash: string }>): Promise<MapLibraryEntry> {
    if (title.trim() === '') throw new MapLibraryError('a map needs a title');
    const files = await this.load(id);
    if (files === null) throw new MapLibraryError(`there is no map "${id}"`);
    const next = await rewrite(files, title.trim());
    return this.locked(async () => {
      await this.store.write(`${MAPS_DIR}/${id}/map.json`, next.mapJson);
      const idx = await this.readIndex();
      const cur = idx.maps[id];
      if (cur === undefined) throw new MapLibraryError(`there is no map "${id}"`);
      idx.maps[id] = { title: title.trim(), logicHash: cur.logicHash, sourceHash: next.sourceHash, updatedAt: new Date(this.now()).toISOString() };
      await this.writeIndex(idx);
      return { id, ...(idx.maps[id] as Omit<MapLibraryEntry, 'id'>) };
    });
  }

  /** Moves a map to the trash (it is removed for good after a week). */
  async remove(id: string): Promise<void> {
    safeId(id);
    const files = await this.load(id);
    if (files === null) return;
    await this.locked(async () => {
      const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, '-');
      for (const [f, b] of Object.entries(files)) await this.store.write(`${MAPS_DIR}/.trash/${id}-${stamp}/${f}`, b);
      const idx = await this.readIndex();
      delete idx.maps[id];
      await this.writeIndex(idx);
      await this.store.remove(`${MAPS_DIR}/${id}`);
    });
  }

  /** Trash entries older than `TRASH_DAYS`, removed. Returns how many. */
  async purgeTrash(): Promise<number> {
    const day = 24 * 3600 * 1000;
    let n = 0;
    for (const e of await this.store.list(`${MAPS_DIR}/.trash`)) {
      const m = /-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)$/.exec(e.name);
      const at = m === null ? NaN : Date.parse(`${(m[1] as string).slice(0, 10)}T${(m[1] as string).slice(11, 13)}:${(m[1] as string).slice(14, 16)}:${(m[1] as string).slice(17, 19)}.${(m[1] as string).slice(20, 23)}Z`);
      if (Number.isNaN(at) || this.now() - at < TRASH_DAYS * day) continue;
      await this.store.remove(`${MAPS_DIR}/.trash/${e.name}`);
      n++;
    }
    return n;
  }

  /** A map the trash still holds, for "undo delete" (newest first). */
  async trashed(): Promise<string[]> {
    return (await this.store.list(`${MAPS_DIR}/.trash`)).map((e) => e.name).sort().reverse();
  }

  /** The trash with each map's title and when it was deleted (newest first), for the library's Trash tab. A folder whose `map.json` cannot be read is listed by its name. */
  async trashEntries(): Promise<{ name: string; id: string; title: string; deletedAt: string | null }[]> {
    const out: { name: string; id: string; title: string; deletedAt: string | null }[] = [];
    for (const name of await this.trashed()) {
      const m = /^(.*)-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(name);
      const id = m === null ? name : (m[1] as string);
      const deletedAt = m === null ? null : `${m[2]}T${m[3]}:${m[4]}:${m[5]}.${m[6]}Z`;
      let title = id;
      try {
        const b = await this.store.read(`${MAPS_DIR}/.trash/${name}/map.json`);
        if (b !== null) { const t = (JSON.parse(dec.decode(b)) as { meta?: { title?: unknown } }).meta?.title; if (typeof t === 'string' && t !== '') title = t; }
      } catch { /* listed by its name */ }
      out.push({ name, id, title, deletedAt });
    }
    return out;
  }

  /** The files of a map in the trash, or null when the trash has no such folder. */
  async readTrash(name: string): Promise<MapFiles | null> {
    safeTrashName(name);
    const out: MapFiles = {};
    for (const f of SRC) {
      const b = await this.store.read(`${MAPS_DIR}/.trash/${name}/${f}`);
      if (b === null) return null;
      out[f] = b;
    }
    return out;
  }

  /** Empties one trash folder (after the map was restored from it). */
  async removeTrash(name: string): Promise<void> {
    safeTrashName(name);
    await this.locked(async () => { await this.store.remove(`${MAPS_DIR}/.trash/${name}`); });
  }

  /**
   * Checks the saved maps against the library: a folder whose files are missing, or an entry with no folder. Returns what needs repair (the card shows "needs repair" with the reason).
   * `hash` is the caller's `sourceHash` of the decoded folder; without it only presence is checked.
   */
  async check(hash?: (files: MapFiles) => Promise<string>): Promise<{ id: string; problem: string }[]> {
    const out: { id: string; problem: string }[] = [];
    const idx = await this.readIndex();
    for (const [id, m] of Object.entries(idx.maps)) {
      let files: MapFiles | null;
      try { files = await this.load(id); } catch (e) { out.push({ id, problem: e instanceof Error ? e.message : String(e) }); continue; }
      if (files === null) { out.push({ id, problem: 'no folder' }); continue; }
      if (hash !== undefined) {
        try { if ((await hash(files)) !== m.sourceHash) out.push({ id, problem: 'the files changed since they were saved (an edit outside the game, or a save that did not finish)' }); } catch (e) { out.push({ id, problem: e instanceof Error ? e.message : String(e) }); }
      }
    }
    return out;
  }

  // ── drafts: the editor's autosave

  async writeDraft(uuid: string, files: MapFiles, note: { id: string; title: string }): Promise<void> {
    safeId(uuid);
    await this.locked(async () => {
      for (const f of SRC) if (files[f] !== undefined) await this.store.write(`${MAPS_DIR}/.drafts/${uuid}/${f}`, files[f] as Uint8Array);
      await this.store.write(`${MAPS_DIR}/.drafts/${uuid}/draft.json`, enc.encode(JSON.stringify({ ...note, at: new Date(this.now()).toISOString() })));
    });
  }

  async drafts(): Promise<{ uuid: string; id: string; title: string; at: string }[]> {
    const out: { uuid: string; id: string; title: string; at: string }[] = [];
    for (const e of await this.store.list(`${MAPS_DIR}/.drafts`)) {
      const b = await this.store.read(`${MAPS_DIR}/.drafts/${e.name}/draft.json`);
      if (b === null) continue;
      try { const d = JSON.parse(dec.decode(b)) as { id: string; title: string; at: string }; out.push({ uuid: e.name, ...d }); } catch { /* an unreadable draft is skipped */ }
    }
    return out.sort((a, b) => (a.at < b.at ? 1 : -1));
  }

  async readDraft(uuid: string): Promise<MapFiles | null> {
    safeId(uuid);
    const out: MapFiles = {};
    for (const f of SRC) {
      const b = await this.store.read(`${MAPS_DIR}/.drafts/${uuid}/${f}`);
      if (b === null) return null;
      out[f] = b;
    }
    return out;
  }

  async deleteDraft(uuid: string): Promise<void> {
    safeId(uuid);
    if (this.store.writable) await this.store.remove(`${MAPS_DIR}/.drafts/${uuid}`);
  }

  // ── sharing: `.tcmap` files, and the backup of every map

  private codec(what: string): MapShareCodec {
    const codec = this.opts.share;
    if (codec === undefined) throw new MapLibraryError(`${what} is not available in this build (it has no map share codec)`);
    return codec;
  }

  async exportTcmap(id: string): Promise<Uint8Array> {
    const codec = this.codec('exporting a .tcmap file');
    const files = await this.load(id);
    const entry = (await this.list()).find((e) => e.id === id);
    if (files === null || entry === undefined) throw new MapLibraryError(`there is no map "${id}"`);
    return codec.pack(id, files, entry);
  }

  /**
   * Validates and saves a `.tcmap`. Nothing is written until the codec has accepted the whole file. A map that is already here (same `logicHash`) is not saved again: the
   * existing entry is returned with `duplicate: true`. The map keeps its own id when that is a player's id (`user.<slug>`) not taken here, so a restored backup comes back
   * under the ids it left with; otherwise it gets a new id, and `rewriteId` (when given) writes that id into its `map.json` so the folder and its document agree.
   */
  async importTcmap(bytes: Uint8Array, hashOf: HashOf, rewriteId?: RewriteId): Promise<ImportResult> {
    const codec = this.codec('importing a .tcmap file');
    const { files, title } = await codec.unpack(bytes);
    const h = await hashOf(files);
    const have = (await this.list()).find((e) => e.logicHash === h.logicHash);
    if (have !== undefined) return { entry: have, duplicate: true };
    const own = docId(files);
    const keep = own !== null && own.length <= 64 && PLAYER_ID.test(own) && !(await this.has(own));
    const id = keep ? own : newMapId(title);
    let out = files;
    let sourceHash = h.sourceHash;
    if (!keep && own !== null && rewriteId !== undefined) ({ files: out, sourceHash } = await rewriteId(files, id));
    return { entry: await this.save(id, out, { title, logicHash: h.logicHash, sourceHash }), duplicate: false };
  }

  /**
   * Every map of the library as one `.tcbackup` (mapBackup.ts), in the library's order. A map that cannot be packed (it needs repair) is left out and named in `skipped`, so
   * the screen can say so; when none can be packed, this throws. Reading only: it works on a read-only store too.
   */
  async backup(): Promise<{ bytes: Uint8Array; count: number; skipped: { id: string; title: string; reason: string }[] }> {
    this.codec('a backup of your maps');
    const entries = await this.list();
    if (entries.length === 0) throw new MapLibraryError('My maps is empty: there is nothing to back up');
    const maps: BackupInput[] = [];
    const skipped: { id: string; title: string; reason: string }[] = [];
    for (const e of entries) {
      try { maps.push({ id: e.id, title: e.title, logicHash: e.logicHash, bytes: await this.exportTcmap(e.id) }); } catch (err) { skipped.push({ id: e.id, title: e.title, reason: err instanceof Error ? err.message : String(err) }); }
    }
    if (maps.length === 0) throw new MapLibraryError(`none of your maps could be backed up: ${skipped[0]?.reason ?? ''}`);
    return { bytes: writeMapBackup(maps, new Date(this.now()).toISOString()), count: maps.length, skipped };
  }

  /**
   * Restores a backup into the library. Additive: nothing here is replaced or deleted. The file is read and checked as a whole first (`readMapBackup`), and a file that is not
   * a readable backup throws before anything is written. Then each map goes through `importTcmap`, the same checks as a single shared file: one that is refused is reported
   * and the rest go on; one already here (same `logicHash`) is skipped.
   */
  async restoreBackup(bytes: Uint8Array, hashOf: HashOf, opts: { rewriteId?: RewriteId; progress?: (done: number, total: number) => void } = {}): Promise<{ createdAt: string; lines: RestoreLine[] }> {
    this.codec('restoring a backup');
    if (!this.store.writable) throw new MapLibraryError(`${this.store.label} is read-only: maps cannot be added there`);
    const backup = readMapBackup(bytes);
    const lines: RestoreLine[] = [];
    for (const [i, m] of backup.maps.entries()) {
      opts.progress?.(i, backup.maps.length);
      try {
        const r = await this.importTcmap(m.bytes, hashOf, opts.rewriteId);
        lines.push({ file: m.file, title: r.duplicate ? m.title : r.entry.title, result: r.duplicate ? 'duplicate' : 'added', reason: '', entry: r.entry });
      } catch (e) {
        lines.push({ file: m.file, title: m.title, result: 'refused', reason: e instanceof Error ? e.message : String(e), entry: null });
      }
    }
    opts.progress?.(backup.maps.length, backup.maps.length);
    return { createdAt: backup.createdAt, lines };
  }
}

/** A player's map id as `newMapId` makes them. An imported map keeps its own id only when it has this shape, so a crafted file can never name `library.json` or a folder of ours. */
const PLAYER_ID = /^user\.[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The id in a map's own `map.json` (`meta.id`), or null when it has none. */
function docId(files: MapFiles): string | null {
  try {
    const b = files['map.json'];
    const id = b === undefined ? undefined : (JSON.parse(dec.decode(b)) as { meta?: { id?: unknown } }).meta?.id;
    return typeof id === 'string' ? id : null;
  } catch { return null; }
}
