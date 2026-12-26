// Argent's Mesh mark in the unit layer (docs/components/mesh.md; the rule is packages/client/src/render/overlayRules.ts `showMeshMark`): a cyan diamond on the health bar of a unit
// the latest tick says is inside the Mesh, shown wherever the bar is, gone with the bar, and placed on the bar's left end above it whichever way the unit faces.
import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import type { Pose } from '../src/sim/snapshotStore';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const pose = (id: number, over: Partial<Pose> = {}): Pose => ({
  id, template: 'fx.Tank', owner: 1, x: id * 40, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false, ...over,
});
const opts = (selected: number[], inside: number[]): SyncOptions => ({
  selected: new Set(selected), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map(), meshInside: new Set(inside),
});

describe('the Mesh mark', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0.4, 1, 500, Vector3.Zero(), scene);
    layer = new UnitLayer(scene, new Map(), () => '#3366ff');
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const mesh = (name: string) => scene.meshes.find((m) => m.name === name);
  const shown = (name: string): boolean => mesh(name)?.isEnabled() ?? false;

  it('a unit inside with its health bar up wears it; one outside, or inside with no bar up, does not', () => {
    // 1 inside and selected, 2 outside and selected, 3 inside, whole and not selected (no bar), 4 inside and hurt (an own hurt unit shows its bar)
    layer.sync([pose(1), pose(2), pose(3), pose(4, { health: 0.5 })], opts([1, 2], [1, 3, 4]));
    expect([shown('meshMark1'), shown('meshMark2'), shown('meshMark3'), shown('meshMark4')]).toEqual([true, false, false, true]);
    expect(mesh('meshMark2')).toBeUndefined(); // never made for a unit that never needed it
    expect(layer.stats().meshMarks).toBe(2);
  });

  it('goes when the unit leaves the Mesh or is deselected, and comes back', () => {
    layer.sync([pose(1)], opts([1], [1]));
    expect(shown('meshMark1')).toBe(true);
    layer.sync([pose(1)], opts([1], []));
    expect(shown('meshMark1')).toBe(false);
    layer.sync([pose(1)], opts([], [1]));
    expect(shown('meshMark1')).toBe(false);
    layer.sync([pose(1)], opts([1], [1]));
    expect(shown('meshMark1')).toBe(true);
  });

  it('never on a ghost, nor for a side the worker sent no Mesh', () => {
    layer.sync([pose(1, { ghost: true })], opts([1], [1]));
    expect(shown('meshMark1')).toBe(false);
    layer.sync([pose(2)], { ...opts([2], []), meshInside: undefined });
    expect(shown('meshMark2')).toBe(false);
  });

  it('stands above the left end of the bar on screen, whichever way the unit faces', () => {
    const cam = scene.activeCamera!;
    const right = cam.getDirection(Vector3.Right());
    const up = cam.getDirection(Vector3.Up());
    const yaws = [0, Math.PI / 4, Math.PI / 2, 2.5, -Math.PI / 2];
    layer.sync(yaws.map((yaw, i) => pose(i + 1, { yaw, x: 0 })), opts(yaws.map((_, i) => i + 1), yaws.map((_, i) => i + 1)));
    const abs = (name: string): Vector3 => { const m = mesh(name)!; m.computeWorldMatrix(true); return m.getAbsolutePosition().clone(); };
    yaws.forEach((yaw, i) => {
      const d = abs(`meshMark${i + 1}`).subtract(abs(`bar${i + 1}`));
      const along = Vector3.Dot(d, right);
      const lift = Vector3.Dot(d, up);
      // left of the bar's centre, above it, and nowhere else (nothing towards or away from the camera)
      expect(along, `yaw ${yaw}`).toBeLessThan(0);
      expect(lift, `yaw ${yaw}`).toBeGreaterThan(0);
      expect(d.subtract(right.scale(along)).subtract(up.scale(lift)).length(), `yaw ${yaw}`).toBeLessThan(1e-4);
    });
    // all five sit at the same place relative to their bars: the unit's turn plays no part
    const first = abs('meshMark1').subtract(abs('bar1'));
    for (let i = 2; i <= yaws.length; i++) expect(abs(`meshMark${i}`).subtract(abs(`bar${i}`)).subtract(first).length()).toBeLessThan(1e-4);
  });
});
