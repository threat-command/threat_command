// The load cache around the import backend (decision "Load cache"). Every answer the importer gives the page is a function of the install and
// the importer build, so it is stored once, under a namespace made of both (fingerprint.ts), and served from storage the next time.
//
// On a warm load the real importer is never started: `open` answers from the stored plan, and the archives are opened (the slow part: one
// ranged request per archive index) only when something the cache lacks is asked for. Every call below follows the same shape:
//   hit  -> read the entry (and the blobs the page does not have yet), answer;
//   miss -> make sure the real backend is open, call it in `complete` mode, answer, and store what it said in the background.
import { ZERO_HOUR_PACK_LAYOUT } from '@threat-command/importer';
import { findBaseDirectory } from '@threat-command/importer';
import type { DataDirectory, Diagnostic, LoadPlan, SkinDocId } from '@threat-command/importer';
import type { AudioEventsV0, MapIndexV0, SkinBindingsV0, UnitsFileV0 } from '@threat-command/packs';
import { directoryFromInput } from '../data/directory';
import type { DirectoryInput } from '../data/directory';
import type { ImportBackend, ProgressFn } from '../worker/backend';
import { cacheNamespace } from './fingerprint';
import type { CacheRequest } from './fingerprint';
import type { CacheStore } from './store';

export interface CachedBackendOptions {
  /** `complete` = the importer answers every call with all the files it needs (backend.ts, `BackendOptions.complete`). */
  makeInner(complete: boolean): ImportBackend;
  openStore(): Promise<CacheStore | null>;
  log?: (line: string) => void;
  now?: () => number;
}

const SKIN = `${ZERO_HOUR_PACK_LAYOUT.skin}/`;
const VISUAL_STATES = `${ZERO_HOUR_PACK_LAYOUT.skin}/visual-states/`;
const noProgress: ProgressFn = () => undefined;

/** A call that produced files: `blobs` are shared, content-addressed by pack-qualified path; `inline` files belong to this entry alone. */
interface FilesEntry { blobs: string[]; inline: [string, Uint8Array][]; diagnostics: Diagnostic[]; objectIds?: string[] }

interface Live {
  ns: string;
  store: CacheStore;
  zh: DirectoryInput;
  base: DirectoryInput | null;
  profile: 'stock' | 'installed';
  plan: LoadPlan;
  /** skin-pack-relative paths the page already holds (same meaning as the importer backend's own `sent`) */
  sent: Set<string>;
  /** blob keys known to be in the store, so a shared texture is written once */
  stored: Set<string>;
  inner: ImportBackend | null;
  innerOpen: Promise<ImportBackend> | null;
}

const own = (bytes: Uint8Array): Uint8Array => (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice());

export function createCachedBackend(opts: CachedBackendOptions): ImportBackend {
  const log = opts.log ?? (() => undefined);
  const now = opts.now ?? (() => Date.now());
  /** no cache for this open (none requested, or storage unavailable): every call goes straight to the plain importer backend */
  let plain: ImportBackend | null = null;
  let live: Live | null = null;

  const needLive = (): Live => {
    if (live === null) throw new Error('open a data folder first');
    return live;
  };

  const blobKey = (l: Live, canon: string): string => `${l.ns}b/${canon}`;
  const entryKey = (l: Live, name: string): string => `${l.ns}e/${name}`;

  /** The real backend, opened on first use. Concurrent misses share one open. */
  const innerOf = (l: Live, progress: ProgressFn): Promise<ImportBackend> => {
    l.innerOpen ??= (async () => {
      const t0 = now();
      const inner = opts.makeInner(true);
      l.plan = await inner.open(l.zh, l.base, l.profile, progress);
      l.inner = inner;
      log(`[cache] importer opened for a miss (${now() - t0} ms)`);
      return inner;
    })();
    return l.innerOpen;
  };

  const store = (l: Live, entries: ReadonlyArray<readonly [string, unknown]>, what: string): void => {
    l.store.putMany(entries).then(
      () => log(`[cache] stored ${what}`),
      (e: unknown) => log(`[cache] could not store ${what}: ${e instanceof Error ? e.message : String(e)}`),
    );
  };

  /** Splits a complete answer into blobs (not yet stored) and an entry; returns the writes. */
  const entryOf = (l: Live, files: ReadonlyMap<string, Uint8Array>, canonOf: (path: string) => string, diagnostics: Diagnostic[], objectIds?: string[]): { entry: FilesEntry; writes: [string, unknown][] } => {
    const entry: FilesEntry = { blobs: [], inline: [], diagnostics, ...(objectIds === undefined ? {} : { objectIds }) };
    const writes: [string, unknown][] = [];
    for (const [path, bytes] of files) {
      const canon = canonOf(path);
      if (canon.startsWith(VISUAL_STATES)) { entry.inline.push([path, own(bytes)]); continue; }
      entry.blobs.push(canon);
      const key = blobKey(l, canon);
      if (!l.stored.has(key)) { l.stored.add(key); writes.push([key, own(bytes)]); }
    }
    return { entry, writes };
  };

  /** Does the page already hold this file (so it is not sent again)? Mirrors the importer backend: only skin files, never visual states. */
  const pageHas = (l: Live, canon: string): boolean => canon.startsWith(SKIN) && !canon.startsWith(VISUAL_STATES) && l.sent.has(canon.slice(SKIN.length));

  /** Marks files as sent and copies them for the page: the real importer (complete mode) keeps its own bytes, and the worker transfers what it answers. */
  const forPage = (l: Live, files: ReadonlyMap<string, Uint8Array>, canonOf: (path: string) => string, copy: boolean): Map<string, Uint8Array> => {
    const out = new Map<string, Uint8Array>();
    for (const [path, bytes] of files) {
      const canon = canonOf(path);
      if (pageHas(l, canon)) continue;
      out.set(path, copy ? bytes.slice() : bytes);
      if (canon.startsWith(SKIN) && !canon.startsWith(VISUAL_STATES)) l.sent.add(canon.slice(SKIN.length));
    }
    return out;
  };

  const skinCanon = (path: string): string => SKIN + path;
  const sameCanon = (path: string): string => path;

  /** Reads the files of stored entries; undefined when any blob is missing (the store lost it): the caller treats that as a miss. */
  const readFiles = async (l: Live, entries: readonly FilesEntry[], canonOf: (path: string) => string): Promise<Map<string, Uint8Array>[] | undefined> => {
    const wanted = new Set<string>();
    for (const e of entries) for (const canon of e.blobs) if (!pageHas(l, canon)) wanted.add(canon);
    const canons = [...wanted];
    const values = await l.store.getMany(canons.map((c) => blobKey(l, c)));
    const bytesOf = new Map<string, Uint8Array>();
    for (const [i, v] of values.entries()) {
      if (!(v instanceof Uint8Array)) return undefined;
      bytesOf.set(canons[i] as string, v);
    }
    // an entry's own paths are relative to its call (skin-relative for units, qualified for maps): undo canonOf by remembering the mapping
    const relOf = (canon: string): string => (canonOf === skinCanon ? canon.slice(SKIN.length) : canon);
    const out: Map<string, Uint8Array>[] = [];
    const claimed = new Set<string>();
    for (const e of entries) {
      const files = new Map<string, Uint8Array>();
      for (const [path, bytes] of e.inline) files.set(path, bytes);
      for (const canon of e.blobs) {
        if (pageHas(l, canon)) continue;
        const bytes = bytesOf.get(canon);
        if (bytes === undefined) continue;
        // two entries of one call may name the same blob: it goes to the page once
        if (claimed.has(canon)) continue;
        claimed.add(canon);
        files.set(relOf(canon), bytes);
      }
      out.push(files);
    }
    for (const canon of claimed) if (canon.startsWith(SKIN) && !canon.startsWith(VISUAL_STATES)) l.sent.add(canon.slice(SKIN.length));
    for (const e of entries) for (const canon of e.blobs) l.stored.add(blobKey(l, canon));
    return out;
  };

  const merge = (parts: readonly Map<string, Uint8Array>[]): Map<string, Uint8Array> => {
    const out = new Map<string, Uint8Array>();
    for (const p of parts) for (const [k, v] of p) out.set(k, v);
    return out;
  };

  /** One keyed value (a document, a catalogue, bytes): hit, or compute through the real importer and store. */
  async function memo<T>(name: string, compute: (inner: ImportBackend) => Promise<T>): Promise<T> {
    const l = needLive();
    const key = entryKey(l, name);
    const t0 = now();
    const [hit] = await l.store.getMany([key]);
    if (hit !== undefined) {
      log(`[cache] hit ${name} (${now() - t0} ms)`);
      return (hit as { v: T }).v;
    }
    const value = await compute(await innerOf(l, noProgress));
    store(l, [[key, { v: value }]], name);
    log(`[cache] miss ${name} (${now() - t0} ms)`);
    return value;
  }

  const cached: ImportBackend = {
    async open(zh, base, profile, progress = noProgress, cache?: CacheRequest) {
      plain = null;
      live = null;
      const store0 = cache === undefined ? null : await opts.openStore().catch(() => null);
      if (cache === undefined || store0 === null) {
        plain = opts.makeInner(false);
        return plain.open(zh, base, profile, progress);
      }
      const t0 = now();
      const zhDir: DataDirectory = directoryFromInput(zh);
      const baseDir = base ? directoryFromInput(base) : await findBaseDirectory(zhDir);
      const ns = await cacheNamespace(cache, zhDir, baseDir, profile);
      const l: Live = { ns, store: store0, zh, base, profile, plan: { archives: [], excluded: [] }, sent: new Set(), stored: new Set(), inner: null, innerOpen: null };
      const [stored] = await store0.getMany([entryKey(l, 'plan')]);
      live = l;
      if (stored !== undefined) {
        l.plan = (stored as { v: LoadPlan }).v;
        progress('Opening archives', l.plan.archives.length, l.plan.archives.length);
        log(`[cache] warm: install and importer unchanged (${now() - t0} ms)`);
        return l.plan;
      }
      // cold: open the real importer now, as an uncached load does, and remember the plan. Entries of other installs and importer builds go.
      await innerOf(l, progress);
      store(l, [[entryKey(l, 'plan'), { v: l.plan }]], 'plan');
      store0.prune(ns).then((n) => { if (n > 0) log(`[cache] dropped ${n} superseded entries`); }, () => undefined);
      log(`[cache] cold: importer opened (${now() - t0} ms)`);
      return l.plan;
    },

    async units(progress = noProgress) {
      const r = await memo('units', (inner) => inner.units(progress));
      return r;
    },

    async convertUnit(id, progress) {
      const l = needLive();
      const key = entryKey(l, `unit/${id}`);
      const t0 = now();
      const [hit] = await l.store.getMany([key]);
      if (hit !== undefined) {
        const read = await readFiles(l, [hit as FilesEntry], skinCanon);
        if (read !== undefined) {
          log(`[cache] hit unit ${id} (${now() - t0} ms)`);
          return { files: read[0] as Map<string, Uint8Array>, diagnostics: (hit as FilesEntry).diagnostics };
        }
      }
      const inner = await innerOf(l, noProgress);
      const r = await inner.convertUnit(id, progress);
      const { entry, writes } = entryOf(l, r.files, skinCanon, r.diagnostics);
      if (!r.diagnostics.some((d) => d.severity === 'error')) store(l, [...writes, [key, entry]], `unit ${id}`);
      log(`[cache] miss unit ${id} (${now() - t0} ms)`);
      return { files: forPage(l, r.files, skinCanon, true), diagnostics: r.diagnostics };
    },

    async maps(progress = noProgress) {
      return memo<MapIndexV0>('maps', (inner) => inner.maps(progress));
    },

    async convertMap(id, progress) {
      const l = needLive();
      const key = entryKey(l, `map/${id}`);
      const t0 = now();
      const [hit] = await l.store.getMany([key]);
      if (hit !== undefined) {
        const read = await readFiles(l, [hit as FilesEntry], sameCanon);
        if (read !== undefined) {
          log(`[cache] hit map ${id} (${now() - t0} ms)`);
          progress('map', 1, 1);
          return { files: read[0] as Map<string, Uint8Array>, objectIds: (hit as FilesEntry).objectIds ?? [], diagnostics: (hit as FilesEntry).diagnostics };
        }
      }
      const inner = await innerOf(l, noProgress);
      const r = await inner.convertMap(id, progress);
      const { entry, writes } = entryOf(l, r.files, sameCanon, r.diagnostics, r.objectIds);
      if (!r.diagnostics.some((d) => d.severity === 'error')) store(l, [...writes, [key, entry]], `map ${id}`);
      log(`[cache] miss map ${id} (${now() - t0} ms)`);
      return { files: forPage(l, r.files, sameCanon, true), objectIds: r.objectIds, diagnostics: r.diagnostics };
    },

    async convertUnits(ids, progress) {
      const l = needLive();
      const t0 = now();
      const keys = ids.map((id) => entryKey(l, `units/${id}`));
      const hits = await l.store.getMany(keys);
      // every id with an entry whose blobs are all there is a hit; the rest are converted one by one, as an uncached load does
      const entries = hits.map((h) => (h === undefined ? undefined : (h as FilesEntry)));
      const present = entries.filter((e): e is FilesEntry => e !== undefined);
      const read = present.length === 0 ? [] : await readFiles(l, present, skinCanon);
      const parts: Map<string, Uint8Array>[] = [];
      const diagnostics: Diagnostic[] = [];
      let missed = 0;
      const missing: number[] = [];
      if (read === undefined) for (let i = 0; i < ids.length; i++) missing.push(i);
      else {
        let k = 0;
        for (let i = 0; i < ids.length; i++) {
          const e = entries[i];
          if (e === undefined) { missing.push(i); continue; }
          parts.push(read[k++] as Map<string, Uint8Array>);
          diagnostics.push(...e.diagnostics);
        }
      }
      for (const [n, i] of missing.entries()) {
        const id = ids[i] as string;
        progress('objects', n, missing.length);
        const inner = await innerOf(l, noProgress);
        const r = await inner.convertUnits([id], noProgress);
        const { entry, writes } = entryOf(l, r.files, skinCanon, r.diagnostics);
        if (!r.diagnostics.some((d) => d.severity === 'error')) store(l, [...writes, [keys[i] as string, entry]], `object ${id}`);
        parts.push(forPage(l, r.files, skinCanon, true));
        diagnostics.push(...r.diagnostics);
        missed++;
      }
      progress('objects', ids.length, ids.length);
      log(`[cache] objects: ${ids.length - missed} hit, ${missed} miss (${now() - t0} ms)`);
      return { files: merge(parts), diagnostics };
    },

    async audioCatalog() {
      return memo<AudioEventsV0 | null>('audioCatalog', (inner) => inner.audioCatalog());
    },

    async audioSample(path) {
      const l = needLive();
      const key = entryKey(l, `audioSample/${path}`);
      const [hit] = await l.store.getMany([key]);
      if (hit instanceof Uint8Array) return hit;
      const bytes = await (await innerOf(l, noProgress)).audioSample(path);
      if (bytes !== null) store(l, [[key, own(bytes)]], `sample ${path}`);
      return bytes === null ? null : bytes.slice();
    },

    async skinDoc(doc: SkinDocId, k?: string) {
      return memo<unknown | null>(`skinDoc/${doc}|${k ?? ''}`, (inner) => inner.skinDoc(doc, k));
    },

    async skinFile(path) {
      const l = needLive();
      const key = entryKey(l, `skinFile/${path}`);
      const [hit] = await l.store.getMany([key]);
      if (hit !== undefined) return (hit as { bytes: Uint8Array | null }).bytes;
      const bytes = await (await innerOf(l, noProgress)).skinFile(path);
      store(l, [[key, { bytes: bytes === null ? null : own(bytes) }]], `skin file ${path}`);
      return bytes === null ? null : bytes.slice();
    },
  };

  // With no cache for this open every call goes to the plain backend, unchanged.
  const via = (): ImportBackend => plain ?? cached;
  return {
    open: (zh, base, profile, progress, cache) => cached.open(zh, base, profile, progress, cache),
    units: (progress) => via().units(progress),
    convertUnit: (id, progress) => via().convertUnit(id, progress),
    maps: (progress) => via().maps(progress),
    convertMap: (id, progress) => via().convertMap(id, progress),
    convertUnits: (ids, progress) => via().convertUnits(ids, progress),
    audioCatalog: () => via().audioCatalog(),
    audioSample: (path) => via().audioSample(path),
    skinDoc: (doc, key) => via().skinDoc(doc, key),
    skinFile: (path) => via().skinFile(path),
  };
}
