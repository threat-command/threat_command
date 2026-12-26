// What a soldier's clip costs a frame (stillTracks.ts): through the real SkinInstance, the tracks that never change a bone leave the running clip and the pose drawn stays the clip's own; and the
// real loader, through SkinTemplate.container, starts nothing on the nodes of a container, which are never drawn.
import '@babylonjs/loaders/glTF';
import { Animation, AnimationGroup, AssetContainer, Bone, Matrix, MeshBuilder, NullEngine, Quaternion, Scene, Skeleton, TransformNode, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinInstance, SkinTemplate } from '../src/render/skin';
import { dropStillTracks, targetsOf } from '../src/render/stillTracks';
import type { Pose } from '../src/sim/snapshotStore';

const pose: Pose = {
  id: 1, template: 'u2050.TestSoldier', owner: 1, x: 0, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null,
};

/** A one-triangle glb whose one node has a one second clip. */
function glb(): Uint8Array {
  const bin = new Float32Array([0, 1, /* translations */ 0, 0, 0, 1, 0, 0]);
  const json = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'BONE' }], buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 8 }, { buffer: 0, byteOffset: 8, byteLength: 24 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] }, { bufferView: 1, componentType: 5126, count: 2, type: 'VEC3' }],
    animations: [{ name: 'idle', samplers: [{ input: 0, output: 1 }], channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }] }],
  });
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const out = new Uint8Array(12 + 8 + text.length + 8 + bin.byteLength);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, text.length, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.set(text, 20);
  view.setUint32(20 + text.length, bin.byteLength, true);
  view.setUint32(24 + text.length, 0x004e4942, true);
  out.set(new Uint8Array(bin.buffer), 28 + text.length);
  return out;
}

const unit: LoadedUnit = {
  id: 'u2050.TestSoldier', pack: new MemoryPackSource({ 'models/soldier.glb': new Uint8Array(1), 'anims/idle.glb': new Uint8Array(1), 'real.glb': glb() }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: 'u2050.TestSoldier', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [{ conditions: [[]], model: 'models/soldier.glb', hiddenNodes: [], turrets: [], fireBones: [], animations: [{ asset: 'anims/idle.glb', clip: 'idle' }], animationMode: 'loop', animationFlags: [], speedRange: [1, 1], transitionKey: null, finishKey: null, particles: [], waitForFinish: false }],
    }],
  } as unknown as LoadedUnit['visualStates'],
} as unknown as LoadedUnit;

const track = (property: string, type: number, a: Vector3 | Quaternion, b: Vector3 | Quaternion): Animation => {
  const animation = new Animation(property, property, 30, type, Animation.ANIMATIONLOOPMODE_CYCLE);
  animation.setKeys([{ frame: 0, value: a }, { frame: 15, value: b }, { frame: 30, value: a }]);
  return animation;
};
const moveTrack = (a: Vector3, b: Vector3): Animation => track('position', Animation.ANIMATIONTYPE_VECTOR3, a, b);
const turnTrack = (a: Quaternion, b: Quaternion): Animation => track('rotationQuaternion', Animation.ANIMATIONTYPE_QUATERNION, a, b);
const quarter = Quaternion.RotationAxis(new Vector3(0, 0, 1), Math.PI / 2);

describe('still tracks of a clip', () => {
  let engine: NullEngine;
  let scene: Scene;
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('drives only what moves, and leaves every bone where the clip has it', async () => {
    const model = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene);
    const arm = new TransformNode('ARM', scene); arm.parent = root; arm.position.set(0, 1, 0); arm.rotationQuaternion = Quaternion.Identity();
    const skeleton = new Skeleton('rig', 'rig', scene);
    new Bone('ARM', skeleton, null, Matrix.Translation(0, 1, 0)).linkTransformNode(arm);
    const body = MeshBuilder.CreateBox('body', { size: 1 }, scene); body.parent = root; body.skeleton = skeleton;
    model.transformNodes.push(root, arm);
    model.meshes.push(body);
    model.skeletons.push(skeleton);
    for (const n of [root, arm]) scene.removeTransformNode(n);
    scene.removeMesh(body);
    scene.removeSkeleton(skeleton);

    const anims = new AssetContainer(scene);
    const target = new TransformNode('ARM', scene);
    const group = new AnimationGroup('idle', scene);
    // the position stands where the bone rests, the scale holds a value the bone does not rest at, the turn moves
    group.addTargetedAnimation(moveTrack(new Vector3(0, 1, 0), new Vector3(0, 1, 0)), target);
    group.addTargetedAnimation(track('scaling', Animation.ANIMATIONTYPE_VECTOR3, new Vector3(2, 2, 2), new Vector3(2, 2, 2)), target);
    group.addTargetedAnimation(turnTrack(Quaternion.Identity(), quarter), target);
    anims.animationGroups.push(group);
    anims.transformNodes.push(target);
    scene.removeTransformNode(target);
    scene.removeAnimationGroup(group);

    const template = new SkinTemplate(unit, scene, { scale: 1 });
    template.container = async (path: string) => (path.startsWith('anims/') ? anims : model);
    const s = new SkinInstance(template, 'a');
    s.update(pose, 1 / 30);
    await settle();
    expect(s.errors).toEqual([]);

    const running = scene.animationGroups.filter((g) => g.isPlaying);
    expect(running.length).toBe(1);
    expect(running[0]!.animatables.length).toBe(1);
    expect(targetsOf(running[0]!).length).toBe(3);
    running[0]!.goToFrame(15);
    const bone = running[0]!.targetedAnimations[0]!.target as TransformNode;
    expect(bone.position.asArray()).toEqual([0, 1, 0]);
    expect(bone.scaling.asArray()).toEqual([2, 2, 2]);
    expect(bone.rotationQuaternion!.z).toBeCloseTo(Math.SQRT1_2, 5);
    s.dispose();
  });

  it('keeps the tracks a clip growing in still has to blend, those of a turned node, and those of a node that is no bone', () => {
    const bone = new TransformNode('LEG', scene); bone.position.set(0, 1, 0);
    const turret = new TransformNode('TURRET', scene);
    const hull = new TransformNode('HULL', scene);
    const make = (): AnimationGroup => {
      const g = new AnimationGroup('walk', scene);
      g.addTargetedAnimation(moveTrack(new Vector3(0, 2, 0), new Vector3(0, 2, 0)), bone);
      g.addTargetedAnimation(moveTrack(Vector3.Zero(), Vector3.Zero()), turret);
      g.addTargetedAnimation(moveTrack(Vector3.Zero(), Vector3.Zero()), hull);
      g.addTargetedAnimation(turnTrack(Quaternion.Identity(), quarter), bone);
      return g;
    };
    const bones = new Set([bone, turret]);
    const blending = make();
    dropStillTracks(blending, bones, new Set([turret]), true);
    expect(blending.targetedAnimations.length).toBe(4);
    expect(bone.position.y).toBe(1);
    const straight = make();
    dropStillTracks(straight, bones, new Set([turret]), false);
    expect(straight.targetedAnimations.map((t) => (t.target as TransformNode).name)).toEqual(['TURRET', 'HULL', 'LEG']);
    expect(bone.position.y).toBe(2);
  });

  it('starts no clip on a loaded container', async () => {
    const template = new SkinTemplate(unit, scene, { scale: 1 });
    const container = await template.container('real.glb');
    expect(container.animationGroups.map((g) => g.name)).toEqual(['idle']);
    expect(container.animationGroups[0]!.isPlaying).toBeFalsy();
    expect(scene.animatables.length).toBe(0);
  });
});
