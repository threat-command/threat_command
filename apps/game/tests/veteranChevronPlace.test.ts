// Where the veteran chevron is drawn (`Drawable::drawVeterancy`): just right of the health bar's right end, along the camera's right, whichever way the unit faces. The chevron is a
// billboard child of the unit's root, and a billboard takes its parent's position and scale but not its turn, so its offset must be given in world axes. It was carried through the
// root's whole inverse matrix, yaw included (the bug d434ac22 fixed for the bar fills), so a turned veteran drew its chevron away from the bar. Its look: veteranChevron.test.ts.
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

// every unit stands on the same spot, so each is the same distance from the camera and draws its chevron the same size: only the heading differs
const pose = (id: number, over: Partial<Pose> = {}): Pose => ({
  id, template: 'fx.Tank', owner: 1, x: 0, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'veteran', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false, ...over,
});
const opts = (selected: number[]): SyncOptions => ({ selected: new Set(selected), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map() });

describe('the veteran chevron\'s place', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    // a camera looking along neither world axis, so a wrong turn of the offset shows in every component
    scene.activeCamera = new ArcRotateCamera('cam', 0.7, 1, 500, Vector3.Zero(), scene);
    layer = new UnitLayer(scene, new Map(), () => '#3366ff');
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const abs = (name: string): Vector3 => { const m = scene.meshes.find((x) => x.name === name)!; m.computeWorldMatrix(true); return m.getAbsolutePosition().clone(); };

  it('is the same beside the health bar at every heading, right of the bar along the camera\'s right', () => {
    const yaws = [0, Math.PI / 4, Math.PI / 2, 2.5, Math.PI, -Math.PI / 2];
    layer.sync(yaws.map((yaw, i) => pose(i + 1, { yaw })), opts(yaws.map((_, i) => i + 1)));
    const right = scene.activeCamera!.getDirection(Vector3.Right());
    const facingX = abs('chev1').subtract(abs('bar1'));
    // the reference, a unit facing the world's x axis (no turn to get wrong): right of the bar's centre
    expect(Vector3.Dot(facingX, right)).toBeGreaterThan(0);
    yaws.forEach((yaw, i) => {
      const d = abs(`chev${i + 1}`).subtract(abs(`bar${i + 1}`));
      expect(d.subtract(facingX).length(), `chevron at yaw ${yaw}`).toBeLessThan(1e-4);
    });
  });
});
