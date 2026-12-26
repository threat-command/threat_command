// Where a game's data comes from (docs/plans/two-paths.md B11). The page asks a ContentSource for the ruleset, the maps and the art; it does not know whether they were converted from an
// install on the spot (`GameDataSource`, the Zero Hour importer: dev data or a folder picker) or are packs read as they are (`PackContentSource`: a game whose data is engine-native).
// A third kind, the durable install store, belongs to the original-path work (TP2) and implements this same interface.
import type { LoadedMap } from '@threat-command/client/data/mapSource';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import type { PackLayout } from '@threat-command/client/content/contentSet';
import { validateMapIndex, validateRulesFile } from '@threat-command/packs';
import type { AudioEventsV0, MapIndexV0 } from '@threat-command/packs';
import { validateSimMap } from '@threat-command/packs/sim';
import type { SimMapV0 } from '@threat-command/packs/sim';
import type { MapPackInput } from '@threat-command/sim';
import type { SkinDocId } from '@threat-command/importer';
import type { RulesFiles } from './gameData';
import type { UiDocs } from './rulesWorker';

/** The map a world is built on: a converted stock map, or an engine-native sim map document. */
export type SimMapInput = { readonly map: MapPackInput } | { readonly simMap: SimMapV0 };

export interface ContentSource {
  /** What the person sees as the source of the data (the folder, the dev data, the game's own packs). */
  readonly label: string;
  /** The names of the packs the data lives in. */
  readonly layout: PackLayout;
  /** True once the data can be asked for. */
  readonly isOpen: boolean;
  /** The skin UI documents of the last `buildRules`, or null when the game has none. */
  readonly ui: UiDocs | null;
  /** The ruleset as `gen.rules` files by kind. */
  buildRules(): Promise<RulesFiles>;
  /** The maps the game offers. */
  mapIndex(): Promise<MapIndexV0>;
  /** The map a sim world is built on. */
  mapForSim(id: string): Promise<SimMapInput>;
  /** A unit's art; rejects when the game has none (the caller keeps its stand-in). */
  loadUnit(id: string): Promise<LoadedUnit>;
  /** A map with its look and art, for rendering; rejects when the game has none. */
  loadMap(id: string, objects: boolean, onProgress?: (text: string) => void): Promise<LoadedMap>;
  audioCatalog(): Promise<AudioEventsV0 | null>;
  audioSample(path: string): Promise<Uint8Array | null>;
  skinDoc(doc: SkinDocId, key?: string): Promise<unknown | null>;
  skinFile(path: string): Promise<Uint8Array | null>;
}

/** Reads one file of the game's packs by its path from the packs root (`tn-rules/rules/objects.json`); rejects when it is not there. */
export type ReadPackFile = (path: string) => Promise<Uint8Array>;

/** A reader over HTTP: `baseUrl` is the directory the pack directories sit in (`/__gen/data/packs/`, or a static host's folder). */
export function httpPackReader(baseUrl: string, fetchImpl?: (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>): ReadPackFile {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const doFetch = fetchImpl ?? ((u: string) => (globalThis as unknown as { fetch(u: string): ReturnType<NonNullable<typeof fetchImpl>> }).fetch(u));
  return async (path) => {
    const res = await doFetch(base + path.split('/').map(encodeURIComponent).join('/'));
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
}

const RULE_KINDS = [
  'objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'specialPowers', 'skirmishAi',
] as const;

const dec = new TextDecoder();

/**
 * A game whose data is packs the engine reads as they are: the ruleset from `<rules pack>/rules/<kind>.json`, the maps from `<maps pack>/maps.json` and the sim maps it lists. It
 * converts nothing and needs no install, so it asks the player for nothing. A game with no art (the engine-native test game) has no models, sounds or skin documents: the page keeps
 * its stand-ins, as it does for any unit without art.
 */
export class PackContentSource implements ContentSource {
  readonly ui: UiDocs | null = null;
  private rules: Promise<RulesFiles> | null = null;

  constructor(readonly label: string, readonly layout: PackLayout, private readonly read: ReadPackFile) {}

  get isOpen(): boolean { return true; }

  private json<T>(path: string): Promise<T> {
    return this.read(path).then((b) => JSON.parse(dec.decode(b)) as T);
  }

  buildRules(): Promise<RulesFiles> {
    this.rules ??= this.loadRules();
    return this.rules;
  }

  private async loadRules(): Promise<RulesFiles> {
    const files: RulesFiles = {};
    for (const kind of RULE_KINDS) {
      let doc: { entries: unknown[] };
      try {
        doc = await this.json<{ entries: unknown[] }>(`${this.layout.rules}/rules/${kind}.json`);
      } catch (e) {
        if (kind === 'objects') throw new Error(`${this.label}: the ruleset has no objects.json (${e instanceof Error ? e.message : String(e)})`);
        continue; // every other kind is optional
      }
      const r = validateRulesFile(doc);
      if (!r.ok) throw new Error(`${this.label}: ${this.layout.rules}/rules/${kind}.json is invalid: ${r.errors.slice(0, 3).map((x) => `${x.path} ${x.message}`).join('; ')}`);
      files[kind] = doc;
    }
    return files;
  }

  async mapIndex(): Promise<MapIndexV0> {
    const doc = await this.json<unknown>(`${this.layout.maps}/maps.json`);
    const r = validateMapIndex(doc);
    if (!r.ok || r.value === undefined) throw new Error(`${this.label}: maps.json is invalid: ${r.errors.slice(0, 3).map((x) => `${x.path} ${x.message}`).join('; ')}`);
    return r.value;
  }

  async mapForSim(id: string): Promise<SimMapInput> {
    const entry = (await this.mapIndex()).maps.find((m) => m.id === id);
    if (entry === undefined) throw new Error(`${this.label}: no map "${id}" in ${this.layout.maps}/maps.json`);
    const doc = await this.json<unknown>(`${this.layout.maps}/${entry.path}`);
    const v = validateSimMap(doc);
    if (!v.ok || v.value === undefined) throw new Error(`${this.label}: ${entry.path} is not a valid sim map: ${v.errors.slice(0, 3).map((x) => `${x.path} ${x.message}`).join('; ')}`);
    return { simMap: v.value };
  }

  loadUnit(id: string): Promise<LoadedUnit> {
    return Promise.reject(new Error(`${this.label} has no art for ${id}`));
  }

  loadMap(id: string): Promise<LoadedMap> {
    return Promise.reject(new Error(`${this.label} has no rendered map for ${id}`));
  }

  audioCatalog(): Promise<AudioEventsV0 | null> { return Promise.resolve(null); }
  audioSample(_path: string): Promise<Uint8Array | null> { return Promise.resolve(null); }
  skinDoc(): Promise<unknown | null> { return Promise.resolve(null); }
  skinFile(): Promise<Uint8Array | null> { return Promise.resolve(null); }
}
