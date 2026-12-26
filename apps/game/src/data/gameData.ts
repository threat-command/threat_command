// Zero Hour data for the game (plan 11.3): the same two paths as the viewer. `?dev-data=1` uses the dev data endpoint;
// otherwise a folder picker. Units are converted on demand by the viewer's import worker (read-only reuse, D8) and the
// ruleset is built in the rules worker. Everything is lazy: nothing runs until `open*` is called.
import { WorkerClient } from '@threat-command/client/worker/client';
import type { WorkerLike } from '@threat-command/client/worker/client';
import { WorkerUnitSource } from '@threat-command/client/data/unitSource';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { WorkerMapSource } from '@threat-command/client/data/mapSource';
import type { LoadedMap } from '@threat-command/client/data/mapSource';
import { MemoryPackSource } from '@threat-command/packs';
import type { AudioEventsV0, MapIndexV0 } from '@threat-command/packs';
import type { MapPackInput } from '@threat-command/sim';
import { mapPackInputOf } from './mapInput';
import { StoredGameData } from './storeGameData';
import { ZhCustomMaps, isCustomMapId, templatesOf, terrainPathsOf } from './zhCustomMaps';
import type { ContentStore } from '@threat-command/client/store/contentStore';
import type { PackLayout } from '@threat-command/client/content/contentSet';
import type { Diagnostic, SkinDocId } from '@threat-command/importer';
import type { DirectoryInput } from '@threat-command/client/data/directory';
import { pickDirectory } from '@threat-command/client/data/fsaDirectory';
import { probeDevData } from '@threat-command/client/data/httpDirectory';
import { devDataBase } from '@threat-command/client/data/serverInstall';
import type { RulesReply, UiDocs } from './rulesWorker';
import { setLookDataSource } from '@threat-command/client/look/lookData';
import { clearIdbCacheStore } from '@threat-command/client/cache/store';
import type { CacheRequest } from '@threat-command/client/cache/fingerprint';
import importerBuild from 'virtual:gen-importer-build';

/**
 * The load cache (docs/decisions.md, "Load cache") is on unless the URL says `?cache=off`; `?cache=reset` empties it first, so the load is cold.
 * `version` is the content hash of the importer, formats and packs source and of the cache code itself, computed by the dev server or the build.
 */
function cacheRequest(): CacheRequest | undefined {
  const mode = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('cache');
  return mode === 'off' ? undefined : { version: importerBuild };
}

export type RulesFiles = Record<string, { entries: unknown[] }>;

/** The viewer's map source, with the object conversion switchable (the headless-equivalent paths need no models). */
class SimMapSource extends WorkerMapSource {
  convertObjects = true;
  override async prepareObjects(ids: readonly string[], onProgress?: (text: string) => void): Promise<Diagnostic[]> {
    return this.convertObjects ? super.prepareObjects(ids, onProgress) : [];
  }
}

export class GameDataSource {
  private units: WorkerClient | null = null;
  private source: WorkerUnitSource | null = null;
  private maps: SimMapSource | null = null;
  private readonly loadedMaps = new Map<string, Promise<LoadedMap>>();
  /** The skin pack units and maps share: the import worker sends each file once, to whichever asked first. */
  private skinPack = new MemoryPackSource();
  private zh: DirectoryInput | null = null;
  private base: DirectoryInput | null = null;
  private readonly loaded = new Map<string, Promise<LoadedUnit>>();
  label = '';
  /** The player's stored install (docs/plans/two-paths.md 5.1): when set, every answer comes from the content store and no worker or importer is involved. */
  private stored: StoredGameData | null = null;
  /** The skin UI documents of the last `buildRules` (cameos, labels, atlas pages); null before it or when the install has none. */
  ui: UiDocs | null = null;

  static async probeDev(): Promise<boolean> {
    return (await probeDevData()) !== null;
  }

  async openDev(): Promise<void> {
    const probe = await probeDevData();
    if (!probe) throw new Error('dev data endpoint is not available (start the dev server with GEN_ZH_DATA set)');
    this.zh = { kind: 'http', baseUrl: devDataBase(location.origin, 'zh') };
    this.base = probe.base ? { kind: 'http', baseUrl: devDataBase(location.origin, 'base') } : null;
    this.label = 'Dev data (GEN_ZH_DATA)';
    await this.openUnits();
  }

  /** Plays from an install in a content store: no importer, no archives, no worker. */
  async openStore(store: ContentStore, root: string, label: string, layout: PackLayout): Promise<void> {
    this.units?.dispose();
    this.units = null;
    this.source = null;
    this.maps = null;
    this.stored = new StoredGameData(store, root, label, layout);
    this.label = label;
    await this.stored.open();
  }

  async openPicker(): Promise<void> {
    this.zh = { kind: 'fsa', handle: await pickDirectory() };
    this.base = null;
    this.label = 'Folder';
    await this.openUnits();
  }

  private async openUnits(): Promise<void> {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('cache') === 'reset') await clearIdbCacheStore();
    this.units?.dispose();
    this.loaded.clear();
    this.loadedMaps.clear();
    this.skinPack = new MemoryPackSource();
    const w = new Worker(new URL('../../../../packages/client/src/worker/importWorker.ts', import.meta.url), { type: 'module' });
    this.units = new WorkerClient(w as unknown as WorkerLike);
    // the ruleset builds in its own worker while this one opens: both read the same archives, and neither waits for the other
    this.rules = null;
    void this.startRules().catch(() => undefined);
    await this.units.open(this.zh as DirectoryInput, this.base, 'stock', undefined, cacheRequest());
    this.source = new WorkerUnitSource(this.label, this.units, this.skinPack);
    this.maps = new SimMapSource(this.label, this.units, this.skinPack);
    // Look milestone: the look subsystems read skin documents, generated files and the map's look through this source (look/lookData.ts)
    setLookDataSource({ skinDoc: (d, k) => this.skinDoc(d as SkinDocId, k), skinFile: (p) => this.skinFile(p), mapLook: async (id) => (await this.loadMap(id, true)).look });
    await this.source.units();
    performance.mark('gen:units');
  }

  /** The maps of the player's install (official ones, and any loose in its `Maps` folder) and the ones we produce, which are listed as custom. */
  async mapIndex(): Promise<MapIndexV0> {
    let index: MapIndexV0;
    if (this.stored) index = await this.stored.mapIndex();
    else if (this.maps) index = await this.maps.maps();
    else throw new Error('open the game data first');
    // a map of ours that cannot be offered (a page build without the map documents) leaves the install's own list as it was
    const custom = await this.customMaps.entries().catch((e: unknown) => { console.warn('[maps] our maps are not offered:', e); return []; });
    return { ...index, maps: [...index.maps, ...custom] };
  }

  private readonly customMaps = new ZhCustomMaps();
  private readonly loadedCustom = new Map<string, Promise<LoadedMap>>();

  /**
   * One of our maps (`custom.*`) in this install: compiled against the `zh` palette in the map worker, then given the terrain textures its slots name and, when it is to be drawn, the
   * models of the objects it places, all read from the install.
   */
  private loadCustom(id: string, objects: boolean, onProgress?: (text: string) => void): Promise<LoadedMap> {
    const key = `${id}|${objects ? 'full' : 'bare'}`;
    let p = this.loadedCustom.get(key);
    if (p === undefined) {
      p = (async (): Promise<LoadedMap> => {
        onProgress?.('Building the map...');
        const result = await this.customMaps.build(id);
        if (this.stored) return this.customMaps.loaded(id, result, this.stored.skinPack);
        const types = JSON.parse(new TextDecoder().decode((await this.skinFile('terrain/types.json')) ?? new Uint8Array())) as Parameters<typeof terrainPathsOf>[1];
        for (const path of terrainPathsOf(result, types)) {
          const bytes = await this.skinFile(path);
          if (bytes === null) throw new Error(`the install has no ${path}, which the map ${id} needs`);
          this.skinPack.set(path, bytes);
        }
        const diagnostics = objects && this.maps ? await this.maps.prepareObjects(templatesOf(result), onProgress) : [];
        return { ...this.customMaps.loaded(id, result, this.skinPack), diagnostics };
      })();
      this.loadedCustom.set(key, p);
      p.catch(() => this.loadedCustom.delete(key));
    }
    return p;
  }

  /**
   * One map, converted on first use. `objects: false` leaves the placed objects' models unconverted (the sim and the scenario
   * runner need only the terrain images); a later call with `objects: true` converts them.
   */
  loadMap(id: string, objects: boolean, onProgress?: (text: string) => void): Promise<LoadedMap> {
    if (isCustomMapId(id)) return this.loadCustom(id, objects, onProgress);
    if (this.stored) return this.stored.loadMap(id);
    const maps = this.maps;
    if (!maps) return Promise.reject(new Error('open the game data first'));
    // objects are converted only for a rendered map; a map first loaded without them must be loaded again to get them
    const key = `${id}|${objects ? 'full' : 'bare'}`;
    let p = this.loadedMaps.get(key);
    if (!p) {
      maps.convertObjects = objects;
      p = maps.load(id, onProgress);
      void p.then(() => performance.mark(`gen:map:${key}`), () => undefined);
      this.loadedMaps.set(key, p);
      p.catch(() => this.loadedMaps.delete(key));
    }
    return p;
  }

  /** A map as the sim wants it: the document plus the grey bytes of its height and cliff images. */
  simMap(loaded: LoadedMap): Promise<MapPackInput> {
    return mapPackInputOf(loaded);
  }

  /** The ruleset (gen.rules/1 files), built in its own worker; started by `openUnits`, so this usually returns a build already under way. */
  buildRules(): Promise<RulesFiles> {
    if (this.stored) { const s = this.stored; return s.buildRules().then((f) => { this.ui = s.ui; return f; }); }
    if (!this.zh) return Promise.reject(new Error('open the game data first'));
    return this.startRules();
  }

  private rules: Promise<RulesFiles> | null = null;

  private startRules(): Promise<RulesFiles> {
    if (this.rules) return this.rules;
    const p = this.runRules();
    void p.then(() => performance.mark('gen:rules'), () => undefined);
    this.rules = p;
    p.catch(() => { if (this.rules === p) this.rules = null; });
    return p;
  }

  private runRules(): Promise<RulesFiles> {
    const worker = new Worker(new URL('./rulesWorker.ts', import.meta.url), { type: 'module' });
    return new Promise((resolve, reject) => {
      // the worker closes itself after it has stored its result in the load cache; terminating it here would abort that write
      worker.addEventListener('message', (ev: MessageEvent<RulesReply>) => {
        if (ev.data.t === 'rules') { this.ui = ev.data.ui; resolve(ev.data.files); }
        else reject(new Error(ev.data.message));
      });
      worker.addEventListener('error', (ev) => { worker.terminate(); reject(new Error(ev.message)); });
      const cache = cacheRequest();
      worker.postMessage({ t: 'rules', zh: this.zh, base: this.base, profile: 'stock', ...(cache ? { cache } : {}) });
    });
  }

  /** Converts a unit on first use. A missing unit rejects; the caller keeps its stand-in art. */
  loadUnit(id: string): Promise<LoadedUnit> {
    if (this.stored) return this.stored.loadUnit(id);
    if (!this.source) return Promise.reject(new Error('open the game data first'));
    let p = this.loaded.get(id);
    if (!p) { p = this.source.load(id); this.loaded.set(id, p); p.catch(() => this.loaded.delete(id)); }
    return p;
  }

  /** The install's audio catalogue (`gen.audio/0`, samples left in the install), or null when it has none or the data is not open. */
  audioCatalog(): Promise<AudioEventsV0 | null> {
    if (this.stored) return this.stored.audioCatalog();
    return this.units === null ? Promise.resolve(null) : this.units.audioCatalog();
  }

  /** One catalogue sample (`audio/sounds/x.wav`) as a playable WAV; null when the install lacks it or cannot play it. */
  audioSample(path: string): Promise<Uint8Array | null> {
    if (this.stored) return this.stored.audioSample(path);
    return this.units === null ? Promise.resolve(null) : this.units.audioSample(path);
  }

  /** Look milestone: a skin document of the importer's registry (fx, environment, lod, ui layouts, schemes, fonts, music, audio links); null before the data is open or when it has none. */
  skinDoc(doc: SkinDocId, key?: string): Promise<unknown | null> {
    if (this.stored) return this.stored.skinDoc(doc, key);
    return this.units === null ? Promise.resolve(null) : this.units.skinDoc(doc, key);
  }

  /** Look milestone: a generated binary file of the skin pack (a texture, a music file) by its skin-pack-relative path; null when the install lacks it or the data is not open. */
  skinFile(path: string): Promise<Uint8Array | null> {
    if (this.stored) return this.stored.skinFile(path);
    return this.units === null ? Promise.resolve(null) : this.units.skinFile(path);
  }

  get isOpen(): boolean { return this.stored !== null ? this.stored.isOpen : this.source !== null; }
}
