// The unit layer's materials that every view shares (bar back plane, ring, muzzle flash, chevrons, projectile) outlive the views that use them. Playtest: when the
// first object died its view was disposed with `dispose(false, true)`, which disposed those materials too, and every bar back plane and muzzle flash after it drew with
// the default material, a solid white rectangle.
import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import type { Pose } from '../src/sim/snapshotStore';

// node has no canvas: DynamicTexture asks the engine for an OffscreenCanvas and draws on its 2D context. A permissive stand-in is enough, nothing is read back.
class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const pose = (id: number, over: Partial<Pose> = {}): Pose => ({
  id, template: 'fx.Tank', owner: 1, x: id * 40, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 0.5,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false, ...over,
});

const opts = (selected: number[], nowMs = 0): SyncOptions => ({
  selected: new Set(selected), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs, prev: new Map(),
});

describe('UnitLayer shared materials', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const cam = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
    scene.activeCamera = cam;
    layer = new UnitLayer(scene, new Map(), () => '#3366ff');
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  // a disposed material leaves `scene.materials`
  const alive = (m: unknown): boolean => scene.materials.includes(m as never);

  const shared = (): Record<string, unknown> => {
    const l = layer as unknown as { barMats: Record<string, unknown>; ringMat: unknown; flashMat: unknown };
    return { barBg: l.barMats.bg, barFg: l.barMats.fg, ring: l.ringMat, flash: l.flashMat };
  };

  it('two selected units with bars exist', () => {
    layer.sync([pose(1), pose(2)], opts([1, 2]));
    expect(scene.meshes.filter((m) => /^bar\d+$/.test(m.name)).length).toBe(2);
    expect(layer.stats().views).toBe(2);
  });

  it('a unit that dies (its view is dropped) leaves the shared materials alive for the rest', () => {
    layer.sync([pose(1), pose(2)], opts([1, 2]));
    layer.sync([pose(2)], opts([2])); // unit 1 is gone
    expect(layer.stats().views).toBe(1);
    const mats = Object.entries(shared());
    expect(mats.length).toBe(4);
    for (const [name, m] of mats) expect(alive(m), name).toBe(true);
    // and the survivor's own bar still has its back-plane material
    const bar = scene.meshes.find((m) => m.name === 'bar2');
    expect(bar?.material).toBe((layer as unknown as { barMats: { bg: unknown } }).barMats.bg);
  });

  it('a unit that joins after a death still gets a working bar and flash', () => {
    layer.sync([pose(1)], opts([1]));
    layer.sync([], opts([]));
    layer.sync([pose(3)], opts([3]));
    layer.flash(3, 0);
    layer.sync([pose(3)], opts([3], 10));
    const bar = scene.meshes.find((m) => m.name === 'bar3');
    const flash = scene.meshes.find((m) => m.name === 'flash3');
    expect(bar?.material).not.toBeNull();
    expect(flash?.material).not.toBeNull();
    expect(alive(bar?.material)).toBe(true);
    expect(alive(flash?.material)).toBe(true);
  });

  it("a dropped view's own fill materials are disposed (no leak of one material per death)", () => {
    layer.sync([pose(1)], opts([1]));
    const fillMat = (layer as unknown as { views: Map<number, { bars: { fillMat: unknown } }> }).views.get(1)!.bars.fillMat;
    expect(alive(fillMat)).toBe(true);
    layer.sync([], opts([]));
    expect(alive(fillMat)).toBe(false);
  });
});

describe('a structure under construction', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
    layer = new UnitLayer(scene, new Map(), () => '#3366ff');
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('shows ONE bar (its health bar), as Zero Hour does: construction is a rise out of the ground, not a second bar', () => {
    layer.sync([pose(1, { construction: 40, health: 0.4 })], opts([1]));
    const shown = scene.meshes.filter((m) => /^c?bar\d+(Fill)?$/.test(m.name) && m.isEnabled());
    expect(shown.map((m) => m.name).sort()).toEqual(['bar1', 'bar1Fill']);
  });
});
