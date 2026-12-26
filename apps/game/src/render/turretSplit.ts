// A 2050 defence whose model is one mesh (no TURRET node) gets its head cut off the base once, when the model loads, so the head can yaw toward its target while the base stands still.
// The cut is a height plane in the model's own up axis plus a pivot on the vertical axis; both are read off each model (`tools/content/_probe`-style silhouettes and a look at the game), and
// a model with no entry here is left whole (the Blockhouse and the Flak Nest: their guns are part of a sandbag ring, so they need new art, not a cut).
// The head becomes a `TURRET_MESH` under a `TURRET` node, exactly the shape the Sentinel's art ships with, so `skin.ts` aims it through its ordinary turret path.
import { Matrix, Mesh, Quaternion, TransformNode, Vector3, VertexData, type AssetContainer, type Scene } from '@babylonjs/core';

export interface TurretSplit {
  /** Triangles whose centroid is above this height (model units, scene up axis) belong to the head. */
  cutY: number;
  /** The head's axis of rotation: scene x and z of the model, model units. */
  pivot: readonly [number, number];
}

/** By the model's root node name, lower case (every LOD and damaged variant of a model shares it). */
export const TURRET_SPLITS: Readonly<Record<string, TurretSplit>> = {
  'rotary-turret': { cutY: 1.75, pivot: [-0.45, 0] },
  interceptor: { cutY: 1.2, pivot: [0, 0] },
  'rail-battery': { cutY: 5.0, pivot: [-0.9, 0] },
};

export const SPLIT_PIVOT = 'TURRET';
export const SPLIT_MESH = 'TURRET_MESH';

/**
 * Sorts triangles into the head and the base by the height of their centroid. `heightOf(vertex)` is a vertex's height in the model's frame (the caller's world matrix applied).
 * Returns index lists; every triangle lands in exactly one.
 */
export function partitionByHeight(indices: ArrayLike<number>, heightOf: (vertex: number) => number, cutY: number): { head: number[]; base: number[] } {
  const head: number[] = [];
  const base: number[] = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i] as number; const b = indices[i + 1] as number; const c = indices[i + 2] as number;
    const up = (heightOf(a) + heightOf(b) + heightOf(c)) / 3 > cutY;
    (up ? head : base).push(a, b, c);
  }
  return { head, base };
}

/** Cuts the head off a freshly loaded container's model, if the model has an entry and no TURRET node of its own. Returns whether it split. */
export function splitTurretHead(container: AssetContainer, scene: Scene): boolean {
  if (container.transformNodes.some((n) => n.name === SPLIT_PIVOT) || container.meshes.some((m) => m.name === SPLIT_PIVOT)) return false;
  const root = container.transformNodes.find((n) => TURRET_SPLITS[n.name.toLowerCase()] !== undefined);
  const spec = root === undefined ? undefined : TURRET_SPLITS[root.name.toLowerCase()];
  if (spec === undefined) return false;
  let done = false;
  for (const mesh of container.meshes.slice()) {
    if (!(mesh instanceof Mesh) || mesh.getTotalVertices() === 0 || mesh.parent === null) continue;
    const pos = mesh.getVerticesData('position');
    const idx = mesh.getIndices();
    if (pos === null || idx === null) continue;
    mesh.computeWorldMatrix(true);
    const w = mesh.getWorldMatrix().m;
    const heightOf = (v: number): number => (w[1] as number) * (pos[3 * v] as number) + (w[5] as number) * (pos[3 * v + 1] as number) + (w[9] as number) * (pos[3 * v + 2] as number) + (w[13] as number);
    const { head, base } = partitionByHeight(idx, heightOf, spec.cutY);
    if (head.length === 0 || base.length === 0) continue;
    // the pivot hangs under the mesh's parent on the spec's axis; the head keeps its world place by taking the pivot's inverse
    const parent = mesh.parent as TransformNode;
    parent.computeWorldMatrix(true);
    const pivotLocal = Vector3.TransformCoordinates(new Vector3(spec.pivot[0], 0, spec.pivot[1]), parent.getWorldMatrix().clone().invert());
    const pivot = new TransformNode(SPLIT_PIVOT, scene);
    pivot.parent = parent;
    pivot.position.copyFrom(pivotLocal);
    const data = VertexData.ExtractFromMesh(mesh);
    const headMesh = new Mesh(SPLIT_MESH, scene);
    data.indices = head;
    data.applyToMesh(headMesh, false);
    headMesh.material = mesh.material;
    headMesh.isPickable = mesh.isPickable;
    headMesh.metadata = mesh.metadata;
    headMesh.sideOrientation = mesh.sideOrientation; // glTF winds its triangles the other way round: without this the head is drawn inside out
    headMesh.parent = pivot;
    const local = mesh.computeWorldMatrix(true).clone();
    const parentInv = parent.getWorldMatrix().clone().invert();
    const meshInParent = local.multiply(parentInv);
    const inPivot = meshInParent.multiply(Matrix.Translation(-pivotLocal.x, -pivotLocal.y, -pivotLocal.z));
    headMesh.rotationQuaternion = new Quaternion();
    inPivot.decompose(headMesh.scaling, headMesh.rotationQuaternion, headMesh.position);
    mesh.setIndices(base, mesh.getTotalVertices());
    // the pieces belong to the container alone, like the rest of the model: the scene draws only the copies made from it
    scene.removeMesh(headMesh);
    scene.removeTransformNode(pivot);
    container.meshes.push(headMesh);
    if (!done) container.transformNodes.push(pivot);
    done = true;
  }
  return done;
}
