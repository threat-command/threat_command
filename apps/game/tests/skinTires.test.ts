// The 2050 tyres of a wheeled unit (docs/formats/unit-asset-contract.md: TIRE_* nodes with extras.gen.wheel.radius) roll with the ground speed through the real SkinInstance:
// forward spins one way, reversing the other, a parked unit does not spin, the rate is distance over radius. Real Babylon (NullEngine), a hand-built model.
import { AssetContainer, MeshBuilder, NullEngine, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinInstance, SkinTemplate } from '../src/render/skin';
import type { Pose } from '../src/sim/snapshotStore';

const pose = (x: number, y: number, yaw = 0): Pose => ({
  id: 1, template: 'u.Truck', owner: 1, x, y, z: 0, yaw, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null,
});

const unit: LoadedUnit = {
  id: 'u.Truck', pack: new MemoryPackSource({ 'models/truck.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: 'u.Truck', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{ key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [{ model: 'models/truck.glb', conditions: [[]], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null, particles: [], fireBones: [], waitForFinish: false }] }],
  } as unknown as VisualStatesV1,
};

describe('2050 tyres roll with the ground speed', () => {
  let engine: NullEngine;
  let scene: Scene;
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /** A truck model with a front and a rear tyre of the given radius, loaded into a live instance. */
  const truck = async (radius: number): Promise<SkinInstance> => {
    const container = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene);
    const hull = new TransformNode('HULL', scene); hull.parent = root;
    const mesh = MeshBuilder.CreateBox('hullmesh', { size: 1 }, scene); mesh.parent = hull;
    container.transformNodes.push(root, hull);
    for (const n of ['TIRE_FL', 'TIRE_RL']) {
      const t = new TransformNode(n, scene); t.parent = hull;
      t.metadata = { gltf: { extras: { gen: { wheel: { radius } } } } };
      container.transformNodes.push(t);
    }
    container.meshes.push(mesh);
    for (const t of container.transformNodes) scene.removeTransformNode(t);
    scene.removeMesh(mesh);
    const template = new SkinTemplate(unit, scene);
    template.container = async () => container;
    const s = new SkinInstance(template, 'a');
    s.update(pose(0, 0), 1 / 30);
    await settle();
    return s;
  };
  const drive = (s: SkinInstance, from: number, dx: number, steps: number): number => {
    let x = from;
    for (let i = 0; i < steps; i++) { x += dx; s.update(pose(x, 0), 1 / 30); }
    return x;
  };
  const rear = (s: SkinInstance): number => s.probe().wheels[0]!.rear;

  it('spins forward over distance, unwinds when reversing, and stands still when parked', async () => {
    const s = await truck(0.5);
    expect(s.probe().tires).toBe(2);
    let x = drive(s, 0, 0.5, 6);
    const forward = rear(s);
    expect(forward).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) s.update(pose(x, 0), 1 / 30);
    expect(rear(s)).toBeCloseTo(forward, 9);
    x = drive(s, x, -0.5, 6);
    expect(rear(s)).toBeLessThan(forward);
    expect(rear(s)).toBeCloseTo(0, 6);
    s.dispose();
  });

  it('a tyre of double the radius turns half as far over the same road', async () => {
    const small = await truck(0.5);
    drive(small, 0, 0.5, 6);
    const big = await truck(1);
    drive(big, 0, 0.5, 6);
    expect(rear(small)).toBeGreaterThan(0);
    expect(rear(big)).toBeCloseTo(rear(small) / 2, 9);
    small.dispose();
    big.dispose();
  });
});
