// The same event stream gives the same particles at any render frame rate (plan 8.4; mutation A-1): the runtime steps once per LOGIC tick, whatever the number of frames that see it.
import { describe, expect, it } from 'vitest';
import { createFxManager } from '../../src/fx/manager';
import type { SpawnOptions } from '../../src/fx/types';
import { context, docs, particles, system } from '../fixtures/lookA';

const burst = system({
  id: 'Burst', priority: 'weaponExplosion', blend: 'alpha', burstCount: [3, 5], burstDelay: [3, 6], lifetime: [20, 35], gravity: -0.05, velocityDamping: [0.95, 0.99],
  size: [2, 5], sizeRate: [0.1, 0.4], sizeRateDamping: [0.9, 0.95], angularRateZ: [-0.1, 0.1], systemLifetime: 40,
  alphaKeys: [{ range: [0, 0], frame: 0 }, { range: [0.6, 1], frame: 6 }, { range: [0, 0], frame: 30 }], volume: { kind: 'sphere', radius: 6 }, velocity: { kind: 'outward', speed: [0.5, 2], otherSpeed: [0, 0] },
  slaveSystem: 'Halo',
});
const halo = system({ id: 'Halo', blend: 'additive', size: [1.5, 2], lifetime: [8, 12], colorKeys: [{ rgb: [255, 200, 100], frame: 0 }, { rgb: [0, 0, 0], frame: 10 }] });

/** The events: a system spawned on tick 2 and another on tick 7, with the ticks as the sim says them. */
const EVENTS: SpawnOptions[] = [
  { tick: 2, seedParts: [2, 11, 0, 1], at: { x: 10, y: 10, z: 0 } },
  { tick: 7, seedParts: [7, 12, 0, 1], at: { x: -30, y: 5, z: 4 }, rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1] },
];

function run(frames: number[], upTo: number): unknown {
  const { ctx } = context();
  const m = createFxManager(docs({ particles: particles(burst, halo) }), ctx, { maxParticles: 200 });
  let next = 0;
  for (const tick of frames) {
    // the events of every tick up to the one this frame sees arrive with it
    while (next < EVENTS.length && (EVENTS[next] as SpawnOptions).tick <= tick) { m.spawnSystem('Burst', EVENTS[next] as SpawnOptions); next++; }
    m.step(tick);
  }
  m.step(upTo);
  return m.snapshot();
}

const upTo = 60;
const everyTick = Array.from({ length: upTo + 1 }, (_v, i) => i);

describe('FxManager.step', () => {
  it('particle states at tick N are the same at 30, 60 and 144 frames a second and with frames skipping ticks (A-1)', () => {
    // 30 fps: one frame per tick; 144 fps: about five frames per tick; a slow client: only every third tick is seen
    const at30 = run(everyTick, upTo);
    const at144 = run(everyTick.flatMap((t) => [t, t, t, t, t]), upTo);
    const at60 = run(everyTick.flatMap((t) => [t, t]), upTo);
    const slow = run(everyTick.filter((t) => t % 3 === 0), upTo);
    expect(JSON.stringify(at30).length).toBeGreaterThan(1000);
    expect(at144).toEqual(at30);
    expect(at60).toEqual(at30);
    expect(slow).toEqual(at30);
  });

  it('is deterministic: two runs of one stream are identical, and a different stream is not', () => {
    expect(run(everyTick, upTo)).toEqual(run(everyTick, upTo));
    const { ctx } = context();
    const m = createFxManager(docs({ particles: particles(burst, halo) }), ctx, { maxParticles: 200 });
    m.spawnSystem('Burst', { tick: 2, seedParts: [2, 99, 0, 1], at: { x: 10, y: 10, z: 0 } });
    for (const t of everyTick) m.step(t);
    expect(m.snapshot()).not.toEqual(run(everyTick, upTo));
  });

  it('ignores a tick it has already stepped', () => {
    const { ctx } = context();
    const m = createFxManager(docs({ particles: particles(burst, halo) }), ctx, { maxParticles: 200 });
    m.spawnSystem('Burst', EVENTS[0] as SpawnOptions);
    m.step(5); m.step(5); m.step(4);
    expect(m.tick).toBe(5);
    const once = JSON.stringify(m.snapshot());
    m.step(5);
    expect(JSON.stringify(m.snapshot())).toBe(once);
  });
});
