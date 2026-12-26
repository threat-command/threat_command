// The planted-foot rate must follow the speed the body is DRAWN at, not the sim's own 30 ticks a second. A tick's displacement is drawn over one tick of
// wall time, and the sim delivers `speed` ticks per 30th of a second (planSteps scales elapsed time by it), so the drawn body covers `speed` times the
// per-tick distance a second. The applied speed is the one SimHost echoes in SimStats (`speed`), a stable value between control changes; the observed
// snapshot interval jitters with batch arrivals and must not be taken for a speed (it only tells a still queue apart, walkRatePaused.test.ts).
// A single Step while paused is played over exactly one wall-clock tick, so it advances one tick of the cycle whatever the playback setting.
// This drives the production seam `SnapshotStore -> UnitLayer.sync -> SkinInstance -> the running AnimationGroup`, with the options app.ts builds.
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
/** The one-legged rig below: the stance carries the foot back 0.8 model units in 0.25 s = 3.2 model units/s, over a 1 s loop (30 frames at 30 fps). */
const NATIVE = 3.2;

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

describe('walk cycle rate follows the drawn playback speed (the production seam)', () => {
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

  /**
   * The layer's per-frame call with the options app.ts builds: the store's tick and observed interval, the page's pause, and the applied speed SimHost
   * echoes in SimStats (`app.syncOptions`: `speed: this.client.stats?.speed ?? 1`).
   */
  const sync = (nowMs: number, paused: boolean, speed: number): void => {
    const o: SyncOptions = {
      selected: new Set(), hovered: null, viewer: 1, isFriend: () => true, dt: 1 / 60, nowMs,
      prev: store.prev, cur: store.cur, tick: store.tick, tickMs: store.tickMs, paused, speed,
    };
    layer.sync(store.frame(nowMs), o);
  };
  /** The moving part's clip speed ratio: what the running AnimationGroup is stepped at. */
  const rate = (): number | null => layer.skinOf(1)?.skin.probe().clipRates[0] ?? null;
  /** The retargeted moving-loop groups of the view: a restart would build a new one. */
  const walkGroups = (): AnimationGroup[] => scene.animationGroups.filter((g) => g.name.startsWith('body:walk:'));

  /** Two moving ticks 33 ms apart at 48 world units/s (16 wu/s of stride at scale 5, so 3x at 1x playback). */
  const walk = async (speed: number): Promise<void> => {
    layer.setSkin(TEMPLATE, await templateFor(5));
    store.ingest(snapshot(1, 0), 1000);
    store.ingest(snapshot(2, 1.6), 1000 + TICK_MS);
    sync(1000 + TICK_MS, false, speed);
    await settle();
    sync(1050, false, speed);
  };

  it('scales the cycle with the applied speed: 0.5x / 1x / 2x on the same running clip', async () => {
    await walk(1);
    expect(rate()).toBeCloseTo(3, 3);
    const groups = walkGroups();
    expect(groups).toHaveLength(1);
    const group = groups[0] as AnimationGroup;
    let restarts = 0;
    const start = group.start.bind(group);
    group.start = ((...args: Parameters<AnimationGroup['start']>) => { restarts++; return start(...args); }) as AnimationGroup['start'];

    // half the playback draws the body at 24 wu/s: 24 / 16 = 1.5x
    sync(1060, false, 0.5);
    expect(rate()).toBeCloseTo(1.5, 3);
    expect(rate()! * NATIVE * 5).toBeCloseTo(48 * 0.5, 3);
    // 2x draws it at 96 wu/s: 6x
    sync(1070, false, 2);
    expect(rate()).toBeCloseTo(6, 3);
    expect(rate()! * NATIVE * 5).toBeCloseTo(48 * 2, 3);
    // back to 1x, in place: the clip is the same group and was never restarted
    sync(1080, false, 1);
    expect(rate()).toBeCloseTo(3, 3);
    expect(restarts).toBe(0);
    expect(walkGroups()).toHaveLength(1);
    expect(group.speedRatio).toBeCloseTo(3, 3);
  });

  it('steps round when the unit turns on the spot, and stands still when it stops turning', async () => {
    layer.setSkin(TEMPLATE, await templateFor(5));
    // 10 degrees a tick, going nowhere
    store.ingest(snapshot(1, 0), 1000);
    store.ingest({ ...snapshot(2, 0), yaw: new Float32Array([Math.PI / 18]) }, 1000 + TICK_MS);
    sync(1000 + TICK_MS, false, 1);
    await settle();
    sync(1050, false, 1);
    // the foot's corner is 0.7071 out from the middle: at 300 degrees a second and scale 5 it is swept round at 18.51 wu/s, over 16 wu/s of stride
    expect(rate()).toBeCloseTo(1.157, 3);
    store.ingest({ ...snapshot(3, 0), yaw: new Float32Array([Math.PI / 18]) }, 1000 + 2 * TICK_MS);
    sync(1000 + 2 * TICK_MS, false, 1);
    expect(rate()).toBe(0);
  });

  it('a single paused step is one tick of travel at 0.5x, 1x and 2x', async () => {
    await walk(0.5);
    expect(rate()).toBeCloseTo(1.5, 3); // 48 wu/s drawn at half speed, over 16 wu/s of stride
    let now = 1060;
    let tick = 2;
    let x = 1.6;
    for (const speed of [0.5, 1, 2]) {
      // pause: the cycle freezes where it is
      sync(now, true, speed);
      expect(rate()).toBe(0);
      // Step: one tick arrives (1.6 units); it is played over one wall-clock tick, so 48 wu/s = 3x whatever the playback setting
      tick++; x += 1.6; now += 34;
      store.ingest(snapshot(tick, x), now);
      sync(now, true, speed);
      expect(rate()).toBeCloseTo(3, 3);
      expect(rate()! * NATIVE * 5).toBeCloseTo(48, 3);
      sync(now + 16, true, speed);
      expect(rate()).toBeCloseTo(3, 3);
      // the step is spent: it stops again, still paused
      sync(now + 40, true, speed);
      expect(rate()).toBe(0);
      now += 50;
      // Resume at this setting: the next pair is drawn at that speed again
      sync(now, false, speed);
      expect(rate()).toBeCloseTo(3 * speed, 3);
      now += 6;
    }
  });

  it('does not take snapshot-arrival jitter for a new speed', async () => {
    await walk(2);
    expect(rate()).toBeCloseTo(6, 3);
    // the next ticks arrive 20 ms and then 55 ms apart (batch jitter): the applied speed is unchanged at 2x
    store.ingest(snapshot(3, 3.2), 1060);
    sync(1060, false, 2);
    expect(rate()).toBeCloseTo(6, 3);
    store.ingest(snapshot(4, 4.8), 1115);
    sync(1115, false, 2);
    expect(rate()).toBeCloseTo(6, 3);
  });

  it('keeps a stationary pose still at every playback speed', async () => {
    await walk(2);
    // moving condition but no distance this tick (pressed against another unit): the planted foot must not skate
    store.ingest(snapshot(3, 1.6), 1060);
    sync(1060, false, 2);
    expect(rate()).toBe(0);
    sync(1070, false, 0.5);
    expect(rate()).toBe(0);
  });

  it('leaves Zero Hour art (scale 1) on its authored rate at 2x', async () => {
    layer.setSkin(TEMPLATE, await templateFor(1));
    store.ingest(snapshot(1, 0), 1000);
    store.ingest(snapshot(2, 1.6), 1000 + TICK_MS);
    sync(1000 + TICK_MS, false, 2);
    await settle();
    sync(1050, false, 2);
    expect(rate()).toBeCloseTo(1, 3);
  });
});
