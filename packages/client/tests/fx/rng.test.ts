// The client RNG (packages/client/src/fx/rng.ts): pinned, per system, and never the sim's (mutation A-8).
import { describe, expect, it } from 'vitest';
import { createRng as createSimRng } from '@threat-command/sim';
import { createFxManager } from '../../src/fx/manager';
import { createFxRng, fxSeed } from '../../src/fx/rng';
import { context, docs, particles, system } from '../fixtures/lookA';

describe('fxSeed and createFxRng', () => {
  it('the seed is a pinned function of the four parts', () => {
    expect(fxSeed(0, 0, 0, 0)).toBe(fxSeed(0, 0, 0, 0));
    expect(new Set([fxSeed(1, 2, 3, 4), fxSeed(2, 1, 3, 4), fxSeed(1, 2, 4, 3), fxSeed(1, 2, 3, 5), fxSeed(1, 2, 3, 4)]).size).toBe(4);
    expect(fxSeed(1, 2, 3, 4)).toBe(0x30000d4);
    expect(fxSeed(9000, 17, 5, 1)).toBe(0xa5c6b2ad);
  });

  it('a seed gives the stream of the logic RNG\'s algorithm (xoshiro128** through SplitMix32), from its own state', () => {
    const fx = createFxRng(12345);
    const sim = createSimRng(12345);
    const words = Array.from({ length: 20 }, () => fx.next32());
    expect(words).toEqual(Array.from({ length: 20 }, () => sim.next32()));
    expect(new Set(words).size).toBe(20);
  });

  it('two instances are independent: one stream\'s draws do not move the other\'s (A-8 shares the state)', () => {
    const alone = createFxRng(99);
    const expected = [alone.next32(), alone.next32(), alone.next32()];
    const a = createFxRng(99);
    const b = createFxRng(100);
    const got = [a.next32()];
    b.next32(); b.next32();
    got.push(a.next32());
    b.next32();
    got.push(a.next32());
    expect(got).toEqual(expected);
  });

  it('real() is uniform between its bounds, either order, and int() is inclusive', () => {
    const r = createFxRng(5);
    for (let i = 0; i < 500; i++) {
      const x = r.real(10, 12);
      expect(x).toBeGreaterThanOrEqual(10); expect(x).toBeLessThan(12);
      const y = r.real(3, -1);
      expect(y).toBeLessThanOrEqual(3); expect(y).toBeGreaterThan(-1);
      const k = r.int(2, 4);
      expect([2, 3, 4]).toContain(k);
    }
  });
});

describe('the sim stream is untouched with FX on', () => {
  it('a logic RNG draws the same words whether or not a particle runtime is stepping beside it', () => {
    const control = createSimRng(2026);
    const expected = Array.from({ length: 50 }, () => control.next32());
    const sim = createSimRng(2026);
    const { ctx } = context();
    const m = createFxManager(docs({ particles: particles(system({ id: 'P', burstCount: [5, 5], lifetime: [10, 20], velocity: { kind: 'spherical', speed: [1, 3] }, volume: { kind: 'sphere', radius: 4 } })) }), ctx, { maxParticles: 100 });
    m.spawnSystem('P', { tick: 0, seedParts: [0, 1, 0, 1], at: { x: 0, y: 0, z: 0 } });
    const got: number[] = [];
    for (let i = 0; i < 50; i++) { m.step(i); got.push(sim.next32()); }
    expect(got).toEqual(expected);
    expect(m.stats.created).toBeGreaterThan(0);
  });
});
