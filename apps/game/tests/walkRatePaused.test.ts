// The walk rate's ground speed comes from the two latest SIM snapshots, never from render-frame deltas. A paused sim sends no snapshots at all
// (`SimHost.pump` plans zero steps), so the store keeps its last moving pair for ever: without this seam the cycle marches at the old speed for as
// long as the pause lasts, while the tick and the unit stand still. The skin's own test injects `groundSpeed: 0`, which the game never does on pause;
// this drives the production path `SnapshotStore -> UnitLayer.sync -> SkinInstance -> the running AnimationGroup` instead, and a single step while
// paused must still play exactly its own tick of the cycle before stopping again.
import { Animation, AnimationGroup, AssetContainer, MeshBuilder, NullEngine, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import { CONDITION_WORDS, conditionBit } from '@threat-command/packs/sim';
import type { Snapshot } from '@threat-command/sim';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinTemplate } from '../src/render/skin';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { SnapshotStore } from '../src/sim/snapshotStore';
import type { TemplateInfo } from '../src/sim/protocol';

const MOVING = conditionBit('moving');
const TEMPLATE = 'u2050.TestWalker';
const TICK_MS = 1000 / 30;

// node has no canvas: UnitLayer's shared materials ask for one. A permissive stand-in is enough; nothing is read back.
class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const unit: LoadedUnit = {
  id: TEMPLATE, pack: new MemoryPackSource({ 'models/walker.glb': new Uint8Array(1), 'anims/walk.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: TEMPLATE, warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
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

const info = {
  id: TEMPLATE, kinds: ['infantry'], layer: 'ground', geometry: { shape: 'cylinder', majorRadius: 4, minorRadius: 4, height: 8 }, garrisonMax: 0, stealth: false,
} as unknown as TemplateInfo;

/** One tick of the test walker, `x` world units along: the template table's first entry is the walker. */
const snapshot = (tick: number, x: number): Snapshot => {
  const conditions = new Uint32Array(CONDITION_WORDS);
  conditions[MOVING >> 5] = 1 << (MOVING & 31);
  return {
    tick, count: 1, templateTable: [TEMPLATE], id: new Uint32Array([1]), template: new Uint16Array(1), owner: new Uint8Array(1).fill(1),
    pos: new Float32Array([x, 0, 0]), yaw: new Float32Array(1), turretYaw: new Float32Array(2), turretPitch: new Float32Array(2),
    conditions, health: new Float32Array(1).fill(1), veterancy: new Uint8Array(1), flags: new Uint8Array(1),
    construction: new Float32Array(1).fill(-1), players: [],
  };
};

describe('walk cycle rate across a paused sim (the production seam)', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  let store: SnapshotStore;
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    layer = new UnitLayer(scene, new Map([[TEMPLATE, info]]), () => '#3366ff');
    store = new SnapshotStore();
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /** A one-legged rig: HULL > LEG_1 > foot mesh below the pivot. The clip's stance carries the foot back 0.8 model units in 0.25 s (3.2 model units/s), over a 1 s loop. */
  const templateFor = async (scale: number): Promise<SkinTemplate> => {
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
    return template;
  };

  /** The layer's per-frame call, with what the app fills in from the store and the Pause control. */
  const sync = (nowMs: number, paused = false): void => {
    const o: SyncOptions = {
      selected: new Set(), hovered: null, viewer: 1, isFriend: () => true, dt: 1 / 60, nowMs,
      prev: store.prev, cur: store.cur, tick: store.tick, tickMs: store.tickMs, paused, speed: 1,
    };
    layer.sync(store.frame(nowMs), o);
  };
  /** The moving part's clip speed ratio: what the running AnimationGroup is stepped at. */
  const rate = (): number | null => layer.skinOf(1)?.skin.probe().clipRates[0] ?? null;

  /** Two moving ticks 33 ms apart at 48 world units/s, then the first frame of the second: the skin loads and enters the moving state. */
  const walk = async (): Promise<void> => {
    layer.setSkin(TEMPLATE, await templateFor(5));
    store.ingest(snapshot(1, 0), 1000);
    store.ingest(snapshot(2, 1.6), 1000 + TICK_MS);
    sync(1000 + TICK_MS);
    await settle();
    sync(1050);
    expect(rate()).toBeCloseTo(3, 3); // 48 wu/s / (3.2 model units/s x scale 5)
  };

  it('a paused sim stops the cycle although the store still holds the last moving pair', async () => {
    await walk();
    // the Pause control: no further snapshot arrives, tick 2 and its 48 wu/s pair stay in the store
    sync(1066, true);
    expect(rate()).toBe(0);
    // and it stays stopped, not just on the first frame
    for (let t = 1083; t <= 1500; t += 16.7) sync(t, true);
    expect(store.tick).toBe(2);
    expect(rate()).toBe(0);
  });

  it('a single step while paused plays one tick of the step and then stops again', async () => {
    await walk();
    sync(1066, true);
    expect(rate()).toBe(0);
    // Step: one tick arrives (1.6 units), and the cycle plays that tick's distance over one tick of wall time
    store.ingest(snapshot(3, 3.2), 1100);
    sync(1100, true);
    expect(rate()).toBeCloseTo(3, 3);
    sync(1116, true);
    expect(rate()).toBeCloseTo(3, 3);
    // the step is spent: the queue is still again
    sync(1140, true);
    expect(rate()).toBe(0);
  });

  it('a queue that goes quiet with no page pause signal also stops the cycle', async () => {
    await walk();
    // the worker paused on its own (a look freeze, a load): no tick and no page Pause; the cadence itself says the queue is still
    sync(1600);
    expect(rate()).toBe(0);
  });

  it('does not pulse to zero between two render frames of the same running tick', async () => {
    await walk();
    // 60 Hz render against a 30 Hz sim: the second frame of a tick must keep the tick's rate
    sync(1060);
    expect(rate()).toBeCloseTo(3, 3);
    sync(1070);
    expect(rate()).toBeCloseTo(3, 3);
  });

  it('stops the cycle of a stationary object while the queue runs', async () => {
    await walk();
    // moving condition, no distance this tick (pushed against another unit): the planted foot must not skate
    store.ingest(snapshot(3, 1.6), 1100);
    sync(1100);
    expect(rate()).toBe(0);
  });

  it('leaves Zero Hour art (scale 1) on its authored rate, paused or not', async () => {
    layer.setSkin(TEMPLATE, await templateFor(1));
    store.ingest(snapshot(1, 0), 1000);
    store.ingest(snapshot(2, 1.6), 1000 + TICK_MS);
    sync(1000 + TICK_MS);
    await settle();
    sync(1050);
    expect(rate()).toBeCloseTo(1, 3);
    sync(1066, true);
    expect(rate()).toBeCloseTo(1, 3); // not a walk-following clip: no change for non-2050 art
  });
});
