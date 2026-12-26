// Fewer draws for the same picture: copies of a part in the depth passes (render/depthBatch.ts), the supply crates (render/crateBatch.ts) and the puffs (render/puffs.ts).
import { Constants, DirectionalLight, FreeCamera, MeshBuilder, NullEngine, Mesh, Scene, StandardMaterial, TransformNode, Vector3, type AbstractMesh } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContactDepth } from '../src/render/contactDepth';
import { CrateBatch } from '../src/render/crateBatch';
import { DepthBatch } from '../src/render/depthBatch';
import { BedCrates } from '../src/render/gatherRig';
import { PuffLayer } from '../src/render/puffs';

/** The crate and puff textures are painted on a canvas, which Node has none of. */
class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

let engine: NullEngine; let scene: Scene; let cam: FreeCamera;
beforeEach(() => {
  engine = new NullEngine(); scene = new Scene(engine); scene.useRightHandedSystem = true;
  cam = new FreeCamera('cam', new Vector3(0, 100, 100), scene); cam.setTarget(Vector3.Zero());
  new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
});
afterEach(() => { scene.dispose(); engine.dispose(); });

const names = (list: readonly AbstractMesh[]): string[] => list.map((m) => m.name);
/** What the camera drew last frame. */
const active = (): AbstractMesh[] => scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length) as AbstractMesh[];

/** `n` parts of one shape under unit roots, as the clones of one model are. */
function copies(n: number): Mesh[] {
  const first = MeshBuilder.CreateBox('part0', { size: 2 }, scene);
  first.material = new StandardMaterial('paint0', scene);
  const out = [first];
  for (let i = 1; i < n; i++) { const c = first.clone(`part${i}`); c.material = new StandardMaterial(`paint${i}`, scene); out.push(c); }
  out.forEach((m, i) => { const root = new TransformNode(`unit:t#${i}`, scene); root.position.x = i * 10; m.parent = root; });
  return out;
}

describe('freeing an unused proxy in the middle of a frame', () => {
  it('leaves the frame its draw list, and frees the proxy once the frame is drawn', () => {
    const parts = copies(2);
    for (const m of parts) m.alwaysSelectAsActiveMesh = true;
    const batch = new DepthBatch(scene, 'test', () => true);
    const proxy = batch.merge(parts)[0] as Mesh;
    const freed = vi.spyOn(proxy, 'dispose');
    let drawnAfter = -1;
    // where a depth pass asks: after the frame's meshes were gathered, before the colour pass draws them
    scene.onAfterRenderTargetsRenderObservable.add(() => {
      for (let i = 0; i < 700 && drawnAfter < 0; i++) batch.merge([]);
      drawnAfter = scene.getActiveMeshes().length;
      expect(freed).not.toHaveBeenCalled();
    });
    scene.render();
    expect(drawnAfter).toBe(2);
    expect(freed).toHaveBeenCalledTimes(1);
    batch.clear();
  });
});

describe('the contact depth pass', () => {
  it('draws copies of one part once, at their own places, and leaves the meshes themselves alone', async () => {
    const parts = copies(3);
    for (const m of parts) m.alwaysSelectAsActiveMesh = true;
    const c = new ContactDepth(scene, cam, engine, false, 0.5);
    scene.render();
    scene.render();
    const list = c.map.renderList as AbstractMesh[];
    // the null engine compiles no depth shader: stand in for the pass's own answer, which alone decides (the proxy's plain material is never drawn with, so it is not prepared)
    const depth = (c as unknown as { depth: { isReady: () => boolean } }).depth;
    depth.isReady = () => false;
    expect(names(c.map.getCustomRenderList!(0, list, list.length) as Mesh[])).toEqual(['part0', 'part1', 'part2']); // no shader yet: one by one
    depth.isReady = () => true;
    const full = vi.spyOn(Mesh.prototype, 'isReady');
    const drawn = c.map.getCustomRenderList!(0, list, list.length) as Mesh[];
    expect(drawn).toHaveLength(1);
    expect(full.mock.calls.filter((call) => call[0] === true)).toEqual([]);
    full.mockRestore();
    expect(drawn[0]!.thinInstanceCount).toBe(3);
    expect(drawn[0]!.thinInstanceGetWorldMatrices().map((w) => w.getTranslation().x)).toEqual([0, 10, 20]);
    expect(scene.meshes).not.toContain(drawn[0]); // the camera never draws it
    expect(drawn[0]!.geometry).not.toBe(parts[0]!.geometry); // the instance buffer must not land on the units' shared geometry
    expect(parts.map((m) => [m.isEnabled(), m.isVisible, m.hasThinInstances])).toEqual([[true, true, false], [true, true, false], [true, true, false]]);
    c.dispose();
  });

  it('keeps apart what would draw differently', () => {
    const parts = copies(6);
    parts[2]!.visibility = 0.5; // fading
    parts[3]!.material!.alpha = 0.5;
    parts[4]!.scaling.x = -1; // mirrored: the winding turns over
    parts[5]!.scaling.x = -1;
    const lone = MeshBuilder.CreateSphere('lone', { diameter: 1 }, scene);
    lone.material = new StandardMaterial('lone', scene);
    const batch = new DepthBatch(scene, 't', () => true);
    const drawn = batch.merge([...parts, lone]) as Mesh[];
    expect(names(drawn).filter((n) => !n.startsWith('t:')).sort()).toEqual(['lone', 'part2', 'part3']);
    const proxies = drawn.filter((m) => m.name.startsWith('t:'));
    expect(proxies.map((p) => p.thinInstanceCount)).toEqual([2, 2]);
    expect(proxies[0]!.overrideMaterialSideOrientation).not.toBe(proxies[1]!.overrideMaterialSideOrientation);
    batch.clear();
    expect(proxies.every((p) => p.isDisposed())).toBe(true);
    expect(parts[0]!.geometry!.getTotalVertices()).toBeGreaterThan(0);
  });

  it('draws the meshes one by one until the pass has its shader for the proxy', () => {
    const parts = copies(3);
    const batch = new DepthBatch(scene, 't', () => false);
    expect(names(batch.merge(parts))).toEqual(['part0', 'part1', 'part2']);
  });
});

describe('supply crates', () => {
  it('are one draw however many there are, and a crate with a look of its own draws itself', () => {
    const bed = new BedCrates(scene, new TransformNode('obj1', scene), 'sup1', 2, 12);
    bed.update(8, { x: 5, y: 0, z: 0 });
    for (const m of scene.meshes) m.alwaysSelectAsActiveMesh = true;
    const crate = scene.getMeshByName('sup1Bed0') as Mesh;
    scene.render();
    scene.render();
    expect(names(active())).toEqual(['gatherCrates']);
    const batch = CrateBatch.of(scene, crate.material!);
    expect(batch.count).toBe(8);
    const first = batch.mesh.thinInstanceGetWorldMatrices()[0]!;
    expect(first.getTranslation().asArray()).toEqual(crate.getAbsolutePosition().asArray());
    expect(first.m[0]).toBeCloseTo(2); // the unit box, at this crate's size

    crate.renderOverlay = true; // a ghost's grey
    scene.render();
    expect(names(active()).sort()).toEqual(['gatherCrates', 'sup1Bed0']);
    expect(batch.count).toBe(7);

    bed.update(3, { x: 5, y: 0, z: 0 });
    scene.render();
    expect(batch.count).toBe(2);
    bed.dispose();
    scene.render();
    expect(batch.count).toBe(0);
    expect(active()).toEqual([]);
  });
});

describe('puffs', () => {
  it('are one mesh, written farthest first with each one\'s own colour, opacity and blend', () => {
    const puffs = new PuffLayer(scene);
    puffs.emit('smoke', 0, 0, 40, { size: 4, life: 10, alpha: 0.5 }); // nearest the camera
    puffs.emit('fire', 0, 0, -40, { size: 6, life: 10, alpha: 0.5 });
    puffs.emit('dust', 0, 0, 0, { size: 8, life: 10, alpha: 0.5 });
    puffs.update(5);
    scene.render();
    scene.render();
    expect(names(active())).toEqual(['puffs']);
    expect(puffs.mesh.material!.alphaMode).toBe(Constants.ALPHA_PREMULTIPLIED_PORTERDUFF);
    const at = puffs.mesh.thinInstanceGetWorldMatrices().slice(0, puffs.mesh.thinInstanceCount).map((w) => w.getTranslation().z);
    expect(at).toEqual([-40, 0, 40]);
    const look = (puffs.mesh as unknown as { _userThinInstanceBuffersStorage: { data: Record<string, Float32Array> } })._userThinInstanceBuffersStorage.data['puffLook']!;
    const alpha = 0.5 * (1 - 0.3 / 0.8);
    expect(look[3]).toBeCloseTo(2 + alpha); // fire: additive
    expect(look[7]).toBeCloseTo(alpha);
    expect(look[0]).toBeCloseTo(1); expect(look[4]).toBeCloseTo(0.3);
    puffs.update(20);
    scene.render();
    expect(active()).toEqual([]);
    puffs.dispose();
  });
});
