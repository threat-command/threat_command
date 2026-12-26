// Capacity of the fixture bunker (ContainMax 3), n rangers at a time (GarrisonContain.cpp isValidContainerFor).
import { describe, expect, it } from 'vitest';
import { m6bWorld } from '../fixtures/m6bWorld';

describe('capacity', () => {
  it.each([1, 2, 3, 4, 5])('%i rangers ordered in leave min(n, 3) inside', (n) => {
    const w = m6bWorld();
    const bunker = w.spawn('fx.Bunker', 1, 600, 600);
    const rangers = Array.from({ length: n }, (_, i) => w.spawn('fx.Ranger', 1, 540, 540 + i * 20));
    for (const r of rangers) w.world.enqueue({ type: 'enter', player: 1, objects: [r.id], target: bunker.id });
    w.step(200);
    expect((bunker.slots.garrison ?? bunker.slots.contain)!.used()).toBe(Math.min(n, 3));
  });
});
