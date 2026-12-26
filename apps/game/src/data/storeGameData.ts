// Zero Hour data from the player's stored install (docs/plans/two-paths.md 5.1 step 6): the same answers `GameDataSource` gives from the importer, read from the pack tree in a
// content store. No worker, no archive and no importer: this file and what it imports never load `@threat-command/importer` (apps/game/tests/playPath.test.ts checks the import graph).
import type { AudioEventsV0, MapIndexV0, PackSource } from '@threat-command/packs';
import type { MapPackInput } from '@threat-command/sim';
import type { LoadedMap, MapSource } from '@threat-command/client/data/mapSource';
import type { LoadedUnit, UnitSource } from '@threat-command/client/data/unitSource';
import { StoreContent } from '@threat-command/client/store/storeData';
import type { StoredRulesFiles, StoredUiDocs } from '@threat-command/client/store/storeData';
import type { ContentStore } from '@threat-command/client/store/contentStore';
import { setLookDataSource } from '@threat-command/client/look/lookData';
import type { PackLayout } from '@threat-command/client/content/contentSet';
import type { SkinDocId } from '@threat-command/importer';
import type { ContentSource, SimMapInput } from './contentSource';
import { mapPackInputOf } from './mapInput';

/** The durable install store as a `ContentSource` (docs/plans/two-paths.md B11): the same interface a game of engine-native packs implements, read from the player's library. */
export class StoredGameData implements ContentSource {
  private readonly content: StoreContent;
  private source: UnitSource | null = null;
  private maps: MapSource | null = null;
  private readonly loadedUnits = new Map<string, Promise<LoadedUnit>>();
  private readonly loadedMaps = new Map<string, Promise<LoadedMap>>();
  private rules: Promise<{ files: StoredRulesFiles; ui: StoredUiDocs | null }> | null = null;
  ui: StoredUiDocs | null = null;

  constructor(store: ContentStore, root: string, readonly label: string, readonly layout: PackLayout) { this.content = new StoreContent(store, root, label, layout); }

  /** The skin pack of the stored install: its terrain textures and object models, read from the store as they are drawn. */
  get skinPack(): PackSource { return this.content.skinPack; }

  async open(): Promise<void> {
    this.source = await this.content.unitSource();
    this.maps = this.content.mapSource();
    // the look subsystems read skin documents, generated files and a map's look through this source (look/lookData.ts)
    setLookDataSource({
      skinDoc: (d, k) => this.content.skinDoc(d, k),
      skinFile: (p) => this.content.skinFile(p),
      mapLook: async (id) => (await this.loadMap(id)).look,
    });
    await this.source.units();
    performance.mark('gen:units');
  }

  mapIndex(): Promise<MapIndexV0> {
    if (this.maps === null) return Promise.reject(new Error('open the game data first'));
    return this.maps.maps();
  }

  /** The map a sim world is built on: its images and documents from the store. */
  async mapForSim(id: string): Promise<SimMapInput> { return { map: await this.simMap(await this.loadMap(id)) }; }

  loadMap(id: string, _objects?: boolean, _onProgress?: (text: string) => void): Promise<LoadedMap> {
    const maps = this.maps;
    if (maps === null) return Promise.reject(new Error('open the game data first'));
    let p = this.loadedMaps.get(id);
    if (p === undefined) {
      p = maps.load(id);
      void p.then(() => performance.mark(`gen:map:${id}`), () => undefined);
      this.loadedMaps.set(id, p);
      p.catch(() => this.loadedMaps.delete(id));
    }
    return p;
  }

  simMap(loaded: LoadedMap): Promise<MapPackInput> { return mapPackInputOf(loaded); }

  buildRules(): Promise<StoredRulesFiles> {
    this.rules ??= this.content.rules().then((r) => { this.ui = r.ui; performance.mark('gen:rules'); return r; });
    return this.rules.then((r) => r.files);
  }

  loadUnit(id: string): Promise<LoadedUnit> {
    if (this.source === null) return Promise.reject(new Error('open the game data first'));
    let p = this.loadedUnits.get(id);
    if (p === undefined) {
      p = this.source.load(id);
      this.loadedUnits.set(id, p);
      p.catch(() => this.loadedUnits.delete(id));
    }
    return p;
  }

  audioCatalog(): Promise<AudioEventsV0 | null> { return this.content.audioCatalog(); }
  audioSample(path: string): Promise<Uint8Array | null> { return this.content.audioSample(path); }
  skinDoc(doc: SkinDocId, key?: string): Promise<unknown | null> { return this.content.skinDoc(doc, key); }
  skinFile(path: string): Promise<Uint8Array | null> { return this.content.skinFile(path); }
  get isOpen(): boolean { return this.source !== null; }
}
