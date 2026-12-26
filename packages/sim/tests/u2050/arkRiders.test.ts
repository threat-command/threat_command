// Fray's Ark (Field Manual: "Riders are thrown clear when it is destroyed"): the eight riders of a destroyed Ark come out alive at the health they had, each on a spot of its own,
// clear of the wreck and of other objects, and are ordinary units from that tick. The Bandit and the War Rig keep the old rule (their riders die with them).
// Sizes are read from the committed rules: the Ark is a 20 x 8 box (circle 21.5), the Partisan a cylinder of radius 10, so two riders stand at least 20 apart and a rider clears the Ark
// by 21.5 + 10 = 31.5.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const FRAY = 3;
const dist = (a: SimObject, b: { pos: { x: number; y: number } }): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;

/** A carrier with `n` Partisans inside, each at the given health (a fraction of its maximum). */
function loaded(g: U2050World, carrier: string, n: number, x = 1000, y = 1000): { c: SimObject; riders: SimObject[] } {
  const c = g.make(`u2050.${carrier}`, FRAY, x, y);
  const riders = Array.from({ length: n }, (_, i) => g.make('u2050.Partisan', FRAY, x + 20 * i, y + 60));
  g.world.enqueue({ type: 'enter', player: FRAY, objects: riders.map((r) => r.id), target: c.id });
  g.run(600);
  expect(riders.filter((r) => r.containedBy === c.id)).toHaveLength(n);
  return { c, riders };
}

describe('the Ark throws its riders clear', () => {
  it('eight wounded riders come out alive, at their health, apart from each other and from the wreck', () => {
    const g = u2050World(7);
    const { c, riders } = loaded(g, 'Ark', 8);
    const max = riders[0]!.slots.body!.maxHealth;
    // eight different wounds: 5 / 8 of the maximum is not a whole number for most, so the check is on the exact stored value
    const wounds = riders.map((r, i) => { const h = max * (i + 1) / 10; r.slots.body!.health = h; return h; });
    const at = { x: c.pos.x, y: c.pos.y };
    g.world.enqueue({ type: 'debug.kill', player: FRAY, objects: [c.id] });
    g.run(2);
    const wreck = g.world.objects().find((o) => o.template.id === 'u2050.Wreck');
    expect(wreck, 'the Ark left a wreck').toBeDefined();
    expect(g.world.get(c.id)).toBeUndefined();
    riders.forEach((r, i) => {
      expect(r.containedBy, `rider ${i} is out`).toBeNull();
      expect(g.world.get(r.id), `rider ${i} is in the world`).toBeDefined();
      expect(hp(r), `rider ${i} health`).toBe(wounds[i]);
      expect(Math.hypot(r.pos.x - at.x, r.pos.y - at.y), `rider ${i} clears the Ark's footprint`).toBeGreaterThanOrEqual(31);
      expect(dist(r, wreck!), `rider ${i} clears the wreck`).toBeGreaterThanOrEqual(24);
      expect(Math.hypot(r.pos.x - at.x, r.pos.y - at.y), `rider ${i} is close by`).toBeLessThan(100);
    });
    for (let i = 0; i < riders.length; i++) for (let j = i + 1; j < riders.length; j++) expect(dist(riders[i]!, riders[j]!), `riders ${i} and ${j} apart`).toBeGreaterThanOrEqual(20);
  });

  it('the step that destroys the Ark reports its death and one release per rider, none of them dying (what the use gate counts)', () => {
    const g = u2050World(7);
    const { c, riders } = loaded(g, 'Ark', 8);
    g.world.enqueue({ type: 'debug.kill', player: FRAY, objects: [c.id] });
    const events = g.run(2);
    const ids = new Set(riders.map((r) => r.id));
    expect(events.filter((e) => e.type === 'released' && e.container === c.id && ids.has(e.passenger))).toHaveLength(8);
    expect(events.filter((e) => e.type === 'objectDied' && e.victim === c.id)).toHaveLength(1);
    expect(events.filter((e) => e.type === 'objectDied' && ids.has(e.victim))).toHaveLength(0);
  });

  it('a rider is an ordinary unit from then on: it takes an order and walks', () => {
    const g = u2050World(7);
    const { c, riders } = loaded(g, 'Ark', 2);
    g.world.enqueue({ type: 'debug.kill', player: FRAY, objects: [c.id] });
    g.run(2);
    const r = riders[0]!;
    const from = { x: r.pos.x, y: r.pos.y };
    g.world.enqueue({ type: 'move', player: FRAY, objects: [r.id], to: { x: from.x + 150, y: from.y } } as never);
    g.run(90);
    expect(hp(r)).toBeGreaterThan(0);
    expect(Math.hypot(r.pos.x - from.x, r.pos.y - from.y)).toBeGreaterThan(60);
  });

  it('puts no riders on walls beside the Ark', () => {
    const g = u2050World(7);
    const { c, riders } = loaded(g, 'Ark', 8);
    // Use solid walls on both sides, and keep the Tank Trap at the front.
    const walls = [g.make('u2050.ArgentWall', 1, 1040, 1000), g.make('u2050.ArgentWall', 1, 960, 1000), g.make('u2050.TankTrap', FRAY, 1000, 1040)];
    g.world.enqueue({ type: 'debug.kill', player: FRAY, objects: [c.id] });
    g.run(2);
    for (const r of riders) {
      expect(r.containedBy).toBeNull();
      expect(hp(r)).toBeGreaterThan(0);
      for (const w of walls) expect(dist(r, w), `rider ${r.id} is off ${w.template.id}`).toBeGreaterThan(14);
    }
    for (let i = 0; i < riders.length; i++) for (let j = i + 1; j < riders.length; j++) expect(dist(riders[i]!, riders[j]!)).toBeGreaterThanOrEqual(20);
  });
});

describe('the other transports keep their rule', () => {
  for (const [carrier, n] of [['Bandit', 2], ['WarRig', 5]] as const) {
    it(`the riders of a destroyed ${carrier} die with it`, () => {
      const g = u2050World(7);
      const { c, riders } = loaded(g, carrier, n);
      g.world.enqueue({ type: 'debug.kill', player: FRAY, objects: [c.id] });
      g.run(5);
      expect(riders.filter((r) => g.world.get(r.id) !== undefined && hp(r) > 0)).toEqual([]);
    });
  }
});
