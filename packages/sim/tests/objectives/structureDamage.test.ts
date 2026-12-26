// How hard the two armed map structures hit a group standing still inside their reach (solar.io, 2026-12-14: the Drone Tower "barely impacted the health of one unit. It should be more similar to
// the cannon on overall damage"). Each structure is unheld (it fires on everyone), alone in its own world, and a group of player 1's units stands 150 away (inside the tower's 180, outside the
// cannon's minimum 120) for 30 seconds. The total damage dealt is read from the `damaged` events, so the tower's own healing field cannot hide it. Two groups: six infantry and four light vehicles.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const CANNON = 'u2050.obj.MisfireCannon';
const TOWER = 'u2050.obj.DroneTower';
const AT = { x: 1500, y: 1500 };
const STAND = 150;
const SECONDS = 30;
const TICKS_PER_SECOND = 30;

const GROUPS = {
  infantry: { template: 'u2050.Warden', count: 6, spacing: 16 },
  vehicles: { template: 'u2050.Dart', count: 4, spacing: 40 },
} as const;

interface Result { damage: number; hits: number; shots: number; dead: number }

function measure(structure: string, group: keyof typeof GROUPS): Result {
  const g: U2050World = u2050World(5, undefined, 300);
  g.make(structure, 0, AT.x, AT.y);
  g.run(2);
  const { template, count, spacing } = GROUPS[group];
  const units: SimObject[] = [];
  // two columns of units centred on STAND, so every one is inside the tower's 180 and outside the cannon's minimum 120
  const rows = count / 2;
  for (let i = 0; i < count; i++) units.push(g.make(template, 1, AT.x + STAND + ((i % 2) - 0.5) * spacing, AT.y + (Math.floor(i / 2) - (rows - 1) / 2) * spacing));
  const ids = new Set(units.map((u) => u.id));
  const events: SimEvent[] = g.run(SECONDS * TICKS_PER_SECOND);
  const hurt = events.filter((e): e is Extract<SimEvent, { type: 'damaged' }> => e.type === 'damaged' && ids.has(e.victim) && e.source !== null && !ids.has(e.source));
  return {
    damage: hurt.reduce((s, e) => s + e.amount, 0),
    hits: hurt.length,
    shots: events.filter((e) => e.type === 'weaponFired').length,
    dead: events.filter((e) => e.type === 'objectDied' && ids.has(e.victim)).length,
  };
}

// Measured on the committed rules (the cannon's shell is deterministic here: the same figures came out on eight seeds): six Wardens, cannon 870 (one shell kills all six), tower 797; four Darts,
// cannon 615 (two shells, three dead), tower 689. The drones' shot was 12 smallArms, which is 100% against infantry and 15% against `Armor_Vehicle`: 797 and 157 (ratio 0.255 for the Darts), and
// that is what this test fails on. It is now 9.25 explosion (130% infantry, 100% vehicle, 80% heavy: 12, 9.25 and 7.4 a hit, so a soldier takes what it took). Infantry saturate at the group's total health (870), so the vehicle group
// is the one that tells the tower's damage.
describe('what the cannon and the drone tower do to a standing group in 30 seconds', () => {
  for (const group of Object.keys(GROUPS) as (keyof typeof GROUPS)[]) {
    it(`${group}: the tower's total is within 15% of the cannon's`, () => {
      const cannon = measure(CANNON, group);
      const tower = measure(TOWER, group);
      expect(cannon.damage).toBeGreaterThan(0);
      expect(Math.abs(tower.damage - cannon.damage) / cannon.damage, `cannon ${JSON.stringify(cannon)} tower ${JSON.stringify(tower)}`).toBeLessThanOrEqual(0.15);
    });
  }
});
