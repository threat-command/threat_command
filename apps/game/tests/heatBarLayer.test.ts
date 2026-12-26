// Kiln's heat bar in the unit layer (docs/components/heat.md; the rule is packages/client/src/render/overlayRules.ts `showHeatBar`): a second thin bar just under a heat unit's
// health bar, filled to the share of the cap in the tier's colour, and gone for a unit with no heat. Both fills sit on their own back plane whichever way the unit faces: the
// planes are billboards, which take their parent's position but not its turn, so the fill's offset along the camera's right must not be turned by the unit's yaw (it was, and a
// hurt unit turned a quarter round drew its fill well above its bar).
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
  id, template: 'fx.Tank', owner: 1, x: id * 40, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 0.5,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false, ...over,
});
const opts = (selected: number[]): SyncOptions => ({ selected: new Set(selected), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map() });

describe('the heat bar', () => {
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

  const mesh = (name: string) => scene.meshes.find((m) => m.name === name);
  const emissive = (name: string): number[] => {
    const m = mesh(name)?.material as unknown as { emissiveColor: { r: number; g: number; b: number } };
    return [m.emissiveColor.r, m.emissiveColor.g, m.emissiveColor.b].map((c) => Math.round(c * 255));
  };

  it('a heat unit with its health bar up gets the heat bar under it, in the tier colour; a cold one, or one with no heat, none', () => {
    layer.sync([pose(1, { heat: { fill: 0.6, over: false } }), pose(2, { heat: { fill: 0, over: false } }), pose(3)], opts([1, 2, 3]));
    expect(mesh('heat1')?.isEnabled()).toBe(true);
    expect(mesh('heat1Fill')?.isEnabled()).toBe(true);
    // 60 percent: the second tier, the signal orange #ff8a1f
    expect(emissive('heat1Fill')).toEqual([0xff, 0x8a, 0x1f]);
    expect(mesh('heat1')!.getAbsolutePosition().y).toBeLessThan(mesh('bar1')!.getAbsolutePosition().y);
    expect(mesh('heat2')?.isEnabled() ?? false).toBe(false);
    expect(mesh('heat3')).toBeUndefined();
  });

  it('overheated: red; and an own overheated unit shows it with no health bar up', () => {
    layer.sync([pose(1, { health: 1, heat: { fill: 0.9, over: true } })], opts([]));
    expect(mesh('heat1')?.isEnabled()).toBe(true);
    const [r, g, b] = emissive('heat1Fill');
    // breathing between 80 and 100 percent of #f0473a
    expect(r).toBeGreaterThanOrEqual(Math.floor(0xf0 * 0.8));
    expect(g / r).toBeCloseTo(0x47 / 0xf0, 1);
    expect(b / r).toBeCloseTo(0x3a / 0xf0, 1);
  });

  it('each fill lies on its own back plane along the camera\'s right, whichever way the unit faces', () => {
    const right = scene.activeCamera!.getDirection(Vector3.Right());
    const yaws = [0, Math.PI / 4, Math.PI / 2, 2.5, -Math.PI / 2];
    // one unit per heading, all hurt and warm, all selected
    layer.sync(yaws.map((yaw, i) => pose(i + 1, { yaw, health: 0.4, heat: { fill: 0.3, over: false } })), opts(yaws.map((_, i) => i + 1)));
    const abs = (name: string): Vector3 => { const m = mesh(name)!; m.computeWorldMatrix(true); return m.getAbsolutePosition().clone(); };
    yaws.forEach((yaw, i) => {
      for (const [back, fill] of [[`bar${i + 1}`, `bar${i + 1}Fill`], [`heat${i + 1}`, `heat${i + 1}Fill`]]) {
        const d = abs(fill as string).subtract(abs(back as string));
        const along = Vector3.Dot(d, right);
        const off = d.subtract(right.scale(along)).length();
        expect(off, `${fill} at yaw ${yaw}`).toBeLessThan(1e-4);
        // a short fill is anchored at the bar's left end: it sits left of the back's centre
        expect(along, `${fill} at yaw ${yaw}`).toBeLessThan(0);
      }
    });
  });
});
