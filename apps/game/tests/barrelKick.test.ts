// A 2050 gun whose art names its barrel kicks when it fires, whether or not the art ships a recoil (`packages/client/src/render/barrelKick.ts`): only five models do, and the Writ, a siege
// walker, fired without moving. Through the real SkinInstance: HULL > BARREL > MUZZLE01.
import { AssetContainer, MeshBuilder, NullEngine, Quaternion, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinInstance, SkinTemplate } from '../src/render/skin';
import type { Pose } from '../src/sim/snapshotStore';

const pose = (id: string): Pose => ({
  id: 1, template: id, owner: 1, x: 0, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null,
});

const unitOf = (id: string): LoadedUnit => ({
  id, pack: new MemoryPackSource({ 'models/gun.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id, warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [{
        model: 'models/gun.glb', conditions: [[]], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null,
        particles: [], fireBones: [], waitForFinish: false,
      }],
    }],
  } as unknown as VisualStatesV1,
});

describe('barrel kick', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const gun = async (id: string, scale: number, elevation = 0): Promise<{ skin: SkinInstance; barrel: TransformNode; frame: () => void }> => {
    const model = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene);
    const hull = MeshBuilder.CreateBox('HULL', { size: 1 }, scene); hull.parent = root;
    const barrel = new TransformNode('BARREL', scene); barrel.parent = hull; barrel.position.set(2, 0, 3);
    barrel.rotationQuaternion = Quaternion.RotationAxis(new Vector3(0, 1, 0), -elevation); // muzzle up, in the art's own frame (z up)
    const muzzle = new TransformNode('MUZZLE01', scene); muzzle.parent = barrel; muzzle.position.set(10, 0, 0);
    model.transformNodes.push(root, barrel, muzzle);
    model.meshes.push(hull);
    for (const n of model.transformNodes) scene.removeTransformNode(n);
    scene.removeMesh(hull);
    const template = new SkinTemplate(unitOf(id), scene, { scale });
    template.container = async () => model;
    const skin = new SkinInstance(template, 'a');
    const frame = (): void => skin.update(pose(id), 1 / 30, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: 0 });
    frame();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(skin.errors).toEqual([]);
    const node = skin.root.getChildTransformNodes(false).find((n) => n.name.endsWith('BARREL')) as TransformNode;
    expect(node.position.asArray()).toEqual([2, 0, 3]);
    return { skin, barrel: node, frame };
  };

  it('runs the Writ\'s barrel back 0.16 of its length in two frames, then out again in 24', async () => {
    const { skin, barrel, frame } = await gun('u2050.Writ', 6.871);
    skin.fire('primary', 0);
    const x: number[] = [];
    for (let i = 0; i < 27; i++) { frame(); x.push(barrel.position.x); }
    expect(x[0]).toBeCloseTo(0.8, 5);
    expect(x[1]).toBeCloseTo(0.4, 5);
    expect(x[13]).toBeCloseTo(1.2, 5);
    expect(x[26]).toBe(2);
    expect([barrel.position.y, barrel.position.z]).toEqual([0, 3]);
    skin.dispose();
  });

  it('kicks along a raised barrel, from any weapon slot', async () => {
    const { skin, barrel, frame } = await gun('u2050.Ember', 5, Math.PI / 6);
    skin.fire('secondary', 1);
    frame(); frame();
    expect(barrel.position.x).toBeCloseTo(2 - 1.6 * Math.cos(Math.PI / 6), 5);
    expect(barrel.position.z).toBeCloseTo(3 - 1.6 * Math.sin(Math.PI / 6), 5);
    skin.dispose();
  });

  it('leaves a laser, and Zero Hour art, still', async () => {
    for (const [id, scale] of [['u2050.Lumen', 6.55], ['u2050.Writ', 1]] as const) {
      const { skin, barrel, frame } = await gun(id, scale);
      skin.fire('primary', 0);
      frame(); frame();
      expect(barrel.position.asArray()).toEqual([2, 0, 3]);
      skin.dispose();
    }
  });

  /** A truck of the art's own frame (z up, under a root that stands it up), its nose `turn` off the way it drives, a head on a ring and two axles 3 ahead and 3 behind. */
  const truck = async (id: string, turn: number, turretYaw: number, yaw: number): Promise<{ skin: SkinInstance; node: (name: string) => TransformNode; frame: () => void }> => {
    const model = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene); root.rotationQuaternion = Quaternion.RotationAxis(new Vector3(1, 0, 0), -Math.PI / 2);
    const nose = new Vector3(Math.cos(turn), -Math.sin(turn), 0);
    const hull = MeshBuilder.CreateBox('HULL', { size: 1 }, scene); hull.parent = root;
    const parts = [new TransformNode('TURRET', scene), new TransformNode('TIRE_FL', scene), new TransformNode('TIRE_RL', scene)];
    for (const n of parts) n.parent = hull;
    parts[0]!.position.set(0, 0, 2); parts[1]!.position.copyFrom(nose.scale(3)); parts[2]!.position.copyFrom(nose.scale(-3));
    model.transformNodes.push(root, ...parts); model.meshes.push(hull);
    for (const n of model.transformNodes) scene.removeTransformNode(n);
    scene.removeMesh(hull);
    const unit = unitOf(id);
    (unit.visualStates.parts[0]!.states[0] as unknown as { turrets: unknown[] }).turrets = [{ slot: 'main', yawNode: 'TURRET', pitchNode: null, artYawDeg: 0, artPitchDeg: 0 }];
    const template = new SkinTemplate(unit, scene, { scale: 4, turn });
    template.container = async () => model;
    const skin = new SkinInstance(template, 'a');
    const at = { ...pose(id), yaw, turretYaw: [turretYaw, 0] as Pose['turretYaw'] };
    const frame = (): void => skin.update(at, 1 / 30, { heightAt: null, world: { x: 0, y: 0, yaw }, groundSpeed: 0 });
    frame();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(skin.errors).toEqual([]);
    const node = (name: string): TransformNode => skin.root.getChildTransformNodes(false).find((n) => n.name.endsWith(name)) as TransformNode;
    frame();
    return { skin, node, frame };
  };
  const place = (n: TransformNode): Vector3 => { n.computeWorldMatrix(true); return n.getAbsolutePosition().clone(); };

  it('a gun with no barrel part slides its head back along the line of fire, and home again', async () => {
    const { skin, node, frame } = await truck('u2050.RailBattery', 0, Math.PI / 2, 0.5);
    const home = place(node('TURRET'));
    skin.fire('primary', 0);
    frame(); frame();
    const moved = place(node('TURRET')).subtract(home);
    // aimed at 0.5 + 90 degrees in the sim, where scene z is -y: 0.5 model units back at scale 4
    expect(moved.x).toBeCloseTo(-2 * Math.cos(0.5 + Math.PI / 2), 4);
    expect(moved.y).toBeCloseTo(0, 4);
    expect(moved.z).toBeCloseTo(2 * Math.sin(0.5 + Math.PI / 2), 4);
    for (let i = 0; i < 26; i++) frame();
    expect(Vector3.Distance(place(node('TURRET')), home)).toBeLessThan(1e-6);
    skin.dispose();
  });

  it('a gun that is one piece with its vehicle rocks it back on its rear wheels, whichever way the art is turned', async () => {
    for (const turn of [0, -0.436]) {
      const { skin, node, frame } = await truck('u2050.Longbow', turn, 0, 0.5);
      const front = place(node('TIRE_FL')), rear = place(node('TIRE_RL'));
      expect([front.x, -front.z].map((v) => v / 12)).toEqual([expect.closeTo(Math.cos(0.5), 5), expect.closeTo(Math.sin(0.5), 5)]); // the nose is ahead
      skin.fire('primary', 0);
      frame(); frame();
      expect(place(node('TIRE_FL')).y - front.y).toBeCloseTo(24 * Math.sin((3 * Math.PI) / 180), 1);
      expect(Math.abs(place(node('TIRE_RL')).y - rear.y)).toBeLessThan(0.05);
      for (let i = 0; i < 26; i++) frame();
      expect(Vector3.Distance(place(node('TIRE_FL')), front)).toBeLessThan(1e-6);
      skin.dispose();
    }
  });

  it('leaves a sprayer still', async () => {
    const { skin, node, frame } = await truck('u2050.Mire', 0, 0, 0);
    const all = ['TURRET', 'TIRE_FL', 'TIRE_RL'].map((n) => place(node(n)));
    skin.fire('primary', 0);
    frame(); frame();
    ['TURRET', 'TIRE_FL', 'TIRE_RL'].forEach((n, i) => expect(Vector3.Distance(place(node(n)), all[i] as Vector3)).toBeLessThan(1e-9));
    skin.dispose();
  });
});
