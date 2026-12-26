// The Argent Hush's pulse as the player sees it (docs/components/silence.md): a ring on the Hush as wide as its real reach (200, read from the ruleset), the silence mark over every
// silenced object for whoever sees it, the snapshot's silence byte reaching the pose, and the greyed button's words.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EffectStandIns, PULSE, pulseFrame } from '../src/render/effects';
import { pulseRadii, pulseRingFor } from '../src/render/pulseRules';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { posesOf, type Pose } from '../src/sim/snapshotStore';
import { silenceCue, silenceReason } from '@threat-command/client/ui/silenceModel';
import type { Snapshot } from '@threat-command/sim';
import type { AudioEventsV0 } from '@threat-command/packs';
import { catalogFromAudio } from '@threat-command/client/audio/realCatalog';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const HUSH_PULSE = 'u2050.Ability_HushPulse';
const objectsFile = fileURLToPath(new URL('../../../content/packs/u2050-rules/rules/objects.json', import.meta.url));
const rules = { objects: JSON.parse(readFileSync(objectsFile, 'utf8')) as { entries: unknown[] } };

describe('the pulse ring', () => {
  it('reads the Hush pulse\'s reach from the committed ruleset: 200', () => {
    const radii = pulseRadii(rules);
    expect(radii.get(HUSH_PULSE)).toBe(200);
    expect([...radii.keys()]).toEqual([HUSH_PULSE]); // the only silence power
  });

  it('is asked for on the Hush where the viewer sees it, and for nothing else', () => {
    const radii = pulseRadii(rules);
    const seen = new Map([[7, { x: 812, y: 455 }]]);
    const at = (id: number): { x: number; y: number } | undefined => seen.get(id);
    expect(pulseRingFor({ power: HUSH_PULSE, source: 7 }, radii, at)).toEqual({ x: 812, y: 455, radius: 200 });
    expect(pulseRingFor({ power: HUSH_PULSE, source: 8 }, radii, at), 'a Hush the viewer does not see').toBeNull();
    expect(pulseRingFor({ power: 'u2050.Ability_VesperFlashover', source: 7, target: 3 }, radii, at), 'another power').toBeNull();
    expect(pulseRingFor({ power: HUSH_PULSE, source: 7, pos: { x: 1, y: 2 } }, radii, at), 'a power with a point draws its own').toBeNull();
  });

  it('sweeps out to the full reach, holds, fades and is gone', () => {
    expect(pulseFrame(0)?.reach).toBeLessThan(0.2);
    expect(pulseFrame(PULSE.sweepMs)).toEqual({ reach: 1, alpha: 1 });
    expect(pulseFrame(PULSE.sweepMs + PULSE.holdMs)).toEqual({ reach: 1, alpha: 1 });
    expect(pulseFrame(PULSE.sweepMs + PULSE.holdMs + PULSE.fadeMs / 2)?.alpha).toBeCloseTo(0.5);
    expect(pulseFrame(PULSE.sweepMs + PULSE.holdMs + PULSE.fadeMs)).toBeNull();
  });

  it('the effect layer draws it at that point and that size, then retires it', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const fx = new EffectStandIns(scene, () => () => 0);
    fx.pulse({ x: 812, y: 455 }, 200, '#6fd3ec', 1000);
    expect(fx.pulsesShown()).toEqual([{ x: 812, y: 455, radius: 200 }]);
    fx.update(1000 + PULSE.sweepMs);
    const ring = scene.meshes.find((m) => m.name === 'fx-pulse-ring');
    expect(ring?.scaling.x).toBeCloseTo(200);
    fx.update(1000 + PULSE.sweepMs + PULSE.holdMs + PULSE.fadeMs);
    expect(fx.pulsesShown()).toEqual([]);
    expect(scene.meshes.some((m) => m.name.startsWith('fx-pulse'))).toBe(false);
    scene.dispose();
    engine.dispose();
  });
});

const pose = (id: number, over: Partial<Pose> = {}): Pose => ({
  id, template: 'fx.Tank', owner: 1, x: id * 40, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0, ...over,
});
const opts = (viewer = 1): SyncOptions => ({ selected: new Set(), hovered: null, viewer, isFriend: (o) => o === viewer, dt: 0.016, nowMs: 0, prev: new Map() });

describe('the silence mark', () => {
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

  it('is over every silenced object the viewer sees, its own and the enemy\'s, and on nothing else', () => {
    // 1 own silenced, 2 an enemy silenced (the pulser's view of its victims), 3 not silenced, 4 silenced but dead, 5 a fogged memory, 6 a passenger
    const poses = [pose(1, { silenced: 5 }), pose(2, { owner: 2, silenced: 3 }), pose(3), pose(4, { silenced: 5, dead: true }), pose(5, { silenced: 5, ghost: true }), pose(6, { silenced: 5, contained: true })];
    layer.sync(poses, opts(1));
    expect(layer.silenceMarksShown()).toEqual([1, 2]);
    layer.sync(poses, opts(2));
    expect(layer.silenceMarksShown(), 'the other side sees the same').toEqual([1, 2]);
  });

  it('goes the tick the silence ends, and goes with its unit', () => {
    layer.sync([pose(1, { silenced: 1 })], opts());
    expect(layer.silenceMarksShown()).toEqual([1]);
    layer.sync([pose(1)], opts());
    expect(layer.silenceMarksShown()).toEqual([]);
    layer.sync([pose(1, { silenced: 2 })], opts());
    expect(scene.meshes.some((m) => m.name === 'silenceMarkobj1')).toBe(true);
    layer.sync([], opts());
    expect(scene.meshes.some((m) => m.name === 'silenceMarkobj1')).toBe(false);
  });

  it('stands above the hidden cue when the unit wears both', () => {
    layer.sync([pose(1, { silenced: 4 }), pose(2, { silenced: 4, stealthOpacity: 128 })], opts());
    const y = (id: number): number => scene.meshes.find((m) => m.name === `silenceMarkobj${id}`)?.position.y ?? NaN;
    expect(y(2)).toBeGreaterThan(y(1));
  });
});

describe('the silence reaches the pose and the button', () => {
  it('a snapshot\'s silence byte becomes `Pose.silenced`; 0 leaves it absent', () => {
    const n = 2;
    const snap = {
      tick: 1, count: n, templateTable: ['u2050.Static'], id: new Uint32Array([10, 11]), template: new Uint16Array(n), owner: new Uint8Array([2, 2]), pos: new Float32Array(3 * n),
      yaw: new Float32Array(n), turretYaw: new Float32Array(2 * n), turretPitch: new Float32Array(2 * n), conditions: new Uint32Array(4 * n), health: new Float32Array([1, 1]),
      veterancy: new Uint8Array(n), flags: new Uint8Array(n), construction: new Float32Array([-1, -1]), players: [], viewer: 1, sight: new Uint8Array(n), stealthOpacity: new Uint8Array(n),
      shroud: null, shroudGrid: null, garrison: new Uint8Array(n), disguiseTemplate: new Uint16Array(n), disguisePlayer: new Uint8Array(n), supply: new Uint16Array(n), gather: new Uint8Array(n),
      heat: new Uint8Array(n), silence: new Uint8Array([4, 0]),
    } as unknown as Snapshot;
    const poses = posesOf(snap);
    expect(poses.get(10)?.silenced).toBe(4);
    expect(poses.get(11)?.silenced).toBeUndefined();
    expect(silenceCue(poses.get(10) as Pose)).toBe(true);
    expect(silenceCue(poses.get(11) as Pose)).toBe(false);
  });

  it('the pulse borrows the Splicer\'s shutdown sound from the committed 2050 audio pack (it has none of its own)', () => {
    const file = fileURLToPath(new URL('../../../content/packs/u2050-audio/audio/events.json', import.meta.url));
    const cat = catalogFromAudio(JSON.parse(readFileSync(file, 'utf8')) as AudioEventsV0, 'Argent');
    expect(cat.find('power.initiate', HUSH_PULSE)?.files).toEqual(['audio/sfx/Ability_SplicerDisableBuilding_1.ogg', 'audio/sfx/Ability_SplicerDisableBuilding_2.ogg', 'audio/sfx/Ability_SplicerDisableBuilding_3.ogg']);
  });

  it('the greyed ability says why and for how long', () => {
    expect(silenceReason(4)).toBe('Silenced: 4 s left');
    expect(silenceReason(0.2)).toBe('Silenced: 1 s left');
  });
});
