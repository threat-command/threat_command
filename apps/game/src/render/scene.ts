// Engine, scene, light and ground (plan 11.1 `scene.ts`). The ground is a plain plane over the playable extent with a
// grid; the real terrain renderer is Milestone 3's. Sim (x, y, z) is Babylon (x, z, -y); the scene is right-handed so
// glb models need only their own root rotation (as in the viewer).
import {
  Color3, Color4, DirectionalLight, Engine, FreeCamera, HemisphericLight, Matrix, MeshBuilder, Scene, StandardMaterial, Vector3,
  type LinesMesh, type Mesh,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { applyStudioLight, studioEnvironment } from '@threat-command/client/render/studioLight';
import { cameraPlacement } from '../input/camera';
import type { CameraState } from '../input/camera';
import { rayTerrain } from '../input/terrainRay';
import { fixedScalingLevel, qualityScalingLevel, windowScalingLevel } from './pixelRatio';
import { ViewportWatcher } from './viewport';
import type { ViewportSize } from './viewport';

/**
 * The vertical field of view: EA's 50-degree horizontal view (`Set_View_Plane(DEG_TO_RADF(50))`, W3DView.cpp:232) on the 4:3 screens the game was made for, 38.6 degrees. Held vertical, so
 * a wider window sees more to the sides at the same size (the original's fixed horizontal angle shrank the view on a wide screen instead).
 */
export const EA_VERTICAL_FOV = 2 * Math.atan(Math.tan((25 * Math.PI) / 180) * 0.75);

export class GameScene {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: FreeCamera;
  /** Whether the canvas keeps its drawing buffer between frames (it does not: see the constructor). */
  readonly preserveDrawingBuffer = false;
  private ground: Mesh | null = null;
  private grid: LinesMesh | null = null;
  /** Terrain height under a sim point when a stock map is shown; null on the flat plain. */
  private heightAt: ((x: number, y: number) => number) | null = null;

  /** The 3D canvas. It is replaced by a new one when the browser never gives the lost context back (`adoptFreshContext`), so read it afresh each time. */
  canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // No `preserveDrawingBuffer`: it makes the browser keep a full-size copy of every frame (47 MB at the 4548 x 2598 of a Retina window) and forces a copy-swap present. A screenshot
    // (the issue reporter, the QA probes) draws its own frame in the same task it reads it instead (`renderNow`).
    // No multisampled backbuffer on a dense screen. `antialias: true` gave the canvas a 4x multisampled colour and depth/stencil buffer (about 380 MB at the 4548 x 2598 of a Retina
    // window), and the game never draws into it: the scene goes into the shroud post-process's own target and the post-process draws one full-screen quad. At a pixel ratio of 1.5
    // and up the pixels are too small for edge aliasing to show; below it (and on the screens with no post-process, where the scene does draw straight into the canvas) it stays on.
    const dense = (globalThis as { devicePixelRatio?: number }).devicePixelRatio !== undefined && (globalThis as { devicePixelRatio: number }).devicePixelRatio >= 1.5;
    this.engine = new Engine(canvas, !dense, { preserveDrawingBuffer: false, stencil: true });
    // draw at the screen's own pixel density: at hardware scaling 1 a Retina screen got a quarter of its pixels and showed the frame upscaled and soft
    this.engine.setHardwareScalingLevel(windowScalingLevel(undefined, { width: canvas.clientWidth, height: canvas.clientHeight }));
    this.scene = new Scene(this.engine);
    this.scene.useRightHandedSystem = true;
    this.scene.clearColor = new Color4(0.22, 0.27, 0.33, 1);
    this.camera = new FreeCamera('rts', new Vector3(0, 300, 300), this.scene);
    this.camera.minZ = 5;
    this.camera.maxZ = 8000;
    this.camera.fov = EA_VERTICAL_FOV;
    const hemi = new HemisphericLight('hemi', new Vector3(0.2, 1, 0.1), this.scene);
    hemi.groundColor = new Color3(0.3, 0.32, 0.34);
    const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, -0.35), this.scene);
    // Studio light, as in the viewer: PBR unit packs need an environment or their metal renders dull and dark.
    // Terrain is a ShaderMaterial with baked light and is unaffected. A map's own object lighting can replace this later.
    applyStudioLight(this.scene, studioEnvironment(this.scene), hemi, sun, { hemi: 0.8, sun: 0.9 });
    // the one resize path (decision "Live resize"): canvas size, pixel ratio and window events, throttled, the last size always applied
    this.viewport = this.watch(canvas);
    // the backstop for a pixel ratio that changes with no event
    this.engine.onBeginFrameObservable.add(() => this.viewport.check());
  }

  private viewport: ViewportWatcher;
  private watch(canvas: HTMLCanvasElement): ViewportWatcher {
    return new ViewportWatcher({
      element: canvas, win: window as unknown as ConstructorParameters<typeof ViewportWatcher>[0]['win'],
      observer: typeof ResizeObserver === 'undefined' ? undefined : (ResizeObserver as unknown as ConstructorParameters<typeof ViewportWatcher>[0]['observer']),
      onChange: (size) => this.applySize(size),
    });
  }

  /** The 3D view's size against the screen's own density, per side (1: the screen's density, 2: supersampled). The adaptive quality governor sets it; a fixed `?res=` ignores it. */
  private qualityScale = 1;
  get renderScale(): number { return this.qualityScale; }
  setRenderScale(scale: number): void {
    const q = Math.min(2, Math.max(0.25, scale));
    if (q === this.qualityScale) return;
    this.qualityScale = q;
    this.refit();
  }

  private readonly canvasListeners = new Set<(canvas: HTMLCanvasElement) => void>();
  /** Called with the new canvas after `adoptFreshContext` replaced it: whatever listened to the old one must listen to this. Returns the way to stop. */
  onCanvasReplaced(cb: (canvas: HTMLCanvasElement) => void): () => void {
    this.canvasListeners.add(cb);
    return () => { this.canvasListeners.delete(cb); };
  }

  /**
   * The browser took the WebGL context and is not giving it back: make a new canvas (same id, classes, style and place in the page), a new context on it, hand both to the engine and let
   * Babylon rebuild every GPU resource onto it exactly as it does after a restore (it keeps the CPU-side data of every texture, buffer and effect). The scene, the camera, every layer's
   * meshes and the DOM stay; only the canvas element is new, so input listeners are re-attached through `onCanvasReplaced`. False: the browser would not make a context.
   */
  adoptFreshContext(): boolean {
    const e = this.engine as unknown as {
      _gl: unknown; _renderingCanvas: HTMLCanvasElement | null; _contextWasLost: boolean; _creationOptions?: Record<string, unknown>; _onContextLost?: (ev: Event) => void; _onContextRestored?: () => void;
      _restoreEngineAfterContextLost(init: () => void): void; _initGLContext(): void; webGLVersion: number;
    };
    const old = this.canvas;
    const fresh = document.createElement('canvas');
    fresh.id = old.id;
    fresh.className = old.className;
    fresh.tabIndex = old.tabIndex;
    fresh.style.cssText = old.style.cssText;
    fresh.width = old.width;
    fresh.height = old.height;
    const options = { ...(e._creationOptions ?? { stencil: true, antialias: true }), powerPreference: 'high-performance' };
    const gl: WebGLRenderingContext | WebGL2RenderingContext | null = ((e.webGLVersion >= 2 ? fresh.getContext('webgl2', options) : null) ?? fresh.getContext('webgl', options)) as WebGL2RenderingContext | null;
    if (gl === null || gl.isContextLost()) return false;
    // the abandoned canvas must not speak for the engine any more: its listeners come off, and a context that is still alive (the recovery asks for a new one when its audit keeps finding
    // problems, not only when the browser never gives one back) is released at once, so its GPU memory is not held until the canvas is collected. A browser also loses the oldest
    // context when a page has made too many, and that event would otherwise reach the engine as a loss of the new one.
    if (e._onContextLost) old.removeEventListener('webglcontextlost', e._onContextLost, false);
    if (e._onContextRestored) old.removeEventListener('webglcontextrestored', e._onContextRestored, false);
    try { (e._gl as WebGL2RenderingContext).getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* already lost, or no such extension */ }
    old.replaceWith(fresh);
    this.canvas = fresh;
    this.viewport.dispose();
    this.viewport = this.watch(fresh);
    e._gl = gl;
    e._renderingCanvas = fresh;
    e._contextWasLost = true;
    if (e._onContextLost) fresh.addEventListener('webglcontextlost', e._onContextLost, false);
    if (e._onContextRestored) fresh.addEventListener('webglcontextrestored', e._onContextRestored, false);
    for (const cb of this.canvasListeners) cb(fresh);
    e._restoreEngineAfterContextLost(() => e._initGLContext());
    return true;
  }
  private readonly resizedListeners = new Set<() => void>();
  /** How many times the render target was fitted to the window (QA and tests). */
  get resizeCount(): number { return this.viewport.applied; }

  /** Called after the render target was fitted to a new window size, pixel ratio or fixed size. Returns the way to stop listening. */
  onResized(cb: () => void): () => void {
    this.resizedListeners.add(cb);
    return () => { this.resizedListeners.delete(cb); };
  }

  /** Fits the render target to the canvas now: a fixed size keeps its pixels, the window's follows the CSS size and the pixel ratio. */
  private applySize(size: ViewportSize): void {
    const level = this.fixedRenderWidth !== null
      ? fixedScalingLevel(size.cssWidth, this.fixedRenderWidth)
      : qualityScalingLevel(size.dpr, { width: size.cssWidth, height: size.cssHeight }, this.qualityScale);
    this.engine.setHardwareScalingLevel(level);
    this.engine.resize();
    this.applyFov();
    for (const cb of this.resizedListeners) cb();
  }

  /** Applies the current size without waiting for the throttle (a size was set by code, not by the window). */
  refit(): void { this.viewport.flush(); }

  /** The terrain height under a sim point (0 on the flat plain): what picking and projecting both use. */
  groundHeight(x: number, y: number): number { return this.heightAt ? this.heightAt(x, y) : 0; }

  /** A stock map drawn by the map layer replaces the flat plain: pointing and the camera follow its heights. */
  setTerrain(heightAt: (x: number, y: number) => number): void {
    this.ground?.dispose(); this.ground = null;
    this.grid?.dispose(); this.grid = null;
    this.heightAt = heightAt;
    this.scene.clearColor = new Color4(0.5, 0.62, 0.78, 1);
  }

  /** Ground over the playable rectangle [0, width] x [0, height] (sim units). */
  setMap(width: number, height: number): void {
    this.heightAt = null;
    this.ground?.dispose();
    this.grid?.dispose();
    const g = MeshBuilder.CreateGround('ground', { width, height, subdivisions: 1 }, this.scene);
    g.position.set(width / 2, -0.5, -height / 2);
    const m = new StandardMaterial('groundMat', this.scene);
    m.diffuseColor = new Color3(0.36, 0.42, 0.3);
    m.specularColor = Color3.Black();
    g.material = m;
    g.isPickable = true;
    this.ground = g;
    const lines: Vector3[][] = [];
    const step = 100;
    for (let x = 0; x <= width; x += step) lines.push([new Vector3(x, 0, 0), new Vector3(x, 0, -height)]);
    for (let y = 0; y <= height; y += step) lines.push([new Vector3(0, 0, -y), new Vector3(width, 0, -y)]);
    this.grid = MeshBuilder.CreateLineSystem('grid', { lines }, this.scene);
    this.grid.color = new Color3(0.28, 0.33, 0.24);
    this.grid.isPickable = false;
  }

  /** Sets the horizontal field of view in degrees (EA's view is 50, View.cpp:77); the Babylon camera's `fov` is vertical, so it follows the render aspect. */
  setHorizontalFov(deg: number | null): void {
    this.hfovDeg = deg;
    this.applyFov();
  }

  private hfovDeg: number | null = null;
  private fixedRenderWidth: number | null = null;
  private applyFov(): void {
    if (this.hfovDeg === null) { this.camera.fov = EA_VERTICAL_FOV; return; }
    const aspect = Math.max(0.1, this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight()));
    this.camera.fov = 2 * Math.atan(Math.tan((this.hfovDeg * Math.PI) / 360) / aspect);
  }

  /**
   * Look QA (`?res=WxH`): renders at exactly that size through the engine's hardware scaling, whatever the window is (a 1920x1080 viewport gives true 4K at 3840x2160). The window's aspect
   * should match; if it does not, the render is stretched to the canvas. Returns the render size that resulted.
   */
  setRenderSize(width: number, height: number): { width: number; height: number } {
    this.fixedRenderWidth = width;
    this.refit();
    return { width: this.engine.getRenderWidth(), height: this.engine.getRenderHeight() };
  }

  /** Back to the window's own size (the Resolution option's "Window size"). */
  resetRenderSize(): void {
    this.fixedRenderWidth = null;
    this.refit();
  }

  placeCamera(state: CameraState): void {
    const { position, target } = cameraPlacement(state, this.heightAt ? this.heightAt(state.x, state.y) : 0);
    this.camera.position.set(position[0], position[1], position[2]);
    this.camera.setTarget(new Vector3(target[0], target[1], target[2]));
  }

  /** Ground point (sim x, y) under a canvas pixel, or null above the horizon. */
  groundAt(px: number, py: number): { x: number; y: number } | null {
    const ray = this.scene.createPickingRay(px, py, Matrix.Identity(), this.camera);
    if (this.heightAt) {
      const hit = rayTerrain({ origin: [ray.origin.x, ray.origin.y, ray.origin.z], direction: [ray.direction.x, ray.direction.y, ray.direction.z] }, this.heightAt);
      return hit ? { x: hit.x, y: hit.y } : null;
    }
    if (ray.direction.y >= -1e-6) return null;
    const t = -ray.origin.y / ray.direction.y;
    const p = ray.origin.add(ray.direction.scale(t));
    return { x: p.x, y: -p.z };
  }

  /** The 16 numbers `projectToScreen` wants. */
  transform(): ArrayLike<number> {
    return this.scene.getTransformMatrix().m;
  }

  /**
   * The canvas in CSS pixels, the space pointer events, the HTML overlays and `groundAt` (Babylon's picking divides by the hardware scaling level) all use. The render target can be larger
   * (the screen's pixel density, or `?res=`); nothing outside the renderer needs its size.
   */
  get width(): number { return this.canvas.clientWidth || this.engine.getRenderWidth(); }
  get height(): number { return this.canvas.clientHeight || this.engine.getRenderHeight(); }
}

