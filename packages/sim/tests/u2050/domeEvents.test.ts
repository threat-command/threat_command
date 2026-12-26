// The Canopy's dome as the client reads it (docs/components/dome-shield.md, "What the client reads"): its own entry kind (`VisionService.domes`), not a base shield, and three events. The behaviour on
// the real rules is in the scenarios u2050/argent/canopy-*.json (tools/content/tests/argentU2.scenario.test.ts); this file pins the seams a client draws from. Hard-coded expected values.
import { describe, expect, it } from 'vitest';
import type { DamageInfo, SimEvent } from '../../src';
import { eventVisibleTo } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const UPGRADE = 'u2050.Upgrade_BaseStealth';

const shot = (by: number, amount: number): DamageInfo => ({ source: null, sourcePlayer: by, damageType: 'armorPiercing', deathType: 'normal', amount, weapon: 'u2050.Weapon_Test' });
const domeEvents = (events: readonly SimEvent[]): SimEvent[] => events.filter((e) => e.type === 'domeSoaked' || e.type === 'domeBroken' || e.type === 'domeRestored');

/** Argent's Canopy at (1000,1000) with an Anvil 60 east of it; Kiln has a Sabre far away. */
function canopyWorld(): { g: U2050World; canopy: number; anvil: number } {
  const g = u2050World(1, undefined, 300);
  const canopy = g.make('u2050.Canopy', ARGENT, 1000, 1000);
  const anvil = g.make('u2050.Anvil', ARGENT, 1060, 1000);
  g.make('u2050.Sabre', KILN, 2800, 2800);
  g.run(2);
  return { g, canopy: canopy.id, anvil: anvil.id };
}

describe('the dome is its own entry kind: the base shield list is what it was without a Canopy', () => {
  /** Kiln's Command Bunker with its base shield on, as baseShield.test.ts sets it; `withCanopy` adds an Argent and a Kiln Canopy last (so no id moves). */
  function world(withCanopy: boolean): U2050World {
    const g = u2050World(1, undefined, 300);
    const bunker = g.make('u2050.CommandBunker', KILN, 1500, 1500);
    g.world.enqueue({ type: 'debug.setUpgrade', player: KILN, objects: [bunker.id], upgrade: UPGRADE, on: true });
    g.make('u2050.CommandHub', ARGENT, 200, 2800);
    if (withCanopy) { g.make('u2050.Canopy', ARGENT, 300, 300); g.make('u2050.Canopy', KILN, 2600, 300); } // away from the shield, so their sight does not touch its ground
    g.run(3);
    return g;
  }

  it('shields() and every viewer\'s grid are the same with Canopies standing, which are listed by domes() instead', () => {
    const without = world(false);
    const withIt = world(true);
    const list = without.world.vision.shields?.() ?? [];
    expect(list.length).toBe(1); // the bunker's shield, and nothing else
    expect(withIt.world.vision.shields?.()).toEqual(list);
    for (const p of [1, 2, 3]) expect([...withIt.world.vision.grid(p).cells]).toEqual([...without.world.vision.grid(p).cells]);
    expect(without.world.vision.domes?.()).toEqual([]);
    expect((withIt.world.vision.domes?.() ?? []).map((d) => [d.owner, d.x, d.y, d.radius, d.charge])).toEqual([[ARGENT, 300, 300, 110, 1], [KILN, 2600, 300, 110, 1]]);
  });
});

describe('domes(): the carrier, its owner, its centre in world units each tick, the radius and the charge', () => {
  it('the centre follows the vehicle tick by tick, not by cell', () => {
    const { g, canopy } = canopyWorld();
    const c = g.world.get(canopy)!;
    g.world.enqueue({ type: 'move', player: ARGENT, objects: [canopy], to: { x: 1400, y: 1000 } });
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      g.run(1);
      const d = g.world.vision.domes?.().find((x) => x.id === canopy);
      expect(d).toBeDefined();
      expect(d).toEqual({ id: canopy, owner: ARGENT, x: c.pos.x, y: c.pos.y, radius: 110, charge: 1 }); // the dome is where the vehicle is, this very tick
      seen.push(d!.x);
    }
    expect(seen[39]!).toBeGreaterThan(seen[0]!); // it did drive
    expect(new Set(seen).size).toBeGreaterThan(10); // a different x on most ticks: finer than the 40-unit cell (a cell-resolution centre repeats it ten ticks over)
    expect(seen.every((x) => x !== Math.floor(x / 40) * 40 + 20)).toBe(true); // never snapped to a cell centre
  });

  it('the charge is the pool as a share of 600, and a dead or unfinished carrier stands no dome', () => {
    const { g, canopy, anvil } = canopyWorld();
    g.world.damage(anvil, shot(KILN, 150)); // Anvil armour for armorPiercing is read by the dome: it takes the armoured amount
    const d = g.world.vision.domes?.().find((x) => x.id === canopy);
    expect(d!.charge).toBeLessThan(1);
    expect(d!.charge).toBeGreaterThan(0.5);
    g.world.destroy(canopy);
    g.run(2);
    expect(g.world.vision.domes?.() ?? []).toEqual([]);
  });
});

describe('the three events', () => {
  it('a hit on a covered friend is domeSoaked with the dome id and the points taken; the position is on the surface towards the shooter', () => {
    const { g, canopy, anvil } = canopyWorld();
    const shooter = g.make('u2050.Sabre', KILN, 1000, 800); // 200 north of the Canopy
    g.world.damage(anvil, { ...shot(KILN, 100), source: shooter.id });
    const told = domeEvents(g.run(1));
    expect(told).toHaveLength(1);
    const e = told[0] as Extract<SimEvent, { type: 'domeSoaked' }>;
    expect(e.type).toBe('domeSoaked');
    expect(e.dome).toBe(canopy);
    expect(e.amount).toBeGreaterThan(0);
    expect(e.amount).toBeLessThanOrEqual(100);
    expect(e.pos).toEqual({ x: 1000, y: 890, z: 0 }); // the Canopy (1000,1000), radius 110, towards the Sabre (1000,800)
  });

  it('many hits in one tick are one event with their sum; with no shooter named there is no position', () => {
    const { g, canopy, anvil } = canopyWorld();
    for (let i = 0; i < 5; i++) g.world.damage(anvil, shot(KILN, 20));
    const told = domeEvents(g.run(1)) as Extract<SimEvent, { type: 'domeSoaked' }>[];
    expect(told.map((e) => e.type)).toEqual(['domeSoaked']);
    expect(told[0]!.dome).toBe(canopy);
    expect(told[0]!.pos).toBeUndefined();
    const taken = 600 - (g.world.vision.domes?.()[0]?.charge ?? 0) * 600;
    expect(told[0]!.amount).toBeCloseTo(taken, 6);
    expect(taken).toBeGreaterThan(0);
  });

  it('a hit nobody soaks (an uncovered friend, the carrier\'s own side hitting itself) tells nothing', () => {
    const { g, anvil } = canopyWorld();
    const far = g.make('u2050.Anvil', ARGENT, 1500, 1000); // 500 from the Canopy
    g.world.damage(far.id, shot(KILN, 50));
    g.world.damage(anvil, shot(ARGENT, 50)); // a friend's shot is not an enemy's
    expect(domeEvents(g.run(1))).toEqual([]);
  });

  it('the pool reaching 0 is domeBroken, once, that tick, after the domeSoaked of the hit; more hits on the empty dome tell nothing', () => {
    const { g, canopy, anvil } = canopyWorld();
    g.world.damage(anvil, shot(KILN, 5000));
    const told = domeEvents(g.run(1));
    expect(told.map((e) => e.type)).toEqual(['domeSoaked', 'domeBroken']);
    expect(told[1]).toMatchObject({ type: 'domeBroken', dome: canopy });
    g.world.damage(anvil, shot(KILN, 5000));
    expect(domeEvents(g.run(1)).map((e) => e.type)).toEqual([]); // empty: nothing taken, nothing to break
  });

  it('domeRestored is the first tick the pool has charge again: 5 seconds (150 ticks) after the last hit, plus one', () => {
    const { g, canopy, anvil } = canopyWorld();
    g.world.damage(anvil, shot(KILN, 5000));
    const hitTick = g.world.tick;
    g.run(1);
    const restored: number[] = [];
    for (let i = 0; i < 200; i++) for (const e of g.run(1)) if (e.type === 'domeRestored') { restored.push(e.tick); expect(e.dome).toBe(canopy); }
    expect(restored).toEqual([hitTick + 151]);
    expect((g.world.vision.domes?.()[0]?.charge ?? 0)).toBeGreaterThan(0);
  });

  it('a hit on the empty dome restarts the delay, so the restore comes 150 ticks after the last hit', () => {
    const { g, anvil } = canopyWorld();
    g.world.damage(anvil, shot(KILN, 800)); // the pool is 600: it empties and the Anvil takes the rest (it survives)
    g.run(100);
    g.world.damage(anvil, shot(KILN, 100)); // dome still empty: its delay starts again
    const hitTick = g.world.tick;
    const restored: number[] = [];
    for (let i = 0; i < 250; i++) for (const e of g.run(1)) if (e.type === 'domeRestored') restored.push(e.tick);
    expect(restored).toEqual([hitTick + 151]);
  });

  it('who is told: the carrier\'s owner always; an enemy only while it sees the carrier', () => {
    const { g, canopy } = canopyWorld();
    const ev = { type: 'domeBroken', tick: 1, dome: canopy } as SimEvent;
    expect(eventVisibleTo(g.world, ARGENT, ev)).toBe(true);
    expect(eventVisibleTo(g.world, KILN, ev)).toBe(true); // an open map: the enemy sees it
    g.world.destroy(canopy);
    g.run(2);
    expect(eventVisibleTo(g.world, KILN, ev, { known: new Set() })).toBe(false); // gone, and Kiln never knew it
  });
});
