// The per-player tunnel network (GLA milestone phase 0, decision G-D2; docs/components/tunnels.md). Literal vectors from EA `TunnelTracker.cpp`: one shared contain list and one
// capacity for all of a player's tunnels, the cave-in when the last tunnel goes, the "entered by" re-pointing when another does, the healing, and a hash that stays empty without tunnels.
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_TUNNEL_CAPACITY, createHashWriter, createPlayerTunnels } from '../../src';
import type { SimEvent } from '../../src';
import { glaWorld } from '../fixtures/glaWorld';

function setup() {
  const g = glaWorld();
  const a = g.spawn('fxg.TunnelA', 1, 100, 100);
  const b = g.spawn('fxg.TunnelB', 1, 300, 100);
  const tracker = g.world.players[1]!.tunnels;
  return { g, a, b, tracker };
}

const rebels = (g: ReturnType<typeof glaWorld>, n: number, owner = 1) => Array.from({ length: n }, (_, i) => g.spawn('fxg.Rebel', owner, 500 + i * 12, 500));

describe('PlayerTunnels: the shared capacity', () => {
  it('both tunnels register on build; the capacity is the game data\'s 10', () => {
    const { a, b, tracker } = setup();
    expect(tracker.tunnelIds()).toEqual([a.id, b.id]);
    expect(tracker.capacity()).toBe(10);
    expect(DEFAULT_MAX_TUNNEL_CAPACITY).toBe(10);
  });

  it('10 units fill the two tunnels together (5 + 5, or 10 at one), the 11th is refused, whichever tunnel it tries', () => {
    const { g, a, b, tracker } = setup();
    const units = rebels(g, 11);
    for (let i = 0; i < 10; i++) expect(((i < 4 ? a : b).slots.contain)!.add(units[i]!), `unit ${i}`).toBe(true);
    expect(tracker.used()).toBe(10);
    expect(tracker.contained()).toEqual(units.slice(0, 10).map((u) => u.id));
    expect(a.slots.contain!.canContain(units[10]!)).toBe(false);
    expect(b.slots.contain!.canContain(units[10]!)).toBe(false);
    expect(a.slots.contain!.add(units[10]!)).toBe(false);
    expect(units[10]!.containedBy).toBeNull();
    expect(tracker.used()).toBe(10);
  });

  it('an aircraft is never a valid passenger (EA: ALL units but aircraft)', () => {
    const { g, tracker } = setup();
    const chinook = g.spawn('fx.Chinook', 1, 600, 600);
    expect(tracker.isValidContainerFor(chinook, false)).toBe(false);
    expect(tracker.isValidContainerFor(chinook, true)).toBe(false);
    expect(tracker.isValidContainerFor(g.spawn('fx.Tank', 1, 650, 600), true)).toBe(true);
  });

  it('a lowered capacity refuses new passengers but keeps the ones inside (the live field reads the game data at the next enter)', () => {
    const { g, a, tracker } = setup();
    const units = rebels(g, 4);
    for (const u of units.slice(0, 3)) a.slots.contain!.add(u);
    (g.world.gameData as { maxTunnelCapacity?: number }).maxTunnelCapacity = 3;
    expect(tracker.capacity()).toBe(3);
    expect(a.slots.contain!.canContain(units[3]!)).toBe(false);
    expect(tracker.used()).toBe(3);
  });
});

describe('PlayerTunnels: destroying a tunnel', () => {
  it('while another stands: the passengers stay, and a passenger that entered the dead tunnel is re-pointed at the first remaining one', () => {
    const { g, a, b, tracker } = setup();
    const [u1, u2] = rebels(g, 2) as [ReturnType<typeof g.spawn>, ReturnType<typeof g.spawn>];
    a.slots.contain!.add(u1);
    b.slots.contain!.add(u2);
    expect([u1.containedBy, u2.containedBy]).toEqual([a.id, b.id]);
    g.world.destroy(a.id);
    tracker.onDestroyed(a);
    expect(tracker.tunnelIds()).toEqual([b.id]);
    expect(tracker.contained()).toEqual([u1.id, u2.id]);
    expect(u1.containedBy).toBe(b.id);
    expect(u2.containedBy).toBe(b.id);
    expect(g.world.get(u1.id)).toBeDefined();
  });

  it('the last tunnel: everyone inside is destroyed (cave-in), the list is empty, and one caveIn event names the dead', () => {
    const { g, a, b, tracker } = setup();
    const units = rebels(g, 3);
    a.slots.contain!.add(units[0]!);
    b.slots.contain!.add(units[1]!);
    a.slots.contain!.add(units[2]!);
    tracker.onDestroyed(a); // the first goes: nobody dies
    expect(units.every((u) => !(u.status[0]! & 1))).toBe(true); // 'destroyed' is bit 0
    const events: SimEvent[] = [];
    g.world.destroy(b.id);
    events.push(...g.step(1));
    // the stand-in tunnel's onDie only fires on a kill; the destroy above is silent, so the tracker is told directly, as the real module does on removal
    tracker.onDestroyed(b);
    events.push(...g.step(1));
    expect(tracker.used()).toBe(0);
    expect(tracker.contained()).toEqual([]);
    for (const u of units) expect(g.world.get(u.id), `rebel ${u.id} is gone`).toBeUndefined();
    const cave = events.filter((e) => e.type === 'caveIn');
    expect(cave).toHaveLength(1);
    expect(cave[0]).toMatchObject({ type: 'caveIn', player: 1, killed: units.map((u) => u.id) });
  });

  it('an empty network losing its last tunnel emits no caveIn', () => {
    const { g, a, b, tracker } = setup();
    tracker.onDestroyed(a);
    tracker.onDestroyed(b);
    expect(g.step(1).filter((e) => e.type === 'caveIn')).toEqual([]);
    expect(tracker.tunnelIds()).toEqual([]);
  });

  it('a kill through the world reaches the tracker (the stand-in module calls onDestroyed from onDie)', () => {
    const { g, a, b, tracker } = setup();
    const [u] = rebels(g, 1);
    b.slots.contain!.add(u!);
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [a.id] });
    g.step(2);
    expect(tracker.tunnelIds()).toEqual([b.id]);
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [b.id] });
    g.step(2);
    expect(g.world.get(u!.id)).toBeUndefined();
  });
});

describe('PlayerTunnels: healing (EA healObject)', () => {
  it('a passenger gains max / frames per tick, and is full once it has been inside TimeForFullHeal (150 ticks)', () => {
    const { g, a } = setup();
    const [u] = rebels(g, 1);
    u!.slots.body!.changeHealth(-90); // 100 max, 10 left
    a.slots.contain!.add(u!);
    expect(u!.slots.body!.health).toBe(10);
    g.step(30);
    // 30 ticks of 100 / 150 each (the stand-in tunnel heals once per update, the first on the tick after the entry)
    expect(u!.slots.body!.health).toBeGreaterThan(10 + 28 * (100 / 150));
    expect(u!.slots.body!.health).toBeLessThan(10 + 31 * (100 / 150));
    g.step(121); // 151 ticks inside
    expect(u!.slots.body!.health).toBe(100);
  });

  it('a long-resident passenger is fully healed at once when damaged again (the full-heal branch)', () => {
    const { g, a } = setup();
    const [u] = rebels(g, 1);
    a.slots.contain!.add(u!);
    g.step(160); // past TimeForFullHeal
    u!.slots.body!.changeHealth(-50);
    expect(u!.slots.body!.health).toBe(50);
    g.step(2);
    expect(u!.slots.body!.health).toBe(100);
  });

  it('an object without a body is skipped, not an error', () => {
    const { g, a } = setup();
    const [u] = rebels(g, 1);
    a.slots.contain!.add(u!);
    delete (u!.slots as { body?: unknown }).body;
    expect(() => g.step(3)).not.toThrow();
  });
});

describe('PlayerTunnels: the state hash', () => {
  it('writes nothing while the network has no tunnel and no passenger (every USA and China world hashes as before)', () => {
    const t = createPlayerTunnels(1);
    const empty = createHashWriter();
    const withTracker = createHashWriter();
    t.writeHash(withTracker);
    expect(withTracker.digest()).toBe(empty.digest());
  });

  it('a tunnel and a passenger are part of the world hash', () => {
    const g = glaWorld();
    const h0 = g.world.hash();
    const a = g.spawn('fxg.TunnelA', 1, 100, 100);
    const h1 = g.world.hash();
    const [u] = rebels(g, 1);
    const before = g.world.hash();
    a.slots.contain!.add(u!);
    expect(h1).not.toBe(h0);
    expect(g.world.hash()).not.toBe(before);
  });

  it('two identical runs hash alike (determinism)', () => {
    const run = (): number => {
      const { g, a } = setup();
      const us = rebels(g, 6);
      for (const u of us) a.slots.contain!.add(u);
      g.step(40);
      return g.world.hash();
    };
    expect(run()).toBe(run());
  });
});
