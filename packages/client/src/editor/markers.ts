// The editor's markers (docs/plans/maps-2050.md MK-8, styled in MK-9): what is placed on the ground besides the ground itself, drawn with Babylon primitives in the same map root as the
// terrain so they follow it. Objects (by role), starts with their build pad and a numbered badge, roads, bridges, water, the AI's lanes, paths and areas, the analyser's findings,
// the selection, the brush decal and the tool's preview. Colours come from an `EditorViewStyle` (the screens' theme). Rings, paths and outlines are bands of a set width laid on
// the ground (`strip.ts`): a WebGL lines mesh is one pixel wide at every zoom and screen, which does not read at 2560 x 1440. The brush decal keeps a constant width on screen.

import {
  Color3, DynamicTexture, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode, Vector3, VertexBuffer, VertexData,
  type InstancedMesh, type Scene,
} from '@babylonjs/core';
import type { MapSrcV0 } from '@threat-command/packs';
import type { EntityRef, Pt, ToolPreview } from '@threat-command/mapkit';
import { densify, ringPoints, triangulate } from './geometry';
import { bandOutline, stripGeometry } from './strip';
import type { P3 } from './strip';
import { DEFAULT_VIEW_STYLE, mergeViewStyle } from './viewStyle';
import type { EditorViewStyle } from './viewStyle';
import { keepPixels } from '../render/dynamicPixels';

export type Role = 'supply' | 'tech' | 'prop' | 'other';

export interface DerivedAi {
  paths: { label: string; target: number; points: Pt[] }[];
  areas: { name: string; points: Pt[] }[];
}

export interface Finding { code: string; severity: 'error' | 'warning'; message: string; pos: Pt | null }

export interface MarkerOptions {
  roleOf: (template: string) => Role;
  /** Radius of the build pad drawn around each start (the palette's build-list radius). */
  padRadius: number;
  /** Hex colours of players 1, 2, ... (index 0 is player 1); a style's `players` replaces them. */
  playerColors: readonly string[];
  /** Ground height under a world point. */
  heightAt: (x: number, y: number) => number;
}

/** What the decal shows besides its edge: the half-strength ring of a height brush; and what a placed object's ghost is (the place tool's template). */
export interface PreviewOptions { halfRing?: boolean; ghostRole?: Role }

const LIFT = 2;
/** Band widths in world units (about pixels at the default camera) and the decal's width in screen pixels. */
const W = { pad: 4, path: 3, area: 2.5, road: 6, bridge: 8, water: 2, selection: 4, finding: 4, preview: 3, decalPx: 2.25, halfPx: 1.25 } as const;

const color = (hex: string): Color3 => Color3.FromHexString(/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#ffffff');

/** One band mesh updated in place while its vertex count stays the same (a pointer move should not make a new mesh every frame). */
class StripSlot {
  private mesh: Mesh | null = null;
  private verts = 0;
  constructor(private readonly scene: Scene, private readonly parent: TransformNode, private readonly name: string, private material: StandardMaterial) {}

  setMaterial(m: StandardMaterial): void { this.material = m; if (this.mesh !== null) this.mesh.material = m; }

  set(points: P3[] | null, width: number, closed = false): void {
    if (points === null || points.length < 2) { this.mesh?.setEnabled(false); return; }
    const g = stripGeometry(points, width, closed);
    if (this.mesh !== null && this.verts === g.positions.length) {
      this.mesh.updateVerticesData(VertexBuffer.PositionKind, g.positions);
      this.mesh.refreshBoundingInfo();
      this.mesh.setEnabled(true);
      return;
    }
    this.mesh?.dispose();
    const mesh = new Mesh(this.name, this.scene);
    const vd = new VertexData();
    vd.positions = g.positions;
    vd.indices = g.indices;
    vd.applyToMesh(mesh, true);
    mesh.material = this.material;
    mesh.parent = this.parent;
    mesh.isPickable = false;
    mesh.renderingGroupId = 1;
    this.mesh = mesh;
    this.verts = g.positions.length;
  }

  dispose(): void { this.mesh?.dispose(); this.mesh = null; }
}

export class MarkerLayer {
  private group: TransformNode;
  private selection: TransformNode;
  private readonly bases = new Map<string, Mesh>();
  private readonly mats = new Map<string, StandardMaterial>();
  private readonly decal: StripSlot;
  private readonly decalHalf: StripSlot;
  private readonly decalDot: StripSlot;
  private readonly previewLine: StripSlot;
  private ghost: InstancedMesh | null = null;
  private doc: MapSrcV0 | null = null;
  private derived: DerivedAi = { paths: [], areas: [] };
  private findings: Finding[] = [];
  private refs: EntityRef[] = [];
  private showAi = true;
  private showLanes = false;
  private style: EditorViewStyle;
  /** The badges' own textures and materials (the shared colour materials are kept across syncs). */
  private badgeParts: { dispose(): void }[] = [];
  /** An unrotated node for the badges (see `badge`), shown and hidden with the map root. */
  private readonly badgeRoot: TransformNode;
  /** What the last `sync` drew, for QA: counts per kind. */
  stats = { objects: 0, starts: 0, roads: 0, bridges: 0, water: 0, aiPaths: 0, aiAreas: 0, lanes: 0, findings: 0 };

  constructor(private readonly scene: Scene, private readonly root: TransformNode, private readonly opts: MarkerOptions) {
    this.style = mergeViewStyle(DEFAULT_VIEW_STYLE, { players: [...opts.playerColors] });
    this.group = new TransformNode('editor-markers', scene);
    this.group.parent = root;
    this.selection = new TransformNode('editor-selection', scene);
    this.selection.parent = root;
    this.badgeRoot = new TransformNode('editor-badges', scene);
    this.badgeRoot.setEnabled(root.isEnabled(false));
    root.onEnabledStateChangedObservable.add((on) => this.badgeRoot.setEnabled(on));
    this.decal = new StripSlot(scene, root, 'editor-decal', this.flat(this.style.brush));
    this.decalHalf = new StripSlot(scene, root, 'editor-decal-half', this.flat(this.style.brush, 0.55));
    this.decalDot = new StripSlot(scene, root, 'editor-decal-dot', this.flat(this.style.brush));
    this.previewLine = new StripSlot(scene, root, 'editor-preview', this.flat(this.style.preview));
  }

  /** The colours in use. */
  get currentStyle(): Readonly<EditorViewStyle> { return this.style; }

  /** New colours: the next `sync` and preview use them (the view calls `sync` right after). */
  setStyle(style: Readonly<EditorViewStyle>): void {
    this.style = mergeViewStyle(style, {});
    this.decal.setMaterial(this.flat(style.brush));
    this.decalHalf.setMaterial(this.flat(style.brush, 0.55));
    this.decalDot.setMaterial(this.flat(style.brush));
    this.previewLine.setMaterial(this.flat(style.preview));
  }

  private player(i: number): string { return this.style.players[i] ?? '#ffffff'; }

  private drape(pts: readonly Pt[], closed = false, lift = LIFT, step = 25): P3[] {
    return densify(pts, step, closed).map(([x, y]) => [x, y, this.opts.heightAt(x, y) + lift] as P3);
  }

  /** An unlit colour for bands and badges (the same colour whatever the sun). */
  private flat(hex: string, alpha = 1): StandardMaterial {
    const key = `flat:${hex}:${alpha}`;
    let m = this.mats.get(key);
    if (m === undefined) {
      m = new StandardMaterial(`editor-flat-${hex}`, this.scene);
      m.disableLighting = true;
      m.emissiveColor = color(hex);
      m.backFaceCulling = false;
      m.alpha = alpha;
      this.mats.set(key, m);
    }
    return m;
  }

  /** A lit colour for the solid markers, with enough self-light to keep its hue in shade. */
  private mat(hex: string, alpha = 1): StandardMaterial {
    const key = `lit:${hex}:${alpha}`;
    let m = this.mats.get(key);
    if (m === undefined) {
      m = new StandardMaterial(`editor-mat-${hex}`, this.scene);
      m.diffuseColor = color(hex);
      m.emissiveColor = color(hex).scale(0.45);
      m.specularColor = Color3.Black();
      m.alpha = alpha;
      this.mats.set(key, m);
    }
    return m;
  }

  /** A hidden source mesh of a shape (Z up, in map space) that instances are made from. */
  private base(key: string, make: () => Mesh, hex: string, alpha = 1): Mesh {
    const id = `${key}:${hex}:${alpha}`;
    let m = this.bases.get(id);
    if (m === undefined) {
      m = make();
      m.rotation.x = Math.PI / 2;
      m.bakeCurrentTransformIntoVertices();
      m.material = this.mat(hex, alpha);
      m.parent = this.root;
      m.isVisible = false;
      m.isPickable = false;
      this.bases.set(id, m);
    }
    return m;
  }

  private roleColor(role: Role): string {
    const s = this.style;
    return role === 'supply' ? s.supply : role === 'tech' ? s.tech : role === 'prop' ? s.prop : s.other;
  }

  private shape(role: Role, hex: string, alpha = 1): Mesh {
    const s = this.scene;
    switch (role) {
      // a supply site is the thing a map is balanced around: the largest, brightest marker, a squat hexagon
      case 'supply': return this.base('supply', () => MeshBuilder.CreateCylinder('m-supply', { height: 12, diameter: 30, tessellation: 6 }, s), hex, alpha);
      case 'tech': return this.base('tech', () => MeshBuilder.CreatePolyhedron('m-tech', { type: 1, size: 12 }, s), hex, alpha);
      case 'prop': return this.base('prop', () => MeshBuilder.CreateCylinder('m-prop', { height: 14, diameterTop: 0, diameterBottom: 11, tessellation: 8 }, s), hex, alpha);
      default: return this.base('other', () => MeshBuilder.CreateBox('m-other', { width: 12, height: 12, depth: 12 }, s), hex, alpha);
    }
  }

  private put(parent: TransformNode, src: Mesh, x: number, y: number, lift: number, angle = 0): InstancedMesh {
    const inst = src.createInstance(`${src.name}-i`);
    inst.parent = parent;
    inst.position.set(x, y, this.opts.heightAt(x, y) + lift);
    inst.rotationQuaternion = Quaternion.RotationAxis(new Vector3(0, 0, 1), angle);
    inst.isPickable = false;
    return inst;
  }

  /** A band mesh (not updated afterwards) under `parent`. */
  private band(parent: TransformNode, pts: P3[], width: number, hex: string, closed = false, alpha = 1): void {
    if (pts.length < 2) return;
    const g = stripGeometry(pts, width, closed);
    const mesh = new Mesh('editor-band', this.scene);
    const vd = new VertexData();
    vd.positions = g.positions;
    vd.indices = g.indices;
    vd.applyToMesh(mesh);
    mesh.material = this.flat(hex, alpha);
    mesh.parent = parent;
    mesh.isPickable = false;
    mesh.renderingGroupId = 1;
  }

  /** A start's badge: its number in white on a disc of its colour, facing the camera. */
  private badge(parent: TransformNode, text: string, hex: string, x: number, y: number, z: number): void {
    const key = `badge-${text}-${hex}`;
    const tex = new DynamicTexture(key, { width: 128, height: 128 }, this.scene, true);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 128);
    ctx.beginPath();
    ctx.arc(64, 64, 56, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(14, 13, 12, 0.78)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(64, 64, 49, 0, Math.PI * 2);
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 64px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 64, 68);
    tex.update(); keepPixels(tex);
    const plane = MeshBuilder.CreatePlane(key, { size: 44 }, this.scene);
    const m = new StandardMaterial(`${key}-mat`, this.scene);
    m.disableLighting = true;
    m.emissiveTexture = tex;
    m.opacityTexture = tex;
    m.backFaceCulling = false;
    plane.material = m;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    // a billboard takes only its parent's position, not its rotation (Babylon's `BillboardUseParentOrientation` is off), so it is placed in world space itself
    void parent;
    plane.parent = this.badgeRoot;
    plane.position.copyFrom(Vector3.TransformCoordinates(new Vector3(x, y, z), this.root.computeWorldMatrix(true)));
    plane.isPickable = false;
    plane.renderingGroupId = 1;
    this.badgeParts.push(tex, m, plane);
  }

  /** What to draw of the AI: the derived paths and areas from the last compile, and the stored lanes. */
  setAi(derived: DerivedAi, showPaths: boolean, showLanes: boolean): void {
    this.derived = derived;
    this.showAi = showPaths;
    this.showLanes = showLanes;
  }

  setFindings(f: Finding[]): void { this.findings = f; }

  /** Draws the document's entities again. */
  /** Draws everything again from new source meshes. A game played in the same scene leaves the old ones undrawn: their instances stay in the scene but none reaches the screen. */
  rebuild(): void {
    this.ghost?.dispose();
    this.ghost = null;
    for (const m of this.bases.values()) m.dispose();
    this.bases.clear();
    if (this.doc !== null) this.sync(this.doc);
  }

  sync(doc: MapSrcV0): void {
    this.doc = doc;
    this.group.dispose(false, false);
    for (const b of this.badgeParts) b.dispose();
    this.badgeParts = [];
    this.group = new TransformNode('editor-markers', this.scene);
    this.group.parent = this.root;
    const g = this.group;
    const s = this.style;
    const st = { objects: 0, starts: 0, roads: 0, bridges: 0, water: 0, aiPaths: 0, aiAreas: 0, lanes: 0, findings: 0 };

    for (const o of doc.objects) {
      const role = this.opts.roleOf(o.template);
      const m = /^player(\d+)$/.exec(o.owner);
      const hex = m !== null ? this.player(Number(m[1]) - 1) : this.roleColor(role);
      this.put(g, this.shape(role, hex), o.pos[0], o.pos[1], (role === 'supply' ? 6 : 7) + o.z, o.angle);
      st.objects++;
    }

    doc.players.forEach((p, i) => {
      const hex = this.player(i);
      const pole = this.base('start', () => MeshBuilder.CreateCylinder('m-start', { height: 70, diameter: 5, tessellation: 8 }, this.scene), hex);
      this.put(g, pole, p.start[0], p.start[1], 35);
      const flag = this.base('flag', () => MeshBuilder.CreateBox('m-flag', { width: 26, height: 2, depth: 16 }, this.scene), hex);
      this.put(g, flag, p.start[0] + 13, p.start[1], 62);
      this.band(g, this.drape(ringPoints('circle', p.start, this.opts.padRadius, 72), false, LIFT + 1), W.pad, hex);
      this.band(g, this.drape(ringPoints('circle', p.start, 16, 24), false, LIFT + 1), W.pad, hex);
      this.badge(g, String(i + 1), hex, p.start[0], p.start[1], this.opts.heightAt(p.start[0], p.start[1]) + 100);
      st.starts++;
    });

    for (const r of doc.roads) { this.band(g, this.drape(r.points, false, LIFT + 0.5, 15), W.road, s.road); st.roads++; }
    for (const b of doc.bridges) { this.band(g, this.drape([b.from, b.to], false, 6, 10), W.bridge, s.bridge); st.bridges++; }
    for (const w of doc.water) {
      const pts = w.points;
      this.band(g, pts.map(([x, y]) => [x, y, w.height + 0.6] as P3), W.water, s.water, true);
      const tris = triangulate(pts);
      if (tris.length > 0) {
        const mesh = new Mesh('editor-water', this.scene);
        const vd = new VertexData();
        vd.positions = pts.flatMap(([x, y]) => [x, y, w.height]);
        vd.indices = tris;
        vd.applyToMesh(mesh);
        mesh.material = this.flat(s.water, 0.38);
        mesh.parent = g;
        mesh.isPickable = false;
      }
      st.water++;
    }

    if (this.showAi) {
      const hand = new Set(doc.ai.paths.map((p) => `${p.label}:${p.target}`));
      const pathColor: Record<string, string> = { center: s.pathCenter, flank: s.pathFlank, backdoor: s.pathBackdoor };
      const drawPath = (label: string, points: readonly Pt[], locked: boolean): void => {
        const hex = locked ? s.locked : (pathColor[label.toLowerCase()] ?? s.pathCenter);
        this.band(g, this.drape(points, false, LIFT + 3, 20), W.path, hex);
        for (const [x, y] of points) {
          const dot = this.base(locked ? 'wp-hand' : 'wp', () => MeshBuilder.CreateSphere('m-wp', { diameter: locked ? 13 : 9, segments: 6 }, this.scene), hex);
          this.put(g, dot, x, y, LIFT + 4);
        }
        st.aiPaths++;
      };
      for (const p of this.derived.paths) if (!hand.has(`${p.label}:${p.target}`)) drawPath(p.label, p.points, false);
      for (const p of doc.ai.paths) drawPath(p.label, p.points, true);
      const handAreas = new Set(doc.ai.areas.map((a) => a.name));
      for (const a of this.derived.areas) if (!handAreas.has(a.name)) { this.band(g, this.drape(a.points, true, LIFT + 2, 30), W.area, s.area, true, 0.8); st.aiAreas++; }
      for (const a of doc.ai.areas) { this.band(g, this.drape(a.points, true, LIFT + 2, 30), W.area, s.locked, true); st.aiAreas++; }
    }
    if (this.showLanes) {
      for (const l of doc.ai.lanes) { this.band(g, this.drape(l.points, false, LIFT + 5, 30), W.path, s.lane); st.lanes++; }
    }

    for (const f of this.findings) {
      if (f.pos === null) continue;
      const hex = f.severity === 'error' ? s.error : s.warning;
      const pin = this.base('pin', () => MeshBuilder.CreateCylinder('m-pin', { height: 60, diameterTop: 0, diameterBottom: 16, tessellation: 8 }, this.scene), hex);
      this.put(g, pin, f.pos[0], f.pos[1], 36);
      this.band(g, this.drape(ringPoints('circle', f.pos, 34, 32), false, LIFT + 1.5), W.finding, hex);
      st.findings++;
    }
    this.stats = st;
    this.setSelection(this.refs);
  }

  /** Rings around the selected things. */
  setSelection(refs: EntityRef[]): void {
    this.refs = refs;
    this.selection.dispose(false, false);
    this.selection = new TransformNode('editor-selection', this.scene);
    this.selection.parent = this.root;
    const doc = this.doc;
    if (doc === null) return;
    const hex = this.style.selection;
    const ring = (c: Pt, r: number): void => this.band(this.selection, this.drape(ringPoints('circle', c, r, 36), false, LIFT + 6, 30), W.selection, hex);
    const outline = (pts: readonly Pt[], closed: boolean): void => this.band(this.selection, this.drape(pts, closed, LIFT + 6, 15), W.selection, hex, closed);
    for (const r of refs) {
      switch (r.kind) {
        case 'object': { const o = doc.objects.find((x) => x.uid === r.uid); if (o) ring(o.pos, 24); break; }
        case 'start': { const p = doc.players[r.index - 1]; if (p) ring(p.start, 44); break; }
        case 'road': { const o = doc.roads.find((x) => x.uid === r.uid); if (o) outline(o.points, false); break; }
        case 'bridge': { const o = doc.bridges.find((x) => x.uid === r.uid); if (o) outline([o.from, o.to], false); break; }
        case 'water': { const o = doc.water.find((x) => x.uid === r.uid); if (o) outline(o.points, true); break; }
        case 'aiArea': { const o = doc.ai.areas.find((x) => x.name === r.name); if (o) outline(o.points, true); break; }
        case 'aiPath': {
          const p = doc.ai.paths.find((x) => x.label === r.label && x.target === r.target) ?? this.derived.paths.find((x) => x.label === r.label && x.target === r.target);
          const pt = p?.points[r.index];
          if (pt) ring(pt, 16);
          break;
        }
      }
    }
  }

  /** World units per screen pixel at a ground point (the decal is drawn this many units wide per pixel it should take). */
  private worldPerPixel(x: number, y: number): number {
    const cam = this.scene.activeCamera;
    const h = this.scene.getEngine().getRenderHeight();
    if (cam === null || !(h > 0)) return 1;
    const at = Vector3.TransformCoordinates(new Vector3(x, y, this.opts.heightAt(x, y)), this.root.getWorldMatrix());
    const d = Vector3.Distance(cam.globalPosition, at);
    const k = (2 * d * Math.tan(cam.fov / 2)) / h;
    return Number.isFinite(k) && k > 0 ? k : 1;
  }

  /** The brush decal and the tool's preview (a polyline being drawn, a ramp's footprint, an object's ghost). */
  setPreview(p: ToolPreview | null, doc: MapSrcV0 | null, opts: PreviewOptions = {}): void {
    this.ghost?.dispose();
    this.ghost = null;
    this.decal.set(null, 1);
    this.decalHalf.set(null, 1);
    this.decalDot.set(null, 1);
    this.previewLine.set(null, 1);
    if (p === null) return;
    const ground = (pts: [number, number][], lift: number): P3[] => pts.map(([x, y]) => [x, y, this.opts.heightAt(x, y) + lift] as P3);
    switch (p.kind) {
      case 'brush': {
        const k = this.worldPerPixel(p.center[0], p.center[1]);
        this.decal.set(ground(ringPoints(p.shape, p.center, p.radius, 96), LIFT + 1), W.decalPx * k);
        if (opts.halfRing === true) this.decalHalf.set(ground(ringPoints(p.shape, p.center, p.radius / 2, 96), LIFT + 1), W.halfPx * k);
        this.decalDot.set(ground(ringPoints('circle', p.center, 2.5 * k, 16), LIFT + 1), 2 * k);
        break;
      }
      case 'polyline': this.previewLine.set(this.drape(p.points, p.closed, LIFT + 2, 15), W.preview, p.closed); break;
      case 'line': {
        const w = Math.max(W.preview * 2, p.width);
        this.previewLine.set(p.width > 8 ? this.drape(bandOutline(p.a, p.b, w), false, LIFT + 2, 10) : this.drape([p.a, p.b], false, LIFT + 2, 10), W.preview);
        break;
      }
      case 'point': {
        const k = this.worldPerPixel(p.at[0], p.at[1]);
        this.decal.set(ground(ringPoints('circle', p.at, 9 * k, 32), LIFT + 1), W.decalPx * k);
        this.decalDot.set(ground(ringPoints('circle', p.at, 1.5 * k, 12), LIFT + 1), 1.5 * k);
        break;
      }
      case 'ghost': {
        const o = p.ref?.kind === 'object' && doc !== null ? doc.objects.find((x) => x.uid === (p.ref as { uid: string }).uid) : undefined;
        const role = o !== undefined ? this.opts.roleOf(o.template) : (opts.ghostRole ?? 'other');
        this.ghost = this.put(this.root, this.shape(role, this.style.preview, 0.7), p.at[0], p.at[1], 6, p.angle);
        this.previewLine.set(this.drape(ringPoints('circle', p.at, 22, 32), false, LIFT + 1), W.preview);
        break;
      }
    }
  }

  dispose(): void {
    this.group.dispose(false, false);
    this.selection.dispose(false, false);
    for (const b of this.badgeParts) b.dispose();
    this.badgeParts = [];
    this.decal.dispose();
    this.decalHalf.dispose();
    this.decalDot.dispose();
    this.previewLine.dispose();
    this.ghost?.dispose();
    for (const m of this.bases.values()) m.dispose();
    for (const m of this.mats.values()) m.dispose();
    this.badgeRoot.dispose();
    this.bases.clear();
    this.mats.clear();
  }
}
