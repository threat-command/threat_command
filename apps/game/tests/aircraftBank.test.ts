// An aircraft's bank while it turns steadily is steady between frames. The playtest's jagged ferry: the bank was differenced from the previous tick to the
// BLENDED pose, so it ramped 0 -> full between two sim ticks and snapped back at the next (a 30 Hz sawtooth of up to 35 degrees of roll).
import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { blendPose, type Pose } from '../src/sim/snapshotStore';
import type { TemplateInfo } from '../src/sim/protocol';
import { smoothBank } from '@threat-command/client/render/overlayRules';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const pose = (yaw: number, x: number): Pose => ({
  id: 1, template: 'u2050.Ferry', owner: 1, x, y: 50, z: 60, yaw, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: true, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0,
});
const info = { kinds: ['aircraft'], geometry: { shape: 'cylinder', majorRadius: 15, minorRadius: 15, height: 10 } } as unknown as TemplateInfo;

describe('aircraft bank', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('holds a steady roll through a steady turn: no sawtooth between sim ticks', () => {
    const layer = new UnitLayer(scene, new Map([['u2050.Ferry', info]]), () => '#3366ff');
    const TICK_MS = 1000 / 30, FRAME_MS = 1000 / 60;
    const rolls: number[] = [];
    // about 0.6 degrees of yaw per tick (a gentle turn, inside the roll clamp) and 2 units of travel, for 30 ticks; two frames drawn per tick, alpha running 0 -> 1 across each
    const STEP = 0.01;
    for (let t = 1; t <= 30; t++) {
      const prev = pose(STEP * (t - 1), 2 * (t - 1)), cur = pose(STEP * t, 2 * t);
      for (let f = 0; f < 2; f++) {
        const blended = blendPose(prev, cur, (f * FRAME_MS) / TICK_MS);
        const o: SyncOptions = { selected: new Set(), hovered: null, viewer: 1, isFriend: () => true, dt: FRAME_MS / 1000, nowMs: 0,
          prev: new Map([[1, prev]]), cur: new Map([[1, cur]]) };
        layer.sync([blended], o);
        rolls.push((layer as unknown as { views: Map<number, { root: { rotation: { z: number } } }> }).views.get(1)!.root.rotation.z);
      }
    }
    const settled = rolls.slice(30); // after the ease-in
    expect(settled.length).toBe(30);
    expect(Math.max(...settled) - Math.min(...settled)).toBeLessThan(0.02); // radians; the sawtooth swung ~0.07 here and the full 0.6 in a hard turn
    expect(settled[0]).toBeGreaterThan(0.1); // and it does bank into the turn
  });

  it('levels out once it is on the ground: a parked aircraft keeps no bank or pitch from its landing', () => {
    const layer = new UnitLayer(scene, new Map([['u2050.Ferry', info]]), () => '#3366ff');
    const rot = (): { x: number; z: number } => (layer as unknown as { views: Map<number, { root: { rotation: { x: number; z: number } } }> }).views.get(1)!.root.rotation;
    const frame = (prev: Pose, cur: Pose): void => layer.sync([cur], { selected: new Set(), hovered: null, viewer: 1, isFriend: () => true, dt: 1 / 60, nowMs: 0,
      prev: new Map([[1, prev]]), cur: new Map([[1, cur]]) });
    // a turning descent: yaw and height both change each tick
    for (let t = 1; t <= 30; t++) frame({ ...pose(0.02 * (t - 1), 2 * (t - 1)), z: 60 - (t - 1) }, { ...pose(0.02 * t, 2 * t), z: 60 - t });
    expect(Math.abs(rot().z)).toBeGreaterThan(0.1);
    expect(Math.abs(rot().x)).toBeGreaterThan(0.1);
    // touched down and parked: same place every tick, no longer airborne
    const parked = { ...pose(0.6, 60), z: 30, airborne: false };
    for (let f = 0; f < 240; f++) frame(parked, parked);
    expect(rot().z).toBe(0);
    expect(rot().x === 0).toBe(true); // -0 counts as level
  });

  it('smoothBank eases toward the target without overshooting, at any frame rate', () => {
    let a = 0, b = 0;
    for (let i = 0; i < 6; i++) a = smoothBank(a, 1, 1 / 60);
    for (let i = 0; i < 12; i++) b = smoothBank(b, 1, 1 / 120);
    expect(a).toBeCloseTo(b, 9);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
    expect(smoothBank(0.3, 1, 0)).toBe(0.3);
  });
});
