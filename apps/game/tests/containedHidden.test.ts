// A carried crate is not drawn: the Drop Pad crate rides inside its cargo drone (the drone's own art shows it), and neither are the Ticks on a flying Buzzard's rack; other contained objects (portable add-ons, paratroopers) still are. The snapshot keeps
// the object at its carrier's position with the contained flag; before this the unit layer drew it there, a second crate inside the drone's own.
import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import type { Pose } from '../src/sim/snapshotStore';
import type { TemplateInfo } from '../src/sim/protocol';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const pose = (over: Partial<Pose>): Pose => ({
  id: 7, template: 'u2050.DropPadCrate', owner: 1, x: 820, y: 1800, z: 60, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: false, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0, ...over,
});
const info = { kinds: ['crate', 'unattackable'], geometry: { shape: 'box', majorRadius: 5, minorRadius: 5, height: 5 } } as unknown as TemplateInfo;
const opts = (p: Pose): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: () => true, dt: 1 / 60, nowMs: 0, prev: new Map([[p.id, p]]), cur: new Map([[p.id, p]]) });

describe('contained objects', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const enabledAfter = (layer: UnitLayer, p: Pose): boolean => {
    layer.sync([p], opts(p));
    return (layer as unknown as { views: Map<number, { root: { isEnabled(): boolean } }> }).views.get(p.id)!.root.isEnabled();
  };

  it('keeps a contained crate undrawn while it is carried and draws it once it is released', () => {
    const layer = new UnitLayer(scene, new Map([['u2050.DropPadCrate', info]]), () => '#3366ff');
    expect(enabledAfter(layer, pose({ contained: true }))).toBe(false);
    expect(enabledAfter(layer, pose({ contained: true, y: 1790 }))).toBe(false); // still carried a frame later
    expect(enabledAfter(layer, pose({ contained: false, z: 40 }))).toBe(true); // dropped: the drone let it go
  });

  it('leaves the Ticks on a flying Buzzard to its own art, and draws one riding a Razor or one that was dropped', () => {
    const tick = { kinds: ['selectable', 'vehicle', 'canAttack', 'latcher'], geometry: { shape: 'box', majorRadius: 8, minorRadius: 8, height: 8 } } as unknown as TemplateInfo;
    const layer = new UnitLayer(scene, new Map([['u2050.Tick', tick]]), () => '#3366ff');
    expect(enabledAfter(layer, pose({ template: 'u2050.Tick', contained: true, airborne: true }))).toBe(false);
    expect(enabledAfter(layer, pose({ template: 'u2050.Tick', contained: true, airborne: false }))).toBe(true); // on a Razor, on the ground
    expect(enabledAfter(layer, pose({ template: 'u2050.Tick', contained: false, airborne: true }))).toBe(true); // falling from the rack
  });

  it('draws an object that was never contained', () => {
    const layer = new UnitLayer(scene, new Map([['u2050.DropPadCrate', info]]), () => '#3366ff');
    expect(enabledAfter(layer, pose({}))).toBe(true);
  });
  it('a 2050 soldier in a transport or a bunker is not drawn (his head came through the roof), but his view keeps following it for his shots; he shows again when he gets out', () => {
    const man = { kinds: ['selectable', 'infantry', 'canAttack'], geometry: { shape: 'cylinder', majorRadius: 8, minorRadius: 8, height: 12 } } as unknown as TemplateInfo;
    const layer = new UnitLayer(scene, new Map([['u2050.Barb', man]]), () => '#3366ff');
    layer.modelFit = true;
    expect(enabledAfter(layer, pose({ template: 'u2050.Barb' }))).toBe(true);
    expect(enabledAfter(layer, pose({ template: 'u2050.Barb', contained: true, x: 1234 }))).toBe(false);
    expect(layer.baseOf(pose({}).id)!.x).toBe(1234); // carried along
    expect(enabledAfter(layer, pose({ template: 'u2050.Barb', contained: true, airborne: true }))).toBe(true); // under a parachute
    expect(enabledAfter(layer, pose({ template: 'u2050.Barb' }))).toBe(true);
    layer.modelFit = false; // Zero Hour's game draws as it did
    expect(enabledAfter(layer, pose({ template: 'u2050.Barb', contained: true }))).toBe(true);
  });
  it('still draws contained objects that are not crates: a portable add-on on its Overlord or Anvil, a paratrooper under its chute', () => {
    const addOn = { kinds: ['selectable', 'structure', 'canAttack', 'portableStructure'], geometry: { shape: 'box', majorRadius: 5, minorRadius: 5, height: 5 } } as unknown as TemplateInfo;
    const layer = new UnitLayer(scene, new Map([['u2050.AnvilRotaryGun', addOn]]), () => '#3366ff');
    expect(enabledAfter(layer, pose({ template: 'u2050.AnvilRotaryGun', contained: true }))).toBe(true);
  });
});
