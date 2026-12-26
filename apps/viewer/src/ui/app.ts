import { HttpPackSource, MemoryPackSource, type MapIndexEntryV0, type UnitsFileV0 } from '@threat-command/packs';
import { directoryFromInput, type DirectoryInput } from '@threat-command/client/data/directory';
import { pickDirectory } from '@threat-command/client/data/fsaDirectory';
import { probeDevData } from '@threat-command/client/data/httpDirectory';
import { MemoryMapSource, WorkerMapSource, type LoadedMap, type MapSource } from '@threat-command/client/data/mapSource';
import { MergedUnitSource, PackUnitSource, WorkerUnitSource, openPackSource, type LoadedUnit, type UnitSource } from '@threat-command/client/data/unitSource';
import { CompareController } from '../compare/compareController';
import { buildStubPack } from '../dev/stubPack';
import { buildSyntheticMap, SYNTHETIC_INDEX } from '../dev/syntheticMap';
import { MapView, type MapSnapshot } from '../map/mapView';
import { ViewerScene } from '../render/scene';
import { UnitView } from '../render/unitView';
import { chooseLoad, countUnits, describeCounts, displayLabel, indexUnits, variationOptions, variationsOf, type LoadChoice, type UnitIndex } from '@threat-command/client/render/variations';
import { WorkerClient, type WorkerLike } from '@threat-command/client/worker/client';
import { clear, h } from './dom';
import { Inspector, type VariationPicker } from './inspector';
import { MapList } from './mapList';
import { UnitList } from './unitList';

const PAIR_FIRST = 'Sabre vs Crusader';

export type AppMode = 'units' | 'maps' | 'compare';

/** Owns the data source, the unit list, the 3D view and the inspector; also the surface the test hooks drive. */
export class App {
  readonly vs: ViewerScene;
  readonly view: UnitView;
  readonly list: UnitList;
  readonly inspector: Inspector;
  readonly mapView: MapView;
  readonly mapList: MapList;
  readonly compare: CompareController;
  private zhState: { source: UnitSource; file: UnitsFileV0 } | null = null;
  private packState: { source: UnitSource; file: UnitsFileV0 } | null = null;
  private mode: AppMode = 'units';
  private mapSources: MapSource[] = [];
  private mapOwner = new Map<string, MapSource>();
  private workerMaps: WorkerMapSource | null = null;
  private readonly mapInfo = h('div', { class: 'map-info', hidden: true });
  private readonly mapTools = h('div', { class: 'view-tools map-tools', hidden: true });
  private readonly unitTools: HTMLElement;
  private readonly modeButtons = new Map<AppMode, HTMLButtonElement>();
  private mapToken = 0;
  private units: UnitsFileV0 | null = null;
  private source: UnitSource | null = null;
  private worker: WorkerClient | null = null;
  private zhInput: DirectoryInput | null = null;
  private baseInput: DirectoryInput | null = null;
  private profile: 'stock' | 'installed' = 'stock';
  private readonly status = h('div', { class: 'status', role: 'status' });
  private readonly banner = h('div', { class: 'banner', hidden: true });
  private readonly sourceLabel = h('span', { class: 'source-label chip' });
  private readonly toolbar = h('div', { class: 'toolbar' });
  private loadToken = 0;
  private readonly studioCheckbox = h('input', { type: 'checkbox', id: 'studio-light' });
  private readonly studioToggle = h('label', { class: 'toggle', title: 'Studio HDRI lighting and tone mapping' }, this.studioCheckbox, 'Studio light');
  private loaded: LoadChoice | null = null;
  readonly errors: string[] = [];

  constructor(root: HTMLElement) {
    const canvas = h('canvas', { class: 'view', 'aria-label': '3D view' });
    this.vs = new ViewerScene(canvas);
    this.view = new UnitView(this.vs);
    this.mapView = new MapView(this.vs);
    this.mapList = new MapList((id) => { void this.loadMap(id).catch((e) => this.report(e)); });
    this.mapList.el.hidden = true;
    this.compare = new CompareController(this.vs, (e) => this.report(e), (on) => this.setStudioLight(on));
    this.list = new UnitList((id) => { void this.loadUnit(id).catch((e) => this.report(e)); });
    this.inspector = new Inspector(this.view);
    this.view.onChange = () => { this.inspector.render(); };
    this.vs.scene.onBeforeRenderObservable.add(() => this.inspector.tick());

    const header = h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('strong', {}, 'threat_command'), h('span', { class: 'muted' }, ' asset viewer')),
      this.modeSwitch(), this.sourceControls(), this.sourceLabel);
    this.unitTools = this.viewToolbar();
    this.buildMapTools();
    this.paintMode();
    const center = h('main', { class: 'stage' }, canvas, this.unitTools, this.mapTools, this.banner, this.status);
    clear(root);
    root.append(header, h('div', { class: 'cols' }, h('div', { class: 'left' }, this.list.el, this.mapList.el, this.compare.controls), center, this.inspector.el, this.mapInfo, this.compare.info));
    window.addEventListener('error', (e) => { this.errors.push(`window error: ${e.message}`); });
    window.addEventListener('unhandledrejection', (e) => { this.errors.push(`unhandled rejection: ${String(e.reason)}`); });
  }

  // ── data sources ───────────────────────────────────────────────────────────

  private modeSwitch(): HTMLElement {
    const mk = (mode: AppMode, label: string): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'btn mode', id: `mode-${mode}`, on: { click: () => { void this.setMode(mode).catch((e) => this.report(e)); } } }, label);
      this.modeButtons.set(mode, b);
      return b;
    };
    const wrap = h('div', { class: 'mode-switch', role: 'group', 'aria-label': 'Mode' }, mk('units', 'Units'), mk('maps', 'Maps'), mk('compare', 'Compare'));
    this.paintCompareEnabled();
    return wrap;
  }

  private paintMode(): void {
    for (const [m, b] of this.modeButtons) b.classList.toggle('primary', m === this.mode);
    const maps = this.mode === 'maps';
    const cmp = this.mode === 'compare';
    this.list.el.hidden = maps || cmp;
    this.mapList.el.hidden = !maps;
    this.inspector.el.hidden = maps || cmp;
    this.mapInfo.hidden = !maps;
    this.unitTools.hidden = maps || cmp;
    this.mapTools.hidden = !maps;
    this.compare.show(cmp);
  }

  private paintCompareEnabled(): void {
    const b = this.modeButtons.get('compare');
    if (b) b.disabled = !this.compare.ready;
  }

  private buildMapTools(): void {
    const preset = (label: string, name: string): HTMLElement => h('button', { type: 'button', class: 'btn', 'data-cam': name, on: { click: () => this.cameraPreset(name) } }, label);
    clear(this.mapTools);
    this.mapTools.append(preset('Overview', 'overview'), preset('Game view', 'game'), preset('Start 2', 'start2'), preset('Start 3', 'start3'), preset('Start 4', 'start4'));
  }

  private cameraPreset(name: string): void {
    try { this.mapView.setCamera(name); this.renderMapInfo(); } catch (e) { this.report(e); }
  }

  currentMode(): AppMode { return this.mode; }

  /** Units | Maps. Leaving Maps clears the map; entering Maps lists the maps of the data source. */
  async setMode(mode: AppMode): Promise<void> {
    if (mode === this.mode) return;
    if (mode === 'compare' && !this.compare.ready) throw new Error('Compare needs the Zero Hour data and a pack: open both (or use ?compare=<packUrl>)');
    const from = this.mode;
    this.mode = mode;
    if (from === 'maps') this.mapView.leave();
    this.paintMode();
    if (mode === 'compare') {
      this.view.clear();
      this.vs.setGrid(true);
      if (!this.compare.report().zh.unitId) await this.compare.pair(PAIR_FIRST);
    } else if (mode === 'maps') {
      this.view.clear();
      this.vs.setGrid(false);
      await this.refreshMaps();
    } else {
      if (from === 'compare') this.vs.setGrid(true);
      if (from === 'maps') this.mapList.setSelected(null);
      this.setStatus(this.units ? describeCounts(countUnits(this.units.units)) : '');
      if (this.loaded) void this.loadUnit(this.loaded.id).catch((e) => this.report(e));
    }
  }

  // ── maps ───────────────────────────────────────────────────────────────────

  private async refreshMaps(): Promise<void> {
    this.mapOwner.clear();
    const entries: MapIndexEntryV0[] = [];
    for (const src of this.mapSources) {
      try {
        const idx = await src.maps((t) => this.setStatus(`${src.label}: ${t}`));
        for (const m of idx.maps) if (!this.mapOwner.has(m.id)) { this.mapOwner.set(m.id, src); entries.push(m); }
      } catch (e) { this.report(e); }
    }
    this.mapList.setMaps(entries);
    this.setStatus(`${entries.length} maps`);
  }

  mapEntries(): readonly MapIndexEntryV0[] { return this.mapList.entries(); }

  /** Loads a map into the view and, in the same step, switches to Maps mode. `cam` is a camera preset. */
  async loadMap(id: string, cam = 'overview'): Promise<MapSnapshot> {
    if (this.mode !== 'maps') await this.setMode('maps');
    if (this.mapOwner.size === 0) await this.refreshMaps();
    const src = this.mapOwner.get(id);
    if (!src) throw new Error(`unknown map ${id}`);
    const token = ++this.mapToken;
    this.clearBanner();
    this.setStatus(`Loading ${id}...`);
    this.mapList.setSelected(id);
    const loaded = await src.load(id, (t) => this.setStatus(`${id}: ${t}`));
    if (token !== this.mapToken) return this.mapView.snapshot();
    return this.showMap(loaded, cam);
  }

  /** Shows an already built map (the test hooks build their own synthetic ones). */
  async showMap(loaded: LoadedMap, cam = 'overview'): Promise<MapSnapshot> {
    if (this.mode !== 'maps') await this.setMode('maps');
    const snap = await this.mapView.load(loaded, cam, (t) => this.setStatus(`${loaded.id}: ${t}`));
    this.mapList.setSelected(loaded.id);
    this.setStatus(`${loaded.id}: ${snap.instances} objects in ${snap.prototypes} prototypes, ${snap.timings.totalMs} ms`);
    this.renderMapInfo();
    return snap;
  }

  /** Worker source for the real install, if one is open (the test hooks use it to convert real objects). */
  get workerMapSource(): WorkerMapSource | null { return this.workerMaps; }

  private renderMapInfo(): void {
    const s = this.mapView.snapshot();
    clear(this.mapInfo);
    const row = (k: string, v: string | number): HTMLElement => h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('span', { class: 'mono' }, String(v)));
    this.mapInfo.append(
      h('h2', {}, s.id ?? 'No map'),
      h('div', { class: 'panel' }, h('h3', {}, 'Terrain'),
        row('kind', s.terrain?.kind ?? '-'), row('cells', s.cells), row('patches', s.patches), row('texture slots', `${s.textureSlots} (${s.missingSlots} missing)`),
        row('water areas drawn', s.waterAreasDrawn)),
      h('div', { class: 'panel' }, h('h3', {}, 'Objects'),
        row('placeable', s.placeable), row('prototypes', s.prototypes), row('instances', s.instances), row('placeholders', s.placeholders),
        row('triangles', s.triangles.toLocaleString()), ...Object.entries(s.skipped).map(([k, v]) => row(`skipped: ${k}`, v))),
      h('div', { class: 'panel' }, h('h3', {}, 'Load'),
        row('terrain', `${s.timings.terrainMs} ms`), row('objects', `${s.timings.objectsMs} ms`), row('total', `${s.timings.totalMs} ms`), row('camera', s.cam),
        row('diagnostics', `${s.diagnostics.error} errors, ${s.diagnostics.warning} warnings`)),
      ...(s.problems.length ? [h('div', { class: 'panel' }, h('h3', {}, 'Problems'), ...s.problems.slice(0, 20).map((p) => h('div', { class: 'small bad-text' }, `${p.object}: ${p.note}`)))] : []),
    );
  }

  private sourceControls(): HTMLElement {
    const folder = h('input', { type: 'file', hidden: true, webkitdirectory: true, multiple: true, 'aria-label': 'Folder input fallback' });
    folder.addEventListener('change', () => {
      const files = [...(folder.files ?? [])];
      const root = files[0] ? ((files[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? '').split('/')[0] ?? '' : '';
      if (files.length) void this.openDirectory({ kind: 'files', files, root }).catch((e) => this.report(e));
    });
    const profile = h('select', { 'aria-label': 'Archive profile', title: 'stock: ignore community mods; installed: as the game loads', on: {
      change: (e) => { this.profile = (e.target as HTMLSelectElement).value as 'stock' | 'installed'; },
    } }, h('option', { value: 'stock' }, 'stock'), h('option', { value: 'installed' }, 'installed'));
    const dev = h('button', { type: 'button', class: 'btn', id: 'btn-dev', hidden: true, on: { click: () => { void this.openDevData().catch((e) => this.report(e)); } } }, 'Dev data');
    void probeDevData().then((p) => { if (p) dev.hidden = false; });
    return h('div', { class: 'sources' },
      h('button', { type: 'button', class: 'btn', id: 'btn-demo', on: { click: () => { void this.useStub().catch((e) => this.report(e)); } } }, 'Demo pack'),
      h('button', { type: 'button', class: 'btn primary', id: 'btn-pick', on: { click: () => { void this.pickAndOpen().catch((e) => this.report(e)); } } }, 'Open Zero Hour folder'),
      h('button', { type: 'button', class: 'btn', on: { click: () => { void this.pickBase().catch((e) => this.report(e)); } } }, 'Base folder'),
      h('button', { type: 'button', class: 'btn', on: { click: () => folder.click() } }, 'Folder input'),
      dev, folder, profile);
  }

  private viewToolbar(): HTMLElement {
    const toggle = (label: string, on: boolean, fn: (v: boolean) => void): HTMLElement => {
      const cb = h('input', { type: 'checkbox', checked: on });
      cb.addEventListener('change', () => fn(cb.checked));
      return h('label', { class: 'toggle' }, cb, label);
    };
    this.studioCheckbox.addEventListener('change', () => this.vs.setStudioLight(this.studioCheckbox.checked));
    const color = h('input', { type: 'color', value: '#3a76d8', 'aria-label': 'House colour' });
    const useColor = h('input', { type: 'checkbox' });
    const apply = (): void => { void this.view.setTeamColor(useColor.checked ? color.value : null).catch((e) => this.report(e)); };
    color.addEventListener('input', () => { useColor.checked = true; apply(); });
    useColor.addEventListener('change', apply);
    return h('div', { class: 'view-tools' },
      toggle('Turntable', true, (v) => this.vs.setTurntable(v)), toggle('Grid', true, (v) => this.vs.setGrid(v)),
      toggle('Axes', false, (v) => this.vs.setAxes(v)), toggle('Wireframe', false, (v) => this.vs.setWireframe(v)),
      this.studioToggle,
      h('label', { class: 'toggle' }, useColor, 'House colour ', color));
  }

  private setStatus(text: string): void { this.status.textContent = text; }
  report(e: unknown): void {
    const message = e instanceof Error ? e.message : String(e);
    this.errors.push(message);
    this.banner.hidden = false;
    this.banner.textContent = message;
    this.setStatus('');
  }
  private clearBanner(): void { this.banner.hidden = true; this.banner.textContent = ''; }

  async useSource(source: UnitSource): Promise<void> {
    this.setStatus(`Loading units from ${source.label}...`);
    const file = await source.units((t) => this.setStatus(`${source.label}: ${t}`));
    this.source = source;
    this.units = file;
    this.clearBanner();
    this.list.setUnits(file);
    this.loaded = null;
    this.inspector.setVariations(null);
    this.sourceLabel.textContent = source.label;
    this.setStatus(describeCounts(countUnits(file.units)));
  }

  /** Opens a prebuilt pack served over HTTP (`?pack=<url>`), e.g. a unit pack via the dev server's `/@fs/` route. */
  async openPackUrl(baseUrl: string): Promise<void> {
    await this.useSource(await openPackSource(`Pack: ${baseUrl}`, new HttpPackSource(baseUrl)));
    this.setStudioLight(true);   // authored PBR packs are meant to be seen with image-based lighting
  }

  setStudioLight(on: boolean): void {
    this.studioCheckbox.checked = on;
    this.vs.setStudioLight(on);
  }

  async useStub(): Promise<void> {
    const stub = buildStubPack();
    await this.useSource(new PackUnitSource('Demo pack (in-code stub)', stub.units, stub.bindings, stub.skin));
    this.setMapSources([this.syntheticSource()], null);
  }

  private syntheticSource(): MapSource {
    return new MemoryMapSource('Synthetic maps', SYNTHETIC_INDEX, (id) => buildSyntheticMap(id));
  }

  private setMapSources(sources: MapSource[], worker: WorkerMapSource | null): void {
    this.mapSources = sources;
    this.workerMaps = worker;
    this.mapOwner.clear();
    this.mapList.setMaps([]);
    if (this.mode === 'maps') void this.refreshMaps();
  }

  private ensureWorker(): WorkerClient {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('../../../../packages/client/src/worker/importWorker.ts', import.meta.url), { type: 'module' });
    this.worker = new WorkerClient(w as unknown as WorkerLike);
    return this.worker;
  }

  async openDirectory(zh: DirectoryInput): Promise<void> {
    this.zhInput = zh;
    await this.openWorkerSource(zh, this.baseInput, `Folder: ${directoryFromInput(zh).name}`);
  }

  private async openWorkerSource(zh: DirectoryInput, base: DirectoryInput | null, label: string): Promise<void> {
    const client = this.ensureWorker();
    this.setStatus('Reading archive headers...');
    const plan = await client.open(zh, base, this.profile, (p) => this.setStatus(`${p.phase} ${p.done}/${p.total}`));
    const skin = new MemoryPackSource(); // shared by units and maps: the worker sends each skin file once
    const wsrc = new WorkerUnitSource(label, client, skin);
    await this.useSource(wsrc);
    if (this.units) this.zhState = { source: wsrc, file: this.units };
    this.syncCompareSources();
    const maps = new WorkerMapSource(label, client, skin);
    this.setMapSources(import.meta.env.DEV ? [maps, this.syntheticSource()] : [maps], maps);
    if (!plan.archives.some((a) => a.dir === 'base')) {
      // Not an error: the Zero Hour archives alone still list every unit, but base-game models will show as placeholders.
      this.banner.hidden = false;
      this.banner.textContent = 'No Generals base folder found inside the selected folder, so models that live in the base game will be missing. Use "Base folder" to pick it.';
    }
  }

  async pickAndOpen(): Promise<void> {
    const handle = await pickDirectory();
    await this.openDirectory({ kind: 'fsa', handle });
  }
  async pickBase(): Promise<void> {
    this.baseInput = { kind: 'fsa', handle: await pickDirectory() };
    if (this.zhInput) await this.openDirectory(this.zhInput);
  }

  async openDevData(): Promise<void> {
    const probe = await probeDevData();
    if (!probe) throw new Error('dev data endpoint is not available (start the dev server with GEN_ZH_DATA set)');
    const origin = location.origin;
    const zh: DirectoryInput = { kind: 'http', baseUrl: `${origin}/__gen/data/zh/` };
    const base: DirectoryInput | null = probe.base ? { kind: 'http', baseUrl: `${origin}/__gen/data/base/` } : null;
    await this.openWorkerSource(zh, base, 'Dev data (GEN_ZH_DATA)');
  }

  // ── compare ────────────────────────────────────────────────────────────────

  private syncCompareSources(): void {
    if (this.zhState && this.packState) this.compare.setSources(this.zhState, this.packState);
    this.paintCompareEnabled();
  }

  /**
   * Compare mode: the Zero Hour dev data is the left source and the packs (one merged unit list) the right one.
   * Opens both, enters Compare and shows the first preset pair.
   */
  async openCompare(packUrls: readonly string[]): Promise<void> {
    if (packUrls.length === 0) throw new Error('compare needs at least one pack URL');
    if (!this.zhState) await this.openDevData();
    const sources: UnitSource[] = [];
    for (const url of packUrls) sources.push(await openPackSource(`Pack: ${url}`, new HttpPackSource(url)));
    const merged = new MergedUnitSource(`Packs (${packUrls.length})`, sources);
    this.packState = { source: merged, file: await merged.units() };
    this.syncCompareSources();
    // Back in the Zero Hour units list (Compare keeps the unit list untouched), then into Compare.
    if (this.mode === 'compare') await this.compare.pair(PAIR_FIRST); // already in Compare: the sources changed
    else await this.setMode('compare');   // shows the first pair
  }

  // ── units ──────────────────────────────────────────────────────────────────

  unitList(): UnitsFileV0 | null { return this.units; }

  private pickerFor(choice: LoadChoice, byId: UnitIndex): VariationPicker | null {
    const parent = choice.variationOf === null ? undefined : byId.get(choice.variationOf);
    if (!parent) return null;
    const options = variationOptions(parent, variationsOf(parent, byId), byId);
    return {
      parentId: parent.id, parentTitle: displayLabel(parent, byId), options, current: choice.id,
      onPick: (vid) => { void this.loadUnit(vid).catch((e) => this.report(e)); },
    };
  }

  /** What is loaded: `id` is the unit shown, `variationOf` its build parent (null when none). */
  current(): LoadChoice | null { return this.loaded; }

  /** Loads `requested`; a parent with build variations loads its first variation (the parent is never shown). */
  async loadUnit(requested: string): Promise<LoadedUnit> {
    const source = this.source;
    if (!source) throw new Error('no data source');
    const byId = indexUnits(this.units?.units ?? []);
    const choice = chooseLoad(requested, byId, this.loaded?.variationOf ?? null);
    const id = choice.id;
    const token = ++this.loadToken;
    this.setStatus(`Loading ${id}...`);
    this.list.setSelected([id, choice.variationOf]);
    const unit = await source.load(id, (t) => this.setStatus(`${id}: ${t}`));
    if (token !== this.loadToken) return unit; // superseded by a newer click
    await this.view.setUnit(unit);
    this.loaded = choice;
    this.list.setSelected([id, choice.variationOf]);
    this.inspector.selectPart(null);
    this.inspector.setVariations(this.pickerFor(choice, byId));
    this.setStatus(id);
    return unit;
  }
}
