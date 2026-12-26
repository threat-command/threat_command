// Where a 2050 shot leaves (2050 report 2026-10-24: "the shots still look like they are coming from under the tank. There are two barrels so it should be coming from both barrels").
//   * The FX documents load in the menu, before a game starts, and the unit layer (the real bone locator) is made when the game does. The particles subsystem used to keep the locator it saw
//     when its documents arrived, the origin-only fallback, so every shot of the game left the hull's centre. It must ask the host's locator at every shot.
//   * The sim names barrel 0 for every shot, so a twin-barrel gun fired from its first barrel only. The host numbers the shots instead.
import { NullEngine, Scene } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import type { BonePoint, BoneLocator, LookCamera, LookEvent, LookPose, LookSnapshot } from '@threat-command/client/look/contracts';
import { parseLookParam } from '@threat-command/client/look/params';
import { setFxDataSource } from '../src/render/fx/fxData';
import { createParticlesSubsystem } from '../src/render/fx/particleRenderer';
import { LookHost } from '../src/look/host';
import type { LookFrameInput } from '../src/look/host';
import { binding, docs as mkDocs, fxLists, objectFx, particles, pose, spawnNugget, system } from '../../../packages/client/tests/fixtures/lookA';

const camera: LookCamera = { x: 0, y: 0, yaw: 0, zoom: 500, width: 100, height: 100, heightAt: () => 0, groundAt: () => null };
const snap = (tick: number, ...poses: LookPose[]): LookSnapshot => { const cur = new Map(poses.map((p) => [p.id, p])); return { tick, cur, prev: cur, kindsOf: () => ['VEHICLE'] }; };
const frame = (tick: number, s: LookSnapshot, simEvents: SimEvent[] = []): LookFrameInput => ({ dt: 0.016, nowMs: tick * 33, tick, alpha: 0.5, camera, snapshot: s, simEvents, viewer: 1 });
const fired = (tick: number, source = 1, slot: 'primary' | 'secondary' = 'primary'): SimEvent => ({ type: 'weaponFired', tick, source, slot, weapon: 'x.Gun', barrel: 0, target: { kind: 'position', pos: { x: 50, y: 0, z: 0 } } });
const audio = { playEvent: () => undefined, music: { play: () => undefined, stop: () => undefined, setVolume: () => undefined, onEnded: () => undefined } };

function host(boneSource: () => BoneLocator | null, factories: ConstructorParameters<typeof LookHost>[0]['factories'] = []): LookHost {
  const engine = new NullEngine();
  return new LookHost({ scene: new Scene(engine), engine, toggles: parseLookParam(null), diag: () => undefined, audio, camera: { shake: () => undefined }, factories, boneSource });
}

describe('the barrel of each shot', () => {
  const twin = (): BoneLocator => ({ locate: () => null, barrels: (id: number) => (id === 1 ? 2 : 0) });

  it('alternates a twin-barrel gun\'s shots over its barrels, though the sim says barrel 0 every time', () => {
    const h = host(twin);
    const seen: number[] = [];
    h.bus.on('weaponFired', (e) => { if (e.source === 1) seen.push(e.barrel); });
    for (let t = 1; t <= 6; t++) h.frame(frame(t, snap(t, pose(1)), [fired(t)]));
    expect(seen).toEqual([0, 1, 0, 1, 0, 1]);
  });

  it('leaves a one-barrel model\'s shots as the sim numbered them', () => {
    const h = host(twin);
    const seen: number[] = [];
    h.bus.on('weaponFired', (e) => { if (e.source === 2) seen.push(e.barrel); });
    for (let t = 1; t <= 4; t++) h.frame(frame(t, snap(t, pose(2)), [fired(t, 2)]));
    expect(seen).toEqual([0, 0, 0, 0]);
  });

  it('counts each weapon slot of the tank on its own, and a new map starts the count again', () => {
    const h = host(twin);
    const seen: string[] = [];
    h.bus.on('weaponFired', (e) => seen.push(`${e.slot}${e.barrel}`));
    h.frame(frame(1, snap(1, pose(1)), [fired(1, 1, 'primary'), fired(1, 1, 'secondary'), fired(1, 1, 'primary')]));
    expect(seen).toEqual(['primary0', 'secondary0', 'primary1']);
    h.setMap(null);
    seen.length = 0;
    h.frame(frame(2, snap(2, pose(1)), [fired(2)]));
    expect(seen).toEqual(['primary0']);
  });

  it('a model whose locator cannot say its barrels (the origin fallback) is left alone', () => {
    const h = host(() => null);
    const seen: LookEvent[] = [];
    h.bus.on('weaponFired', (e) => seen.push(e));
    h.frame(frame(1, snap(1, pose(1)), [fired(1), fired(1)]));
    expect(seen.map((e) => (e as { barrel: number }).barrel)).toEqual([0, 0]);
  });
});

describe('the locator the FX of a shot ask', () => {
  it('is the unit layer\'s, read at every shot: a locator that only appears after the FX documents loaded (a game started later) is the one asked', async () => {
    // the documents: a weapon whose fire list spawns one particle system at the object's muzzle bone
    const fx = mkDocs({
      particles: particles(system({ id: 'Flash' })),
      fxLists: fxLists({ id: 'L_Fire', nuggets: [spawnNugget('Flash')] }),
      objects: objectFx({
        weapons: [{ weapon: '*', fireFx: { regular: 'L_Fire', veteran: 'L_Fire', elite: 'L_Fire', heroic: 'L_Fire' }, projectileDetonationFx: { regular: null, veteran: null, elite: null, heroic: null }, projectileExhaust: { regular: null, veteran: null, elite: null, heroic: null }, projectile: false, weaponSpeed: 0, damageRadius: 0 }],
        objects: [binding('*', { fireBones: [{ slot: 'primary', bone: 'MUZZLE' }, { slot: 'secondary', bone: 'MUZZLE' }, { slot: 'tertiary', bone: 'MUZZLE' }] })],
      }),
    });
    setFxDataSource({ isOpen: true, skinDoc: async (d) => (d === 'particles' ? fx.particles : d === 'fxLists' ? fx.fxLists : d === 'objectFx' ? fx.objects : null), skinFile: async () => null });
    try {
      // the unit layer does not exist yet when the FX documents load
      let units: BoneLocator | null = null;
      const h = host(() => units, [{ id: 'particles', create: createParticlesSubsystem }]);
      h.frame(frame(1, snap(1, pose(1, { template: 'x.Tank' }))));
      const ready = (): number => h.report().subsystems.find((s) => s.id === 'particles')?.counters['ready'] ?? 0;
      for (let i = 0; i < 200 && ready() === 0; i++) await new Promise((r) => setTimeout(r, 5));
      expect(ready()).toBe(1);
      // the game starts: the unit layer's locator arrives, and a shot asks it for the muzzle bone
      const asked: (string | null)[] = [];
      units = { locate: (_id: number, bone: string | null, out?: BonePoint) => { asked.push(bone); const r = out ?? { x: 0, y: 0, z: 0, yaw: 0 }; r.x = 11; r.y = 22; r.z = 33; r.found = true; return r; } };
      h.frame(frame(2, snap(2, pose(1, { template: 'x.Tank' })), [fired(2)]));
      expect(asked).toContain('MUZZLE');
    } finally {
      setFxDataSource(null);
    }
  });
});
