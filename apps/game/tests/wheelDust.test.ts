// Vehicles raise dust as they drive (`wheelDust.ts`): before this nothing marked that a tank was moving over the ground and not sliding on it. Through UnitLayer.sync, the way the game feeds it.
import { AssetContainer, MeshBuilder, NullEngine, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinTemplate } from '../src/render/skin';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { DUST_CAP, WheelDust } from '../src/render/wheelDust';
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

const RAM = 'u2050.Ram';
const catalog = new Map([
  [RAM, { kinds: ['selectable', 'vehicle'], layer: 'ground', geometry: { shape: 'box', majorRadius: 20, minorRadius: 10, height: 12 } }],
]) as unknown as Map<string, TemplateInfo>;
const unit: LoadedUnit = {
  id: RAM, pack: new MemoryPackSource({ 'models/ram.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: RAM, warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [{
        model: 'models/ram.glb', conditions: [[]], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null,
        particles: [], fireBones: [], waitForFinish: false,
      }],
    }],
  } as unknown as VisualStatesV1,
};
const pose = (x: number, over: Partial<Pose> = {}): Pose => ({
  id: 1, template: RAM, owner: 1, x, y: 500, z: 7, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(8), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0, ...over,
} as Pose);

describe('wheel dust', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /** Drives a tank along x, `step` units a tick, for 20 ticks, and returns the layer that drew it. */
  const drive = async (step: number, opts: { zeroHour?: boolean; wheels?: boolean; over?: Partial<Pose> } = {}): Promise<UnitLayer> => {
    const layer = new UnitLayer(scene, catalog, () => '#3366ff');
    layer.modelFit = layer.procedural = opts.zeroHour !== true;
    const model = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene);
    const hull = MeshBuilder.CreateBox('HULL', { size: 1 }, scene); hull.parent = root;
    model.transformNodes.push(root); model.meshes.push(hull);
    scene.removeTransformNode(root); scene.removeMesh(hull);
    const template = new SkinTemplate(unit, scene, { scale: 5 });
    template.container = async () => model;
    layer.setSkin(RAM, template);
    const sync = (i: number): void => {
      const cur = pose(300 + i * step, opts.over), prev = pose(300 + (i - 1) * step, opts.over);
      const o: SyncOptions = { selected: new Set(), hovered: null, viewer: 1, isFriend: () => true, dt: 1 / 30, nowMs: i * 33, prev: new Map([[1, prev]]), cur: new Map([[1, cur]]) };
      layer.sync([cur], o);
    };
    sync(0);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    // the test model has no wheel nodes of its own; whether art rolls is `SkinInstance.rolls`
    Object.defineProperty(layer.skinOf(1)!.skin, 'rolls', { get: () => opts.wheels !== false });
    for (let i = 1; i <= 20; i++) sync(i);
    return layer;
  };

  it('trails a puff every 13 units behind a tank that drives, on the ground behind it', async () => {
    const layer = await drive(2); // 40 units at 60 a second
    expect(layer.wheelDust.count()).toBe(3);
    const [x, y, z] = (layer.wheelDust as unknown as { batch: { translation(i: number): number[] } }).batch.translation(2) as [number, number, number];
    expect(x).toBeGreaterThan(306);
    expect(x).toBeLessThan(326); // the tank's middle is at 340 and its rear at 320
    expect(y).toBeCloseTo(9.5, 5); // just over the ground it drives on
    expect(Math.abs(z + 500)).toBeCloseTo(7, 5); // under one track
  });

  it('raises none for a tank that stands, one carried through the air, a walker, or Zero Hour art', async () => {
    expect((await drive(0)).wheelDust.count()).toBe(0);
    expect((await drive(2, { over: { airborne: true } })).wheelDust.count()).toBe(0);
    expect((await drive(2, { wheels: false })).wheelDust.count()).toBe(0);
    expect((await drive(2, { zeroHour: true })).wheelDust.count()).toBe(0);
  });

  it('keeps to its fixed pool and settles', () => {
    const dust = new WheelDust(scene);
    for (let i = 0; i < DUST_CAP + 50; i++) dust.emit(i, 0, 0, 14, false);
    dust.update(0.1);
    expect(dust.count()).toBe(DUST_CAP);
    for (let i = 0; i < 25; i++) dust.update(0.1);
    expect(dust.count()).toBe(0);
    dust.dispose();
  });
});
