// WP-4D: every look subsystem starts, runs frames, changes map and disposes with an EMPTY skin: no skin document (every `skinDoc` answers null), no skin file, no map look. The 2050 path has
// no Zero Hour skin, and a subsystem that threw or drew a checker for a missing document would take the game's look down with it (the host switches a throwing subsystem off for good).
import { DirectionalLight, FreeCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CountingTerrainDecals } from '@threat-command/client/look/contracts';
import type { LookFrame, LookMapInfo, LookSubsystem } from '@threat-command/client/look/contracts';
import { setLookDataSource } from '@threat-command/client/look/lookData';
import { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import type { LookSceneContext } from '@threat-command/client/look/worldLook';
import { LOOK_FACTORIES } from '../src/look/registry';
import { setFxDataSource } from '../src/render/fx/fxData';

let engine: NullEngine;
let scene: Scene;
const diags: string[] = [];
const rejections: unknown[] = [];
const onRejection = (e: unknown): void => { rejections.push(e); };

const map: LookMapInfo = { id: 'empty.map', timeOfDay: 'afternoon', width: 1000, height: 1000, heightAt: () => 0 } as unknown as LookMapInfo;
const frame = (tick: number): LookFrame => ({
  dt: 0.033, nowMs: tick * 33, tick, alpha: 0.5, viewer: 1, eventsOfTick: [], lod: { maxParticleCount: 500, minParticlePriority: 'none', useCloudMap: true, useShadowVolumes: true },
  camera: { x: 500, y: 500, yaw: 0, zoom: 300, width: 640, height: 480, heightAt: () => 0, groundAt: () => null },
  snapshot: { tick, cur: new Map(), prev: new Map(), kindsOf: () => [] }, simEvents: [],
} as unknown as LookFrame);

function context(): LookSceneContext {
  return {
    scene, engine, world: new WorldLookUniforms(),
    bones: { locate: () => null }, decals: new CountingTerrainDecals(),
    audio: { playEvent: () => undefined, music: { play: () => undefined, stop: () => undefined, setVolume: () => undefined, onEnded: () => undefined } },
    camera: { shake: () => undefined }, isOn: () => true, diag: (l: string) => void diags.push(l), poseOf: () => undefined,
  } as unknown as LookSceneContext;
}

beforeEach(() => {
  diags.length = 0;
  rejections.length = 0;
  process.on('unhandledRejection', onRejection);
  engine = new NullEngine();
  scene = new Scene(engine);
  // what the game's scene always has: a camera and the sun
  scene.activeCamera = new FreeCamera('cam', new Vector3(0, 100, -100), scene);
  new DirectionalLight('sun', new Vector3(-1, -2, 1), scene);
  // the empty skin: a source that has nothing
  setLookDataSource({ skinDoc: async () => null, skinFile: async () => null, mapLook: async () => null });
  setFxDataSource({ isOpen: true, skinDoc: async () => null, skinFile: async () => null });
});
afterEach(() => { process.off('unhandledRejection', onRejection); setLookDataSource(null); setFxDataSource(null); scene.dispose(); engine.dispose(); });

/** Lets the async loads of a subsystem settle. */
const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };

describe('every look subsystem with an empty skin', () => {
  it('registers the full list (a subsystem added to the registry is covered here too)', () => {
    expect(LOOK_FACTORIES.map((f) => f.id)).toEqual([
      'objectLight', 'sky', 'clouds', 'lightMap', 'water', 'snow', 'shadows', 'decalShadows', 'tracks', 'debris', 'beams', 'particles', 'lightPulses', 'music',
    ]);
  });

  for (const entry of LOOK_FACTORIES) {
    it(`${entry.id}: starts, takes a map, runs frames, reports counters and disposes without throwing or logging a problem`, async () => {
      const sub: LookSubsystem | null = entry.create(context());
      expect(sub, 'the factory made a subsystem').not.toBeNull();
      const s = sub as LookSubsystem;
      expect(s.id).toBe(entry.id);
      s.lodChanged?.({ maxParticleCount: 500, minParticlePriority: 'none', useCloudMap: true, useShadowVolumes: true } as never);
      s.mapChanged?.(map);
      await settle();
      for (let t = 1; t <= 5; t++) s.update?.(frame(t));
      await settle();
      s.update?.(frame(6));
      const counters = s.counters?.() ?? {};
      for (const [k, v] of Object.entries(counters)) expect(Number.isFinite(v), `${entry.id} counter ${k}`).toBe(true);
      s.mapChanged?.(null);
      s.dispose();
      expect(diags, `${entry.id} reported a problem`).toEqual([]);
      expect(rejections, `${entry.id} left a rejected promise`).toEqual([]);
    });
  }

  it('draws nothing it has no document for: no sky, no clouds, no particles, no water layer', async () => {
    const by = new Map<string, LookSubsystem>();
    for (const e of LOOK_FACTORIES) {
      const sub = e.create(context());
      if (sub !== null) by.set(e.id, sub);
    }
    for (const sub of by.values()) sub.mapChanged?.(map);
    await settle();
    for (const sub of by.values()) sub.update?.(frame(1));
    const c = (id: string): Readonly<Record<string, number>> => by.get(id)?.counters?.() ?? {};
    expect(c('sky')).toMatchObject({ loaded: 0 });
    expect(c('clouds')).toMatchObject({ on: 0 });
    expect(c('lightMap')).toMatchObject({ on: 0 });
    expect(c('water')).toMatchObject({ sparkle: 0 });
    expect(c('particles')).toMatchObject({ ready: 0, systems: 0, particles: 0 });
    for (const sub of by.values()) sub.dispose();
  });
});
