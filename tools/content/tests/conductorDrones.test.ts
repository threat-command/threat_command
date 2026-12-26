// solar.io's pilot reports 20261025-191528 ("the conductor's drones don't appear to be firing ... the drones need to be smaller, at least 1/3 to 1/2"): the swarm drone is drawn at 60 percent
// of its old size (art-scale.json `overrides`), and every armed escort or swarm drone is told to fire at its master's target (the slaved component's `fireAtMasterTarget`).
import { describe, expect, it } from 'vitest';
import { objectOf, toolchain } from './helpers';

const bindings = JSON.parse(toolchain().all.files.get('content/packs/u2050-rules/unit-bindings.json')!) as { bindings: Record<string, { scale: number }> };
const slavedOf = (id: string): Record<string, unknown> => objectOf(toolchain().built, `u2050.${id}`)['components'].find((c: { type: string }) => c.type === 'slaved').config;

describe('the Conductor\'s swarm drones', () => {
  it('are drawn at 5.28 units per model unit: 60 percent of the 8.8 they were drawn at (solar.io: "smaller, at least 1/3 to 1/2 less")', () => {
    expect(bindings.bindings['u2050.SwarmDrone']!.scale).toBe(5.28);
  });

  it('every swarm drone fires at its master\'s target', () => {
    expect(slavedOf('SwarmDrone')['fireAtMasterTarget']).toBe(true);
  });
});
