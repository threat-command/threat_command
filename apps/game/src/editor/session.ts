// The editor session (docs/plans/maps-2050.md MK-10): wires the model (`@threat-command/mapkit` MapDoc, tools, selection), the view (`@threat-command/client` EditorView), the map worker, the player's map
// library and test-play together, and owns the open map. It implements `EditorApi`; the screens (placeholder panel now, the designer's MK-9 screens later) only call that.
//
// What runs where: edits are applied on the page thread (a brush stroke is a few hundred samples); compiling and checking the map, and generating one, run in the map worker
// (`mapWorker.ts`), debounced 500 ms after the last edit for the live check. The view redraws what each edit touched, once per frame.

import { MapDoc, Selection, createTool, defaultToolOptions, encodeFolder, decodeFolder, cloneFolder, canonicalJson, sourceHashOf, slopeAt, TCMAP_LIMITS } from '@threat-command/mapkit';
import type { DocChange, EditCommand, EntityRef, MapSrcFolder, Pt, SymmetryMode, Tool, ToolId, ToolOptions } from '@threat-command/mapkit';
import { EditorView } from '@threat-command/client/editor/editorView';
import type { DerivedAi, Finding, Role } from '@threat-command/client/editor/markers';
import type { OverlayMode } from '@threat-command/client/editor/overlayColors';
import { MapLibrary, newMapId } from '@threat-command/client/store/maps';
import type { HashOf, MapFiles, RewriteId } from '@threat-command/client/store/maps';
import { BACKUP_LIMITS, backupFileName } from '@threat-command/client/store/mapBackup';
import { activeContentSet, hasActiveContentSet } from '@threat-command/client/content/contentSet';
import { pan, rotateBy, zoomBy } from '../input/camera';
import { projectToScreen } from '../input/selection';
import type { CameraBounds, CameraState } from '../input/camera';
import { seasonOf } from '@threat-command/packs';
import type { MapBiomeV0, MapGenSettingsV0, MapPaletteV0 } from '@threat-command/packs';
import { GeneratedMapsSource } from '../data/generatedMaps';
import { ensureContentSet } from '../content/games';
import { genericSkinSource, genericSkinFiles, PLACEHOLDER_PALETTE } from '../games/placeholder2050';
import { biomeOf, coreMeta, coreSlugs, coreSource, paletteOf, WORLD_ROAD_TYPES } from '../maps/client';
import type { CursorView, EditorApi, EditorState, FindingView, LibraryCard, MapPreview, RestoredMap, TestPlayOptions, ValidationView } from './api';
import type { EditorViewStyle } from '@threat-command/client/editor/viewStyle';
import { previewOf } from './previewData';
import { encodeTestSlots } from './testPlaySlots';
import { dryWaterNote } from './waterNote';
import { defaultRoadOptions, roadTypeIds, useEditorTemplates, withWorldProps } from './roadTypes';
import { editorShareCodec } from './mapShare';
import { PALETTE_2050 } from '../ui/theme2050/maps';
import type { EditorSeam } from './seam';
import { openMapStore } from './store';
import { EditorWorker, folderOfPayload } from './workerClient';
import type { CompileResponse } from './protocol';

/** Start colours until the screens hand the view their theme's (`setViewStyle`): the game's colour list in start order, as `DEFAULT_VIEW_STYLE`. */
const PLAYER_COLORS = ['#2f6de0', '#e0382c', '#2fb34c', '#ffc21f', '#8a45c8', '#29c4d6', '#f08a22', '#ec6fb1'];
/** The sides a test game gives its starts: the fixture's two test armies until the 2050 factions play. */
const TEST_SIDES = [{ id: 'fx.AiUsa', label: 'Test side A' }, { id: 'fx.AiChina', label: 'Test side B' }];
const HEIGHT_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(['raise', 'lower', 'smooth', 'flatten', 'plateau', 'noise']);
/** Only a library made without the share codec says this (every build hands it `editorShareCodec`). */
const SHARE_REASON = 'This build cannot export, import or back up maps: it has no map share codec. Your maps stay in this browser.';

/** The bytes of a file the player chose, read only after its size is checked against the bound of what it claims to be. */
async function bytesOf(file: Uint8Array | Blob, max: number, what: string): Promise<Uint8Array> {
  if (file instanceof Uint8Array) return file;
  if (file.size > max) throw new Error(`the file is ${(file.size / 1048576).toFixed(1)} MB; ${what} is at most ${max / 1048576} MB`);
  return new Uint8Array(await file.arrayBuffer());
}
const AUTOSAVE_MS = 30_000;
const LIVE_CHECK_MS = 500;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

/** A short sentence for the status line about a command that went through. */
export function describeCommand(c: EditCommand): string {
  switch (c.op) {
    case 'height.brush': return `${{ raise: 'Raised', lower: 'Lowered', smooth: 'Smoothed', flatten: 'Flattened', plateau: 'Levelled', noise: 'Roughened' }[c.args.mode]} the ground`;
    case 'height.ramp': return 'Made a ramp';
    case 'paint.brush': return 'Painted';
    case 'paint.fill': return 'Filled with texture';
    case 'paint.replace': return 'Replaced the texture';
    case 'paint.auto': return 'Painted by the biome rules';
    case 'pass.brush': return c.args.value === 1 ? 'Blocked cells' : c.args.value === 2 ? 'Opened cells' : 'Cleared the override';
    case 'object.place': return `Placed ${c.args.template}`;
    case 'object.remove': return `Deleted ${c.args.uid}`;
    case 'object.move': return `Moved ${c.args.uid}`;
    case 'object.rotate': return `Turned ${c.args.uid}`;
    case 'object.scatter': return 'Scattered objects';
    case 'object.erase': return 'Erased objects';
    case 'road.add': return 'Added a road';
    case 'bridge.add': return 'Added a bridge';
    case 'water.add': return 'Added water';
    case 'water.flood': return 'Flooded the low ground';
    case 'player.add': return 'Added a start';
    case 'player.remove': return `Removed start ${c.args.index}`;
    case 'player.move': return `Moved start ${c.args.index}`;
    case 'ai.waypoint.add': return `Added a waypoint to ${c.args.label}${c.args.target}`;
    case 'ai.waypoint.move': return `Moved a waypoint of ${c.args.label}${c.args.target}`;
    case 'ai.waypoint.remove': return `Removed a waypoint of ${c.args.label}${c.args.target}`;
    case 'ai.area.set': return `Set area ${c.args.name}`;
    case 'ai.lane.set': return `Set the ${c.args.role} lane of start ${c.args.target}`;
    default: return c.op;
  }
}

export class EditorSession implements EditorApi {
  private readonly worker = new EditorWorker();
  private readonly skin = genericSkinSource();
  private readonly selection = new Selection();
  private readonly listeners = new Set<(s: EditorState) => void>();
  private readonly options: ToolOptions = defaultToolOptions();
  private palette!: MapPaletteV0;
  private biome!: MapBiomeV0;
  private library: MapLibrary | null = null;
  private doc!: MapDoc;
  private view!: EditorView;
  private unsubDoc: (() => void) | null = null;
  private tool!: Tool;
  private toolId: ToolId = 'raise';
  private overlayMode: OverlayMode = 'none';
  private gridOn = false;
  private symmetry: SymmetryMode | null = null;
  private showAi = true;
  private showLanes = false;
  private derived: DerivedAi = { paths: [], areas: [] };
  private look: CompileResponse['look'] | null = null;
  private validation: ValidationView | null = null;
  private validating = false;
  private validationRev = -1;
  private pendingCheck: 'fast' | 'full' | null = null;
  private checkTimer: ReturnType<typeof setTimeout> | null = null;
  private autosaveTimer: ReturnType<typeof setInterval> | null = null;
  private draftId = crypto.randomUUID();
  private logicHash: string | null = null;
  private savedLogicHash: string | null = null;
  private persisted = false;
  private origin: MapFiles | null = null;
  private status = '';
  private cursor: CursorView | null = null;
  private libraryCards: LibraryCard[] = [];
  private storeLabel = '';
  private saveWarning: string | null = null;
  private lastMs = { compile: 0, analyse: 0 };
  private cam: CameraState = { x: 1000, y: 1000, zoom: 1500, yaw: 0 };
  private bounds: CameraBounds = { minX: -100, minY: -100, maxX: 2100, maxY: 2100 };
  private readonly keys = new Set<string>();
  private pointer: { x: number; y: number; inside: boolean } = { x: 0, y: 0, inside: false };
  private panning: { x: number; y: number; cam: CameraState; button: number } | null = null;
  private previewDirty = true;
  private emitQueued = false;
  private inputEl!: HTMLDivElement;
  private testPlayState: { active: boolean; logicHash: string | null } = { active: false, logicHash: null };
  private viewStyle: Partial<EditorViewStyle> = {};
  private keyboardOn = true;
  private swatches: Record<string, string> = {};
  private disposed = false;
  private readonly offs: (() => void)[] = [];

  private constructor(private readonly seam: EditorSeam, private readonly params: URLSearchParams) {}

  /** Opens the editor on `ref`: `new`, `seed:<n>`, `core:<slug>`, `mine:<id>` or `draft:<uuid>`. */
  static async start(seam: EditorSeam, params: URLSearchParams, ref: string): Promise<EditorSession> {
    const s = new EditorSession(seam, params);
    await s.init(ref);
    return s;
  }

  // ── start-up

  private async init(ref: string): Promise<void> {
    ensureContentSet(this.params);
    // the maps still carry the fixture palette's supply docks and analysis host (the 2050 setup swaps the docks when a map is played), but the props are the 2050 content's
    this.palette = withWorldProps(paletteOf(PLACEHOLDER_PALETTE), paletteOf(PALETTE_2050));
    this.biome = biomeOf(this.palette.biomes[0] ?? '');
    const store = await openMapStore();
    this.library = new MapLibrary(store, { owner: `editor-${this.draftId.slice(0, 8)}`, share: editorShareCodec(this.palette) });
    this.storeLabel = store.writable ? store.label : `${store.label} (read-only)`;
    this.options.template = this.palette.supply.main;
    // the world pack's road and bridge types (content/packs/u2050-world/roads.json): the same ones the generator draws and the game's atlas has
    Object.assign(this.options, defaultRoadOptions(WORLD_ROAD_TYPES));
    this.options.scatterTemplates = Object.values(this.palette.props).flat().flatMap((c) => c.templates).slice(0, 4);
    this.offs.push(this.selection.onChange(() => { this.view?.setSelection(this.selection.refs); this.scheduleEmit(); }));
    this.installInput();
    await this.loadSwatches();
    // a map of the player's own (`mine:`) opens as saved, the same as `open` does
    const folder = await this.sourceFor(ref);
    const persisted = this.pendingPersisted;
    this.pendingPersisted = false;
    await this.load(folder, { persisted });
    this.autosaveTimer = setInterval(() => void this.autosave(), AUTOSAVE_MS);
    void this.refreshLibrary();
  }

  private installInput(): void {
    const canvas = this.seam.gs.canvas;
    const el = document.createElement('div');
    el.id = 'editor-input';
    el.style.cssText = 'position:fixed;inset:0;z-index:4;touch-action:none;cursor:crosshair';
    this.seam.root.append(el);
    this.inputEl = el;
    const point = (e: PointerEvent): Pt | null => {
      const r = canvas.getBoundingClientRect();
      const g = this.seam.gs.groundAt(e.clientX - r.left, e.clientY - r.top);
      if (g === null) return null;
      const w = this.doc.extent;
      return [clamp(Math.round(g.x * 1000) / 1000, 0, w.w), clamp(Math.round(g.y * 1000) / 1000, 0, w.h)];
    };
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      if (e.button === 1 || e.button === 2) { this.panning = { x: e.clientX, y: e.clientY, cam: this.cam, button: e.button }; e.preventDefault(); return; }
      const p = point(e);
      if (p === null) return;
      this.tool.down(p, { shift: e.shiftKey });
      this.previewDirty = true;
      this.scheduleEmit();
    });
    el.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top, inside: true };
      if (this.panning !== null) {
        const dx = e.clientX - this.panning.x;
        const dy = e.clientY - this.panning.y;
        if (this.panning.button === 2) this.cam = { ...this.panning.cam, yaw: this.panning.cam.yaw + dx * 0.006 };
        else {
          const k = this.cam.zoom / 700;
          const c = Math.cos(this.cam.yaw);
          const s = Math.sin(this.cam.yaw);
          this.cam = { ...this.panning.cam, x: clamp(this.panning.cam.x - (dx * c - dy * s) * k, this.bounds.minX, this.bounds.maxX), y: clamp(this.panning.cam.y + (dx * s + dy * c) * k, this.bounds.minY, this.bounds.maxY) };
        }
        return;
      }
      const p = point(e);
      if (p === null) return;
      this.tool.move(p);
      this.previewDirty = true;
      this.updateCursor(p);
    });
    el.addEventListener('pointerup', (e) => {
      if (this.panning !== null) { this.panning = null; return; }
      const p = point(e);
      if (p !== null) this.tool.up(p);
      this.previewDirty = true;
      this.scheduleEmit();
    });
    el.addEventListener('pointerleave', () => { this.pointer.inside = false; });
    el.addEventListener('dblclick', () => { this.tool.commit(); this.previewDirty = true; this.scheduleEmit(); });
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.cam = zoomBy(this.cam, e.deltaY); }, { passive: false });
    const onKey = (e: KeyboardEvent, down: boolean): void => {
      // the screens' test-play menu takes Escape first (a capture listener that stops it); without screens, Escape returns
      if (this.testPlayState.active) { if (down && e.key === 'Escape' && !e.defaultPrevented) this.returnFromTestPlay(); return; }
      if (typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (!down) { this.keys.delete(k); return; }
      if (!this.keyboardOn) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); this.redo(); return; }
      if (mod && k === 's') { e.preventDefault(); void this.save().catch((err) => this.fail(err)); return; }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k) && !mod) this.keys.add(k);
      else if (k === 'q') this.cam = rotateBy(this.cam, -0.1);
      else if (k === 'e') this.cam = rotateBy(this.cam, 0.1);
      else if (k === '[') this.setOption('size', clamp(this.options.size - 10, 10, 400));
      else if (k === ']') this.setOption('size', clamp(this.options.size + 10, 10, 400));
      else if (k === 'enter') this.commitGesture();
      else if (k === 'escape') { this.cancelGesture(); this.selection.clear(); }
      else if (k === 'delete' || k === 'backspace') { this.deleteSelection(); e.preventDefault(); }
    };
    const kd = (e: KeyboardEvent): void => onKey(e, true);
    const ku = (e: KeyboardEvent): void => onKey(e, false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    this.offs.push(() => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); el.remove(); });
  }

  /** The texture images of the world pack by terrain type id, for the screens' swatches. */
  private async loadSwatches(): Promise<void> {
    try {
      const files = genericSkinFiles();
      const types = JSON.parse(new TextDecoder().decode(await this.skin.read('terrain/types.json'))) as { types: { id: string; texture: string }[] };
      for (const t of types.types) { const url = files[t.texture]; if (url !== undefined) this.swatches[t.id] = await url(); }
    } catch { /* no swatches: the screens show the names */ }
  }

  private roleOf = (template: string): Role => {
    const p = this.palette;
    if (template === p.supply.main || template === p.supply.expansion) return 'supply';
    if (p.tech.some((t) => t.template === template)) return 'tech';
    if (Object.values(p.props).some((cs) => cs.some((c) => c.templates.includes(template)))) return 'prop';
    return 'other';
  };

  /** Replaces the open map with a folder: a new document, view and history. */
  private async load(folder: MapSrcFolder, opts: { persisted?: boolean; draft?: boolean } = {}): Promise<void> {
    this.cancelGesture();
    this.unsubDoc?.();
    if (this.checkTimer !== null) clearTimeout(this.checkTimer);
    this.persisted = opts.persisted === true;
    useEditorTemplates(folder.doc.objects, this.palette, paletteOf(PALETTE_2050));
    this.origin = encodeFolder(cloneFolder(folder));
    this.doc = new MapDoc(folder);
    this.selection.clear();
    this.validation = null;
    this.logicHash = null;
    this.savedLogicHash = null;
    this.draftId = crypto.randomUUID();
    // the first compile gives the look (lighting) the ground is drawn with, and the derived AI
    const first = await this.worker.compile(folder, this.palette, 'fast', false);
    this.look = first.look;
    this.applyCompile(first, 'fast');
    this.validationRev = this.doc.revision;
    if (this.persisted) this.savedLogicHash = first.logicHash;
    this.view?.dispose();
    const ext = this.doc.extent;
    this.bounds = { minX: -100, minY: -100, maxX: ext.w + 100, maxY: ext.h + 100 };
    this.cam = { x: ext.w / 2, y: ext.h / 2, zoom: Math.max(900, Math.max(ext.w, ext.h) * 0.75), yaw: 0 };
    this.view = new EditorView({
      scene: this.seam.gs.scene, skin: this.skin, worldLook: this.seam.worldLook, look: first.look as never, roleOf: this.roleOf,
      padRadius: this.palette.starts.buildListRadius, playerColors: PLAYER_COLORS,
    });
    this.view.setStyle(this.viewStyle);
    await this.view.open(this.doc);
    this.seam.gs.setTerrain((x, y) => this.view.heightAt(x, y));
    this.view.setAi(this.derived, this.showAi, this.showLanes);
    this.view.setSymmetry(this.symmetry);
    this.view.setGrid(this.gridOn);
    this.view.setOverlayMode(this.overlayMode);
    this.view.flush();
    this.unsubDoc = this.doc.onChange((c) => this.onDocChange(c));
    this.makeTool(this.toolId);
    this.seam.setFrameHook((dt) => this.frame(dt));
    this.status = `Opened ${this.doc.folder.doc.meta.title}`;
    this.scheduleEmit();
  }

  private async sourceFor(ref: string): Promise<MapSrcFolder> {
    const [kind, ...rest] = ref.split(':');
    const arg = rest.join(':');
    if (ref === 'new' || kind === 'seed') {
      const seed = kind === 'seed' ? Number(arg) : Number(this.params.get('seed') ?? '1');
      const size = this.params.get('mapsize');
      return this.generate({ schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: Number.isInteger(seed) && seed >= 0 ? seed : 1, ...(size === 'S' || size === 'M' || size === 'L' || size === 'XL' ? { size } : {}) });
    }
    if (kind === 'core') return this.fromCore(arg);
    if (kind === 'mine') { const f = await this.fromLibrary(arg); if (f !== null) { this.pendingPersisted = true; return f; } throw new Error(`there is no saved map "${arg}"`); }
    if (kind === 'draft') {
      const files = await this.library?.readDraft(arg);
      if (files === undefined || files === null) throw new Error(`there is no draft "${arg}"`);
      return decodeFolder(files);
    }
    throw new Error(`?editor=${ref} is not new, seed:<n>, core:<slug>, mine:<id> or draft:<uuid>`);
  }
  private pendingPersisted = false;
  private usedCache: { rev: number; n: number; counts: number[] } | null = null;

  private async generate(settings: MapGenSettingsV0): Promise<MapSrcFolder> {
    const biomeId = settings.biome ?? this.palette.biomes[0] ?? '';
    const id = newMapId('untitled');
    return this.worker.generate({ ...settings, biome: biomeId }, this.palette, biomeOf(biomeId), { mapId: id, title: 'Untitled', author: '' });
  }

  /** A core map opens as a copy: a new id of the player's own, with the core map as its lineage. */
  private async fromCore(slug: string): Promise<MapSrcFolder> {
    const folder = await decodeFolder(await coreSource(slug));
    const comp = await this.worker.compile(folder, this.palette, 'none', false);
    const title = `${folder.doc.meta.title} (copy)`;
    folder.doc.meta.lineage = { ...folder.doc.meta.lineage, from: { id: folder.doc.meta.id, logicHash: comp.logicHash } };
    folder.doc.meta.id = newMapId(title);
    folder.doc.meta.title = title;
    return folder;
  }

  private async fromLibrary(id: string): Promise<MapSrcFolder | null> {
    const files = await this.library?.load(id);
    return files === undefined || files === null ? null : decodeFolder(files);
  }

  // ── frame, camera, cursor

  private frame(dt: number): void {
    const k = this.keys;
    this.cam = pan(this.cam, { left: k.has('a') || k.has('arrowleft'), right: k.has('d') || k.has('arrowright'), up: k.has('w') || k.has('arrowup'), down: k.has('s') || k.has('arrowdown') }, dt, this.bounds, 0.6);
    this.seam.gs.placeCamera(this.cam);
    if (this.previewDirty) {
      this.previewDirty = false;
      this.view.setPreview(this.tool.preview, { halfRing: HEIGHT_TOOLS.has(this.toolId), ...(this.toolId === 'object-place' ? { ghostRole: this.roleOf(this.options.template) } : {}) });
    }
  }

  private updateCursor(p: Pt): void {
    const g = this.doc.folder.doc.grid;
    const i = clamp(Math.round(p[0] / 10 + g.border), 0, g.samplesX - 1);
    const j = clamp(Math.round(p[1] / 10 + g.border), 0, g.samplesY - 1);
    const classes = this.view.terrain.h8;
    this.cursor = {
      x: Math.round(p[0]), y: Math.round(p[1]), height: Math.round(this.view.heightAt(p[0], p[1]) * 10) / 10, texture: this.doc.paintAt(p[0], p[1]),
      slope: classes.length === 0 ? 0 : Math.round(slopeAt({ folder: this.doc.folder }, i, j) * 10) / 10,
    };
    this.scheduleEmit();
  }

  // ── document events, checks

  private onDocChange(changes: DocChange[]): void {
    this.selection.prune(this.doc.folder.doc);
    this.previewDirty = true;
    if (!this.doc.inStroke) this.scheduleCheck('fast');
    if (changes.some((c) => c.kind === 'keys' && c.keys.includes('ai'))) this.scheduleCheck('fast');
    this.scheduleEmit();
  }

  private scheduleCheck(mode: 'fast' | 'full'): void {
    if (this.validation !== null) this.validation = { ...this.validation, stale: true };
    this.pendingCheck = mode === 'full' || this.pendingCheck === 'full' ? 'full' : 'fast';
    if (this.checkTimer !== null) clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => void this.runCheck(), mode === 'full' ? 0 : LIVE_CHECK_MS);
  }

  private async runCheck(): Promise<void> {
    if (this.disposed || this.pendingCheck === null) return;
    if (this.validating || this.doc.inStroke) { this.checkTimer = setTimeout(() => void this.runCheck(), 120); return; }
    const mode = this.pendingCheck;
    this.pendingCheck = null;
    this.validating = true;
    const rev = this.doc.revision;
    const doc = this.doc;
    this.scheduleEmit();
    try {
      const r = await this.worker.compile(doc.folder, this.palette, mode, false);
      if (doc !== this.doc) return;
      this.applyCompile(r, mode);
      this.validationRev = rev;
      if (this.doc.revision !== rev && this.validation !== null) this.validation = { ...this.validation, stale: true };
    } catch (e) {
      this.status = `Check failed: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      this.validating = false;
      this.scheduleEmit();
      if (this.pendingCheck !== null && !this.disposed) this.checkTimer = setTimeout(() => void this.runCheck(), 0);
    }
  }

  private applyCompile(r: CompileResponse, mode: 'fast' | 'full'): void {
    this.logicHash = r.logicHash;
    this.lastMs = r.ms;
    this.derived = { paths: r.ai.paths.map((p) => ({ label: p.label, target: p.target, points: p.points })), areas: r.ai.areas.map((a) => ({ name: a.name, points: a.points })) };
    const rep = r.report;
    if (rep !== null) {
      const view = (f: { code: string; severity: 'error' | 'warning'; message: string; pos: Pt | null }): FindingView => ({ code: f.code, severity: f.severity, message: f.message, pos: f.pos });
      this.validation = {
        mode, logicHash: r.logicHash, errors: rep.errors.map(view), warnings: rep.warnings.map(view), perStart: rep.perStart, startDistances: rep.startDistances, skipped: rep.skipped, ms: r.ms.analyse, stale: false,
      };
    }
    const v = this.view as EditorView | undefined;
    if (v !== undefined) {
      v.setAi(this.derived, this.showAi, this.showLanes);
      const findings: Finding[] = this.validation === null ? [] : [...this.validation.errors, ...this.validation.warnings];
      v.setFindings(findings);
    }
  }

  async validate(mode: 'fast' | 'full'): Promise<void> {
    this.scheduleCheck(mode);
    while (this.pendingCheck !== null || this.validating) await new Promise((r) => setTimeout(r, 40));
  }

  // ── tools and view

  private makeTool(id: ToolId): void {
    this.tool?.cancel();
    this.toolId = id;
    this.tool = createTool(id, this.doc, this.options, {
      derivedPaths: () => this.derived.paths.map((p) => ({ label: p.label, target: p.target, points: p.points })),
      onError: (m) => { this.status = m; this.scheduleEmit(); },
      onPick: (ref, additive) => {
        if (ref === null) { if (!additive) this.selection.clear(); return; }
        if (additive) this.selection.toggle(ref); else this.selection.set([ref]);
      },
      onApplied: (c, uids) => { this.status = `${describeCommand(c)}${uids.length > 0 ? ` (${uids.join(', ')})` : ''}${dryWaterNote(c, (x, y) => this.view.heightAt(x, y))}`; this.scheduleEmit(); },
      onSample: (s) => { this.status = `Height ${s.height.toFixed(1)}, texture ${s.texture}`; this.scheduleEmit(); },
    });
    this.previewDirty = true;
  }

  setTool(id: ToolId): void { this.makeTool(id); this.scheduleEmit(); }
  setOption<K extends keyof ToolOptions>(key: K, value: ToolOptions[K]): void { this.options[key] = value; this.previewDirty = true; this.scheduleEmit(); }
  setOverlay(mode: OverlayMode): void { this.overlayMode = mode; this.view.setOverlayMode(mode); this.scheduleEmit(); }
  setGrid(on: boolean): void { this.gridOn = on; this.view.setGrid(on); this.scheduleEmit(); }
  setSymmetry(mode: SymmetryMode | null): void { this.symmetry = mode; this.view.setSymmetry(mode); this.scheduleEmit(); }
  setShowAi(paths: boolean, lanes: boolean): void { this.showAi = paths; this.showLanes = lanes; this.view.setAi(this.derived, paths, lanes); this.scheduleEmit(); }
  setViewStyle(style: Partial<EditorViewStyle>): void { this.viewStyle = { ...this.viewStyle, ...style }; this.view.setStyle(this.viewStyle); this.previewDirty = true; }
  commitGesture(): void { this.tool.commit(); this.previewDirty = true; this.scheduleEmit(); }
  setKeyboard(on: boolean): void { this.keyboardOn = on; if (!on) this.keys.clear(); }
  cancelGesture(): void { this.tool?.cancel(); this.previewDirty = true; }

  // ── document operations

  undo(): void { if (this.doc.undo()) this.status = 'Undone'; this.scheduleEmit(); }
  redo(): void { if (this.doc.redo()) this.status = 'Redone'; this.scheduleEmit(); }

  command(cmd: EditCommand): { ok: true; uids: string[] } | { ok: false; message: string } {
    try {
      const r = this.doc.apply(cmd);
      this.status = describeCommand(cmd);
      this.scheduleEmit();
      return { ok: true, uids: r.uids };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.status = message;
      this.scheduleEmit();
      return { ok: false, message };
    }
  }

  deleteSelection(): void {
    const refs = this.selection.refs;
    for (const r of refs) {
      const cmd = this.deleteCommand(r);
      if (cmd !== null) this.command(cmd);
    }
    this.selection.clear();
  }

  private deleteCommand(r: EntityRef): EditCommand | null {
    switch (r.kind) {
      case 'object': return { op: 'object.remove', args: { uid: r.uid } };
      case 'road': return { op: 'road.remove', args: { uid: r.uid } };
      case 'bridge': return { op: 'bridge.remove', args: { uid: r.uid } };
      case 'water': return { op: 'water.remove', args: { uid: r.uid } };
      case 'start': return { op: 'player.remove', args: { index: r.index } };
      case 'aiPath': return { op: 'ai.waypoint.remove', args: { label: r.label, target: r.target, index: r.index } };
      case 'aiArea': return { op: 'ai.area.unlock', args: { name: r.name } };
    }
  }

  private async autosave(): Promise<void> {
    if (this.disposed || this.testPlayState.active || !this.doc.dirty || this.library === null || !this.library.writable || this.doc.inStroke) return;
    try {
      await this.library.writeDraft(this.draftId, encodeFolder(this.doc.folder), { id: this.doc.folder.doc.meta.id, title: this.doc.folder.doc.meta.title });
      this.status = `Autosaved at ${new Date().toLocaleTimeString()}`;
      this.scheduleEmit();
    } catch (e) {
      this.status = `Autosave failed: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  /** Compiles the open map and writes it to the library under `id`. */
  private async persist(id: string, title: string): Promise<void> {
    if (this.library === null) throw new Error('no map library is open');
    const comp = await this.worker.compile(this.doc.folder, this.palette, 'fast', false);
    this.applyCompile(comp, 'fast');
    const errors = this.validation?.errors.length ?? 0;
    this.saveWarning = errors > 0 ? `This map has ${errors} error${errors === 1 ? '' : 's'} and is not playable until they are fixed.` : null;
    await this.library.save(id, encodeFolder(this.doc.folder), { title, logicHash: comp.logicHash, sourceHash: comp.sourceHash });
    this.doc.markSaved();
    this.persisted = true;
    this.savedLogicHash = comp.logicHash;
    await this.library.deleteDraft(this.draftId).catch(() => undefined);
    this.status = `Saved ${title} (${comp.logicHash.slice(0, 8)})`;
    await this.refreshLibrary();
  }

  async save(): Promise<void> {
    const m = this.doc.folder.doc.meta;
    await this.persist(m.id, m.title);
    this.scheduleEmit();
  }

  async saveAs(title: string): Promise<void> {
    const t = title.trim();
    if (t === '') throw new Error('a map needs a title');
    const m = this.doc.folder.doc.meta;
    const from = this.persisted || m.lineage.from === null ? { id: m.id, logicHash: this.logicHash ?? '' } : m.lineage.from;
    const id = newMapId(t);
    this.doc.setIdentity(id, this.persisted ? from : m.lineage.from, t);
    await this.persist(id, t);
    this.scheduleEmit();
  }

  async revert(): Promise<void> {
    if (this.persisted) {
      const f = await this.fromLibrary(this.doc.folder.doc.meta.id);
      if (f !== null) { await this.load(f, { persisted: true }); return; }
    }
    if (this.origin !== null) await this.load(await decodeFolder(this.origin), { persisted: this.persisted });
  }

  private fail(e: unknown): void {
    this.status = e instanceof Error ? e.message : String(e);
    this.scheduleEmit();
  }

  // ── jumps

  jumpTo(target: FindingView | EntityRef | [number, number]): void {
    let at: Pt | null = null;
    if (Array.isArray(target)) at = target;
    else if ('code' in target) at = target.pos;
    else {
      const d = this.doc.folder.doc;
      switch (target.kind) {
        case 'object': at = d.objects.find((o) => o.uid === target.uid)?.pos ?? null; break;
        case 'start': at = d.players[target.index - 1]?.start ?? null; break;
        case 'aiPath': at = d.ai.paths.find((p) => p.label === target.label && p.target === target.target)?.points[target.index] ?? null; break;
        default: break;
      }
    }
    if (at !== null) { this.cam = { ...this.cam, x: at[0], y: at[1], zoom: Math.min(this.cam.zoom, 900) }; this.status = `Went to (${Math.round(at[0])}, ${Math.round(at[1])})`; this.scheduleEmit(); }
  }

  // ── maps

  async refreshLibrary(): Promise<void> {
    const cards: LibraryCard[] = [];
    for (const slug of coreSlugs()) {
      try {
        const m = await coreMeta(slug);
        cards.push({ id: `core:${slug}`, title: m.title, tab: 'core', logicHash: null, updatedAt: null, players: m.players, size: m.sizeClass, generated: m.generated });
      } catch { /* a core map the build cannot read is not listed */ }
    }
    if (this.library !== null) {
      const lib = this.library;
      // the card's players, size and "generated" come from the folder's map.json alone (no rasters are read)
      const meta = async (path: string): Promise<Pick<LibraryCard, 'players' | 'size' | 'generated'>> => {
        try {
          const b = await lib.store.read(path);
          if (b === null) return { players: null, size: null, generated: null };
          const d = JSON.parse(new TextDecoder().decode(b)) as { players?: unknown[]; meta?: { sizeClass?: string; lineage?: { generator?: unknown } } };
          return { players: Array.isArray(d.players) ? d.players.length : null, size: d.meta?.sizeClass ?? null, generated: d.meta?.lineage === undefined ? null : (d.meta.lineage.generator ?? null) !== null };
        } catch { return { players: null, size: null, generated: null }; }
      };
      try {
        for (const e of await lib.list()) cards.push({ id: `mine:${e.id}`, title: e.title, tab: 'mine', logicHash: e.logicHash, updatedAt: e.updatedAt, ...(await meta(`maps/${e.id}/map.json`)) });
        for (const d of await lib.drafts()) cards.push({ id: `draft:${d.uuid}`, title: d.title, tab: 'drafts', logicHash: null, updatedAt: d.at, ...(await meta(`maps/.drafts/${d.uuid}/map.json`)) });
        for (const t of await lib.trashEntries()) cards.push({ id: `trash:${t.name}`, title: t.title, tab: 'trash', logicHash: null, updatedAt: t.deletedAt, ...(await meta(`maps/.trash/${t.name}/map.json`)) });
      } catch (e) { this.status = `Library: ${e instanceof Error ? e.message : String(e)}`; }
    }
    this.libraryCards = cards;
    this.scheduleEmit();
  }

  async open(ref: string): Promise<void> {
    const folder = await this.sourceFor(ref);
    const persisted = this.pendingPersisted;
    this.pendingPersisted = false;
    await this.load(folder, { persisted });
  }

  async newMap(settings: Partial<MapGenSettingsV0> = {}): Promise<void> {
    const folder = await this.generate({ schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: Math.floor(Math.random() * 0xffffffff), ...settings } as MapGenSettingsV0);
    await this.load(folder);
  }

  async renameMap(ref: string, title: string): Promise<void> {
    const id = ref.replace(/^mine:/, '');
    const lib = this.library;
    if (lib === null) return;
    await lib.rename(id, title, async (files, t) => {
      const f = await decodeFolder(files);
      f.doc.meta.title = t;
      const mapJson = new TextEncoder().encode(canonicalJson(f.doc));
      return { mapJson, sourceHash: await sourceHashOf(f) };
    });
    if (this.doc.folder.doc.meta.id === id) this.doc.setIdentity(id, this.doc.folder.doc.meta.lineage.from, title.trim());
    await this.refreshLibrary();
  }

  async deleteMap(ref: string): Promise<void> {
    if (ref.startsWith('draft:')) await this.library?.deleteDraft(ref.slice('draft:'.length));
    else if (ref.startsWith('trash:')) await this.library?.removeTrash(ref.slice('trash:'.length)); // for good: the trash is the last copy
    else await this.library?.remove(ref.replace(/^mine:/, ''));
    await this.refreshLibrary();
  }

  async restoreMap(ref: string): Promise<void> {
    const lib = this.library;
    const name = ref.replace(/^trash:/, '');
    if (lib === null) return;
    const files = await lib.readTrash(name);
    if (files === null) throw new Error('that map is no longer in the trash');
    const folder = await decodeFolder(files);
    const comp = await this.worker.compile(folder, this.palette, 'none', false);
    // a map saved again under the same id since it was deleted keeps its place: the restored one gets a new id
    const id = (await lib.has(folder.doc.meta.id)) ? newMapId(folder.doc.meta.title) : folder.doc.meta.id;
    folder.doc.meta.id = id;
    await lib.save(id, encodeFolder(folder), { title: folder.doc.meta.title, logicHash: comp.logicHash, sourceHash: comp.sourceHash });
    await lib.removeTrash(name);
    this.status = `Restored ${folder.doc.meta.title}`;
    await this.refreshLibrary();
  }

  async preview(ref: string, size: number): Promise<MapPreview | null> {
    try {
      let folder: MapSrcFolder | null = null;
      const lib = this.library;
      if (ref === 'open') folder = this.doc.folder;
      else if (ref.startsWith('core:')) folder = await decodeFolder(await coreSource(ref.slice(5)));
      else if (ref.startsWith('mine:')) folder = await this.fromLibrary(ref.slice(5));
      else if (ref.startsWith('draft:') && lib !== null) { const f = await lib.readDraft(ref.slice(6)); folder = f === null ? null : await decodeFolder(f); }
      else if (ref.startsWith('trash:') && lib !== null) { const f = await lib.readTrash(ref.slice(6)); folder = f === null ? null : await decodeFolder(f); }
      return folder === null ? null : previewOf(folder, size, (t) => this.roleOf(t) === 'supply');
    } catch { return null; }
  }

  async exportMap(ref: string): Promise<{ name: string; bytes: Uint8Array }> {
    if (this.library === null) throw new Error('no map library is open');
    const id = ref.replace(/^mine:/, '');
    return { name: `${id.replace(/^user[.]/, '')}.tcmap`, bytes: await this.library.exportTcmap(id) };
  }

  /** The identity of an unpacked map, from the compiler in the worker (never from the file's own claim). */
  private readonly identityOf: HashOf = async (files) => {
    const comp = await this.worker.compile(await decodeFolder(files), this.palette, 'none', false);
    return { logicHash: comp.logicHash, sourceHash: comp.sourceHash };
  };

  /** An imported map saved under a new id gets that id in its own `map.json` too, so opening and saving it later writes the same folder (a rename's way: map.json only). */
  private readonly rewriteId: RewriteId = async (files, id) => {
    const f = await decodeFolder(files);
    f.doc.meta.id = id;
    return { files: { ...files, 'map.json': new TextEncoder().encode(canonicalJson(f.doc)) }, sourceHash: await sourceHashOf(f) };
  };

  /** The library, open and writable, for an import or a restore (checked before a file is read). */
  private writableLibrary(): MapLibrary {
    if (this.library === null) throw new Error('no map library is open');
    if (!this.library.writable) throw new Error('this storage is read-only: maps cannot be added here');
    return this.library;
  }

  async importMap(file: Uint8Array | Blob): Promise<{ ref: string; title: string; duplicate: boolean }> {
    const lib = this.writableLibrary();
    const r = await lib.importTcmap(await bytesOf(file, TCMAP_LIMITS.maxBytes, 'a map file'), this.identityOf, this.rewriteId);
    if (!r.duplicate) await this.refreshLibrary();
    return { ref: `mine:${r.entry.id}`, title: r.entry.title, duplicate: r.duplicate };
  }

  async backupMaps(): Promise<{ name: string; bytes: Uint8Array; count: number; skipped: { title: string; reason: string }[] }> {
    if (this.library === null) throw new Error('no map library is open');
    const b = await this.library.backup();
    return { name: backupFileName(new Date()), bytes: b.bytes, count: b.count, skipped: b.skipped.map((s) => ({ title: s.title, reason: s.reason })) };
  }

  async restoreMaps(file: Uint8Array | Blob, progress?: (done: number, total: number) => void): Promise<RestoredMap[]> {
    const lib = this.writableLibrary();
    const r = await lib.restoreBackup(await bytesOf(file, BACKUP_LIMITS.maxBytes, 'a map backup'), this.identityOf, { rewriteId: this.rewriteId, ...(progress === undefined ? {} : { progress }) });
    if (r.lines.some((l) => l.result === 'added')) await this.refreshLibrary();
    return r.lines.map((l) => ({ file: l.file, title: l.title, result: l.result, reason: l.reason, ref: l.entry === null ? null : `mine:${l.entry.id}` }));
  }

  /** The `.tcmap` bytes of a map of the library (`mine:` ids), through the share codec of `@threat-command/mapkit`. */
  async exportTcmap(ref: string): Promise<Uint8Array> {
    if (this.library === null) throw new Error('the map library is not open');
    return this.library.exportTcmap(ref.replace(/^mine:/, ''));
  }

  /** Validates and saves a `.tcmap` (as `importMap`, returning the bare id): a map already here (same `logicHash`) is not saved again. */
  async importTcmap(bytes: Uint8Array): Promise<{ id: string; title: string; duplicate: boolean }> {
    const r = await this.importMap(bytes);
    return { id: r.ref.replace(/^mine:/, ''), title: r.title, duplicate: r.duplicate };
  }

  async duplicateMap(ref: string): Promise<void> {
    const src = ref.startsWith('core:') ? await this.fromCore(ref.slice(5)) : await this.fromLibrary(ref.replace(/^mine:/, ''));
    if (src === null || this.library === null) return;
    if (!ref.startsWith('core:')) {
      const old = src.doc.meta;
      const comp = await this.worker.compile(src, this.palette, 'none', false);
      const title = `${old.title} copy`;
      src.doc.meta.lineage = { ...old.lineage, from: { id: old.id, logicHash: comp.logicHash } };
      src.doc.meta.id = newMapId(title);
      src.doc.meta.title = title;
    }
    const comp = await this.worker.compile(src, this.palette, 'none', false);
    await this.library.save(src.doc.meta.id, encodeFolder(src), { title: src.doc.meta.title, logicHash: comp.logicHash, sourceHash: comp.sourceHash });
    await this.refreshLibrary();
  }

  // ── test-play

  async testPlay(opts: TestPlayOptions): Promise<void> {
    this.status = 'Checking the map before play...';
    this.scheduleEmit();
    const full = await this.worker.compile(this.doc.folder, this.palette, 'full', true);
    this.applyCompile(full, 'full');
    const errors = full.report?.errors ?? [];
    if (errors.length > 0 || full.result === null) {
      this.status = `Not playable: ${errors.length} error${errors.length === 1 ? '' : 's'}. ${errors[0]?.message ?? ''}`;
      this.scheduleEmit();
      return;
    }
    const set = hasActiveContentSet() ? activeContentSet() : ensureContentSet(this.params);
    const source = new GeneratedMapsSource(`${set.label} editor test`, set.layout, genericSkinSource());
    const id = source.add(full.result);
    // the editor is put away: its scene root, its input layer and (if there is one) its panel; the game takes the frame hook, the keys and the HUD back
    this.cancelGesture();
    this.view.root.setEnabled(false);
    this.inputEl.style.display = 'none';
    this.testPlayState = { active: true, logicHash: full.result.logicHash };
    this.seam.setFrameHook(null);
    const params = new URLSearchParams();
    params.set('cash', String(opts.cash));
    // the AI's level and, in watch mode, the autopilot's
    params.set('ai', opts.difficulty);
    if (opts.mode === 'watch') params.set('autopilot', opts.difficulty);
    if (opts.slots !== undefined) params.set('slots', encodeTestSlots(opts.mode === 'watch' ? opts.slots.map((s) => ({ ...s, who: 'ai' as const })) : opts.slots));
    try {
      await this.seam.beginTestPlay(source, id, params);
      this.status = `Test-playing ${full.result.logicHash.slice(0, 8)}`;
    } catch (e) {
      this.returnFromTestPlay();
      this.status = `Test-play failed: ${e instanceof Error ? e.message : String(e)}`;
    }
    this.scheduleEmit();
  }

  setTestPlayPaused(paused: boolean): void { if (this.testPlayState.active) this.seam.setTestPlayPaused(paused); }

  returnFromTestPlay(): void {
    if (!this.testPlayState.active) return;
    this.seam.setTestPlayPaused(false);
    this.seam.endTestPlay();
    this.testPlayState = { active: false, logicHash: this.testPlayState.logicHash };
    this.view.root.setEnabled(true);
    this.view.redrawMarkers();
    this.inputEl.style.display = '';
    this.seam.gs.setTerrain((x, y) => this.view.heightAt(x, y));
    this.seam.setFrameHook((dt) => this.frame(dt));
    this.previewDirty = true;
    this.status = 'Back in the editor';
    this.scheduleEmit();
  }

  // ── state

  private scheduleEmit(): void {
    if (this.emitQueued || this.disposed) return;
    this.emitQueued = true;
    queueMicrotask(() => { this.emitQueued = false; if (!this.disposed) { const s = this.state(); for (const fn of [...this.listeners]) fn(s); } });
  }

  onState(fn: (s: EditorState) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private selectionText(): string {
    const d = this.doc.folder.doc;
    return this.selection.refs.map((r) => {
      switch (r.kind) {
        case 'object': { const o = d.objects.find((x) => x.uid === r.uid); return o ? `${o.uid} ${o.template} at (${Math.round(o.pos[0])}, ${Math.round(o.pos[1])}) ${o.owner}` : r.uid; }
        case 'start': { const s = d.players[r.index - 1]; return s ? `start ${r.index} at (${Math.round(s.start[0])}, ${Math.round(s.start[1])})` : `start ${r.index}`; }
        case 'aiPath': return `${r.label}${r.target} point ${r.index + 1}`;
        case 'aiArea': return `area ${r.name}`;
        default: return `${r.kind} ${r.uid}`;
      }
    }).join('; ');
  }

  state(): EditorState {
    const d = this.doc.folder.doc;
    if (this.usedCache === null || this.usedCache.rev !== this.doc.revision || this.usedCache.n !== d.textures.length) {
      const counts = new Array<number>(d.textures.length).fill(0);
      for (const v of this.doc.folder.paint) { const k = counts[v]; if (k !== undefined) counts[v] = k + 1; }
      this.usedCache = { rev: this.doc.revision, n: d.textures.length, counts };
    }
    const used = this.usedCache.counts;
    const p = this.palette;
    const props = Object.values(p.props).flat().flatMap((c) => c.templates);
    const known = new Set([p.supply.main, p.supply.expansion, ...p.tech.map((t) => t.template), ...props]);
    const other = [...new Set(d.objects.map((o) => o.template))].filter((t) => !known.has(t));
    const types = this.view.terrain.types.map((t) => t.id);
    const cls = (v: ValidationView | null): ValidationView | null => (v === null ? null : { ...v, stale: v.stale || this.doc.revision !== this.validationRev });
    const store = this.library;
    return {
      mapId: d.meta.id, title: d.meta.title, author: d.meta.author, description: d.meta.description, biome: d.meta.biome, season: seasonOf(d.meta.season), timeOfDay: d.meta.timeOfDay, weather: d.meta.weather, sizeClass: d.meta.sizeClass,
      cells: [d.grid.samplesX - 1 - 2 * d.grid.border, d.grid.samplesY - 1 - 2 * d.grid.border], generated: d.meta.lineage.generator !== null, persisted: this.persisted,
      storeLabel: this.storeLabel, storeWritable: store?.writable ?? false, dirty: this.doc.dirty, canUndo: this.doc.canUndo, canRedo: this.doc.canRedo, undoDepth: this.doc.undoDepth, revision: this.doc.revision,
      logicHash: this.logicHash, tool: this.toolId, options: this.options, hint: this.tool.hint, overlay: this.overlayMode, grid: this.gridOn, symmetry: this.symmetry, showAi: this.showAi, showLanes: this.showLanes,
      selection: this.selection.refs, selectionText: this.selectionText(),
      textures: d.textures.map((t, index) => ({ index, type: t.type, tilesAcross: t.tilesAcross, used: used[index] ?? 0, swatch: this.swatches[t.type] ?? null })),
      players: d.players.map((s, i) => ({ index: i + 1, team: s.team, start: [s.start[0], s.start[1]] as [number, number] })),
      templates: { supply: [...new Set([p.supply.main, p.supply.expansion])], tech: p.tech.map((t) => t.template), props: [...new Set(props)], other },
      roadTypes: roadTypeIds(WORLD_ROAD_TYPES), terrainTypes: types, terrainSwatches: this.swatches, generatedFrom: d.meta.lineage.generator?.settings ?? null,
      share: store?.canShare === true ? { available: true, reason: '' } : { available: false, reason: SHARE_REASON }, testPlaySides: TEST_SIDES,
      validation: cls(this.validation), validating: this.validating, status: this.status, cursor: this.cursor, library: this.libraryCards,
      testPlay: { active: this.testPlayState.active, logicHash: this.testPlayState.logicHash, matchesSaved: this.testPlayState.logicHash === null || this.savedLogicHash === null ? null : this.testPlayState.logicHash === this.savedLogicHash },
      saveWarning: this.saveWarning, view: { ...this.view.stats }, worker: { lastCompileMs: this.lastMs.compile, lastAnalyseMs: this.lastMs.analyse },
    };
  }

  /** For QA from the console: the pieces a walkthrough pokes at. */
  debug(): { doc: MapDoc; view: EditorView; selection: Selection; cam: () => CameraState; setCam(c: Partial<CameraState>): void; screenOf(x: number, y: number): { x: number; y: number } | null } {
    const gs = this.seam.gs;
    return {
      doc: this.doc, view: this.view, selection: this.selection, cam: () => this.cam, setCam: (c) => { this.cam = { ...this.cam, ...c }; },
      // the canvas pixel of a world point, in CSS pixels relative to the viewport (what a QA mouse event needs)
      screenOf: (x, y) => {
        const p = projectToScreen(gs.transform(), x, this.view.heightAt(x, y), -y, gs.width, gs.height);
        const r = gs.canvas.getBoundingClientRect();
        return p === null ? null : { x: r.left + (p.x * r.width) / gs.width, y: r.top + (p.y * r.height) / gs.height };
      },
    };
  }

  dispose(): void {
    this.disposed = true;
    if (this.autosaveTimer !== null) clearInterval(this.autosaveTimer);
    if (this.checkTimer !== null) clearTimeout(this.checkTimer);
    this.unsubDoc?.();
    for (const off of this.offs) off();
    this.seam.setFrameHook(null);
    this.view?.dispose();
    this.worker.dispose();
    this.listeners.clear();
  }
}

