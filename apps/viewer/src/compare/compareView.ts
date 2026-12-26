// CompareView: two UnitViews in one scene, the Zero Hour unit on the left and ours on the right, with one shared camera.
// Each side hangs under its own anchor node, so layout, scaling and clearing one side never touches the other.
import { Camera, Matrix, TransformNode, Vector3 } from '@babylonjs/core';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import type { ViewerScene } from '../render/scene';
import { UnitView } from '../render/unitView';
import {
  aggregateStats, closeupPose, gameZoomPose, layoutSideBySide, sameSizeScale, scaleSize, sizeOf,
  type Bounds, type SideStats, type Size, type SizeRule,
} from './compareMath';

export type CompareCamera = 'game' | 'closeup';
export type Side = 'zh' | 'ours';

export interface SideReport {
  unitId: string | null;
  /** Measured at scale 1, in the model's own units. */
  nativeSize: Size | null;
  /** What is on screen: the native size times the scale factor (equal to nativeSize for the Zero Hour side). */
  shownSize: Size | null;
  stats: SideStats | null;
  errors: string[];
  warnings: string[];
}

export interface CompareReport {
  zh: SideReport;
  ours: SideReport;
  sameSize: boolean;
  /** Scale applied to our model (1 when same size is off). */
  scale: number;
  /** Which extent "same size" matched: the largest horizontal extent, or the height (infantry). */
  rule: SizeRule;
  camera: CompareCamera | null;
  errors: string[];
}

const toBounds = (b: { min: Vector3; max: Vector3 }): Bounds => ({ min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] });

export class CompareView {
  readonly zh: UnitView;
  readonly ours: UnitView;
  private readonly anchors: Record<Side, TransformNode>;
  private native: Record<Side, Bounds | null> = { zh: null, ours: null };
  private sameSize = true;
  private scale = 1;
  private rule: SizeRule = 'horizontal';
  private placed: Bounds | null = null;
  private cam: CompareCamera | null = null;
  private saved: { lower: number; upper: number; minZ: number; maxZ: number; fov: number; fovMode: number; turntable: boolean } | null = null;
  /** Load failures (a unit that would not load); view diagnostics are added on top in `report()`. */
  readonly errors: string[] = [];

  constructor(private readonly vs: ViewerScene) {
    this.anchors = {
      zh: new TransformNode('compare:zh', vs.scene),
      ours: new TransformNode('compare:ours', vs.scene),
    };
    this.zh = new UnitView(vs, { anchor: this.anchors.zh, autoFrame: false });
    this.ours = new UnitView(vs, { anchor: this.anchors.ours, autoFrame: false });
    // A window resize changes the aspect ratio the close-up was fitted for.
    vs.engine.onResizeObservable.add(() => { if (this.saved && this.cam === 'closeup') this.camera('closeup'); });
  }

  setRule(rule: SizeRule): void {
    if (rule === this.rule) return;
    this.rule = rule;
    this.layout();
  }

  private view(side: Side): UnitView { return side === 'zh' ? this.zh : this.ours; }

  /** Turntable off, wide camera limits; the previous settings come back on `leave()`. */
  enter(): void {
    const cam = this.vs.camera;
    if (!this.saved) {
      this.saved = {
        lower: cam.lowerRadiusLimit ?? 0, upper: cam.upperRadiusLimit ?? 0, minZ: cam.minZ, maxZ: cam.maxZ, fov: cam.fov, fovMode: cam.fovMode,
        turntable: cam.useAutoRotationBehavior,
      };
    }
    this.vs.setTurntable(false);
    cam.lowerRadiusLimit = 0.5; cam.upperRadiusLimit = 12000;
    cam.minZ = 0.5; cam.maxZ = 8000;
  }

  leave(): void {
    this.zh.clear(); this.ours.clear();
    this.native = { zh: null, ours: null }; this.placed = null; this.cam = null; this.scale = 1;
    const cam = this.vs.camera;
    const s = this.saved;
    if (s) {
      cam.lowerRadiusLimit = s.lower; cam.upperRadiusLimit = s.upper; cam.minZ = s.minZ; cam.maxZ = s.maxZ; cam.fov = s.fov; cam.fovMode = s.fovMode;
      this.vs.setTurntable(s.turntable);
      this.saved = null;
    }
  }

  /** Shows `unit` on one side (null clears it) and re-lays-out both. */
  async setSide(side: Side, unit: LoadedUnit | null): Promise<void> {
    const v = this.view(side);
    if (unit) await v.setUnit(unit); else v.clear();
    await this.vs.scene.whenReadyAsync();
    this.layout();
  }

  setSameSize(on: boolean): void {
    this.sameSize = on;
    this.layout();
  }

  get isSameSize(): boolean { return this.sameSize; }
  get currentCamera(): CompareCamera | null { return this.cam; }

  /** Takes each model's rest-pose box (measured once when it was loaded), applies the same-size factor to ours, and stands them side by side on the grid. */
  private layout(): void {
    for (const side of ['zh', 'ours'] as const) {
      const b = this.view(side).restBounds();
      this.native[side] = b ? toBounds(b) : null;
    }
    const zh = this.native.zh, ours = this.native.ours;
    this.scale = this.sameSize && zh && ours ? sameSizeScale(sizeOf(zh), sizeOf(ours), this.rule) : 1;
    const scaled = (b: Bounds, k: number): Bounds => ({
      min: [b.min[0] * k, b.min[1] * k, b.min[2] * k], max: [b.max[0] * k, b.max[1] * k, b.max[2] * k],
    });
    const empty: Bounds = { min: [0, 0, 0], max: [0, 0, 0] };
    const lb = zh ?? empty;
    const rb = ours ? scaled(ours, this.scale) : empty;
    const lay = layoutSideBySide(lb, rb);
    this.anchors.zh.position = new Vector3(...lay.leftAt);
    // Scaling about the anchor origin moves a point p to scale*p, so the offset computed for the scaled box applies as is.
    this.anchors.ours.position = new Vector3(...lay.rightAt);
    this.anchors.ours.scaling = new Vector3(this.scale, this.scale, this.scale);
    this.anchors.zh.computeWorldMatrix(true);
    this.anchors.ours.computeWorldMatrix(true);
    this.placed = lay.bounds;
    if (this.cam) this.camera(this.cam);
  }

  /** Aims the shared camera. `game` is EA's RTS camera; `closeup` is a three-quarter view fitting both models. */
  camera(kind: CompareCamera): void {
    this.cam = kind;
    const b = this.placed;
    if (!b) return;
    const cam = this.vs.camera;
    if (kind === 'game') {
      const p = gameZoomPose(b);
      cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
      cam.fov = p.hfov;
      cam.setTarget(new Vector3(...p.target));
      cam.alpha = p.alpha; cam.beta = p.beta; cam.radius = p.radius;
    } else {
      const s = this.saved;
      cam.fovMode = s ? s.fovMode : Camera.FOVMODE_VERTICAL_FIXED;
      cam.fov = s ? s.fov : 0.8;
      const aspect = this.vs.engine.getRenderWidth() / Math.max(1, this.vs.engine.getRenderHeight());
      // Fit with the vertical angle that is the smaller of the two for the window, whichever fov mode the camera is in.
      const vfov = cam.fovMode === Camera.FOVMODE_HORIZONTAL_FIXED ? 2 * Math.atan(Math.tan(cam.fov / 2) / aspect) : cam.fov;
      const p = closeupPose(b, aspect, vfov);
      cam.setTarget(new Vector3(...p.target));
      cam.alpha = p.alpha; cam.beta = p.beta; cam.radius = p.radius;
    }
  }

  /** Where each model's current world-space box lands on screen, as fractions of the render size (0..1 is inside the viewport). */
  viewportFit(): Record<Side, { minX: number; maxX: number; minY: number; maxY: number } | null> {
    const cam = this.vs.camera;
    const w = this.vs.engine.getRenderWidth(), h = this.vs.engine.getRenderHeight();
    const m = cam.getViewMatrix(true).multiply(cam.getProjectionMatrix(true));
    const vp = cam.viewport.toGlobal(w, h);
    const one = (side: Side): { minX: number; maxX: number; minY: number; maxY: number } | null => {
      const b = this.view(side).bounds();
      if (!b) return null;
      const r = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
        const p = Vector3.Project(new Vector3(x, y, z), Matrix.IdentityReadOnly, m, vp);
        r.minX = Math.min(r.minX, p.x / w); r.maxX = Math.max(r.maxX, p.x / w); r.minY = Math.min(r.minY, p.y / h); r.maxY = Math.max(r.maxY, p.y / h);
      }
      return r;
    };
    return { zh: one('zh'), ours: one('ours') };
  }

  private sideReport(side: Side): SideReport {
    const v = this.view(side);
    const snap = v.snapshot();
    const native = this.native[side] ? sizeOf(this.native[side] as Bounds) : null;
    const k = side === 'ours' ? this.scale : 1;
    return {
      unitId: snap.unitId,
      nativeSize: native,
      shownSize: native ? scaleSize(native, k) : null,
      stats: snap.unitId ? aggregateStats(v.meshStats()) : null,
      errors: snap.errors,
      warnings: snap.warnings,
    };
  }

  report(): CompareReport {
    return { zh: this.sideReport('zh'), ours: this.sideReport('ours'), sameSize: this.sameSize, scale: this.scale, rule: this.rule, camera: this.cam, errors: [...this.errors] };
  }
}
