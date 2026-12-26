import { describe, expect, it } from 'vitest';
import { createSnapshotDecoder, createSnapshotEncoder, type Snapshot } from '@threat-command/sim';
import { CONDITION_WORDS } from '@threat-command/packs/sim';
import { loadU2050Files, u2050World } from '../../../packages/sim/tests/fixtures/u2050';
import { MovementLoops, ROTORCRAFT, movementProfiles } from '../src/audio/movement';
import { SnapshotStore } from '../src/sim/snapshotStore';

const profiles = movementProfiles(loadU2050Files());
const stop = { name: 'loop.stop', object: 1, movement: true, priority: 0 };
const pose = (tick: number, x: number, count = 1): Snapshot => ({
  tick, count, templateTable: ['u2050.Sabre'], id: new Uint32Array([1]), template: new Uint16Array(1), owner: new Uint8Array([1]),
  pos: new Float32Array([x, 0, 0]), yaw: new Float32Array(1), turretYaw: new Float32Array(2), turretPitch: new Float32Array(2),
  conditions: new Uint32Array(CONDITION_WORDS), health: new Float32Array([1]), veterancy: new Uint8Array(1), flags: new Uint8Array(1),
  construction: new Float32Array([-1]), players: [],
});

describe('2050 movement audio from applied sim frames', () => {
  it('maps the six shipped locomotion classes to distinct events and excludes non-locomotion', () => {
    const of = (stem: string) => profiles.get(`u2050.${stem}`)?.event;
    expect(['Sabre', 'Hauler', 'Stalker', 'Warden', 'Kite', 'Comet'].map(of)).toEqual([
      'MoveTracked', 'MoveWheeled', 'MoveMechanicalSteps', 'MoveInfantrySteps', 'MoveHover', 'MoveJet',
    ]);
    expect(['Core', 'Shot_GuidedMissile', 'ShadeMunition'].map(of)).toEqual([undefined, undefined, undefined]);
  });

  it('plays the rotor loop for the Bison and Ferry and the thruster loop for every other hovering unit', () => {
    const of = (stem: string) => profiles.get(`u2050.${stem}`)?.event;
    expect(['Bison', 'Ferry'].map(of)).toEqual(['MoveRotor', 'MoveRotor']);
    expect(['Mantis', 'Stratos', 'Kite', 'SwarmDrone', 'DroneCloudSwarm'].map(of)).toEqual(Array(5).fill('MoveHover'));
    expect([...ROTORCRAFT].sort()).toEqual(['u2050.Bison', 'u2050.Ferry']);
    expect([...profiles].filter(([, p]) => p.event === 'MoveRotor').map(([id]) => id).sort()).toEqual(['u2050.Bison', 'u2050.Ferry']);
  });

  it('a real 2050 move order starts a loop only when the encoded snapshot shows displacement', () => {
    const w = u2050World(1);
    const tank = w.make('u2050.Sabre', 1, 100, 100);
    const encoder = createSnapshotEncoder(), decoder = createSnapshotDecoder();
    const store = new SnapshotStore(), tracker = new MovementLoops(profiles);
    const sample = (at: number) => { store.ingest(decoder.decode(encoder.encode(w.world, 1)), at); return tracker.update(store, at, true); };
    sample(0);
    w.run(1);
    expect(sample(130)).toEqual([]);
    w.world.enqueue({ type: 'move', player: 1, objects: [tank.id], to: { x: 240, y: 100 } });
    const raised = [];
    for (let i = 2; i <= 45; i++) { w.run(1); raised.push(...sample(i * 34 + 130)); }
    expect(raised.filter((e) => e.name === 'loop.start')).toEqual([
      expect.objectContaining({ object: tank.id, variant: 'MoveTracked', movement: true }),
    ]);
    expect(raised.at(-1)).toMatchObject({ name: 'loop.move', rate: expect.closeTo(1.2, 3) });
  });

  it('uses snapshot speed for pitch, ignores jitter, and drops still, removed, paused and seeked units', () => {
    const store = new SnapshotStore(), tracker = new MovementLoops(profiles);
    const sample = (t: number, x: number, now: number, count = 1) => {
      store.ingest(pose(t, x, count), now);
      return tracker.update(store, now, true);
    };
    expect(sample(1, 0, 0)).toEqual([]);
    expect(sample(2, 0.03125, 125)).toEqual([]);
    expect(sample(3, 1, 250)).toEqual([{ name: 'loop.start', object: 1, variant: 'MoveTracked', at: { x: 1, y: 0 }, movement: true, rate: expect.closeTo(0.975485, 5), priority: 0 }]);
    expect(sample(4, 3, 375)).toMatchObject([{ name: 'loop.move', rate: 1.2, at: { x: 3, y: 0 } }]);
    expect(sample(5, 3.0625, 500)).toMatchObject([{ name: 'loop.move', rate: expect.closeTo(0.7645, 3) }]);
    expect(sample(6, 3.0625, 625)).toEqual([stop]);
    expect(sample(7, 4, 750)).toMatchObject([{ name: 'loop.start' }]);
    expect(sample(8, 4, 751, 0)).toEqual([stop]); // not delayed to the next sweep
    expect(sample(9, 4, 875)).toEqual([]); // newly visible, no previous pose
    expect(sample(10, 5, 1000)).toMatchObject([{ name: 'loop.start' }]);
    expect(tracker.update(store, 1001, false)).toEqual([stop]);
    expect(tracker.update(store, 1002, true)).toEqual([]);
    expect(sample(11, 6, 1125)).toMatchObject([{ name: 'loop.start' }]);
    expect(sample(2, 128, 1126)).toEqual([stop]); // seek backwards
    expect(sample(3, 256, 1251)).toEqual([]); // implausible displacement
    expect(sample(4, 257, 1376)).toMatchObject([{ name: 'loop.start' }]);
    expect(tracker.update(store, 1526, true)).toEqual([]); // slow stream can still deliver a fresh frame
    expect(tracker.update(store, 1726, true)).toEqual([stop]); // stale worker/playback
  });
});
