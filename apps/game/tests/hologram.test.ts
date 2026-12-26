// Fray decoys are holograms to their owner and allies (render/hologram.ts), the real building to everyone else, and a Make Real puts the real art back.
// What a decoy is stays in the sim: the template's `fsFake` kind (here a catalog entry, as the app builds it from the ruleset) and the replacing template.
import { ArcRotateCamera, NullEngine, Scene, Vector3, type AbstractMesh, type Material } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HologramSwap, hologramFor } from '../src/render/hologram';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import type { TemplateInfo } from '../src/sim/protocol';
import type { Pose } from '../src/sim/snapshotStore';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const info = (id: string, kinds: string[]): TemplateInfo => ({
  id, kinds, layer: 'ground', geometry: { shape: 'box', majorRadius: 30, minorRadius: 30, height: 36 }, garrisonMax: 0, stealth: false,
});
const catalog = new Map<string, TemplateInfo>([
  ['u2050.DecoyCamp', info('u2050.DecoyCamp', ['selectable', 'structure', 'fsFake'])],
  ['u2050.Camp', info('u2050.Camp', ['selectable', 'structure'])],
  ['u2050.Ghost', info('u2050.Ghost', ['selectable', 'score', 'vehicle', 'unattackable', 'ghost'])],
  ['u2050.Tick', info('u2050.Tick', ['selectable', 'score', 'vehicle'])],
]);

const pose = (id: number, template: string, owner: number, over: Partial<Pose> = {}): Pose => ({
  id, template, owner, x: id * 80, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false, ...over,
});

/** The viewer is player 1; `allies` are friends of it too (the app's `isFriend` is the one relation hook the layer reads). */
const opts = (nowMs = 0, allies: number[] = []): SyncOptions => ({
  selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1 || allies.includes(o), dt: 0.016, nowMs, prev: new Map(),
});

describe('hologramFor (the rule)', () => {
  const friend = (o: number): boolean => o === 1 || o === 3;
  const decoy = ['structure', 'fsFake'];

  it('owner and allies see a decoy as a hologram; an enemy and a neutral do not', () => {
    expect(hologramFor(decoy, 1, friend, false)).toBe(true);
    expect(hologramFor(decoy, 3, friend, false)).toBe(true);
    expect(hologramFor(decoy, 2, friend, false)).toBe(false);
    expect(hologramFor(decoy, 0, friend, false)).toBe(false);
  });

  it('an observer who is nobody\'s friend sees real art', () => {
    expect(hologramFor(decoy, 1, () => false, false)).toBe(false);
  });

  it('only a decoy template is a hologram, and a fogged last-seen picture keeps its grey look', () => {
    expect(hologramFor(['structure'], 1, friend, false)).toBe(false);
    expect(hologramFor(undefined, 1, friend, false)).toBe(false);
    expect(hologramFor(decoy, 1, friend, true)).toBe(false);
  });
});

describe('a Ghost Army unit (FI-7 R2)', () => {
  const friend = (o: number): boolean => o === 1 || o === 3;
  const ghost = ['selectable', 'score', 'vehicle', 'unattackable', 'ghost'];
  it('is a hologram to its owner and allies, and real art to an enemy (who must not be able to tell it from a real unit)', () => {
    expect(hologramFor(ghost, 1, friend, false)).toBe(true);
    expect(hologramFor(ghost, 3, friend, false)).toBe(true);
    expect(hologramFor(ghost, 2, friend, false)).toBe(false);
    expect(hologramFor(ghost, 1, friend, true)).toBe(false);
  });
});

describe('a decoy in the unit layer', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
    layer = new UnitLayer(scene, catalog, () => '#3366ff');
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const body = (id: number): AbstractMesh => scene.getMeshByName(`body${id}`) as AbstractMesh;
  const holo = (): Material | null => layer.hologramMaterial();

  it('the owner sees the hologram material on a decoy; the enemy\'s identical decoy keeps the real art, side by side', () => {
    layer.sync([pose(1, 'u2050.DecoyCamp', 1), pose(2, 'u2050.DecoyCamp', 2)], opts());
    expect(holo()).not.toBeNull();
    expect(body(1).material).toBe(holo());
    expect(body(2).material).not.toBe(holo());
    expect(body(2).material?.name).toBe('mat2'); // its own stand-in material, untouched
    expect(layer.hologramViews()).toBe(1);
  });

  it('a Ghost Army unit: its owner sees the hologram; an enemy ghost is drawn, with the art and visibility of the real unit beside it', () => {
    layer.sync([pose(1, 'u2050.Ghost', 1), pose(2, 'u2050.Ghost', 2), pose(3, 'u2050.Tick', 2)], opts());
    expect(body(1).material).toBe(holo());
    expect(body(2).material).not.toBe(holo());
    expect(body(2).isEnabled()).toBe(true);
    expect(body(2).visibility).toBe(body(3).visibility);
  });

  it('an ally\'s decoy is a hologram to the viewer, a real building is not', () => {
    layer.sync([pose(1, 'u2050.DecoyCamp', 3), pose(2, 'u2050.Camp', 1)], opts(0, [3]));
    expect(body(1).material).toBe(holo());
    expect(body(2).material?.name).toBe('mat2');
  });

  it('a decoy casts no shadow: the shadow and decal-shadow passes are told it is a hologram', () => {
    layer.sync([pose(1, 'u2050.DecoyCamp', 1), pose(2, 'u2050.DecoyCamp', 2)], opts());
    // the stand-ins here have no skin, so give both views one: forEachSkinned is what the shadow passes walk
    const inner = layer as unknown as { views: Map<number, { skin: unknown; skinOf: string | null }>; skins: Map<string, unknown> };
    inner.skins.set('t', { shadow: { type: 'volume' } });
    for (const v of inner.views.values()) { v.skin = {}; v.skinOf = 't'; }
    const seen = new Map<number, boolean>();
    layer.forEachSkinned((id, _skin, _t, _root, _ghost, hologram) => seen.set(id, hologram));
    expect(seen.get(1)).toBe(true);
    expect(seen.get(2)).toBe(false);
  });

  it('when the rule stops holding the mesh gets back the very material it had (no clone, nothing left behind)', () => {
    layer.sync([pose(1, 'u2050.DecoyCamp', 1)], opts());
    const before = scene.materials.length;
    layer.sync([pose(1, 'u2050.DecoyCamp', 1)], opts(16)); // a held look adds nothing
    expect(scene.materials.length).toBe(before);
    // the same object, now owned by an enemy of the viewer (a capture): real art again
    layer.sync([pose(1, 'u2050.DecoyCamp', 2)], opts(32));
    expect(layer.hologramViews()).toBe(0);
    expect(body(1).material?.name).toBe('mat1');
    layer.sync([pose(1, 'u2050.DecoyCamp', 1)], opts(48));
    expect(body(1).material).toBe(holo());
    expect(scene.materials.length).toBe(before);
  });

  it('Make Real: the decoy becomes the real template and the owner sees normal art; the shared hologram material survives for the next decoy', () => {
    layer.sync([pose(1, 'u2050.DecoyCamp', 1)], opts());
    const shared = holo();
    expect(body(1).material).toBe(shared);
    layer.sync([pose(1, 'u2050.Camp', 1)], opts(100)); // the sim replaced the object: same id, real template
    layer.sync([pose(1, 'u2050.Camp', 1)], opts(100 + 1000)); // the cross-fade is over, the old picture is disposed
    expect(layer.hologramViews()).toBe(0);
    expect(body(1).material).not.toBe(shared);
    expect(body(1).material?.name).toBe('mat1');
    expect(scene.materials).toContain(shared); // never disposed with a model
    layer.sync([pose(1, 'u2050.Camp', 1), pose(2, 'u2050.DecoyCamp', 1)], opts(1200));
    expect(body(2).material).toBe(shared);
  });

  it('one shared material however many decoys, and removing a decoy view does not dispose it or leak materials', () => {
    const decoys = [1, 2, 3, 4, 5].map((i) => pose(i, 'u2050.DecoyCamp', 1));
    layer.sync(decoys, opts());
    const shared = holo();
    expect(scene.materials.filter((m) => m.name === 'hologram').length).toBe(1);
    expect(layer.hologramViews()).toBe(5);
    layer.sync([], opts(16)); // all destroyed
    expect(scene.materials).toContain(shared);
    expect(scene.materials.filter((m) => m.name.startsWith('mat')).length).toBe(0); // each stand-in's own material went with it
    layer.sync(decoys, opts(32));
    expect(scene.materials.filter((m) => m.name === 'hologram').length).toBe(1);
  });
});

describe('HologramSwap', () => {
  it('puts each mesh\'s original material back, exactly, and tolerates a mesh the model disposed meanwhile', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const a = { material: { id: 'a' }, isDisposed: () => false, getClassName: () => 'Mesh' };
    const b = { material: null, isDisposed: () => false, getClassName: () => 'Mesh' };
    const gone = { material: { id: 'g' }, isDisposed: () => false, getClassName: () => 'Mesh' };
    const h = { id: 'holo' } as unknown as Material;
    const origA = a.material;
    const swap = new HologramSwap();
    swap.on([a, b, gone] as unknown as AbstractMesh[], h);
    expect(a.material).toBe(h);
    expect(b.material).toBe(h);
    expect(swap.size).toBe(3);
    gone.isDisposed = () => true;
    swap.off();
    expect(a.material).toBe(origA);
    expect(b.material).toBeNull();
    expect(gone.material).toBe(h); // a disposed mesh is left alone
    expect(swap.size).toBe(0);
    scene.dispose();
    engine.dispose();
  });
});
