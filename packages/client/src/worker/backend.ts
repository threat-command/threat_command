// The seam between the worker and the importer: opens the game data, lists the units and converts one unit
// on demand. Runs inside the import worker; the page only ever sees packs (plan section 4.1).
import { localName } from '../content/ids';
import {
  ZERO_HOUR_PACK_LAYOUT, buildAudio, buildBindings, buildUnits, convertMap as importerConvertMap, convertUnit, findBaseDirectory, hasAudioIni, listMaps as importerListMaps, openGameData, planLoadOrder, readAudioSample,
  ConversionSession, buildSkinDoc, readSkinFile, loadText,
} from '@threat-command/importer';
import type { ConvertMapFn, DataDirectory, Diagnostic, GameData, ListMapsFn, LoadPlan, SkinDocId } from '@threat-command/importer';
import type { AudioEventsV0, MapIndexV0, SkinBindingsV0, UnitsFileV0 } from '@threat-command/packs';
import { directoryFromInput } from '../data/directory';
import type { CacheRequest } from '../cache/fingerprint';
import type { DirectoryInput } from './protocol';

export type ProgressFn = (phase: string, done: number, total: number) => void;

export interface ImportBackend {
  /** `cache` asks for the load cache (src/cache): honoured by the cached backend, ignored by the plain one. */
  open(zh: DirectoryInput, base: DirectoryInput | null, profile: 'stock' | 'installed', progress?: ProgressFn, cache?: CacheRequest): Promise<LoadPlan>;
  units(progress?: ProgressFn): Promise<{ units: UnitsFileV0; bindings: SkinBindingsV0 }>;
  /** Files are keyed by SKIN-pack-relative path. Files the page already received are not sent again. */
  convertUnit(id: string, progress: ProgressFn): Promise<{ files: Map<string, Uint8Array>; diagnostics: Diagnostic[] }>;
  /** The maps the install offers (official skirmish maps), for the Maps list. */
  maps(progress?: ProgressFn): Promise<MapIndexV0>;
  /** One map. Files are PACK-qualified by the importer's pack names ('<maps pack>/maps/<slug>/map.json', '<skin pack>/terrain/<key>.png'); skin files the page already has are left out. */
  convertMap(id: string, progress: ProgressFn): Promise<{ files: Map<string, Uint8Array>; objectIds: string[]; diagnostics: Diagnostic[] }>;
  /** Several objects at once (the objects a map places). Files are SKIN-pack-relative, as for convertUnit. A failing id becomes an error diagnostic, not a failure. */
  convertUnits(ids: readonly string[], progress: ProgressFn): Promise<{ files: Map<string, Uint8Array>; diagnostics: Diagnostic[] }>;
  /** The audio catalogue of the install with its samples left in place; null when the install has no sound INIs. */
  audioCatalog(): Promise<AudioEventsV0 | null>;
  /** One sample of the catalogue as a playable 16-bit WAV (`audio/sounds/x.wav`), or null when the install lacks it or it cannot be played. */
  audioSample(path: string): Promise<Uint8Array | null>;
  /** Look milestone: one skin document of the importer's registry (`key` for a keyed one); null when it has none. A builder that has nothing yet returns an empty valid document. */
  skinDoc(doc: SkinDocId, key?: string): Promise<unknown | null>;
  /** Look milestone: a generated binary file of the skin pack (`textures/x.png`, `audio/music/x.mp3`) by its skin-pack-relative path; null when the install lacks it. */
  skinFile(path: string): Promise<Uint8Array | null>;
}

/** The importer entry points the backend calls for maps; replaceable so the backend can be tested before the importer's map code exists. */
export interface MapImporterDeps { listMaps: ListMapsFn; convertMap: ConvertMapFn }
const SKIN_PREFIX = `${ZERO_HOUR_PACK_LAYOUT.skin}/`;

/** Counts archive opens against the number of .big files listed, so opening can report "n of m". */
function reportingDirectory(dir: DataDirectory, tally: { done: number; total: number }, report: () => void): DataDirectory {
  return {
    name: dir.name,
    list: () => dir.list(),
    async openFile(name) {
      const source = await dir.openFile(name);
      if (name.toLowerCase().endsWith('.big')) {
        tally.done = Math.min(tally.done + 1, tally.total);
        report();
      }
      return source;
    },
    async openDirectory(name) {
      return reportingDirectory(await dir.openDirectory(name), tally, report);
    },
  };
}

export interface BackendOptions {
  /**
   * Complete results: every call returns ALL the files it needs (nothing is left out because an earlier call sent it) and the session keeps
   * converted bytes, so a second call for a shared texture is free. The load cache wraps this mode and does its own sent-bookkeeping.
   * Callers must copy bytes before transferring them (the session still holds them).
   */
  complete?: boolean;
}

export function createImporterBackend(mapDeps: MapImporterDeps = { listMaps: importerListMaps, convertMap: importerConvertMap }, options: BackendOptions = {}): ImportBackend {
  const complete = options.complete === true;
  let data: GameData | null = null;
  let session: ConversionSession | null = null;
  /** skin-pack paths already sent to the page (the page keeps them in its in-memory pack) */
  let sent = new Set<string>();

  const need = (): { data: GameData; session: ConversionSession } => {
    if (!data || !session) throw new Error('open a data folder first');
    return { data, session };
  };

  return {
    async open(zhInput, baseInput, profile, progress = () => undefined) {
      data = null;
      session = null;
      sent = new Set();

      const tally = { done: 0, total: 0 };
      const report = (): void => progress('Opening archives', tally.done, tally.total);
      const zhRaw = directoryFromInput(zhInput);
      // The Generals base game lives in a subfolder of the Zero Hour folder on a normal install.
      const baseRaw = baseInput ? directoryFromInput(baseInput) : await findBaseDirectory(zhRaw);
      const names = async (d: DataDirectory | null): Promise<string[]> => (d ? (await d.list()).filter((e) => e.kind === 'file').map((e) => e.name) : []);
      tally.total = planLoadOrder(await names(zhRaw), await names(baseRaw), { profile }).archives.length;
      progress('Opening archives', 0, tally.total);

      const opened = await openGameData(reportingDirectory(zhRaw, tally, report), baseRaw ? reportingDirectory(baseRaw, tally, report) : null, { profile });
      progress('Opening archives', tally.total, tally.total);
      data = opened;
      // Bytes are not kept here: they go to the page, and `sent` remembers what it already has.
      session = new ConversionSession(opened, { retainBytes: complete });
      return opened.plan;
    },

    async units(progress = () => undefined) {
      const { session: s } = need();
      progress('Reading object definitions', 0, 1);
      const catalog = await s.catalog();
      progress('Building the unit list', 0, 1);
      const built = buildUnits(catalog);
      progress('Building the unit list', 1, 1);
      return { units: built.file, bindings: buildBindings(built.file.units.map((u) => u.id)) };
    },

    async convertUnit(id, progress) {
      const { data: d, session: s } = need();
      const t0 = Date.now();
      const result = await convertUnit(d, id, { session: s, skip: complete ? new Set() : sent, progress });
      if (!complete) for (const path of result.files.keys()) if (!path.startsWith('visual-states/')) sent.add(path);
      console.log(`[import] ${id}: ${result.files.size} files, ${result.diagnostics.length} diagnostics, ${Date.now() - t0} ms`);
      return { files: result.files, diagnostics: result.diagnostics };
    },

    async maps(progress = () => undefined) {
      const { data: d, session: s } = need();
      progress('Listing maps', 0, 1);
      const catalog = await s.catalog();
      const listing = await mapDeps.listMaps(d.vfs, catalog.text, { scope: 'official' });
      progress('Listing maps', 1, 1);
      const maps = listing.maps.map((m) => ({
        id: m.id, label: m.label, path: `maps/${localName(m.id)}/map.json`, official: m.official, skirmish: m.skirmish, players: m.players,
        size: [m.size[0], m.size[1]] as [number, number],
      }));
      maps.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      return { schema: 'gen.maps/0' as const, maps };
    },

    async convertMap(id, progress) {
      const { data: d, session: s } = need();
      const t0 = Date.now();
      progress('map', 0, 1);
      const skip = new Set(complete ? [] : [...sent].map((p) => SKIN_PREFIX + p));
      const result = await mapDeps.convertMap(d, id, { session: s, skip });
      if (!complete) for (const path of result.files.keys()) if (path.startsWith(SKIN_PREFIX) && !path.startsWith(SKIN_PREFIX + 'visual-states/')) sent.add(path.slice(SKIN_PREFIX.length));
      progress('map', 1, 1);
      console.log(`[import] map ${id}: ${result.files.size} files, ${result.objectIds.length} object ids, ${result.diagnostics.length} diagnostics, ${Date.now() - t0} ms`);
      return { files: result.files, objectIds: result.objectIds, diagnostics: result.diagnostics };
    },

    async convertUnits(ids, progress) {
      const { data: d, session: s } = need();
      const files = new Map<string, Uint8Array>();
      const diagnostics: Diagnostic[] = [];
      const t0 = Date.now();
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i] as string;
        progress('objects', i, ids.length);
        try {
          const r = await convertUnit(d, id, { session: s, skip: complete ? new Set() : sent });
          for (const [path, bytes] of r.files) {
            files.set(path, bytes);
            if (!complete && !path.startsWith('visual-states/')) sent.add(path);
          }
          diagnostics.push(...r.diagnostics.filter((x) => x.severity !== 'info'));
        } catch (e) {
          diagnostics.push({ severity: 'error', code: 'convert-failed', message: `${id}: ${e instanceof Error ? e.message : String(e)}` });
        }
      }
      progress('objects', ids.length, ids.length);
      console.log(`[import] ${ids.length} objects: ${files.size} files, ${diagnostics.length} diagnostics, ${Date.now() - t0} ms`);
      return { files, diagnostics };
    },

    async audioCatalog() {
      const { data: d } = need();
      if (!hasAudioIni(d.vfs)) return null;
      return (await buildAudio(d.vfs, d.language, async () => undefined, { deferSamples: true })).events;
    },

    async audioSample(path) {
      const { data: d } = need();
      return readAudioSample(d.vfs, d.language, path);
    },

    async skinDoc(doc, key) {
      const { data: d, session: s } = need();
      return buildSkinDoc({ data: d, session: s, text: await loadText(d.vfs, d.language) }, doc, key);
    },

    async skinFile(path) {
      const { data: d, session: s } = need();
      return readSkinFile({ data: d, session: s, text: null }, path);
    },
  };
}
