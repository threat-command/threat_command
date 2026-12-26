// A ContentSource whose maps are generated or compiled by @threat-command/mapkit (docs/plans/maps-2050.md MK-4, on TP3's `ContentSource`). The page asks it for the map index, the map a sim
// world is built on and the map to render, exactly as it asks `GameDataSource` or `PackContentSource`; it does not know the maps were made in a worker a moment ago.
// The ruleset, units and sounds are not its business: the game the maps are for brings those (the fixture kit in the sim worker, for the 2050 placeholder).
import type { LoadedMap } from '@threat-command/client/data/mapSource';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import type { PackLayout } from '@threat-command/client/content/contentSet';
import { MemoryPackSource } from '@threat-command/packs';
import type { AudioEventsV0, MapIndexV0, PackSource } from '@threat-command/packs';
import type { MapPackInput } from '@threat-command/sim';
import type { SkinDocId } from '@threat-command/importer';
import type { RulesFiles } from './gameData';
import type { UiDocs } from './rulesWorker';
import type { SimMapInput } from './contentSource';
import type { ContentSource } from './contentSource';
import type { GeneratedMapResult } from '../maps/protocol';
import { readSkinDoc } from './skinDocPaths';

export class GeneratedMapsSource implements ContentSource {
  readonly ui: UiDocs | null = null;
  private readonly maps = new Map<string, { result: GeneratedMapResult; pack: MemoryPackSource }>();

  /** `skin` is the pack the maps' terrain textures are read from (`terrain/types.json` and the images it names). */
  constructor(readonly label: string, readonly layout: PackLayout, private readonly skin: PackSource) {}

  get isOpen(): boolean { return true; }

  /** Takes a map the worker made; its id is the key everything else asks for. */
  add(result: GeneratedMapResult): string {
    this.maps.set(result.id, { result, pack: new MemoryPackSource(result.files) });
    return result.id;
  }

  resultOf(id: string): GeneratedMapResult {
    const m = this.maps.get(id);
    if (m === undefined) throw new Error(`${this.label}: no map "${id}" (it has ${[...this.maps.keys()].join(', ') || 'none'})`);
    return m.result;
  }

  buildRules(): Promise<RulesFiles> {
    return Promise.reject(new Error(`${this.label} brings maps only: the ruleset comes from the game they are played with`));
  }

  async mapIndex(): Promise<MapIndexV0> {
    const maps = [...this.maps.values()].map(({ result: r }) => ({
      id: r.id, label: r.map.label, path: `maps/${r.id}/map.json`, official: false, skirmish: true, players: r.map.startPositions.length,
      size: [(r.map.boundaries[0] as [number, number])[0] * 10, (r.map.boundaries[0] as [number, number])[1] * 10] as [number, number],
    }));
    maps.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { schema: 'gen.maps/0', maps };
  }

  async mapForSim(id: string): Promise<SimMapInput> {
    const r = this.resultOf(id);
    // the bridges of a generated map are sized by its roads.json (the compiled pack carries the template the generator named): without it the sim would leave them out and a river would be a wall
    const roadsFile = r.files['roads.json'];
    const roads = roadsFile === undefined ? undefined : (JSON.parse(new TextDecoder().decode(roadsFile)) as MapPackInput['roads']);
    const input: MapPackInput = { map: r.map, heights: r.heights, cliffs: r.cliffs, ...(roads === undefined ? {} : { roads }) };
    return { map: input };
  }

  loadUnit(id: string): Promise<LoadedUnit> {
    return Promise.reject(new Error(`${this.label} has no art for ${id}`));
  }

  async loadMap(id: string): Promise<LoadedMap> {
    const m = this.maps.get(id);
    if (m === undefined) throw new Error(`${this.label}: no map "${id}"`);
    return { id, map: m.result.map, look: m.result.look as unknown as LoadedMap['look'], mapPack: m.pack, skinPack: this.skin, diagnostics: [] };
  }

  audioCatalog(): Promise<AudioEventsV0 | null> { return Promise.resolve(null); }
  audioSample(): Promise<Uint8Array | null> { return Promise.resolve(null); }
  /** The look documents of the skin pack this source was given (the engine-generic pack has the FX, environment and water documents); null for one it lacks. */
  skinDoc(doc: SkinDocId, key?: string): Promise<unknown | null> { return readSkinDoc(this.skin, doc, key); }
  async skinFile(path: string): Promise<Uint8Array | null> {
    return (await this.skin.has(path)) ? this.skin.read(path) : null;
  }
}
