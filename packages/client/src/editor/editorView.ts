// The editor's view (docs/plans/maps-2050.md MK-8, section 5.4): the open map drawn with the game's own terrain layer, plus markers, the brush decal and the ground overlays. It listens to
// the model's change events and redraws only what changed: a height or paint edit refreshes the terrain patches it touched (`TerrainView.updateRegion`), an entity edit the markers.
// Redraws are gathered to once per frame, so a fast stroke costs one update per frame.

import { Color3, MeshBuilder, TransformNode, Vector3, type LinesMesh, type Scene } from '@babylonjs/core';
import { HEIGHT_UNIT, cellClasses } from '@threat-command/mapkit';
import type { DocChange, EntityRef, MapDoc, Pt, SymmetryMode, ToolPreview } from '@threat-command/mapkit';
import type { PackSource } from '@threat-command/packs';
import type { WorldLookUniforms } from '../look/worldLook';
import { createMapRoot } from '../map/terrainView';
import { EditorTerrain } from './editorTerrain';
import type { LookTemplate } from './editorTerrain';
import { ringPoints } from './geometry';
import { MarkerLayer } from './markers';
import type { DerivedAi, Finding, MarkerOptions, PreviewOptions } from './markers';
import { OverlayLayer } from './overlayLayer';
import { overlayPalette } from './overlayColors';
import type { OverlayMode } from './overlayColors';
import { mergeViewStyle } from './viewStyle';
import type { EditorViewStyle } from './viewStyle';

export interface EditorViewDeps extends Omit<MarkerOptions, 'heightAt'> {
  scene: Scene;
  /** The pack the terrain textures are read from. */
  skin: PackSource;
  worldLook?: WorldLookUniforms;
  /** Lighting and the rest of a compiled look; a compile of the open map supplies it. */
  look: LookTemplate;
  /** Called once a frame's redraw is done (the session uses it to keep its picking in step). */
  onRedraw?: () => void;
}

type Box = { x0: number; y0: number; x1: number; y1: number };
const union = (a: Box | null, b: Box): Box => (a === null ? { ...b } : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

export class EditorView {
  readonly root: TransformNode;
  readonly terrain: EditorTerrain;
  readonly markers: MarkerLayer;
  readonly overlay: OverlayLayer;
  private doc: MapDoc | null = null;
  private unsub: (() => void) | null = null;
  private pendingHeight: Box | null = null;
  private pendingPaint: Box | null = null;
  private pendingEntities = false;
  private pendingReload = false;
  private scheduled = false;
  private overlayMode: OverlayMode = 'none';
  private gridOn = false;
  private gridLines: LinesMesh[] = [];
  private symmetry: SymmetryMode | null = null;
  private symLines: LinesMesh[] = [];
  /** Frames drawn and patches rebuilt, for QA. */
  readonly stats = { redraws: 0, patchesRebuilt: 0, reloads: 0, lastRedrawMs: 0 };

  constructor(private readonly deps: EditorViewDeps) {
    this.root = createMapRoot(deps.scene);
    this.terrain = new EditorTerrain(deps.scene, this.root, deps.skin, deps.worldLook);
    this.markers = new MarkerLayer(deps.scene, this.root, { roleOf: deps.roleOf, padRadius: deps.padRadius, playerColors: deps.playerColors, heightAt: (x, y) => this.heightAt(x, y) });
    this.overlay = new OverlayLayer(deps.scene, this.root);
  }

  /** Ground height in world units under a point, bilinear over the runtime height bytes the terrain is drawn from. */
  heightAt(x: number, y: number): number {
    const doc = this.doc;
    const h8 = this.terrain.h8;
    if (doc === null || h8.length === 0) return 0;
    const g = doc.folder.doc.grid;
    const fx = Math.min(g.samplesX - 1.001, Math.max(0, x / 10 + g.border));
    const fy = Math.min(g.samplesY - 1.001, Math.max(0, y / 10 + g.border));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const at = (a: number, b: number): number => h8[b * g.samplesX + a] as number;
    return ((at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - ty) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * ty) * 0.625;
  }

  /** Shows a document and follows it. */
  async open(doc: MapDoc): Promise<void> {
    this.unsub?.();
    this.doc = doc;
    await this.terrain.load(doc.folder, this.deps.look);
    this.stats.reloads++;
    this.unsub = doc.onChange((c) => this.onChange(c));
    this.pendingEntities = true;
    this.pendingHeight = { x0: 0, y0: 0, x1: doc.folder.doc.grid.samplesX - 1, y1: doc.folder.doc.grid.samplesY - 1 };
    this.flush();
  }

  private onChange(changes: DocChange[]): void {
    for (const c of changes) {
      if (c.kind === 'raster') {
        if (c.layer === 'height') this.pendingHeight = union(this.pendingHeight, c);
        else if (c.layer === 'paint') this.pendingPaint = union(this.pendingPaint, c);
        else this.pendingHeight = union(this.pendingHeight, c); // passability redraws the overlay (the ground itself is unchanged)
        this.pendingEntities ||= c.layer === 'height';
      } else if (c.kind === 'entities') this.pendingEntities = true;
      else if (c.kind === 'keys') {
        this.pendingEntities = true;
        if (c.keys.includes('textures') || c.keys.includes('meta')) this.pendingReload = true;
      } else this.pendingReload = true;
    }
    this.schedule();
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    const raf = (globalThis as { requestAnimationFrame?: (cb: () => void) => number }).requestAnimationFrame;
    if (raf === undefined) { this.scheduled = false; this.flush(); return; }
    raf(() => { this.scheduled = false; this.flush(); });
  }

  /** Redraws whatever is pending now (the frame loop does this once per frame; tests and QA call it). */
  flush(): void {
    const doc = this.doc;
    if (doc === null) return;
    const t0 = performance.now();
    if (this.pendingReload || !this.terrain.keyMatches(doc.folder)) {
      this.pendingReload = false;
      this.pendingHeight = null;
      this.pendingPaint = null;
      const p = this.terrain.load(doc.folder, this.deps.look).then(() => {
        this.stats.reloads++;
        this.pendingEntities = true;
        this.pendingHeight = { x0: 0, y0: 0, x1: doc.folder.doc.grid.samplesX - 1, y1: doc.folder.doc.grid.samplesY - 1 };
        this.flush();
      });
      void p.catch((e) => console.error('editor terrain reload', e));
      return;
    }
    const f = doc.folder;
    let heightBox = this.pendingHeight;
    this.pendingHeight = null;
    if (heightBox !== null) {
      // a height box is also a paint box: the blend data of those cells depends on the heights (the flip), and `update` redoes both
      this.stats.patchesRebuilt += this.terrain.update(f, heightBox, 'height');
    }
    if (this.pendingPaint !== null) {
      this.stats.patchesRebuilt += this.terrain.update(f, this.pendingPaint, 'paint');
      heightBox = heightBox === null ? this.pendingPaint : union(heightBox, this.pendingPaint);
      this.pendingPaint = null;
    }
    if (this.overlayMode !== 'none' && heightBox !== null) this.refreshOverlay(heightBox);
    if (this.pendingEntities) {
      this.pendingEntities = false;
      this.markers.sync(f.doc);
      this.refreshSymmetry();
      if (this.overlayMode === 'fairness') this.refreshOverlay(null);
    }
    if (this.gridOn && heightBox !== null) this.buildGrid();
    this.stats.redraws++;
    this.stats.lastRedrawMs = performance.now() - t0;
    this.deps.onRedraw?.();
  }

  // ── overlays

  setOverlayMode(mode: OverlayMode): void {
    this.overlayMode = mode;
    if (mode === 'none') this.overlay.show('none', this.overlayInput());
    else this.refreshOverlay(null);
  }

  get overlayName(): OverlayMode { return this.overlayMode; }

  private overlayInput(): Parameters<OverlayLayer['show']>[1] {
    const doc = this.doc;
    if (doc === null) throw new Error('no map is open');
    const f = doc.folder;
    const g = f.doc.grid;
    return { samplesX: g.samplesX, samplesY: g.samplesY, border: g.border, classes: cellClasses(f, this.terrain.h8), heights: this.terrain.h8, starts: f.doc.players.map((p) => p.start) };
  }

  private refreshOverlay(box: Box | null): void {
    this.overlay.show(this.overlayMode, this.overlayInput(), box ?? undefined);
  }

  setGrid(on: boolean): void {
    this.gridOn = on;
    for (const l of this.gridLines) l.dispose();
    this.gridLines = [];
    if (on) this.buildGrid();
  }

  private buildGrid(): void {
    const doc = this.doc;
    if (doc === null) return;
    for (const l of this.gridLines) l.dispose();
    this.gridLines = [];
    const e = doc.extent;
    const add = (pts: Vector3[], major: boolean): void => {
      const l = MeshBuilder.CreateLines('editor-grid', { points: pts }, this.deps.scene);
      l.color = Color3.FromHexString(this.markers.currentStyle.grid);
      l.alpha = major ? 0.5 : 0.22;
      l.parent = this.root;
      l.isPickable = false;
      this.gridLines.push(l);
    };
    for (let x = 0; x <= e.w; x += 100) {
      const pts: Vector3[] = [];
      for (let y = 0; y <= e.h; y += 20) pts.push(new Vector3(x, y, this.heightAt(x, y) + 1.2));
      add(pts, x % 500 === 0);
    }
    for (let y = 0; y <= e.h; y += 100) {
      const pts: Vector3[] = [];
      for (let x = 0; x <= e.w; x += 20) pts.push(new Vector3(x, y, this.heightAt(x, y) + 1.2));
      add(pts, y % 500 === 0);
    }
  }

  /** Symmetry ghosts: the axis the assist would mirror across, and the images of the starts. */
  setSymmetry(mode: SymmetryMode | null): void {
    this.symmetry = mode;
    this.refreshSymmetry();
  }

  private refreshSymmetry(): void {
    for (const l of this.symLines) l.dispose();
    this.symLines = [];
    const doc = this.doc;
    const mode = this.symmetry;
    if (doc === null || mode === null) return;
    const e = doc.extent;
    const line = (pts: Pt[], hex: string): void => {
      const l = MeshBuilder.CreateLines('editor-sym', { points: pts.map(([x, y]) => new Vector3(x, y, this.heightAt(x, y) + 4)) }, this.deps.scene);
      l.color = Color3.FromHexString(hex);
      l.parent = this.root;
      l.isPickable = false;
      l.renderingGroupId = 1;
      this.symLines.push(l);
    };
    const run = (a: Pt, b: Pt): Pt[] => Array.from({ length: 41 }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / 40, a[1] + ((b[1] - a[1]) * k) / 40] as Pt);
    const sym = this.markers.currentStyle.symmetry;
    if (mode === 'mirror-x' || mode === 'rotate-180') line(run([e.w / 2, 0], [e.w / 2, e.h]), sym);
    if (mode === 'mirror-y' || mode === 'rotate-180') line(run([0, e.h / 2], [e.w, e.h / 2]), sym);
    const image = (p: Pt): Pt => [mode === 'mirror-y' ? p[0] : e.w - p[0], mode === 'mirror-x' ? p[1] : e.h - p[1]];
    for (const s of doc.folder.doc.players) {
      const c = image(s.start);
      line(ringPoints('circle', c, this.deps.padRadius, 32), sym);
    }
  }

  // ── markers

  setPreview(p: ToolPreview | null, opts: PreviewOptions = {}): void { this.markers.setPreview(p, this.doc?.folder.doc ?? null, opts); }

  /** New colours for the markers, the decal and the overlays (the screens' theme); everything drawn is redrawn with them. */
  setStyle(patch: Partial<EditorViewStyle>): void {
    const style = mergeViewStyle(this.markers.currentStyle, patch);
    this.markers.setStyle(style);
    this.overlay.palette = overlayPalette(style);
    if (this.doc !== null) {
      if (this.overlayMode !== 'none') this.refreshOverlay(null);
      if (this.gridOn) this.buildGrid();
      this.refreshSymmetry();
      this.pendingEntities = true;
      this.schedule();
    }
  }
  setSelection(refs: EntityRef[]): void { this.markers.setSelection(refs); }
  redrawMarkers(): void { this.markers.rebuild(); }
  setAi(derived: DerivedAi, showPaths: boolean, showLanes: boolean): void {
    this.markers.setAi(derived, showPaths, showLanes);
    this.pendingEntities = true;
    this.schedule();
  }
  setFindings(f: Finding[]): void {
    this.markers.setFindings(f);
    this.pendingEntities = true;
    this.schedule();
  }

  /** The world point a unit of height maps to, for callers that need it. */
  static readonly HEIGHT_UNIT = HEIGHT_UNIT;

  close(): void {
    this.unsub?.();
    this.unsub = null;
    this.doc = null;
  }

  dispose(): void {
    this.close();
    for (const l of [...this.gridLines, ...this.symLines]) l.dispose();
    this.overlay.dispose();
    this.markers.dispose();
    this.terrain.dispose();
    this.root.dispose(false, false);
  }
}
