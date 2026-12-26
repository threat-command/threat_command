// The step budget (plan WP-A acceptance 4): `FxManager.step` costs at most 1.0 ms a tick with 3,000 particles alive, median of 50 ticks, in Node.
import { describe, expect, it } from 'vitest';
import { createFxManager } from '../../src/fx/manager';
import { context, docs, particles, system } from '../fixtures/lookA';

describe('FxManager.step budget', () => {
  it('with 3,000 live particles a tick costs at most 1 ms (median of 50)', () => {
    // 60 particles a tick that live 50 ticks: 3,000 alive at steady state; gravity, damping, two keyframe sets, a colour scale and a slave on half of them make it the real mix of work
    const smoke = system({
      id: 'Smoke', burstCount: [30, 30], burstDelay: [0, 0], lifetime: [50, 50], gravity: -0.02, velocityDamping: [0.97, 0.99], size: [3, 6], sizeRate: [0.2, 0.4], sizeRateDamping: [0.95, 0.95],
      alphaKeys: [{ range: [0, 0], frame: 0 }, { range: [0.8, 1], frame: 8 }, { range: [0, 0], frame: 50 }], colorKeys: [{ rgb: [255, 220, 160], frame: 0 }, { rgb: [40, 40, 40], frame: 40 }],
      colorScale: [-2, 2], velocity: { kind: 'outward', speed: [0.5, 2], otherSpeed: [1, 3] }, volume: { kind: 'cylinder', radius: 8, length: 12 }, angularRateZ: [-0.05, 0.05],
    });
    const fire = system({ ...smoke, id: 'Fire', blend: 'additive', slaveSystem: 'Halo', burstCount: [15, 15] });
    const halo = system({ id: 'Halo', blend: 'additive', size: [1.5, 2], lifetime: [30, 40] });
    const { ctx } = context();
    const m = createFxManager(docs({ particles: particles(smoke, fire, halo) }), ctx, { maxParticles: 5000 });
    m.spawnSystem('Smoke', { tick: 0, seedParts: [0, 1, 0, 1], at: { x: 0, y: 0, z: 0 } });
    m.spawnSystem('Smoke', { tick: 0, seedParts: [0, 2, 0, 1], at: { x: 50, y: 0, z: 0 } });
    m.spawnSystem('Fire', { tick: 0, seedParts: [0, 3, 0, 1], at: { x: 0, y: 50, z: 0 } });
    for (let t = 0; t < 120; t++) m.step(t);
    expect(m.stats.particles).toBeGreaterThanOrEqual(3000);
    const ms: number[] = [];
    for (let t = 120; t < 170; t++) {
      const t0 = performance.now();
      m.step(t);
      ms.push(performance.now() - t0);
    }
    ms.sort((a, b) => a - b);
    const median = ms[25] as number;
    expect(m.stats.particles).toBeGreaterThanOrEqual(3000);
    expect(median).toBeLessThanOrEqual(1.0);
  });
});
