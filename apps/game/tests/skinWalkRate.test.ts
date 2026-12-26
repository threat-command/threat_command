// The walk cycle follows the ground speed and the drawn scale through the real SkinInstance (skin.ts): a synthetic legged rig with a 1 s clip whose planted
// foot covers 0.8 model units in 0.25 s (3.2 model units/s); the clip is long enough that its matched rate stays under the 4 cycles/s cap at every speed here.
// At scale 5 that is 16 world units/s at rate 1, so a 48 world units/s unit plays it at 3x; half the speed halves it, a pause freezes it, and Zero Hour art
// (scale 1) keeps its authored rate. The rate is changed on the running group, never by restarting the clip.
import { Animation, AnimationGroup, AssetContainer, MeshBuilder, NullEngine, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import { conditionBit } from '@threat-command/packs/sim';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinInstance, SkinTemplate } from '../src/render/skin';
import type { Pose } from '../src/sim/snapshotStore';

const MOVING = conditionBit('moving');

const pose = (moving: boolean): Pose => {
  const conditions = new Uint32Array(4);
  if (moving) conditions[MOVING >> 5] = (conditions[MOVING >> 5] ?? 0) | (1 << (MOVING & 31));
  return {
    id: 1, template: 'u2050.TestWalker', owner: 1, x: 0, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions, health: 1,
    veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
    garrison: 0, detected: false, masked: false, disguise: null,
  };
};

const unit: LoadedUnit = {
  id: 'u2050.TestWalker', pack: new MemoryPackSource({ 'models/walker.glb': new Uint8Array(1), 'anims/walk.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: 'u2050.TestWalker', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [
        { model: 'models/walker.glb', conditions: [[]], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null, particles: [], fireBones: [], waitForFinish: false },
        {
          model: 'models/walker.glb', conditions: [['moving']],
          animations: [{ asset: 'anims/walk.glb', clip: 'walk', idle: false, distanceCovered: 0 }],
          animationMode: 'loop', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null, particles: [], fireBones: [], waitForFinish: false,
        },
      ],
    }],
  } as unknown as VisualStatesV1,
};

describe('walk animation rate follows ground speed and drawn scale', () => {
  let engine: NullEngine;
  let scene: Scene;
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /** A one-legged rig: HULL > LEG_1 > foot mesh below the pivot. The clip's stance carries the foot back 0.8 units in 0.25 s; its loop is 1 s (30 frames at 30 fps). */
  const walker = async (scale: number): Promise<SkinInstance> => {
    const model = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene);
    const hull = new TransformNode('HULL', scene); hull.parent = root;
    const leg = new TransformNode('LEG_1', scene); leg.parent = hull;
    const foot = MeshBuilder.CreateBox('foot', { size: 1 }, scene); foot.parent = leg; foot.position.set(0, -1, 0);
    model.transformNodes.push(root, hull, leg);
    model.meshes.push(foot);
    for (const n of [root, hull, leg]) scene.removeTransformNode(n);
    scene.removeMesh(foot);

    const anim = new AssetContainer(scene);
    const animLeg = new TransformNode('LEG_1', scene);
    const position = new Animation('walkPosition', 'position', 30, Animation.ANIMATIONTYPE_VECTOR3, Animation.ANIMATIONLOOPMODE_CYCLE);
    position.setKeys([
      { frame: 0, value: new Vector3(0.4, 0, 0) },
      { frame: 7.5, value: new Vector3(-0.4, 0, 0) },
      { frame: 11.25, value: new Vector3(0, 0.3, 0) },
      { frame: 30, value: new Vector3(0.4, 0, 0) },
    ]);
    const group = new AnimationGroup('walk', scene);
    group.addTargetedAnimation(position, animLeg);
    anim.animationGroups.push(group);
    anim.transformNodes.push(animLeg);
    scene.removeTransformNode(animLeg);

    const template = new SkinTemplate(unit, scene, { scale });
    template.container = async (path: string) => (path.startsWith('anims/') ? anim : model);
    return new SkinInstance(template, 'a');
  };

  it('measures the stride and plays the cycle at groundSpeed / (stride x drawn scale)', async () => {
    const s = await walker(5);
    s.update(pose(true), 1 / 30, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: 48 });
    await settle();
    expect(s.probe().shown[0]).toBe('s1');
    expect(s.errors).toEqual([]);
    expect(s.probe().clipRates[0]).toBeCloseTo(3, 3);
    // half the ground speed, on the same running clip (no restart): 1.5x
    s.update(pose(true), 1 / 30, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: 24 });
    expect(s.probe().shown[0]).toBe('s1');
    expect(s.probe().clipRates[0]).toBeCloseTo(1.5, 3);
    // a paused match freezes the cycle where it is
    s.update(pose(true), 1 / 30, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: 0 });
    expect(s.probe().clipRates[0]).toBe(0);
    s.dispose();
  });

  it('leaves Zero Hour art (drawn at scale 1) on its authored rate', async () => {
    const s = await walker(1);
    s.update(pose(true), 1 / 30, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: 48 });
    await settle();
    expect(s.probe().shown[0]).toBe('s1');
    expect(s.probe().clipRates[0]).toBeCloseTo(1);
    s.dispose();
  });
});
