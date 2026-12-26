// A 2050 walk cycle follows the ground speed, but a short clip whose stride demands more than four whole cycles a second at normal game speed
// would buzz its legs. The cadence is capped there and the cap scales with the clock's playback factor, so 0.5x/1x/2x stay straight multiples
// (four cycles per SIM second at every setting). A long clip's matched rate stays below the cap and is unchanged.
// This drives the production seam `SnapshotStore -> UnitLayer.sync -> SkinInstance -> the running AnimationGroup`.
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

describe('walk cadence cap (4 cycles a second at normal speed, scaled by playback)', () => {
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

  /**
   * A one-legged rig: HULL > LEG_1 > foot mesh below the pivot. The stance carries the foot back 0.8 model units in 0.25 s (3.2 model units/s);
   * `frames` at 30 fps is the loop length, so 15 frames is a 0.5 s clip and 30 frames a 1 s one.
   */
  const templateFor = async (scale: number, frames: number): Promise<SkinTemplate> => {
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
      { frame: frames, value: new Vector3(0.4, 0, 0) },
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
  /** Two moving ticks 33 ms apart at 48 world units/s at 1x: scale 5 draws the 3.2 model units/s stride at 16 world units/s, so the match is 3x. */
  const walk = async (frames: number, speed: number): Promise<void> => {
    layer.setSkin(TEMPLATE, await templateFor(5, frames));
    store.ingest(snapshot(1, 0), 1000);
    store.ingest(snapshot(2, 1.6), 1000 + TICK_MS);
    sync(1000 + TICK_MS, false, speed);
    await settle();
    sync(1050, false, speed);
  };
  /** Whole cycles the clip advances per SIM second: the rate (cycles per wall second is rate / loopSeconds) over the loop and the playback factor. */
  const cyclesPerSimSecond = (loopSeconds: number, speed: number): number => (rate() as number) / loopSeconds / speed;
  const LOOP = 0.5;
  const LONG_LOOP = 1;

  it('holds a short clip at 4 cycles a second at 1x and scales the cap with 0.5x/2x', async () => {
    await walk(15, 1);
    // match 3x on a 0.5 s clip would be 6 cycles a second: capped at 4 = rate 2
    expect(rate()).toBeCloseTo(2, 3);
    expect(cyclesPerSimSecond(LOOP, 1)).toBeCloseTo(4, 3);
    // half the playback draws the body at half the distance: the cap halves too, so the cycle still advances 4 cycles a SIM second
    sync(1060, false, 0.5);
    expect(rate()).toBeCloseTo(1, 3);
    expect(cyclesPerSimSecond(LOOP, 0.5)).toBeCloseTo(4, 3);
    // 2x doubles the cap: 8 cycles a wall second, still 4 a SIM second
    sync(1070, false, 2);
    expect(rate()).toBeCloseTo(4, 3);
    expect(cyclesPerSimSecond(LOOP, 2)).toBeCloseTo(4, 3);
  });

  it('leaves a long clip on its matched rate at every playback speed', async () => {
    await walk(30, 1);
    // the 1 s clip's matched rate is 3x = 3 cycles/s, under the 4 cycles/s cap
    expect(rate()).toBeCloseTo(3, 3);
    expect(cyclesPerSimSecond(LONG_LOOP, 1)).toBeCloseTo(3, 3);
    sync(1060, false, 0.5);
    expect(rate()).toBeCloseTo(1.5, 3);
    expect(cyclesPerSimSecond(LONG_LOOP, 0.5)).toBeCloseTo(3, 3);
    sync(1070, false, 2);
    expect(rate()).toBeCloseTo(6, 3);
    expect(cyclesPerSimSecond(LONG_LOOP, 2)).toBeCloseTo(3, 3);
  });
});
