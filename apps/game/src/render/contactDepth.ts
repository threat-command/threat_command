// The depth map of everything that stands on the ground, for the contact shading of the post stack (look/postLook.ts `contact`, the composite in postShaders.ts). The shroud layer's own depth map
// holds the terrain alone (the fog reads the ground under a pixel from it); this one holds the terrain, the props, the buildings, the units and the bridges, the same size and encoding, so the
// difference between the two at a pixel is that pixel's height above the ground. It is a second depth pass over what the camera sees: one draw per mesh in view, half the render size, nothing else.
// It exists only while the slice is on (the quality rung and `?look=-postContact` both free it), so a rung that drops it gives back the draws and the memory.
import { Constants, DepthRenderer, Texture, type AbstractMesh, type Camera, type Engine, type Scene } from '@babylonjs/core';
import { DepthBatch } from './depthBatch';
import { fitTargetToRender } from './viewport';

const FAR_LOD = /#[^.]*far\./;

/** What the depth pass draws: terrain patches, props, bridge pieces, building sites and units (a unit's meshes sit under a `unit:` root). Sky, water, roads, decals and markers are not. */
export function isContactMeshName(name: string, ancestors: readonly string[]): boolean {
  // a prop's far level of detail (`#1far.`) starts 400 units out, where the shade's radius is a pixel or two: not drawn, which keeps this pass to the near meshes
  if (name.startsWith('prop:')) return !FAR_LOD.test(name);
  if (name.startsWith('terrain_') || name.startsWith('bridge:') || name.startsWith('site')) return true;
  return ancestors.some((a) => a.startsWith('unit:'));
}

export class ContactDepth {
  private readonly depth: DepthRenderer;
  private readonly known = new WeakMap<AbstractMesh, boolean>();
  private readonly resizeSub: unknown;
  private readonly listSub: unknown;
  private readonly batch: DepthBatch;
  private readonly restoreSub: unknown;

  /** `packed`: this context renders to no float, so the map holds the same packed non-linear depth as the shroud's (the shader decodes both with one function). */
  constructor(private readonly scene: Scene, camera: Camera, private readonly engine: Engine, packed: boolean, scale: number) {
    const caps = engine.getCaps();
    const type = packed ? Constants.TEXTURETYPE_UNSIGNED_BYTE : caps.textureFloatRender ? Constants.TEXTURETYPE_FLOAT : Constants.TEXTURETYPE_HALF_FLOAT;
    this.depth = new DepthRenderer(scene, type, camera, packed, Texture.NEAREST_SAMPLINGMODE, !packed, 'ContactDepth');
    this.depth.useOnlyInActiveCamera = true;
    const map = this.depth.getDepthMap();
    // not `renderListPredicate`: that clears and refills the list every frame, which makes Babylon mark every mesh of the scene light-dirty each time (8 ms measured). The list is built here from the
    // meshes the camera sees (so it is frustum-culled too) and handed over whole, as the shadow pass does
    this.listSub = scene.onBeforeRenderTargetsRenderObservable.add(() => { map.renderList = this.collect(); });
    // copies of one part are drawn once, at render time, when this frame's world matrices are in
    this.batch = new DepthBatch(scene, 'contactDepth', (sub) => this.depth.isReady(sub, true));
    map.getCustomRenderList = (_layer, list, length) => (list === null ? null : this.batch.merge(list, length));
    this.restoreSub = engine.onContextRestoredObservable.add(() => this.batch.clear());
    scene.customRenderTargets.push(map);
    this.fit(scale);
    this.resizeSub = engine.onResizeObservable.add(() => this.fit(scale));
  }

  private collect(): AbstractMesh[] {
    const active = this.scene.getActiveMeshes();
    const list: AbstractMesh[] = [];
    for (let i = 0; i < active.length; i++) {
      const m = active.data[i]!;
      if (this.wants(m)) list.push(m);
    }
    return list;
  }

  private wants(m: AbstractMesh): boolean {
    let v = this.known.get(m);
    if (v === undefined) {
      const ancestors: string[] = [];
      for (let p = m.parent; p !== null && ancestors.length < 8; p = p.parent) ancestors.push(p.name);
      v = isContactMeshName(m.name, ancestors);
      this.known.set(m, v);
    }
    return v;
  }

  get map(): import('@babylonjs/core').RenderTargetTexture { return this.depth.getDepthMap(); }

  fit(scale: number): void {
    fitTargetToRender(this.depth.getDepthMap(), Math.ceil(this.engine.getRenderWidth() * scale), Math.ceil(this.engine.getRenderHeight() * scale));
  }

  dispose(): void {
    this.engine.onResizeObservable.remove(this.resizeSub as never);
    this.scene.onBeforeRenderTargetsRenderObservable.remove(this.listSub as never);
    this.engine.onContextRestoredObservable.remove(this.restoreSub as never);
    this.batch.clear();
    const map = this.depth.getDepthMap();
    const i = this.scene.customRenderTargets.indexOf(map);
    if (i >= 0) this.scene.customRenderTargets.splice(i, 1);
    // `DepthRenderer.dispose` frees its map only for a renderer the scene registered (`enableDepthRenderer`); this one is ours, so the map is freed here
    try { map.dispose(); this.depth.dispose(); } catch { /* it may hold dead GL objects after a context loss: they are gone either way */ }
  }
}
