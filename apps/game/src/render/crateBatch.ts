// The supply crates on truck beds and stock piles (gatherRig.ts) are one box shape in one material, a hundred of them in a late match: one draw for all instead of one each.
// Each crate stays a mesh of its own (its place, whether it is shown, its parent). A plain one is left out of the picture and drawn by the batch; one with a look of its own
// (a ghost's grey overlay, a stealth outline or shimmer, a crossfade) draws itself, as before.
import { Matrix, Mesh, MeshBuilder, type Material, type Scene } from '@babylonjs/core';

const batches = new WeakMap<Scene, CrateBatch>();

export class CrateBatch {
  readonly mesh: Mesh;
  private readonly crates = new Map<Mesh, number>();
  private matrices = new Float32Array(64 * 16);
  private readonly scale = Matrix.Identity();
  private readonly world = Matrix.Identity();
  /** Crates drawn by the batch in the last frame (tests and QA). */
  count = 0;

  private constructor(private readonly scene: Scene, material: Material) {
    this.mesh = MeshBuilder.CreateBox('gatherCrates', { size: 1 }, scene);
    this.mesh.material = material;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.setEnabled(false);
    // who draws is settled before the frame picks its meshes; where, after their world matrices are worked out
    scene.onBeforeActiveMeshesEvaluationObservable.add(() => this.choose());
    scene.onAfterActiveMeshesEvaluationObservable.add(() => this.write());
  }

  static of(scene: Scene, material: Material): CrateBatch {
    let b = batches.get(scene);
    if (b === undefined) { b = new CrateBatch(scene, material); batches.set(scene, b); }
    return b;
  }

  add(crate: Mesh, size: number): void {
    this.crates.set(crate, size);
    crate.isVisible = false;
    crate.onDisposeObservable.addOnce(() => { this.crates.delete(crate); });
  }

  private choose(): void {
    for (const c of this.crates.keys()) c.isVisible = c.visibility !== 1 || c.renderOverlay || c.renderOutline;
    this.mesh.setEnabled(this.crates.size > 0);
  }

  private write(): void {
    let n = 0;
    if (this.matrices.length < this.crates.size * 16) {
      this.matrices = new Float32Array(this.crates.size * 2 * 16);
      this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    }
    for (const [c, size] of this.crates) {
      if (c.isVisible || !c.isEnabled()) continue;
      Matrix.ScalingToRef(size, size, size, this.scale);
      this.scale.multiplyToRef(c.getWorldMatrix(), this.world);
      this.world.copyToArray(this.matrices, n++ * 16);
    }
    this.count = n;
    // an empty thin instance buffer draws the source once: keep one instance of no size instead
    if (n === 0) this.matrices.fill(0, 0, 16);
    this.mesh.thinInstanceCount = Math.max(1, n);
    this.mesh.thinInstanceBufferUpdated('matrix');
  }
}
