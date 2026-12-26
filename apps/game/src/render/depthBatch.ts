// One draw for many copies of a part in a depth-only pass (contact depth, sun shadow map). Every unit owns its meshes and materials (team paint, damage and offline looks are per unit),
// so the colour picture draws them one by one; a depth pass reads none of that, only the shape and where it stands. Meshes of one geometry are drawn here as thin instances of a proxy
// that holds a copy of the shape and is not in the scene. The scene's own meshes are not touched, so selection, picking, animation and the looks work as before.
import { Constants, Mesh, StandardMaterial, VertexBuffer, VertexData, type AbstractMesh, type Scene, type SubMesh } from '@babylonjs/core';

/** Fewer copies than this and a batch saves nothing. */
export const MIN_BATCH = 2;
/** A proxy no pass has asked for in this many calls is freed (its unit type has left the screen). */
const KEEP_CALLS = 600;

interface Batch { proxy: Mesh; matrices: Float32Array; used: number; meshes: Mesh[] }

/** Whether a depth pass draws this mesh from its shape and world matrix alone, the way a thin instance of it would be. */
export function batchable(m: AbstractMesh): m is Mesh {
  if (m.getClassName() !== 'Mesh') return false; // instances, ground meshes and the like keep their own path
  const mesh = m as Mesh;
  const g = mesh.geometry;
  if (g === null || mesh.subMeshes?.length !== 1 || mesh.skeleton !== null || mesh.morphTargetManager !== null || mesh.hasThinInstances || mesh.hasInstances) return false;
  if (mesh.billboardMode !== 0 || mesh.visibility !== 1 || !mesh.isVisible || !mesh.isEnabled()) return false;
  const sub = mesh.subMeshes[0] as SubMesh;
  if (sub.indexStart !== 0 || sub.indexCount !== mesh.getTotalIndices()) return false;
  const mat = mesh.material;
  if (mat === null || mat.getClassName() === 'MultiMaterial' || mat.fillMode !== Constants.MATERIAL_TriangleFillMode) return false;
  return !mat.needAlphaBlendingForMesh(mesh) && !mat.needAlphaTestingForMesh(mesh);
}

export class DepthBatch {
  private readonly batches = new Map<string, Batch>();
  private readonly materials = new Map<string, StandardMaterial>();
  private readonly out: AbstractMesh[] = [];
  private calls = 0;

  /** `ready`: whether the pass has its instanced shader for a proxy. Until it has, the meshes are drawn one by one, so nothing drops out of the map while it compiles. */
  constructor(private readonly scene: Scene, private readonly name: string, private readonly ready: (subMesh: SubMesh) => boolean) {}

  /** The first `length` meshes of `list`, with every group of copies replaced by one proxy. Call at render time: the world matrices are read now. */
  merge(list: readonly AbstractMesh[], length: number = list.length): AbstractMesh[] {
    const out = this.out;
    out.length = 0;
    const call = ++this.calls;
    for (let i = 0; i < length; i++) {
      const m = list[i]!;
      if (!batchable(m)) { out.push(m); continue; }
      const mat = m.material!;
      // the winding the pass would give this mesh: its material's, turned over when the mesh is mirrored (the proxy's own world matrix is the identity, so it carries the turn itself)
      m.computeWorldMatrix();
      const own = mat._getEffectiveOrientation(m);
      const orientation = m.getWorldMatrix().determinant() < 0 ? 1 - own : own;
      const key = `${m.geometry!.uniqueId}:${orientation}:${mat.backFaceCulling ? 1 : 0}${mat.cullBackFaces ? 1 : 0}`;
      let b = this.batches.get(key);
      if (b === undefined) { b = this.make(key, m, orientation); this.batches.set(key, b); }
      if (b.used !== call) { b.used = call; b.meshes.length = 0; }
      b.meshes.push(m);
    }
    for (const [key, b] of this.batches) {
      if (b.used !== call) {
        if (call - b.used > KEEP_CALLS) { this.retire(b.proxy); this.batches.delete(key); }
        continue;
      }
      if (b.meshes.length < MIN_BATCH || !this.fill(b)) for (const m of b.meshes) out.push(m);
      else out.push(b.proxy);
    }
    return out;
  }

  /**
   * Frees a proxy once the frame is drawn. `merge` runs in the middle of a frame, and disposing any mesh makes Babylon empty the frame's draw list: the depth passes
   * had already drawn, the colour pass then drew nothing, and the player got one frame of bare sky colour (all orange at sunset).
   */
  private retire(proxy: Mesh): void {
    this.scene.onAfterRenderObservable.addOnce(() => proxy.dispose());
  }

  private fill(b: Batch): boolean {
    const n = b.meshes.length;
    if (b.matrices.length < n * 16) {
      b.matrices = new Float32Array(Math.max(n, b.matrices.length / 8) * 16);
      b.meshes.forEach((m, i) => m.getWorldMatrix().copyToArray(b.matrices, i * 16));
      b.proxy.thinInstanceSetBuffer('matrix', b.matrices, 16, false);
      b.proxy.thinInstanceCount = n;
    } else {
      for (let i = 0; i < n; i++) b.meshes[i]!.getWorldMatrix().copyToArray(b.matrices, i * 16);
      b.proxy.thinInstanceCount = n;
      b.proxy.thinInstanceBufferUpdated('matrix');
    }
    // only the pass's own shader: `proxy.isReady(true)` also prepared the proxy's plain material and every shadow generator, on every batch of every pass of every frame (5 ms late)
    return this.ready(b.proxy.subMeshes[0]!);
  }

  private make(key: string, source: Mesh, orientation: number): Batch {
    const mat = source.material!;
    const culling = `${mat.backFaceCulling ? 1 : 0}${mat.cullBackFaces ? 1 : 0}`;
    let plain = this.materials.get(culling);
    if (plain === undefined) {
      plain = new StandardMaterial(`${this.name}-depthBatch-${culling}`, this.scene);
      plain.backFaceCulling = mat.backFaceCulling;
      plain.cullBackFaces = mat.cullBackFaces;
      this.materials.set(culling, plain);
    }
    const proxy = new Mesh(`${this.name}:${key}`, this.scene);
    // its own copy of the shape: thin instance buffers live on the geometry, and the source's geometry is shared with every unit of the type
    const data = new VertexData();
    data.positions = source.getVerticesData(VertexBuffer.PositionKind)!;
    data.indices = source.getIndices()!;
    data.applyToMesh(proxy);
    proxy.material = plain;
    proxy.overrideMaterialSideOrientation = orientation;
    proxy.isPickable = false;
    proxy.doNotSyncBoundingInfo = true;
    this.scene.removeMesh(proxy); // only the pass that is handed it draws it
    return { proxy, matrices: new Float32Array(0), used: 0, meshes: [] };
  }

  /** Frees the proxies (also after a context loss: a mesh outside the scene is not rebuilt with it). */
  clear(): void {
    for (const b of this.batches.values()) b.proxy.dispose();
    this.batches.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this.out.length = 0;
  }
}
