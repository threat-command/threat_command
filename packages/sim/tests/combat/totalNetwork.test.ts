// The Netrunner capstone Total Network (docs/components/total-network.md) on the real 2050 content: for 30 seconds every unit of the caster counts as linked to the Mesh. The scenario
// `generals/total-network` pins what a Longbow and the drones do with it; these tests pin the timer and the reach of the answer.
import { describe, expect, it } from 'vitest';
import { auraCovers } from '../../src/combat/aura';
import { networkLinked } from '../../src/player/factors';
import { u2050World } from '../fixtures/u2050';

const POWER = 'u2050.Power_TotalNetwork';
const FAR = { x: 1500, y: 1500, z: 0 }; // 1,400 or more from the only Mesh node (the Command Hub)

const scene = () => {
  const w = u2050World(5, undefined, 200);
  const hub = w.make('u2050.CommandHub', 1, 200, 800);
  w.make('u2050.CommandHub', 2, 1800, 1800);
  w.world.services.economy.addScience(1, 'u2050.Science_TotalNetwork');
  w.run(2);
  return { w, hub };
};

describe('the timer', () => {
  it('links the caster from the press for exactly 900 ticks and not the enemy', () => {
    const { w, hub } = scene();
    expect(networkLinked(w.world, 1)).toBe(false);
    expect(auraCovers(w.world, 1, FAR)).toBe(false);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [hub.id], power: POWER } as never);
    w.run(1);
    const start = w.world.tick;
    expect(networkLinked(w.world, 1)).toBe(true);
    expect(auraCovers(w.world, 1, FAR)).toBe(true); // far from every node, and still linked
    expect(networkLinked(w.world, 2)).toBe(false);
    expect(auraCovers(w.world, 2, FAR)).toBe(false);
    w.run(start + 898 - w.world.tick);
    expect(networkLinked(w.world, 1)).toBe(true); // 1 tick before the end
    w.run(start + 899 - w.world.tick + 1);
    expect(networkLinked(w.world, 1)).toBe(false);
    expect(auraCovers(w.world, 1, FAR)).toBe(false);
    expect(w.world.players[1]!.totalNetworkUntil).toBeUndefined(); // the field is gone, so the world hash is the one it was before the power
  });

  it('a second press while it runs is refused, so the 30 seconds never stack', () => {
    const { w, hub } = scene();
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [hub.id], power: POWER } as never);
    w.run(100);
    const until = w.world.players[1]!.totalNetworkUntil!;
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [hub.id], power: POWER } as never);
    const ev = w.run(2);
    expect(ev.filter((e) => e.type === 'commandRejected').map((e) => (e as unknown as { reason: string }).reason)).toEqual(['notReady']);
    expect(w.world.players[1]!.totalNetworkUntil).toBe(until);
  });
});
