// Texture objects cloned with an instance's materials must go with the instance (render/instanceTextures.ts). Found in a 2050 skirmish: the scene held 4700 `Texture` objects after four
// minutes, 373 of them for one GPU texture, with 35 live units: `Material.dispose(false, false)` leaves a material's textures registered. Real Babylon (NullEngine), a real
// AssetContainer, the same clone and dispose calls the skin makes.
import { AssetContainer, Mesh, MeshBuilder, NullEngine, PBRMaterial, Ray, RawTexture, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { instantiateTracked } from '../src/render/instanceTextures';

describe('instance textures', () => {
  let engine: NullEngine;
  let scene: Scene;
  let container: AssetContainer;
  let source: RawTexture[];
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    container = new AssetContainer(scene);
    const mat = new PBRMaterial('hull', scene);
    source = [0, 1, 2].map((i) => RawTexture.CreateRGBATexture(new Uint8Array(4 * 4 * 4), 4, 4, scene, false, false));
    mat.albedoTexture = source[0] as RawTexture;
    mat.bumpTexture = source[1] as RawTexture;
    mat.metallicTexture = source[2] as RawTexture;
    const mesh = MeshBuilder.CreateBox('hull', { size: 1 }, scene);
    mesh.material = mat;
    // the container owns the model; the scene only holds it while instances are made
    container.meshes.push(mesh); container.materials.push(mat); container.textures.push(...source);
    scene.removeMesh(mesh); scene.removeMaterial(mat); for (const t of source) scene.removeTexture(t);
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /** What the skin does for one instance and then for its removal; `disposeClones` is the fix. */
  function buildAndRemove(disposeClones: boolean): void {
    const { entries, cloned } = instantiateTracked(container, scene, true);
    for (const m of entries.rootNodes[0]?.getChildMeshes(false) ?? []) m.material?.dispose(false, false); // the skin's `clear()` before the fix
    if (disposeClones) for (const t of cloned) t.dispose();
    entries.dispose();
  }

  it('reports the copies a cloned instantiation added, and none when the materials are shared', () => {
    const base = scene.textures.length;
    const a = instantiateTracked(container, scene, true);
    expect(a.cloned).toHaveLength(3);
    expect(scene.textures.length).toBe(base + 3);
    expect(a.cloned.every((t) => !source.includes(t as RawTexture))).toBe(true);
    const shared = instantiateTracked(container, scene, false);
    expect(shared.cloned).toEqual([]);
  });

  it('with the clones disposed, building and removing 40 units leaves the scene as it was', () => {
    const base = scene.textures.length;
    for (let i = 0; i < 40; i++) buildAndRemove(true);
    expect(scene.textures.length).toBe(base);
  });

  it('without disposing them (the old behaviour) 40 units leave 120 texture objects behind', () => {
    const base = scene.textures.length;
    for (let i = 0; i < 40; i++) buildAndRemove(false);
    expect(scene.textures.length - base).toBe(120);
  });

  it("disposing the clones does not touch the container's own textures", () => {
    for (let i = 0; i < 5; i++) buildAndRemove(true);
    for (const t of source) expect(t.getInternalTexture()).not.toBeNull();
    expect(container.textures).toHaveLength(3);
  });

  it.each([true, false])('an instance keeps no vertex list of its own, and a ray still hits it (cloned materials: %s)', (cloneMaterials) => {
    const { entries } = instantiateTracked(container, scene, cloneMaterials, { doNotInstantiate: cloneMaterials });
    const mesh = entries.rootNodes[0] as Mesh;
    const own = (mesh as unknown as { _internalAbstractMeshDataInfo: { _positions?: unknown[] | null } })._internalAbstractMeshDataInfo;
    expect(own._positions ?? null).toBeNull();
    mesh.computeWorldMatrix(true);
    expect(new Ray(new Vector3(0, 0, -5), new Vector3(0, 0, 1), 10).intersectsMesh(mesh as never).hit).toBe(true);
    expect(own._positions ?? null).toBeNull();
    expect(mesh.getBoundingInfo().boundingBox.maximum.x).toBeCloseTo(0.5);
  });
});
