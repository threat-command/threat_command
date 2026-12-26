// The 2050 hidden cue in the unit layer (rule: packages/client/src/ui/stealthModel.ts `stealthCue`; solar.io, 2026-11-14: "If units are supposed to be invisible, there needs to be some type
// of indication that they are"): a closed eye over the viewer's own stealthed unit, an open eye while a detector sees it (and the body drawn solid), nothing once it moves or fires,
// nothing for anyone else's unit, and nothing at all in Zero Hour, whose shimmer stays as it was.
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
const opts = (viewer = 1): SyncOptions => ({ selected: new Set(), hovered: null, viewer, isFriend: (o) => o === viewer || (viewer === 1 && o === 3), dt: 0.016, nowMs: 0, prev: new Map() });

describe('the hidden cue', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0.4, 1, 500, Vector3.Zero(), scene);
    layer = new UnitLayer(scene, new Map(), () => '#3366ff');
    layer.hiddenCue = true;
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const shown = (): [number, string][] => [...layer.stealthMarksShown()].sort((a, b) => a[0] - b[0]);
  const body = (id: number): number => scene.meshes.find((m) => m.name.startsWith(`obj${id}`) || m.parent?.name === `obj${id}`)?.visibility ?? NaN;

  it('marks the viewer\'s own stealthed units, hidden or detected, and no one else\'s', () => {
    // 1 own hidden, 2 own detected, 3 an ally's stealthed unit, 4 own and not stealthed (it moved), 5 an enemy the viewer's detector sees
    layer.sync([pose(1, { stealthOpacity: 128 }), pose(2, { stealthOpacity: 128, detected: true }), pose(3, { owner: 3, stealthOpacity: 128 }), pose(4), pose(5, { owner: 2, detected: true })], opts());
    expect(shown()).toEqual([[1, 'hidden'], [2, 'detected']]);
  });

  it('goes when the unit moves or fires, turns amber while detected, and comes back', () => {
    layer.sync([pose(1, { stealthOpacity: 128 })], opts());
    expect(shown()).toEqual([[1, 'hidden']]);
    layer.sync([pose(1, { stealthOpacity: 0 })], opts());
    expect(shown()).toEqual([]);
    layer.sync([pose(1, { stealthOpacity: 128, detected: true })], opts());
    expect(shown()).toEqual([[1, 'detected']]);
    layer.sync([pose(1, { stealthOpacity: 128 })], opts());
    expect(shown()).toEqual([[1, 'hidden']]);
  });

  it('a detected unit is drawn solid; a hidden one keeps the translucent shimmer', () => {
    layer.sync([pose(1, { stealthOpacity: 128 }), pose(2, { stealthOpacity: 128, detected: true })], opts());
    expect(body(1)).toBeLessThan(1);
    expect(body(2)).toBe(1);
  });

  it('is never drawn for the enemy\'s view of the unit, nor on a dead or fogged one', () => {
    layer.sync([pose(1, { stealthOpacity: 0 })], opts(2)); // the enemy's snapshot carries no opacity for it
    layer.sync([pose(6, { stealthOpacity: 128, dead: true }), pose(7, { stealthOpacity: 128, ghost: true })], opts());
    expect(shown()).toEqual([]);
  });

  it('goes with its unit', () => {
    layer.sync([pose(1, { stealthOpacity: 128 })], opts());
    expect(scene.meshes.some((m) => m.name === 'stealthMarkobj1')).toBe(true);
    layer.sync([], opts());
    expect(scene.meshes.some((m) => m.name === 'stealthMarkobj1')).toBe(false);
  });

  it('Zero Hour draws no cue and keeps its shimmer, detected or not', () => {
    layer.hiddenCue = false;
    layer.sync([pose(1, { stealthOpacity: 128 }), pose(2, { stealthOpacity: 128, detected: true })], opts());
    expect(shown()).toEqual([]);
    expect(scene.meshes.some((m) => m.name.startsWith('stealthMark'))).toBe(false);
    expect(body(2)).toBeLessThan(1);
  });
});
