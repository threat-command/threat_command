// The play path's view of a stored install: everything the game reads, answered from the pack tree in a content store. This module (and everything it imports) never touches the
// importer; the page that plays from a store does not load the importer at all (docs/plans/two-paths.md 5.1 step 6, gate TP2). The pack tree is what the full conversion wrote:
//   <rules pack>/{units.json,rules/*.json}   <skin pack>/{bindings.json,visual-states,models,anims,textures,terrain,audio,fx,ui,strings,...}   <maps pack>/{maps.json,maps/<slug>/...}
// The pack directory names are the game manifest's (`PackLayout`), never literals here.
import {
  validateMap, validateMapIndex, validateMapLook, validateBindings, validateUnits, formatIssues, PackNotFoundError,
} from '@threat-command/packs';
import type { AudioEventsV0, MapIndexV0, MapLookV0, MapV0, PackSource, SkinBindingsV0, UiCameosV0, UiImagesV0, UiStringsV0, UnitsFileV0, ValidationResult } from '@threat-command/packs';
import { PackUnitSource } from '../data/unitSource';
import type { UnitSource } from '../data/unitSource';
import type { LoadedMap, MapSource } from '../data/mapSource';
import type { PackLayout } from '../content/contentSet';
import { StorePackSource } from './contentStore';
import type { ContentStore } from './contentStore';

/**
 * Where each skin document of the importer's registry lives in the skin pack. A copy of `SKIN_DOCS[id].pathOf` (the play path may not import the importer);
 * packages/client/tests/store/storeData.test.ts compares the two so they cannot drift.
 */
export const SKIN_DOC_PATHS: Readonly<Record<string, (key?: string) => string>> = {
  particles: () => 'fx/particles.json',
  fxLists: () => 'fx/fxlists.json',
  damageFx: () => 'fx/damage.json',
  objectFx: () => 'fx/objects.json',
  environment: () => 'environment.json',
  lod: () => 'lod.json',
  uiLayout: (key) => `ui/layouts/${key ?? ''}.json`,
  uiSchemes: () => 'ui/schemes.json',
  uiFonts: () => 'ui/fonts.json',
  music: () => 'audio/music.json',
  audioLinks: () => 'audio/links.json',
};

/** The skin UI documents of the ruleset build (cameos, labels, atlas pages): the same shape `apps/game/src/data/rulesWorker.ts` returns. */
export interface StoredUiDocs { images: UiImagesV0; cameos: UiCameosV0; strings: UiStringsV0; atlases: Record<string, Uint8Array> }
export type StoredRulesFiles = Record<string, { entries: unknown[] }>;

const dec = new TextDecoder();

function checked<T>(what: string, r: ValidationResult<T>): T {
  if (!r.ok || r.value === undefined) throw new Error(`${what} is invalid: ${formatIssues(r.errors).split('\n').slice(0, 5).join('; ')}`);
  return r.value;
}

export class StoreContent {
  readonly rulesPack: PackSource;
  readonly skinPack: PackSource;
  readonly mapsPack: PackSource;
  /** `root` is the install's folder in the store, with a trailing '/'. */
  constructor(readonly store: ContentStore, readonly root: string, readonly label: string, readonly layout: PackLayout) {
    this.rulesPack = new StorePackSource(store, `${root}${layout.rules}/`);
    this.skinPack = new StorePackSource(store, `${root}${layout.skin}/`);
    this.mapsPack = new StorePackSource(store, `${root}${layout.maps}/`);
  }

  private async json(pack: PackSource, path: string): Promise<unknown | null> {
    try { return JSON.parse(dec.decode(await pack.read(path))); } catch (e) { if (e instanceof PackNotFoundError) return null; throw e; }
  }

  /** The unit list with its skin bindings, as a `UnitSource` whose files are read from the store as they are drawn. */
  async unitSource(): Promise<UnitSource> {
    const units = await this.json(this.rulesPack, 'units.json');
    const bindings = await this.json(this.skinPack, 'bindings.json');
    if (units === null || bindings === null) throw new Error('the stored install has no units.json or bindings.json');
    return new PackUnitSource(this.label, checked('units.json', validateUnits(units)), checked('bindings.json', validateBindings(bindings)), this.skinPack);
  }

  async mapIndex(): Promise<MapIndexV0> {
    const v = await this.json(this.mapsPack, 'maps.json');
    if (v === null) throw new Error('the stored install has no maps.json');
    return checked('maps.json', validateMapIndex(v));
  }

  /** The ruleset files and the skin UI documents. */
  async rules(): Promise<{ files: StoredRulesFiles; ui: StoredUiDocs | null }> {
    const files: StoredRulesFiles = {};
    for (const e of await this.store.list(`${this.root}${this.layout.rules}/rules`)) {
      const m = /^([a-zA-Z]+)\.json$/.exec(e.name);
      if (e.kind === 'file' && m !== null) files[m[1] as string] = (await this.json(this.rulesPack, `rules/${e.name}`)) as { entries: unknown[] };
    }
    const images = (await this.json(this.skinPack, 'ui/images.json')) as UiImagesV0 | null;
    const cameos = (await this.json(this.skinPack, 'ui/cameos.json')) as UiCameosV0 | null;
    const strings = (await this.json(this.skinPack, 'strings/en.json')) as UiStringsV0 | null;
    let ui: StoredUiDocs | null = null;
    if (images !== null && cameos !== null && strings !== null) {
      const atlases: Record<string, Uint8Array> = {};
      for (const e of await this.store.list(`${this.root}${this.layout.skin}/ui/atlas`)) {
        const m = /^([a-z0-9_]+)\.png$/.exec(e.name);
        if (e.kind === 'file' && m !== null) atlases[m[1] as string] = await this.skinPack.read(`ui/atlas/${e.name}`);
      }
      ui = { images, cameos, strings, atlases };
    }
    return { files, ui };
  }

  async audioCatalog(): Promise<AudioEventsV0 | null> { return (await this.json(this.skinPack, 'audio/events.json')) as AudioEventsV0 | null; }

  /** One catalogue sample (`audio/sounds/x.wav`), stored as a playable WAV; null when the install lacks it. */
  async audioSample(path: string): Promise<Uint8Array | null> { return this.file(path); }

  async skinDoc(doc: string, key?: string): Promise<unknown | null> {
    const at = SKIN_DOC_PATHS[doc];
    if (at === undefined) throw new Error(`no skin document "${doc}"`);
    if (doc === 'uiLayout' && key === undefined) return null;
    return this.json(this.skinPack, at(key));
  }

  /** A generated binary file of the skin pack by its skin-pack-relative path (a texture, a music file, a model); null when the install lacks it. */
  async skinFile(path: string): Promise<Uint8Array | null> {
    if (path.startsWith('/') || path.includes('..')) return null;
    return this.file(path);
  }

  private async file(path: string): Promise<Uint8Array | null> {
    try { return await this.skinPack.read(path); } catch (e) { if (e instanceof PackNotFoundError) return null; throw e; }
  }

  /** The maps as the game's map list wants them. */
  mapSource(): MapSource {
    return {
      label: this.label,
      maps: () => this.mapIndex(),
      load: (id) => this.loadMap(id),
    };
  }

  /** One map: its logic and look documents, with the map pack and the shared skin pack that hold its images, terrain, objects and models. Nothing is converted. */
  async loadMap(id: string): Promise<LoadedMap> {
    const entry = (await this.mapIndex()).maps.find((m) => m.id === id);
    if (entry === undefined) throw new Error(`the stored install has no map ${id}`);
    const dir = entry.path.slice(0, entry.path.length - 'map.json'.length);
    const map = checked<MapV0>(`${dir}map.json`, validateMap(await this.json(this.mapsPack, `${dir}map.json`)));
    const look = checked<MapLookV0>(`${dir}look.json`, validateMapLook(await this.json(this.mapsPack, `${dir}look.json`)));
    return { id, map, look, mapPack: this.mapsPack, skinPack: this.skinPack, diagnostics: [] };
  }
}

export type { SkinBindingsV0, UnitsFileV0 };
