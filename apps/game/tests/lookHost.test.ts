// LookHost (Look milestone phase 0, apps/game/src/look/host.ts): subsystems run once per frame in order, `?look=-id` switches them off, a subsystem that throws is switched off alone,
// the derived events cover a tick skipped between two frames, and the registry lists every per-frame subsystem once.
import { DirectionalLight, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import { CONDITION_WORDS, conditionBit } from '@threat-command/packs/sim';
import type { SimEvent } from '@threat-command/sim';
import { LOOK_SUBSYSTEMS, stubSubsystem } from '@threat-command/client/look/contracts';
import type { LookCamera, LookEvent, LookPose, LookSnapshot, LookSubsystem, LookSubsystemId } from '@threat-command/client/look/contracts';
import { parseLookParam } from '@threat-command/client/look/params';
import { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import type { LookSceneContext } from '@threat-command/client/look/worldLook';
import { LookHost } from '../src/look/host';
import type { LookFrameInput } from '../src/look/host';
import { LOOK_FACTORIES } from '../src/look/registry';

function pose(id: number, over: Partial<LookPose> = {}): LookPose {
  return {
    id, template: 'zh.Tank', owner: 1, x: 1, y: 2, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(CONDITION_WORDS), health: 100, veterancy: 'regular',
    dead: false, airborne: false, ghost: false, masked: false, contained: false, aflame: false, construction: -1, ...over,
  };
}
function bits(...names: string[]): Uint32Array {
  const w = new Uint32Array(CONDITION_WORDS);
  for (const n of names) { const b = conditionBit(n); w[b >> 5] = ((w[b >> 5] as number) | (1 << (b & 31))) >>> 0; }
  return w;
}
const camera: LookCamera = { x: 0, y: 0, yaw: 0, zoom: 500, width: 100, height: 100, heightAt: () => 0, groundAt: () => null };
const snapshot = (tick: number, cur: Map<number, LookPose>, prev: Map<number, LookPose> = new Map()): LookSnapshot => ({ tick, cur, prev, kindsOf: () => [] });
const input = (tick: number, snap: LookSnapshot, simEvents: SimEvent[] = []): LookFrameInput => ({ dt: 0.016, nowMs: tick * 33, tick, alpha: 0.5, camera, snapshot: snap, simEvents, viewer: 1 });

function host(off: string | null = null, factories: { id: LookSubsystemId; create: () => LookSubsystem | null }[] = []): { host: LookHost; diags: string[] } {
  const diags: string[] = [];
  const h = new LookHost({
    scene: {} as never, engine: {} as never, toggles: parseLookParam(off), diag: (l) => diags.push(l),
    audio: { playEvent: () => undefined, music: { play: () => undefined, stop: () => undefined, setVolume: () => undefined, onEnded: () => undefined } },
    camera: { shake: () => undefined }, factories,
  });
  return { host: h, diags };
}
const counting = (id: LookSubsystemId, calls: string[]): LookSubsystem => ({ id, update: () => { calls.push(id); }, counters: () => ({ calls: calls.filter((c) => c === id).length }), dispose: () => undefined });

describe('LookHost.frame', () => {
  it('calls each subsystem once per frame, in registration order, and reports counters and timing', () => {
    const { host: h } = host();
    const calls: string[] = [];
    h.register(counting('sky', calls));
    h.register(counting('particles', calls));
    h.frame(input(1, snapshot(1, new Map())));
    h.frame(input(2, snapshot(2, new Map())));
    expect(calls).toEqual(['sky', 'particles', 'sky', 'particles']);
    const r = h.report();
    expect(r.frames).toBe(2);
    expect(r.subsystems.map((s) => [s.id, s.owner, s.frames, s.counters.calls])).toEqual([['sky', 'C', 2, 2], ['particles', 'A', 2, 2]]);
    expect(r.subsystems.every((s) => s.enabled && !s.stub)).toBe(true);
  });

  it('?look=-id keeps a subsystem registered but never calls it, and says so in the report', () => {
    const { host: h } = host('-shadows,-nonsense');
    const calls: string[] = [];
    h.register(counting('shadows', calls));
    h.register(counting('sky', calls));
    h.frame(input(1, snapshot(1, new Map())));
    expect(calls).toEqual(['sky']);
    const r = h.report();
    expect(r.subsystems.find((s) => s.id === 'shadows')).toMatchObject({ enabled: false, disabledBy: 'param', frames: 0 });
    expect(r.off).toEqual(['shadows']);
    expect(r.unknownToggles).toEqual(['nonsense']);
    expect(h.isOn('shadows')).toBe(false);
    expect(h.isOn('sky')).toBe(true);
  });

  it('a factory for a switched-off subsystem is not even created', () => {
    let created = 0;
    host('-sky', [{ id: 'sky', create: () => { created++; return stubSubsystem('sky'); } }]);
    expect(created).toBe(0);
    host(null, [{ id: 'sky', create: () => { created++; return stubSubsystem('sky'); } }]);
    expect(created).toBe(1);
  });

  it('a subsystem that throws is reported once, switched off for the rest of the session, and the others keep running', () => {
    const { host: h, diags } = host();
    const calls: string[] = [];
    h.register({ id: 'sky', update: () => { throw new Error('boom'); }, dispose: () => undefined });
    h.register(counting('particles', calls));
    h.frame(input(1, snapshot(1, new Map())));
    h.frame(input(2, snapshot(2, new Map())));
    expect(calls).toEqual(['particles', 'particles']);
    expect(diags).toEqual(['look sky stopped: boom']);
    expect(h.report().subsystems.find((s) => s.id === 'sky')).toMatchObject({ enabled: false, disabledBy: 'error' });
  });

  it('a factory that throws or returns null registers nothing and the game goes on', () => {
    const { host: h, diags } = host(null, [{ id: 'sky', create: () => { throw new Error('no data'); } }, { id: 'snow', create: () => null }]);
    expect(h.report().subsystems).toEqual([]);
    expect(diags[0]).toContain('look sky: could not start: no data');
  });

  it('refuses a subsystem registered twice or with an id that is not a look subsystem', () => {
    const { host: h } = host();
    h.register(stubSubsystem('sky'));
    expect(() => h.register(stubSubsystem('sky'))).toThrow(/twice/);
    expect(() => h.register({ id: 'bogus' as LookSubsystemId, update: () => undefined, dispose: () => undefined })).toThrow(/not a look subsystem/);
  });
});

describe('events through the host', () => {
  it('sim events reach the bus in order, then the derived ones, and the frame carries them all', () => {
    const { host: h } = host();
    const seen: string[] = [];
    h.bus.onAny((e: LookEvent) => seen.push(e.type));
    let carried: readonly LookEvent[] = [];
    h.register({ id: 'sky', update: (f) => { carried = f.eventsOfTick; }, dispose: () => undefined });
    h.frame(input(1, snapshot(1, new Map([[1, pose(1)]]))));
    const died: SimEvent = { type: 'objectDied', tick: 2, victim: 9, killer: null, deathType: 'normal' };
    h.frame(input(2, snapshot(2, new Map([[1, pose(1, { conditions: bits('damaged') })]])), [died]));
    expect(seen).toEqual(['objectDied', 'look.conditionChanged']);
    expect(carried.map((e) => e.type)).toEqual(['objectDied', 'look.conditionChanged']);
    expect(h.report().events).toMatchObject({ objectDied: 1, 'look.conditionChanged': 1 });
  });

  it('a condition change in a tick the frame skipped is still found: the host compares with the poses of the last frame it saw', () => {
    const { host: h } = host();
    const got: LookEvent[] = [];
    h.bus.on('look.conditionChanged', (e) => got.push(e));
    h.frame(input(1, snapshot(1, new Map([[1, pose(1, { conditions: bits('damaged') })]]))));
    // two ticks arrive between frames; the store keeps only the latest two snapshots, whose diff (tick 2 against 3) shows nothing
    const tick2 = new Map([[1, pose(1, { conditions: bits('reallyDamaged') })]]);
    const tick3 = new Map([[1, pose(1, { conditions: bits('reallyDamaged') })]]);
    h.frame(input(3, snapshot(3, tick3, tick2)));
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ entered: ['reallyDamaged'], left: ['damaged'] });
  });

  it('the same snapshot seen twice makes no derived events the second time; a new map forgets the last poses', () => {
    const { host: h } = host();
    const cur = new Map([[1, pose(1)]]);
    h.frame(input(1, snapshot(1, cur)));
    h.frame(input(1, snapshot(1, cur)));
    expect(h.report().events['look.objectAppeared']).toBeUndefined();
    const more = new Map([[1, pose(1)], [2, pose(2)]]);
    h.frame(input(2, snapshot(2, more)));
    expect(h.report().events['look.objectAppeared']).toBe(1);
    h.setMap(null);
    expect(h.report().events).toEqual({});
  });
});

describe('seams', () => {
  it('bones fall back to the object origin until the unit layer has a locator, then follow it', () => {
    const diags: string[] = [];
    let source: import('@threat-command/client/look/contracts').BoneLocator | null = null;
    const h = new LookHost({
      scene: {} as never, engine: {} as never, toggles: parseLookParam(null), diag: (l) => diags.push(l), boneSource: () => source,
      audio: { playEvent: () => undefined, music: { play: () => undefined, stop: () => undefined, setVolume: () => undefined, onEnded: () => undefined } }, camera: { shake: () => undefined },
    });
    h.frame(input(1, snapshot(1, new Map([[1, pose(1)]]))));
    expect(h.bones.locate(1, 'MUZZLE')).toEqual({ x: 1, y: 2, z: 0, yaw: 0 });
    source = { locate: () => ({ x: 9, y: 9, z: 9, yaw: 1 }) };
    expect(h.bones.locate(1, 'MUZZLE')).toEqual({ x: 9, y: 9, z: 9, yaw: 1 });
  });

  it('the decal layer counts the calls of A and B and is cleared with the map', () => {
    const { host: h } = host();
    h.decals.addScorch(1, 2, 10, 'random', 5, 7);
    h.decals.addTrackEdge(3, 1, 2, 0, 2, 1, 5);
    expect(h.report().decals).toEqual({ scorches: 1, trackEdges: 1 });
    h.setMap(null);
    expect(h.report().decals).toEqual({ scorches: 0, trackEdges: 0 });
  });
});

/** A context with a real (null-engine) scene: the factories of the packages that draw create Babylon objects. */
function sceneContext(): LookSceneContext {
  // a subsystem that draws needs a scene to build in; a NullEngine scene with a sun is enough to construct it (WP-B's shadows need the sun)
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, -0.35), scene);
  sun.position = new Vector3(0, 100, 0);
  return { scene, engine, world: new WorldLookUniforms(), poseOf: () => undefined, isOn: () => true, diag: () => undefined,
    audio: { playEvent: () => undefined, music: { play: () => undefined, stop: () => undefined, setVolume: () => undefined, onEnded: () => undefined } } } as unknown as LookSceneContext;
}

describe('the registry', () => {
  it('lists each per-frame subsystem once, with the owner the contract gives it, and every id is a look subsystem', () => {
    const ids = LOOK_FACTORIES.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of LOOK_FACTORIES) {
      expect(LOOK_SUBSYSTEMS.find((s) => s.id === f.id)?.owner, f.id).toBe(f.owner);
      const made = f.create(sceneContext());
      expect(made?.id, f.id).toBe(f.id);
      made?.dispose();
    }
    // the ones with no factory are switches read through isOn where the work happens
    const switches = LOOK_SUBSYSTEMS.map((s) => s.id).filter((id) => !ids.includes(id)).sort();
    expect(switches).toEqual(['atmos', 'cameraShake', 'envClouds', 'envDecor', 'envGround', 'envLit', 'envShadows', 'groundCover', 'junctions', 'mapdecals', 'muzzle', 'postAO', 'postAniso', 'postBloom', 'postContact', 'postDof', 'postGrade', 'postGrain', 'postSharpen', 'postVignette', 'procedural', 'scorch', 'sway', 'transitions']);
  });

  it('a host built from the registry has one subsystem per factory, in the registry order; the ones a package has filled are live, the rest are still stubs', () => {
    const { host: h } = host(null, LOOK_FACTORIES.map((f) => ({ id: f.id, create: () => f.create(sceneContext()) })));
    const r = h.report();
    expect(r.subsystems).toHaveLength(LOOK_FACTORIES.length);
    expect(r.subsystems.map((s) => s.id)).toEqual(LOOK_FACTORIES.map((f) => f.id));
    expect(r.subsystems.every((s) => s.enabled)).toBe(true);
    // filled so far: WP-A's FX (particles, lightPulses) and WP-C's world look and music, checked by name; WP-B's are checked by its own tests
    for (const id of ['particles', 'lightPulses', 'objectLight', 'sky', 'clouds', 'lightMap', 'water', 'snow', 'music']) expect(r.subsystems.find((s) => s.id === id)?.stub, id).toBe(false);
  });
});
