// The Hail's Flak Pod (docs/components/scrap.md; the shipped words: "Refit beside a Chop Shop, War Rig or Tinker: a Rattler gets an anti-air gun beside its cannon; a Hail keeps its flak gun").
// The Hail's flak gun is what its Flak Kit did before the refits: a second, air-only gun of 6. Each kit is fitted the way a player fits it (scrap, a Chop Shop within 150, the `fitKit` command),
// then a Hail fires for 120 ticks (eight shots at either target) and the damage is read off the target.
// Expected numbers are worked out by hand: the Hail's gun hits for 11 (explosion); a building takes all of it, an aircraft 70 percent (7.7 a shot). The Flak Pod's gun does 6, which is 4.2 to an
// aircraft, and fires between the gun's shots: eight more shots in 120 ticks, 33.6 more.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { setStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';

const FRAY = 3;
const FLAK_POD = 'u2050.Upgrade_FlakPod';

/** Damage a Hail with `kits` fitted does in 120 ticks to a Kiln Supply Yard (a building on the ground) or to an Argent Ferry held in the air, both 100 away from it. */
function damage(kits: string[], target: 'ground' | 'air'): number {
  const g = u2050World(3);
  const hail = g.make('u2050.Hail', FRAY, 500, 500);
  g.make('u2050.ChopShop', FRAY, 500, 580);
  const victim: SimObject = target === 'air' ? g.make('u2050.Ferry', 1, 900, 500, 40) : g.make('u2050.SupplyYard', 2, 900, 500);
  if (target === 'air') setStatus(victim.status, 'airborneTarget', true);
  (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
  g.run(2);
  for (const kit of kits) {
    g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [hail.id], kit });
    g.run(2);
    expect(hail.upgrades.has(kit), `${kit} fitted`).toBe(true);
  }
  expect(g.world.players[FRAY]?.scrap).toBe(200 - 100 * kits.length);
  g.run(6 - 2 * kits.length); // the same tick for every case, so the Hail's first shot falls on the same tick whatever was fitted
  victim.pos.x = 600; // it was out of the Hail's reach (220) while the kits were fitted: both shoot over the same 120 ticks
  g.world.services.partition.update(victim);
  const before = victim.slots.body!.health;
  g.run(120);
  return before - victim.slots.body!.health;
}

describe('the Hail\'s Flak Pod', () => {
  it('with no kit the Hail does 88 to a building and 61.6 to an aircraft', () => {
    expect(damage([], 'ground')).toBeCloseTo(88, 5);
    expect(damage([], 'air')).toBeCloseTo(61.6, 5);
  });

  it('the Flak Pod hurts aircraft more (61.6 to 95.2) and does nothing for the shots at the ground (88)', () => {
    expect(damage([FLAK_POD], 'air')).toBeCloseTo(95.2, 5);
    expect(damage([FLAK_POD], 'ground')).toBeCloseTo(88, 5);
  });
});
