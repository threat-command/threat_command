import {
  ArcRotateCamera, Color3, Color4, DirectionalLight, Engine, HDRCubeTexture, HemisphericLight, MeshBuilder, Scene, Vector3,
  type LinesMesh,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { applyStudioLight, studioEnvironment } from '@threat-command/client/render/studioLight';

/** Engine, scene, turntable camera, lights, ground grid and axes. */
export class ViewerScene {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: ArcRotateCamera;
  private readonly grid: LinesMesh;
  private readonly axes: LinesMesh;
  private readonly resizeObserver: ResizeObserver;
  private readonly hemi: HemisphericLight;
  private readonly sun: DirectionalLight;
  private studio: HDRCubeTexture | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);
    // W3D and glTF are right-handed; using the same system means the glb root rotation is the
    // only coordinate fix-up (no loader __root__ flip).
    this.scene.useRightHandedSystem = true;
    this.scene.clearColor = new Color4(0.075, 0.085, 0.1, 1);

    this.camera = new ArcRotateCamera('camera', -Math.PI / 2.4, Math.PI / 2.8, 14, Vector3.Zero(), this.scene);
    this.camera.attachControl(canvas, true);
    this.camera.lowerRadiusLimit = 0.5;
    this.camera.upperRadiusLimit = 400;
    this.camera.wheelPrecision = 20;
    this.camera.minZ = 0.05;
    this.camera.maxZ = 2000;
    this.camera.useAutoRotationBehavior = true;
    const auto = this.camera.autoRotationBehavior;
    if (auto) { auto.idleRotationSpeed = 0.25; auto.idleRotationWaitTime = 1500; auto.idleRotationSpinupTime = 800; }

    this.hemi = new HemisphericLight('hemi', new Vector3(0.2, 1, 0.1), this.scene);
    this.hemi.intensity = 0.85;
    this.hemi.groundColor = new Color3(0.25, 0.27, 0.3);
    this.sun = new DirectionalLight('sun', new Vector3(-0.5, -1, -0.35), this.scene);
    this.sun.intensity = 0.9;

    this.grid = this.buildGrid(40, 2);
    this.axes = MeshBuilder.CreateLineSystem('axes', {
      lines: [[Vector3.Zero(), new Vector3(6, 0, 0)], [Vector3.Zero(), new Vector3(0, 6, 0)], [Vector3.Zero(), new Vector3(0, 0, 6)]],
      colors: [
        [new Color4(1, 0.3, 0.3, 1), new Color4(1, 0.3, 0.3, 1)],
        [new Color4(0.4, 1, 0.4, 1), new Color4(0.4, 1, 0.4, 1)],
        [new Color4(0.4, 0.6, 1, 1), new Color4(0.4, 0.6, 1, 1)],
      ],
    }, this.scene);
    this.axes.isPickable = false;
    this.axes.setEnabled(false);

    this.engine.runRenderLoop(() => this.scene.render());
    this.resizeObserver = new ResizeObserver(() => this.engine.resize());
    this.resizeObserver.observe(canvas);
  }

  private buildGrid(half: number, step: number): LinesMesh {
    const lines: Vector3[][] = [];
    const colors: Color4[][] = [];
    for (let i = -half; i <= half; i += step) {
      const major = i === 0;
      const c = major ? new Color4(0.45, 0.5, 0.6, 1) : new Color4(0.22, 0.25, 0.3, 1);
      lines.push([new Vector3(i, 0, -half), new Vector3(i, 0, half)]);
      lines.push([new Vector3(-half, 0, i), new Vector3(half, 0, i)]);
      colors.push([c, c], [c, c]);
    }
    const grid = MeshBuilder.CreateLineSystem('grid', { lines, colors }, this.scene);
    grid.isPickable = false;
    return grid;
  }

  setTurntable(on: boolean): void {
    this.camera.useAutoRotationBehavior = on;
    const auto = this.camera.autoRotationBehavior;
    if (on && auto) { auto.idleRotationSpeed = 0.25; auto.idleRotationWaitTime = 1500; auto.idleRotationSpinupTime = 800; }
  }
  setWireframe(on: boolean): void { this.scene.forceWireframe = on; }

  /**
   * Studio light (@threat-command/client studioLight.ts, the game's lighting too). Off is the plain two-light setup the Zero
   * Hour side-by-side checks were made with.
   */
  setStudioLight(on: boolean): void {
    if (on) this.studio ??= studioEnvironment(this.scene);
    applyStudioLight(this.scene, on ? this.studio : null, this.hemi, this.sun, { hemi: 0.85, sun: 0.9 });
  }
  get studioLight(): boolean { return this.scene.environmentTexture !== null && this.scene.environmentTexture === this.studio; }
  setGrid(on: boolean): void { this.grid.setEnabled(on); }
  setAxes(on: boolean): void { this.axes.setEnabled(on); }

  /** Aims the camera at a world-space box and backs off to fit it. */
  frame(min: Vector3, max: Vector3): void {
    const center = min.add(max).scale(0.5);
    const size = max.subtract(min);
    const radius = Math.max(size.length(), 2);
    this.camera.setTarget(center);
    this.camera.radius = radius * 2.1;
    this.camera.alpha = -Math.PI / 2.4;
    this.camera.beta = Math.PI / 2.8;
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
