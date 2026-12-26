// UnitView: shows one unit (a LoadedUnit) in the scene. One PartRuntime per visual-states part;
// each part has a selected state (model + hidden nodes + animation). See milestone-1.md 5.8.
import {
  AbstractMesh, LoadAssetContainerAsync, Vector3,
  type AnimationGroup, type BaseTexture, type AssetContainer, type InstantiatedEntries, type Material, type Observer, type Scene, type TransformNode,
} from '@babylonjs/core';
import type { AnimationModeV0, VisualPartV1 as VisualPartV0, VisualStateV0 } from '@threat-command/packs';
import { resolvePackPath } from '@threat-command/packs';
import { configureDecoders, textureMimeOfPath } from '@threat-command/client/render/decoders';
import type { MeshStat } from '../compare/compareMath';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { HouseColorizer, packPathOfTexture, type TeamColorKind } from '@threat-command/client/render/houseColorApply';
import { parseHouseColor, type HouseColor } from '@threat-command/client/render/houseColor';
import { applyGenFlags, materialExtras, missingTextureDataUrl, tickScrollers, type UvScroller } from '@threat-command/client/render/materials';
import { createPlaceholder } from '@threat-command/client/render/placeholder';
import { retargetGroup } from '@threat-command/client/render/retarget';
import type { ViewerScene } from './scene';
import {
  assertAnimationMode, chooseDefaultState, findAttachTarget, findNodeName, genMaterialFlags, nextIdleIndex, playbackFor, resolveHidden, speedRatio, withPrimitiveParents,
  type GenMaterialFlags, type PlaybackSettings,
} from '@threat-command/client/render/stateLogic';

export interface UnitViewOptions {
  /** Parts without `attachTo` are parented under this node (default: none, the scene origin). */
  anchor?: TransformNode;
  /** When false `setUnit` leaves the camera alone (default true). */
  autoFrame?: boolean;
}

export interface ViewDiagnostic { severity: 'error' | 'warning' | 'info'; code: string; message: string; part?: string }

export interface PartSnapshot {
  key: string;
  renderer: VisualPartV0['renderer'];
  stateIndex: number;
  model: string | null;
  placeholder: boolean;
  /** Mesh nodes (with geometry) that are enabled in the hierarchy. */
  enabledMeshes: number;
  enabledMeshNames: string[];
  hiddenNodes: string[];
  unknownHidden: string[];
  animation: string | null;
  animationIndex: number;
  /** Babylon frame of the clip (60 fps for glTF-loaded clips). */
  frame: number;
  seconds: number;
  duration: number;
  mode: AnimationModeV0 | null;
  playing: boolean;
  missingTargets: number;
  mappedTargets: number;
  attachedTo: string | null;
}
export interface UnitSnapshot { unitId: string | null; parts: PartSnapshot[]; errors: string[]; warnings: string[] }

interface ActiveClip {
  group: AnimationGroup;
  index: number;
  settings: PlaybackSettings;
  /** 1 forward, -1 backward (pingPong flips it at each end). */
  direction: 1 | -1;
  fps: number;
  from: number;
  to: number;
  missing: string[];
  mapped: number;
}

interface PartRuntime {
  def: VisualPartV0;
  stateIndex: number;
  root: TransformNode | null;
  modelRoot: TransformNode | null;
  instance: InstantiatedEntries | null;
  materials: Material[];
  teamMaterials: Array<{ mat: Material; kind: TeamColorKind }>;
  nodes: Map<string, TransformNode>;
  subObjects: string[];
  hidden: string[];
  unknownHidden: string[];
  placeholder: boolean;
  clip: ActiveClip | null;
  attachedTo: string | null;
  scrollers: UvScroller[];
}

export class UnitView {
  private unit: LoadedUnit | null = null;
  private parts: PartRuntime[] = [];
  private containers = new Map<string, Promise<AssetContainer>>();
  private matFlags = new WeakMap<AssetContainer, Map<string, GenMaterialFlags>>();
  private blobUrls = new Map<string, string>();
  private diags: ViewDiagnostic[] = [];
  private generation = 0;
  private teamColor: HouseColor | null = null;
  private colorizer: HouseColorizer;
  private pathByBlobUrl = new Map<string, string>();
  private transportSpeed = 1;
  private modeOverride: AnimationModeV0 | null = null;
  private readonly tickObserver: Observer<Scene>;
  private lastTick = performance.now();
  /** Called after any state change that the UI should redraw for. */
  onChange: () => void = () => {};

  private readonly anchor: TransformNode | null;
  private rest: { min: Vector3; max: Vector3 } | null = null;
  private readonly autoFrame: boolean;

  constructor(private readonly vs: ViewerScene, options: UnitViewOptions = {}) {
    this.anchor = options.anchor ?? null;
    this.autoFrame = options.autoFrame ?? true;
    this.colorizer = this.newColorizer();
    this.tickObserver = vs.scene.onBeforeRenderObservable.add(() => {
      const now = performance.now();
      const dt = (now - this.lastTick) / 1000;
      this.lastTick = now;
      for (const p of this.parts) tickScrollers(p.scrollers, dt);
    }) as Observer<Scene>;
  }

  // ── public API ─────────────────────────────────────────────────────────────

  get unitId(): string | null { return this.unit?.id ?? null; }
  get diagnostics(): readonly ViewDiagnostic[] { return this.diags; }
  get partDefs(): readonly VisualPartV0[] { return this.parts.map((p) => p.def); }

  partInfo(key: string): PartSnapshot | undefined { return this.snapshot().parts.find((p) => p.key === key); }

  async setUnit(unit: LoadedUnit): Promise<void> {
    const gen = ++this.generation;
    this.clearUnit();
    this.unit = unit;
    this.diags = unit.diagnostics.map((d) => ({ severity: d.severity, code: d.code, message: d.message }));
    for (const w of unit.visualStates.warnings) this.diags.push({ severity: 'warning', code: 'importer-warning', message: w });
    this.parts = unit.visualStates.parts.map((def) => ({
      def, stateIndex: chooseDefaultState(def), root: null, modelRoot: null, instance: null, materials: [], teamMaterials: [],
      nodes: new Map(), subObjects: [], hidden: [], unknownHidden: [], placeholder: false, clip: null, attachedTo: null, scrollers: [],
    }));
    for (const p of this.parts) {
      if (p.def.renderer === 'unsupported') this.diag('warning', 'unsupported-renderer', p.def.note ?? 'part cannot be shown', p.def.key);
      await this.loadState(p, p.stateIndex, gen);
      if (gen !== this.generation) return;
    }
    this.refreshAttachments();
    this.measureRest();
    if (this.autoFrame) this.frameCamera();
    for (const p of this.parts) await this.startClip(p, 0, gen);
    this.onChange();
  }

  /** Removes the shown unit (used when the viewer switches to Maps). */
  clear(): void {
    this.generation++;
    this.clearUnit();
    this.onChange();
  }

  async selectState(partKey: string, index: number): Promise<void> {
    const p = this.part(partKey);
    if (!p || index < 0 || index >= p.def.states.length) throw new Error(`no state ${index} in part ${partKey}`);
    const gen = this.generation;
    await this.loadState(p, index, gen);
    if (gen !== this.generation) return;
    this.refreshAttachments();
    this.measureRest();
    await this.startClip(p, 0, gen);
    this.onChange();
  }

  async selectAnimation(partKey: string, index: number): Promise<void> {
    const p = this.part(partKey);
    if (!p) throw new Error(`no part ${partKey}`);
    await this.startClip(p, index, this.generation);
    this.onChange();
  }

  play(partKey?: string): void {
    for (const p of this.target(partKey)) {
      const c = p.clip;
      if (!c) continue;
      if (c.group.isStarted) c.group.play(c.settings.loop);
      else this.beginClip(p, c, c.direction);
    }
    this.onChange();
  }

  pause(partKey?: string): void {
    for (const p of this.target(partKey)) p.clip?.group.pause();
    this.onChange();
  }

  /** Jumps to a time in seconds (clamped to the clip) and pauses there. */
  seek(partKey: string, seconds: number): void {
    const p = this.part(partKey);
    const c = p?.clip;
    if (!p || !c) return;
    const frame = Math.min(c.to, Math.max(c.from, c.from + seconds * c.fps));
    if (!c.group.isStarted) c.group.start(false, 1, c.from, c.to);
    c.group.goToFrame(frame);
    c.group.pause();
    this.onChange();
  }

  setSpeed(speed: number): void {
    this.transportSpeed = speed;
    for (const p of this.parts) {
      const c = p.clip;
      const st = p.def.states[p.stateIndex];
      if (c && st) c.group.speedRatio = speedRatio(st.speedRange, speed, false) * c.direction;
    }
  }

  /** Overrides the animationMode of every state (QA and exploration); null follows the data. */
  async setModeOverride(mode: AnimationModeV0 | null): Promise<void> {
    this.modeOverride = mode === null ? null : assertAnimationMode(mode);
    const gen = this.generation;
    for (const p of this.parts) if (p.clip) await this.startClip(p, p.clip.index, gen);
    this.onChange();
  }

  /** House colour as EA applies it (houseColor.ts); `null` restores the authored look. Resolves when every flagged material is updated. */
  async setTeamColor(hex: string | null): Promise<void> {
    this.teamColor = parseHouseColor(hex);
    const jobs: Promise<void>[] = [];
    for (const p of this.parts) for (const t of p.teamMaterials) jobs.push(this.colorizer.apply(t.mat, t.kind, this.teamColor, p.def.teamColor));
    await Promise.all(jobs);
  }

  /** Texture pixels the unit's first recoloured texture currently shows (QA hook): RGBA at texel (x, y), row 0 = image top. */
  async teamTexel(partKey: string, x: number, y: number): Promise<{ rgba: [number, number, number, number]; name: string; width: number; height: number } | null> {
    const t = this.part(partKey)?.teamMaterials.find((m) => m.kind === 'texture');
    const tex = (t?.mat as { albedoTexture?: BaseTexture | null } | undefined)?.albedoTexture;
    if (!tex) return null;
    const buf = (await tex.readPixels()) as Uint8Array | null;
    if (!buf) return null;
    const { width, height } = tex.getSize();
    const i = (y * width + x) * 4;
    return { rgba: [buf[i] as number, buf[i + 1] as number, buf[i + 2] as number, buf[i + 3] as number], name: tex.name, width, height };
  }

  get colorStats(): HouseColorizer['stats'] { return this.colorizer.stats; }

  worldPosition(partKey: string, nodeName: string): [number, number, number] | null {
    const n = this.part(partKey)?.nodes.get(nodeName);
    if (!n) return null;
    const v = n.getAbsolutePosition();
    return [v.x, v.y, v.z];
  }

  /** Local scale of a node (visibility tracks are scale 0/1 on `<pivot>|meshes`). */
  nodeScale(partKey: string, nodeName: string): [number, number, number] | null {
    const n = this.part(partKey)?.nodes.get(nodeName);
    return n ? [n.scaling.x, n.scaling.y, n.scaling.z] : null;
  }

  snapshot(): UnitSnapshot {
    return {
      unitId: this.unitId,
      parts: this.parts.map((p) => this.snapshotPart(p)),
      errors: this.diags.filter((d) => d.severity === 'error').map((d) => `${d.part ? `[${d.part}] ` : ''}${d.code}: ${d.message}`),
      warnings: this.diags.filter((d) => d.severity === 'warning').map((d) => `${d.part ? `[${d.part}] ` : ''}${d.code}: ${d.message}`),
    };
  }

  /** World-space box of everything shown (enabled meshes with geometry), or null when nothing is. */
  bounds(): { min: Vector3; max: Vector3 } | null {
    let min: Vector3 | null = null;
    let max: Vector3 | null = null;
    for (const p of this.parts) {
      if (!p.root) continue;
      const b = p.root.getHierarchyBoundingVectors(true, (m) => m instanceof AbstractMesh && m.getTotalVertices() > 0 && m.isEnabled(true));
      if (!Number.isFinite(b.min.x) || !Number.isFinite(b.max.x)) continue;
      min = min ? Vector3.Minimize(min, b.min) : b.min.clone();
      max = max ? Vector3.Maximize(max, b.max) : b.max.clone();
    }
    return min && max ? { min, max } : null;
  }

  /**
   * The box of the unit in its rest pose (before any clip runs), measured once per model change with the anchor at the identity,
   * so it is in the unit's own space and never changes while animations play. Null when nothing is shown.
   */
  restBounds(): { min: Vector3; max: Vector3 } | null { return this.rest; }

  private measureRest(): void {
    const a = this.anchor;
    const pos = a?.position.clone(), scl = a?.scaling.clone();
    if (a) { a.position = Vector3.Zero(); a.scaling = new Vector3(1, 1, 1); a.computeWorldMatrix(true); }
    this.rest = this.bounds();
    if (a && pos && scl) { a.position = pos; a.scaling = scl; a.computeWorldMatrix(true); }
  }

  /** One entry per drawn mesh (enabled, with geometry, not a placeholder) for the Compare statistics. */
  meshStats(): MeshStat[] {
    const out: MeshStat[] = [];
    for (const p of this.parts) {
      if (!p.root || p.placeholder) continue;
      const others = this.parts.filter((o) => o !== p && o.root && o.root.isDescendantOf(p.root as TransformNode)).map((o) => o.root as TransformNode);
      for (const m of p.root.getChildMeshes(false)) {
        if (m.getTotalVertices() === 0 || !m.isEnabled(true) || (m.metadata as { placeholder?: boolean } | null)?.placeholder) continue;
        if (others.some((r) => m.isDescendantOf(r))) continue;
        const mat = m.material;
        const textures = mat ? mat.getActiveTextures().map((t) => {
          const s = t.getSize();
          return { key: String(t.uniqueId), width: s.width, height: s.height };
        }) : [];
        out.push({ triangles: m.getTotalIndices() / 3, vertices: m.getTotalVertices(), material: mat ? String(mat.uniqueId) : null, textures });
      }
    }
    return out;
  }

  /** Subobject mesh node names of the part's current model (for the hide/show readout). */
  subObjects(partKey: string): readonly string[] { return this.part(partKey)?.subObjects ?? []; }

  dispose(): void {
    this.generation++;
    this.clearUnit();
    this.vs.scene.onBeforeRenderObservable.remove(this.tickObserver);
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private part(key: string): PartRuntime | undefined { return this.parts.find((p) => p.def.key === key); }
  private target(key?: string): PartRuntime[] { return key === undefined ? this.parts : this.parts.filter((p) => p.def.key === key); }
  private diag(severity: ViewDiagnostic['severity'], code: string, message: string, part?: string): void {
    const d: ViewDiagnostic = { severity, code, message, ...(part !== undefined ? { part } : {}) };
    if (!this.diags.some((x) => x.code === code && x.message === message && x.part === part)) this.diags.push(d);
  }

  private snapshotPart(p: PartRuntime): PartSnapshot {
    const state = p.def.states[p.stateIndex];
    // Meshes of parts attached to this one hang under its bones; they are counted for their own part.
    const others = this.parts.filter((o) => o !== p && o.root && p.root && o.root.isDescendantOf(p.root)).map((o) => o.root as TransformNode);
    const meshes = p.root
      ? p.root.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0 && m.isEnabled(true)
        && !(m.metadata as { placeholder?: boolean } | null)?.placeholder && !others.some((r) => m.isDescendantOf(r)))
      : [];
    const c = p.clip;
    const frame = c ? this.currentFrame(c) : 0;
    return {
      key: p.def.key,
      renderer: p.def.renderer,
      stateIndex: p.stateIndex,
      model: state?.model ?? null,
      placeholder: p.placeholder,
      enabledMeshes: meshes.length,
      enabledMeshNames: meshes.map((m) => m.name).sort(),
      hiddenNodes: [...p.hidden].sort(),
      unknownHidden: [...p.unknownHidden],
      animation: c ? (state?.animations[c.index]?.clip ?? null) : null,
      animationIndex: c ? c.index : -1,
      frame,
      seconds: c ? (frame - c.from) / c.fps : 0,
      duration: c ? (c.to - c.from) / c.fps : 0,
      mode: c ? (this.modeOverride ?? state?.animationMode ?? 'once') : null,
      playing: c ? c.group.isPlaying : false,
      missingTargets: c ? c.missing.length : 0,
      mappedTargets: c ? c.mapped : 0,
      attachedTo: p.attachedTo,
    };
  }

  private currentFrame(c: ActiveClip): number {
    const a = c.group.animatables[0];
    if (a) return a.masterFrame;
    return c.direction === -1 ? c.from : c.to;
  }

  private clearUnit(): void {
    for (const p of this.parts) this.disposePartScene(p);
    this.parts = [];
    this.rest = null;
    for (const c of this.containers.values()) void c.then((x) => x.dispose()).catch(() => {});
    this.containers.clear();
    for (const u of this.blobUrls.values()) URL.revokeObjectURL(u);
    this.blobUrls.clear();
    this.pathByBlobUrl.clear();
    this.colorizer.dispose();
    this.colorizer = this.newColorizer();
    this.unit = null;
    this.diags = [];
  }

  private disposePartScene(p: PartRuntime): void {
    // Children attached to this part must survive its disposal.
    for (const other of this.parts) {
      if (other !== p && other.root && p.root && other.root.parent && other.root.isDescendantOf(p.root)) other.root.parent = this.anchor;
    }
    this.disposeClip(p);
    for (const m of p.materials) m.dispose(false, false);
    p.materials = []; p.teamMaterials = []; p.scrollers = [];
    if (p.instance) { p.instance.dispose(); p.instance = null; }
    else p.root?.dispose(false, true);
    p.root = null; p.modelRoot = null; p.nodes = new Map(); p.subObjects = []; p.hidden = []; p.unknownHidden = [];
    p.placeholder = false; p.attachedTo = null;
  }

  private disposeClip(p: PartRuntime): void {
    if (p.clip) { p.clip.group.dispose(); p.clip = null; }
  }

  private async container(path: string): Promise<AssetContainer> {
    const hit = this.containers.get(path);
    if (hit) return hit;
    const unit = this.unit;
    if (!unit) throw new Error('no unit');
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    const p = (async () => {
      const bytes = await unit.pack.read(path);
      configureDecoders(); // our own meshopt and KTX2 decoders, never Babylon's CDN (DS-2)
      return LoadAssetContainerAsync(bytes, this.vs.scene, {
        pluginExtension: '.glb',
        rootUrl: `pack:${dir}`,
        pluginOptions: { gltf: { preprocessUrlAsync: (url: string) => this.textureUrl(url) } },
      });
    })();
    this.containers.set(path, p);
    p.catch(() => this.containers.delete(path));
    return p;
  }

  /** Maps a glTF URI ("pack:models/../textures/a.png") to a blob URL read from the pack. */
  private async textureUrl(url: string): Promise<string> {
    const unit = this.unit;
    const rel = url.startsWith('pack:') ? url.slice(5) : url;
    const path = resolvePackPath('_root', rel);
    if (!unit || path === null) { this.diag('error', 'bad-texture-uri', `texture reference leaves the pack: ${rel}`); return missingTextureDataUrl(); }
    const cached = this.blobUrls.get(path);
    if (cached) return cached;
    if (!(await unit.pack.has(path))) {
      this.diag('warning', 'missing-texture', `texture not in pack: ${path}`);
      const u = missingTextureDataUrl();
      this.blobUrls.set(path, u);
      return u;
    }
    const bytes = await unit.pack.read(path);
    const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: textureMimeOfPath(path) }));
    this.blobUrls.set(path, u);
    this.pathByBlobUrl.set(u, path);
    return u;
  }

  private newColorizer(): HouseColorizer {
    return new HouseColorizer(this.vs.scene, {
      pathOf: (tex) => packPathOfTexture(tex, this.pathByBlobUrl),
      read: async (path) => {
        const unit = this.unit;
        if (!unit) throw new Error('no unit');
        return unit.pack.read(path);
      },
    });
  }

  private flagsFor(container: AssetContainer): Map<string, GenMaterialFlags> {
    let m = this.matFlags.get(container);
    if (!m) {
      m = new Map(container.materials.map((mat) => [mat.name, genMaterialFlags(materialExtras(mat))]));
      this.matFlags.set(container, m);
    }
    return m;
  }

  private async loadState(p: PartRuntime, index: number, gen: number): Promise<void> {
    this.disposePartScene(p);
    p.stateIndex = index;
    const state = p.def.states[index];
    if (!state || p.def.renderer === 'none' || p.def.renderer === 'unsupported') return;
    if (state.model === null) return; // "Model = NONE": nothing to draw
    const modelPath = state.model;
    try {
      const unit = this.unit;
      if (!unit) return;
      if (!(await unit.pack.has(modelPath))) throw new Error(`model not in pack: ${modelPath}`);
      const container = await this.container(modelPath);
      if (gen !== this.generation) return;
      const inst = container.instantiateModelsToScene((n) => n, true);
      p.instance = inst;
      const root = inst.rootNodes[0] as TransformNode;
      root.setEnabled(true);
      p.root = root;
      if (this.anchor) root.parent = this.anchor;
      p.modelRoot = (root.getChildren(undefined, true)[0] as TransformNode | undefined) ?? null;
      const flags = this.flagsFor(container);
      const teamJobs: Promise<void>[] = [];
      for (const n of root.getDescendants(false)) {
        const tn = n as TransformNode;
        if (!p.nodes.has(tn.name)) p.nodes.set(tn.name, tn);
        if (n instanceof AbstractMesh && n.getTotalVertices() > 0) {
          p.subObjects.push(n.name);
          const mat = n.material;
          if (mat && !p.materials.includes(mat)) {
            p.materials.push(mat);
            const f = flags.get(mat.name) ?? genMaterialFlags(materialExtras(mat));
            applyGenFlags(mat, f, p.scrollers);
            if (f.teamColor && p.def.teamColor) {
              p.teamMaterials.push({ mat, kind: f.teamColor });
              if (this.teamColor !== null) teamJobs.push(this.colorizer.apply(mat, f.teamColor, this.teamColor, p.def.teamColor));
            }
          }
        }
      }
      await Promise.all(teamJobs);
      const { hide, unknown } = resolveHidden(withPrimitiveParents(p.subObjects), state.hiddenNodes);
      for (const name of hide) p.nodes.get(name)?.setEnabled(false);
      p.hidden = hide;
      p.unknownHidden = unknown;
      for (const u of unknown) this.diag('warning', 'missing-subobject', `hidden node "${u}" is not in ${modelPath}`, p.def.key);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.diag('error', 'model-load-failed', `${modelPath}: ${message}`, p.def.key);
      this.disposePartScene(p);
      p.root = createPlaceholder(this.vs.scene, p.def.key, modelPath.replace(/^models\//, ''));
      if (this.anchor) p.root.parent = this.anchor;
      p.placeholder = true;
    }
  }

  /** Parents every attached part to its bone; a bone that is missing is reported, not hidden. */
  private refreshAttachments(): void {
    for (const p of this.parts) {
      if (!p.def.attachTo || !p.root) continue;
      const target = findAttachTarget(
        this.parts.map((x) => x.def), p.def.key,
        (partKey, bone) => {
          const t = this.part(partKey);
          return t && !t.placeholder ? findNodeName(t.nodes.keys(), bone) : undefined;
        },
      );
      if (!target || !target.ok) {
        p.attachedTo = null;
        p.root.parent = this.anchor;
        if (target && !target.ok) this.diag('warning', 'attach-failed', target.reason, p.def.key);
        continue;
      }
      const bone = this.part(target.targetPart)?.nodes.get(target.bone);
      if (!bone) continue;
      p.root.parent = bone;
      p.root.position.setAll(0);
      // The bone is already in model space (Z-up) under its own root rotation; the attached
      // model's own Z-up -> Y-up root rotation would apply a second time, so drop it.
      if (p.modelRoot) { p.modelRoot.rotationQuaternion = null; p.modelRoot.rotation.setAll(0); }
      p.attachedTo = `${target.targetPart}:${target.bone}`;
    }
  }

  private frameCamera(): void {
    const b = this.bounds();
    if (b) this.vs.frame(b.min, b.max);
  }

  private async startClip(p: PartRuntime, index: number, gen: number): Promise<void> {
    this.disposeClip(p);
    const state = p.def.states[p.stateIndex];
    const ref = state?.animations[index];
    if (!state || !ref || !p.root || p.placeholder) return;
    if (ref.asset === null) { this.diag('warning', 'missing-animation', `clip ${ref.clip} has no asset`, p.def.key); return; }
    try {
      const unit = this.unit;
      if (!unit || !(await unit.pack.has(ref.asset))) throw new Error(`animation not in pack: ${ref.asset}`);
      const container = await this.container(ref.asset);
      if (gen !== this.generation || p.def.states[p.stateIndex] !== state) return;
      const want = ref.clip.toLowerCase();
      const src = container.animationGroups.find((g) => g.name.toLowerCase() === want)
        ?? (container.animationGroups.length === 1 ? container.animationGroups[0] : undefined);
      if (!src) throw new Error(`clip "${ref.clip}" not found in ${ref.asset}`);
      const { group, missing, mapped } = retargetGroup(this.vs.scene, src, p.nodes, `${p.def.key}:${ref.clip}`);
      for (const m of missing) this.diag('warning', 'retarget-miss', `clip ${ref.clip}: no node "${m}"`, p.def.key);
      const first = group.targetedAnimations[0]?.animation;
      const fps = first?.framePerSecond ?? 60;
      const settings = playbackFor(this.modeOverride ?? state.animationMode);
      const clip: ActiveClip = {
        group, index, settings, direction: settings.reverse ? -1 : 1, fps, from: group.from, to: group.to, missing, mapped,
      };
      p.clip = clip;
      group.onAnimationGroupEndObservable.add(() => this.onClipEnd(p, clip, state));
      this.beginClip(p, clip, clip.direction);
    } catch (e) {
      this.diag('error', 'animation-failed', e instanceof Error ? e.message : String(e), p.def.key);
    }
  }

  private beginClip(p: PartRuntime, c: ActiveClip, direction: 1 | -1): void {
    const st = p.def.states[p.stateIndex];
    if (!st) return;
    c.direction = direction;
    const ratio = speedRatio(st.speedRange, this.transportSpeed, false) * direction;
    c.group.start(c.settings.loop, ratio, c.from, c.to);
    if (c.settings.manual) { c.group.goToFrame(c.from); c.group.pause(); }
  }

  private onClipEnd(p: PartRuntime, c: ActiveClip, state: VisualStateV0): void {
    if (p.clip !== c) return;
    if (c.settings.pingPong) {
      queueMicrotask(() => { if (p.clip === c) this.beginClip(p, c, c.direction === 1 ? -1 : 1); });
      return;
    }
    if (state.animations[c.index]?.idle) {
      const next = nextIdleIndex(state.animations, c.index);
      queueMicrotask(() => { if (p.clip === c) void this.startClip(p, next, this.generation).then(() => this.onChange()); });
    }
    // once / onceBackwards: the targets keep their last pose (hold).
    this.onChange();
  }
}
