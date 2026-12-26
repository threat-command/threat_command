// Owner: render. `AssetContainer.instantiateModelsToScene(..., cloneMaterials)` clones each material and, with it, every texture the material holds: a new `Texture` object registered with the
// scene, sharing the container's GPU texture. Disposing the instance's material leaves those objects in `scene.textures`, so they piled up for every unit ever built (4700 `Texture`
// objects for 35 live units after four minutes of a 2050 skirmish, 373 of them for one GPU texture) and every one of them is re-requested when the engine rebuilds after a context loss.
// This returns the copies an instantiation made so their owner can dispose them with the instance.
//
// Babylon also gives every cloned (and instanced) mesh an array of one `Vector3` per vertex, filled while it measures the mesh's bounds: a few MB a unit, which put a large match near the
// JS heap limit. Nothing reads it (a mesh without one uses its geometry's shared list, and only when a ray asks), so it is dropped here.
import { AbstractMesh } from '@babylonjs/core';
import type { AssetContainer, BaseTexture, InstantiatedEntries, Node, Scene } from '@babylonjs/core';

export interface TrackedInstance {
  entries: InstantiatedEntries;
  /** The textures the clone added to the scene: this instance's own, shared with nobody. Empty when the materials were not cloned. */
  cloned: BaseTexture[];
}

export function instantiateTracked(container: AssetContainer, scene: Scene, cloneMaterials: boolean, options?: { doNotInstantiate?: boolean }): TrackedInstance {
  const before = scene.textures.length;
  const entries = container.instantiateModelsToScene((n) => n, cloneMaterials, options);
  for (const root of entries.rootNodes) dropPointCopies(root);
  // synchronous, and a new texture is appended to the scene's list: everything after `before` is this call's
  return { entries, cloned: cloneMaterials ? scene.textures.slice(before) : [] };
}

function dropPointCopies(root: Node): void {
  for (const n of [root, ...root.getDescendants(false)]) {
    if (n instanceof AbstractMesh) (n as unknown as { _internalAbstractMeshDataInfo: { _positions: unknown } })._internalAbstractMeshDataInfo._positions = null;
  }
}
