// A walker's standing foot stays where it is on the ground. The first clips of the seven walkers with one-piece legs lift the feet on the way back and drag them forward (gait.ts `reversed`), and
// that swings the feet of leaning legs through the ground: the unit moonwalked, sunk to its hips. The engine gives those legs a new cycle. Driven through the real SkinInstance on a two-legged rig.
import { Animation, AnimationGroup, AssetContainer, MeshBuilder, NullEngine, Quaternion, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import type { AbstractMesh } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import { conditionBit } from '@threat-command/packs/sim';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { LegSettle, poseOf } from '../src/render/legSettle';
import { SkinInstance, SkinTemplate } from '../src/render/skin';
import type { Pose } from '../src/sim/snapshotStore';

const MOVING = conditionBit('moving'), DAMAGED = conditionBit('damaged');
const STILL = -1;
const FRAMES = 32;
const HIP = 4;

const pose = (...on: number[]): Pose => {
  const conditions = new Uint32Array(4);
  for (const c of on.length === 0 ? [MOVING] : on) if (c >= 0) conditions[c >> 5] = (conditions[c >> 5] as number) | (1 << (c & 31));
  return {
    id: 1, template: 'u2050.TestWalker', owner: 1, x: 0, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions, health: 1,
    veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
    garrison: 0, detected: false, masked: false, disguise: null,
  };
};

const state = { model: 'models/walker.glb', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null, particles: [], fireBones: [], waitForFinish: false };
const unit: LoadedUnit = {
  id: 'u2050.TestWalker', pack: new MemoryPackSource({ 'models/walker.glb': new Uint8Array(1), 'models/walker_damaged.glb': new Uint8Array(1), 'anims/walk.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: 'u2050.TestWalker', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [
        { ...state, conditions: [[]], animations: [], animationMode: 'once' },
        { ...state, conditions: [['moving']], animations: [{ asset: 'anims/walk.glb', clip: 'walk', idle: false, distanceCovered: 0 }], animationMode: 'loop' },
        { ...state, model: 'models/walker_damaged.glb', conditions: [['damaged', 'moving']], animations: [{ asset: 'anims/walk.glb', clip: 'walk', idle: false, distanceCovered: 0 }], animationMode: 'loop' },
      ],
    }],
  } as unknown as VisualStatesV1,
};

describe('a walker stands on its feet', () => {
  let engine: NullEngine;
  let scene: Scene;
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /**
   * Two one-piece legs, hips 4 up, half a cycle apart, each swinging 20 degrees either way; the right one's foot stands 1 ahead of its hip. `lift` is where in the swing the foot comes up: on the way
   * back (the shipped clips) or forward.
   */
  const walker = async (lift: 'back' | 'forward'): Promise<{ skin: SkinInstance; feet: AbstractMesh[] }> => {
    const model = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene);
    const hull = new TransformNode('HULL', scene); hull.parent = root; hull.position.y = HIP;
    const legs = [new TransformNode('LEG1', scene), new TransformNode('LEG2', scene)];
    model.transformNodes.push(root, hull, ...legs);
    legs.forEach((leg, i) => {
      leg.parent = hull; leg.position.z = i === 0 ? 1 : -1; leg.rotationQuaternion = Quaternion.Identity();
      const foot = MeshBuilder.CreateBox(`foot${i + 1}`, { size: 0.2 }, scene); foot.parent = leg; foot.position.set(i, -HIP + 0.1, 0);
      model.meshes.push(foot);
    });
    for (const n of model.transformNodes) scene.removeTransformNode(n);
    for (const m of model.meshes) scene.removeMesh(m);

    const anim = new AssetContainer(scene);
    const group = new AnimationGroup('walk', scene);
    legs.forEach((leg, i) => {
      const target = new TransformNode(leg.name, scene);
      anim.transformNodes.push(target);
      const turn = new Animation(`${leg.name}:turn`, 'rotationQuaternion', 30, Animation.ANIMATIONTYPE_QUATERNION, Animation.ANIMATIONLOOPMODE_CYCLE);
      turn.setKeys(Array.from({ length: FRAMES + 1 }, (_, frame) => {
        const t = (2 * Math.PI * frame) / FRAMES + i * Math.PI;
        const up = Math.max(0, lift === 'forward' ? Math.cos(t) : -Math.cos(t));
        return { frame, value: Quaternion.RotationAxis(Vector3.Right(), (i === 0 ? -1 : 1) * 0.35 * up).multiply(Quaternion.RotationAxis(Vector3.Forward(), 0.35 * Math.sin(t))) };
      }));
      group.addTargetedAnimation(turn, target);
    });
    for (const n of anim.transformNodes) scene.removeTransformNode(n);
    anim.animationGroups.push(group);

    const template = new SkinTemplate(unit, scene, { scale: 5 });
    template.container = async (path: string) => (path.startsWith('anims/') ? anim : model);
    const skin = new SkinInstance(template, 'a');
    skin.update(pose(), 1 / 30, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: 20 });
    await settle();
    expect(skin.errors).toEqual([]);
    expect(skin.probe().shown[0]).toBe('s1');
    skin.update(pose(), 1, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: 20 }); // in full stride
    return { skin, feet: skin.root.getChildMeshes(false).filter((m) => m.name.includes('foot')) };
  };

  /** Steps the running clip through one cycle: the lowest corner of the feet each frame, and how that same corner moves on to the next one (world units, x forward). */
  const cycle = (skin: SkinInstance, feet: AbstractMesh[]): { low: number; step: number }[] => {
    const group = scene.animationGroups.find((g) => g.name.startsWith('body:walk:')) as AnimationGroup;
    const corners = (frame: number): Vector3[] => {
      group.goToFrame(frame);
      skin.update(pose(), 0, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: 20 });
      return feet.flatMap((m) => {
        m.computeWorldMatrix(true);
        const v = m.getVerticesData('position') as ArrayLike<number>;
        return Array.from({ length: v.length / 3 }, (_, i) => Vector3.TransformCoordinates(new Vector3(v[3 * i], v[3 * i + 1], v[3 * i + 2]), m.getWorldMatrix()));
      });
    };
    const out: { low: number; step: number }[] = [];
    for (let f = 1; f < FRAMES - 1; f++) {
      const here = corners(f), next = corners(f + 0.5);
      let k = 0;
      here.forEach((p, i) => { if (p.y < (here[k] as Vector3).y) k = i; });
      out.push({ low: (here[k] as Vector3).y, step: (next[k] as Vector3).x - (here[k] as Vector3).x });
    }
    return out;
  };

  it('re-steps a clip that drags its feet forward: the standing foot goes back at the ground\'s own speed, level on the ground', async () => {
    const { skin, feet } = await walker('back');
    expect(feet).toHaveLength(2);
    const steps = cycle(skin, feet);
    expect(steps).toHaveLength(FRAMES - 2);
    const rate = skin.probe().clipRates[0] as number;
    expect(rate).toBeGreaterThan(0);
    // half a frame of the clip at this rate, over which the ground passes back at 20 units a second
    const ground = (20 * 0.5) / 30 / rate;
    for (const s of steps) {
      expect(s.low).toBeCloseTo(0, 0); // the legs are 20 units long as drawn; the old clip put a foot 6 under the ground
      expect(Math.abs(s.low)).toBeLessThan(0.35);
      expect(s.step).toBeLessThan(0);
      expect(Math.abs(s.step + ground)).toBeLessThan(0.25 * ground);
    }
    skin.dispose();
  });

  it('keeps a clip that walks the right way, and only rides the body over its feet', async () => {
    const { skin, feet } = await walker('forward');
    const group = scene.animationGroups.find((g) => g.name.startsWith('body:walk:')) as AnimationGroup;
    expect(group.targetedAnimations.map((ta) => ta.animation.targetProperty)).toEqual(['rotationQuaternion', 'rotationQuaternion']);
    for (const s of cycle(skin, feet)) expect(Math.abs(s.low)).toBeLessThan(0.35);
    skin.dispose();
  });

  describe('from one picture to the next', () => {
    const at = { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: 20 };
    const footNow = (skin: SkinInstance): Vector3[] => skin.root.getChildMeshes(false).filter((m) => m.name.includes('foot'))
      .sort((a, b) => a.name.localeCompare(b.name)).map((m) => { m.computeWorldMatrix(true); return m.getAbsolutePosition().clone(); });
    const most = (a: Vector3[], b: Vector3[]): number => Math.max(...a.map((p, i) => Vector3.Distance(p, b[i] as Vector3)));
    const REST = [new Vector3(0, 0.5, 5), new Vector3(5, 0.5, -5)];
    const walkTo = (skin: SkinInstance, frame: number): void => {
      (scene.animationGroups.find((g) => g.name.startsWith('body:walk:')) as AnimationGroup).goToFrame(frame); skin.update(pose(), 0, at);
    };

    it('a walker that stops puts its feet down in steps: no jump, never through the ground, at rest within half a second', async () => {
      const { skin } = await walker('forward');
      walkTo(skin, 3); // one leg in the air on its way forward, the other standing on its way back
      const left = footNow(skin);
      expect(most(left, REST)).toBeGreaterThan(2);
      skin.update(pose(STILL), 1 / 60, at);
      await settle();
      expect(skin.errors).toEqual([]);
      expect(skin.probe().shown[0]).toBe('s0');
      expect(most(footNow(skin), left)).toBeLessThan(0.05);
      let before = footNow(skin), fastest = 0, frames = 0;
      while (most(before, REST) > 1e-3 && frames < 60) {
        skin.update(pose(STILL), 1 / 60, at);
        const now = footNow(skin);
        fastest = Math.max(fastest, most(now, before));
        for (const f of now) expect(f.y).toBeGreaterThan(0.5 - 0.35);
        before = now; frames++;
      }
      expect(frames).toBeGreaterThan(8);
      expect(frames).toBeLessThan(45);
      expect(fastest).toBeLessThan(0.25 * most(left, REST)); // it used to be all of it, in one frame
      skin.dispose();
    });

    it('a jointed leg comes to rest as one: its knee and shin stay on their joints and the foot is carried, not dragged', () => {
      const root = new TransformNode('__root__', scene), hull = new TransformNode('HULL', scene), nodes = new Map<string, TransformNode>();
      hull.parent = root; nodes.set('HULL', hull);
      // hip 4 up, knee 2 below it, foot 2 below the knee; one leg each side
      for (const n of [1, 2]) {
        const thigh = new TransformNode(`LEG_${n}_THIGH`, scene), shin = new TransformNode(`LEG_${n}_SHIN`, scene), foot = new TransformNode(`LEG_${n}`, scene);
        thigh.parent = hull; shin.parent = thigh; foot.parent = shin; thigh.position.set(0, 4, n === 1 ? 1 : -1); shin.position.y = -2; foot.position.y = -2;
        for (const t of [thigh, shin, foot]) nodes.set(t.name, t);
      }
      const rest = new Map([...nodes].map(([name, n]) => [name, poseOf(n)]));
      const left = new Map(rest);
      const turn = (a: number): Quaternion => Quaternion.RotationAxis(Vector3.Forward(), a);
      left.set('LEG_1_THIGH', { position: new Vector3(0, 4 * Math.cos(0.4), 1), rotation: turn(-0.4) }); // standing, 1.6 behind its hip
      left.set('LEG_2_THIGH', { position: new Vector3(0, 4, -1), rotation: turn(0.5) }); left.set('LEG_2_SHIN', { position: new Vector3(0, -2, 0), rotation: turn(-0.9) }); // in the air, knee bent
      const settling = new LegSettle(root, nodes, { nodes: left, ride: 0, soles: new Map([['LEG_1', Vector3.Zero()], ['LEG_2', Vector3.Zero()]]), stepSeconds: 0.3, walk: null }, new Set());
      expect(settling.seconds).toBeCloseTo(0.3 + 0.8 * 0.3, 6);
      const footAt = (n: number): Vector3 => { const f = nodes.get(`LEG_${n}`) as TransformNode; f.computeWorldMatrix(true); return f.getAbsolutePosition().clone(); };
      const first = footAt(1);
      expect(first.x).toBeLessThan(-1.5);
      let peak = 0, steps = 0, still = 0;
      for (let done = false; !done && steps < 60; steps++) {
        done = settling.step(1 / 60);
        for (const n of [1, 2]) {
          expect(Vector3.Distance((nodes.get(`LEG_${n}_SHIN`) as TransformNode).position, new Vector3(0, -2, 0))).toBeLessThan(1e-6);
          expect(Vector3.Distance((nodes.get(`LEG_${n}`) as TransformNode).position, new Vector3(0, -2, 0))).toBeLessThan(1e-6);
          expect(footAt(n).y).toBeGreaterThan(-0.05);
        }
        peak = Math.max(peak, footAt(1).y);
        if (Vector3.Distance(footAt(1), first) < 1e-6) still++;
      }
      expect(steps).toBe(33);
      expect(still).toBe(14); // the standing foot waits for the other one to come down
      expect(peak).toBeGreaterThan(0.25 * 1.56);
      for (const [name, at] of rest) expect(Vector3.Distance((nodes.get(name) as TransformNode).position, at.position)).toBeLessThan(1e-6);
    });

    it('a walker that sets off grows into its walk from where its legs are', async () => {
      const { skin } = await walker('forward');
      skin.update(pose(STILL), 1 / 60, at); await settle();
      for (let i = 0; i < 60; i++) skin.update(pose(STILL), 1 / 60, at);
      expect(most(footNow(skin), REST)).toBeLessThan(1e-3);
      skin.update(pose(), 1 / 60, at); await settle();
      const group = scene.animationGroups.find((g) => g.name.startsWith('body:walk:')) as AnimationGroup;
      const weights = [group.animatables[0]?.weight];
      for (let i = 0; i < 15; i++) { skin.update(pose(), 1 / 60, at); weights.push(group.animatables[0]?.weight); }
      expect(weights[0]).toBeLessThan(0.02);
      expect(weights[5]).toBeCloseTo(5 / 60 / 0.18, 3);
      expect(weights[15]).toBe(-1); // the walk alone, unblended
      skin.dispose();
    });

    it('a walker damaged on the move goes on from the same moment of its cycle', async () => {
      const { skin } = await walker('forward');
      walkTo(skin, 11);
      const left = footNow(skin);
      skin.update(pose(MOVING, DAMAGED), 1 / 60, at); await settle();
      expect(skin.probe().shown[0]).toBe('s2');
      const group = scene.animationGroups.find((g) => g.name.startsWith('body:walk:')) as AnimationGroup;
      expect(group.animatables[0]?.masterFrame).toBeCloseTo(11, 3);
      expect(group.animatables[0]?.weight).toBe(-1);
      skin.update(pose(MOVING, DAMAGED), 0, at);
      expect(most(footNow(skin), left)).toBeLessThan(0.05);
      skin.dispose();
    });
  });
});
