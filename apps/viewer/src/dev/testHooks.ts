// Browser-QA hooks (milestone-1.md section 5.8, milestone-3.md 6.6). Installed only when import.meta.env.DEV.
// Everything here reads or drives the same objects the UI uses; there is no second code path.
import type { AnimationModeV0, MapIndexEntryV0, UnitV0 } from '@threat-command/packs';
import type { App } from '../ui/app';
import type { UnitSnapshot } from '../render/unitView';
import type { MapSnapshot } from '../map/mapView';
import type { CompareCamera, CompareReport } from '../compare/compareView';
import type { PairRequest } from '../compare/compareController';
import { buildSyntheticMap } from './syntheticMap';

/** UnitSnapshot plus `id` (the unit loaded) and `variationOf` (its build parent, else null). `unitId` is kept equal to `id`. */
export type GenSnapshot = UnitSnapshot & { id: string | null; variationOf: string | null };

export interface MapHooks {
  list(): MapIndexEntryV0[];
  /** Loads a map by id (switching to Maps mode) and resolves with its snapshot. `cam`: overview, game, start1..start8. */
  load(id: string, cam?: string): Promise<MapSnapshot>;
  snapshot(): MapSnapshot;
  setCamera(preset: string): MapSnapshot;
  /** RGBA of one rendered canvas pixel (CSS pixel coordinates, origin top-left). */
  pixel(x: number, y: number): Promise<[number, number, number, number]>;
  /** Terrain height at an EA position. */
  ground(x: number, y: number): number;
  /** A synthetic map placing real, converted objects (needs a data source): `count` placements rotated over `ids`. */
  loadObjects(ids: string[], opts?: { count?: number; cam?: string; layout?: 'random' | 'grid' }): Promise<MapSnapshot>;
  /** The built-in synthetic map with `count` placements of the 5 synthetic objects. */
  loadSynthetic(count?: number, cam?: string): Promise<MapSnapshot>;
}

export interface CompareHooks {
  /** Opens the Zero Hour dev data (left) and the packs (right, merged list), enters Compare and shows the first pair. */
  open(packUrls: string[]): Promise<CompareReport & { errors: string[] }>;
  /** A preset by name ('Sabre', 'Sabre vs Crusader', either unit id) or a free pair of unit ids. Missing units are reported in `errors`, not thrown. */
  pair(spec: string | PairRequest): Promise<CompareStats>;
  setSameSize(on: boolean): CompareStats;
  camera(kind: CompareCamera): { alpha: number; beta: number; radius: number; fov: number; fovMode: number };
  stats(): CompareStats;
  /** Where each model's current world box lands on screen, as fractions of the render size (inside the viewport = within 0..1). */
  fit(): ReturnType<App['compare']['view']['viewportFit']>;
}

/** Both sides' statistics and measured sizes, the applied scale, and every problem seen. */
export type CompareStats = CompareReport;

export interface GenHooks {
  ready: Promise<void>;
  units(): UnitV0[];
  load(id: string): Promise<GenSnapshot>;
  selectState(partKey: string, index: number): Promise<GenSnapshot>;
  selectAnimation(index: number, partKey?: string): Promise<GenSnapshot>;
  snapshot(): GenSnapshot;
  // extras for QA
  play(): void;
  pause(): void;
  seek(partKey: string, seconds: number): GenSnapshot;
  setMode(mode: AnimationModeV0 | null): Promise<GenSnapshot>;
  worldPosition(partKey: string, nodeName: string): [number, number, number] | null;
  nodeScale(partKey: string, nodeName: string): [number, number, number] | null;
  errors(): string[];
  /** House colour as '#rrggbb' (null restores the authored look); resolves when the materials are updated. */
  setHouseColor(hex: string | null): Promise<void>;
  /** RGBA of the texel (x, y) of a part's current house-colour texture, read back from the GPU. */
  teamTexel(partKey: string, x: number, y: number): Promise<{ rgba: [number, number, number, number]; name: string; width: number; height: number } | null>;
  houseColorStats(): { recolouredTextures: number; cacheHits: number; failures: string[] };
  /** RGBA of one rendered canvas pixel (CSS pixel coordinates, origin top-left). */
  pixel(x: number, y: number): Promise<[number, number, number, number]>;
  /** Switches Units | Maps. */
  mode(mode?: 'units' | 'maps' | 'compare'): Promise<'units' | 'maps' | 'compare'>;
  map: MapHooks;
  compare: CompareHooks;
}

declare global { interface Window { __gen?: GenHooks } }

export function installTestHooks(app: App, ready: Promise<void>): void {
  const snap = (): GenSnapshot => {
    const s = app.view.snapshot();
    const cur = app.current();
    return { ...s, id: s.unitId, variationOf: s.unitId !== null && cur?.id === s.unitId ? cur.variationOf : null, errors: [...s.errors, ...app.errors] };
  };
  const firstPart = (): string => {
    const k = app.view.partDefs[0]?.key;
    if (!k) throw new Error('no unit loaded');
    return k;
  };
  const stats = (): CompareStats => { const r = app.compare.report(); return { ...r, errors: [...app.compare.allErrors(), ...app.errors] }; };
  const pixel = (x: number, y: number): Promise<[number, number, number, number]> => app.mapView.pixel(x, y);
  window.__gen = {
    ready,
    units: () => app.unitList()?.units ?? [],
    async load(id) { await app.loadUnit(id); return snap(); },
    async selectState(partKey, index) { await app.view.selectState(partKey, index); return snap(); },
    async selectAnimation(index, partKey) { await app.view.selectAnimation(partKey ?? firstPart(), index); return snap(); },
    snapshot: snap,
    play: () => app.view.play(),
    pause: () => app.view.pause(),
    seek(partKey, seconds) { app.view.seek(partKey, seconds); return snap(); },
    async setMode(mode) { await app.view.setModeOverride(mode); return snap(); },
    worldPosition: (partKey, nodeName) => app.view.worldPosition(partKey, nodeName),
    nodeScale: (partKey, nodeName) => app.view.nodeScale(partKey, nodeName),
    errors: () => snap().errors,
    setHouseColor: (hex) => app.view.setTeamColor(hex),
    teamTexel: (partKey, x, y) => app.view.teamTexel(partKey, x, y),
    houseColorStats: () => ({ ...app.view.colorStats, failures: [...app.view.colorStats.failures] }),
    pixel,
    async mode(mode) { if (mode) await app.setMode(mode); return app.currentMode(); },
    compare: {
      async open(packUrls) { await app.openCompare(packUrls); return stats(); },
      async pair(spec) { await app.compare.pair(spec); return stats(); },
      setSameSize(on) { app.compare.view.setSameSize(on); return stats(); },
      camera(kind) {
        app.compare.view.camera(kind);
        const c = app.vs.camera;
        return { alpha: c.alpha, beta: c.beta, radius: c.radius, fov: c.fov, fovMode: c.fovMode };
      },
      stats,
      fit: () => app.compare.view.viewportFit(),
    },
    map: {
      list: () => [...app.mapEntries()],
      async load(id, cam = 'overview') { return app.loadMap(id, cam); },
      snapshot: () => app.mapView.snapshot(),
      setCamera(preset) { app.mapView.setCamera(preset); return app.mapView.snapshot(); },
      pixel,
      ground: (x, y) => app.mapView.groundAt(x, y),
      async loadObjects(ids, opts = {}) {
        const worker = app.workerMapSource;
        if (!worker) throw new Error('loadObjects needs a data source (open the dev data first)');
        const diagnostics = await worker.prepareObjects(ids);
        const loaded = await buildSyntheticMap('synthetic.objects', { count: opts.count ?? ids.length, objects: ids, skinPack: worker.skinPack, layout: opts.layout ?? 'grid' });
        loaded.diagnostics.push(...diagnostics);
        return app.showMap(loaded, opts.cam ?? 'overview');
      },
      async loadSynthetic(count = 1000, cam = 'overview') { return app.showMap(await buildSyntheticMap('synthetic.1000', count), cam); },
    },
  };
}
