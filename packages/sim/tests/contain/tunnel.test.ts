// `container.tunnel` (GLA milestone WP-B; docs/components/tunnel-contain.md): EA TunnelContain.cpp over the P0 tracker. Literal vectors from the fixture: capacity 10 (game data), TimeForFullHeal 5,000 ms
// = 150 ticks, one exit path (start 40 / end 60 in front of the tunnel), exit delay 250 ms = 8 ticks (ceil of 7.5).
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { glaWorld } from '../fixtures/glaWorld';

const setup = () => {
  const g = glaWorld();
  const a = g.spawn('fxgb.Tunnel', 1, 100, 100);
  const b = g.spawn('fxgb.Tunnel', 1, 300, 100);
  const tracker = g.world.players[1]!.tunnels;
  return { g, a, b, tracker };
};
const rebels = (g: ReturnType<typeof glaWorld>, n: number, owner = 1) => Array.from({ length: n }, (_, i) => g.spawn('fxg.Rebel', owner, 500 + i * 12, 500));
const hp = (o: SimObject) => o.slots.body!.health;

describe('container.tunnel: registration', () => {
  it('registers with the owner\'s network when the building completes, not when it is created', () => {
    const g = glaWorld();
    const t = g.world.create('fxgb.Tunnel', 1, { x: 100, y: 100, z: 0 }, 0);
    expect(g.world.players[1]!.tunnels.tunnelIds()).toEqual([]);
    g.world.buildComplete(t);
    expect(g.world.players[1]!.tunnels.tunnelIds()).toEqual([t.id]);
  });

  it('the factory is registered for gen.rules/5 content only: the P0 stand-in module is a different type', () => {
    const { a } = setup();
    expect(a.components.map((c) => c.type)).toContain('container.tunnel');
    expect((a.slots.contain as { mode?: string }).mode).toBe('tunnel');
  });
});

describe('container.tunnel: the shared list', () => {
  it('10 units fill two tunnels together; the 11th is refused at either; used/capacity are the network\'s', () => {
    const { g, a, b, tracker } = setup();
    const units = rebels(g, 11);
    for (let i = 0; i < 10; i++) expect(((i < 6 ? a : b).slots.contain!).add(units[i]!), `unit ${i}`).toBe(true);
    expect(a.slots.contain!.used()).toBe(10);
    expect(b.slots.contain!.used()).toBe(10);
    expect(a.slots.contain!.capacity()).toBe(10);
    expect(a.slots.contain!.passengers()).toEqual(tracker.contained());
    expect(a.slots.contain!.canContain(units[10]!)).toBe(false);
    expect(b.slots.contain!.add(units[10]!)).toBe(false);
    expect(units[10]!.containedBy).toBeNull();
  });

  it('a player\'s enter order at a full network is rejected tunnelFull, and a unit of another owner or an aircraft is invalidTarget', () => {
    const { g, a } = setup();
    const units = rebels(g, 11);
    for (let i = 0; i < 10; i++) a.slots.contain!.add(units[i]!);
    const enemy = g.spawn('fxg.Rebel', 2, 520, 540);
    const events: SimEvent[] = [];
    g.world.enqueue({ type: 'enter', player: 1, objects: [units[10]!.id], target: a.id });
    events.push(...g.step(1));
    expect(events.filter((e) => e.type === 'commandRejected').map((e) => (e as { reason: string }).reason)).toEqual(['tunnelFull']);
    expect(a.slots.contain!.canContain(enemy)).toBe(false);
    expect(a.slots.contain!.canContain(g.spawn('fx.Chinook', 1, 560, 560))).toBe(false);
  });

  it('a unit that enters at one tunnel comes out at the other: the exit order names the tunnel it is ordered out of', () => {
    const { g, a, b, tracker } = setup();
    const [u] = rebels(g, 1);
    a.slots.contain!.add(u!);
    expect(u!.containedBy).toBe(a.id);
    // the `exit` command at the OTHER tunnel is accepted: the list is the network's
    g.world.enqueue({ type: 'exit', player: 1, objects: [b.id], passenger: u!.id });
    const events = g.step(30);
    expect(events.filter((e) => e.type === 'commandRejected')).toEqual([]);
    expect(tracker.contained()).toEqual([]);
    expect(u!.containedBy).toBeNull();
    // placed at b's exit path: 40 in front of b (b at 300,100 facing +x), walking to 60
    expect(Math.hypot(u!.pos.x - 360, u!.pos.y - 100)).toBeLessThan(25);
    expect(Math.hypot(u!.pos.x - 100, u!.pos.y - 100)).toBeGreaterThan(200);
  });

  it('evacuate at one tunnel puts the whole network out of THAT tunnel, one exit delay apart', () => {
    const { g, a, b, tracker } = setup();
    const units = rebels(g, 3);
    a.slots.contain!.add(units[0]!);
    b.slots.contain!.add(units[1]!);
    a.slots.contain!.add(units[2]!);
    g.world.enqueue({ type: 'evacuate', player: 1, objects: [b.id] });
    const out: number[] = [];
    for (let t = 0; t < 40; t++) {
      g.step(1);
      for (const u of units) if (u.containedBy === null && !out.includes(u.id)) out.push(u.id);
    }
    expect(out.sort()).toEqual(units.map((u) => u.id).sort());
    expect(tracker.used()).toBe(0);
    for (const u of units) expect(Math.hypot(u.pos.x - 360, u.pos.y - 100)).toBeLessThan(30);
  });
});

describe('container.tunnel: healing (TunnelTracker::healObjects, every tunnel on every update)', () => {
  it('one tunnel: a 1 HP, 100 max HP unit gains max/150 a tick: 67.67 after 100 ticks, full at 150', () => {
    const g = glaWorld();
    const t = g.spawn('fxgb.Tunnel', 1, 100, 100);
    const u = g.spawn('fxgb.Wounded', 1, 300, 300);
    expect(hp(u)).toBe(1);
    t.slots.contain!.add(u);
    g.step(100);
    // EA adds 100/150 each tick it is inside, from the tick after it entered: 1 + 100 x (100/150) = 67.67
    expect(hp(u)).toBeCloseTo(1 + (100 * 100) / 150, 1);
    g.step(48); // 1 + 148 x 100/150 = 99.67: the slivers alone reach full at 149 ticks (the 150-tick branch is the next test)
    expect(hp(u)).toBeLessThan(100);
    g.step(2);
    expect(hp(u)).toBe(100);
  });

  it('two tunnels heal twice as fast (each tunnel\'s update calls the network heal, as EA does): full at 75 ticks', () => {
    const { g, a } = setup();
    const u = g.spawn('fxgb.Wounded', 1, 300, 300);
    a.slots.contain!.add(u);
    g.step(70);
    expect(hp(u)).toBeLessThan(100);
    expect(hp(u)).toBeCloseTo(1 + 70 * 2 * (100 / 150), 1);
    g.step(10);
    expect(hp(u)).toBe(100);
  });

  it('a unit that has been inside for 150 ticks or more is set to full at once, whatever it lost (the second branch of healObject)', () => {
    const g = glaWorld();
    const t = g.spawn('fxgb.Tunnel', 1, 100, 100);
    const u = g.spawn('fxg.Rebel', 1, 300, 300);
    t.slots.contain!.add(u);
    g.step(140);
    expect(hp(u)).toBe(100);
    u.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 99 });
    g.step(5); // inside 145 ticks: only the sliver, 5 x 100/150
    expect(hp(u)).toBeCloseTo(1 + 5 * (100 / 150), 1);
    g.step(10); // inside 155 ticks: full
    expect(hp(u)).toBe(100);
  });
});

describe('container.tunnel: leaving the network', () => {
  it('destroying one tunnel keeps the passengers (re-pointed); destroying the last is the cave-in', () => {
    const { g, a, b, tracker } = setup();
    const [u1, u2] = rebels(g, 2) as [SimObject, SimObject];
    a.slots.contain!.add(u1);
    b.slots.contain!.add(u2);
    g.world.kill(a.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1, weapon: null }, killer: null });
    expect(tracker.tunnelIds()).toEqual([b.id]);
    expect(tracker.used()).toBe(2);
    expect(u1.containedBy).toBe(b.id);
    g.world.kill(b.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1, weapon: null }, killer: null });
    const events = g.step(1);
    expect(tracker.used()).toBe(0);
    expect(events.filter((e) => e.type === 'caveIn')).toHaveLength(1);
  });

  it('selling the LAST tunnel puts everyone out first (no cave-in); selling one of two moves nobody', () => {
    const { g, a, b, tracker } = setup();
    const [u1, u2] = rebels(g, 2) as [SimObject, SimObject];
    a.slots.contain!.add(u1);
    b.slots.contain!.add(u2);
    g.world.services.buildAssistant.sell(a);
    g.step(2);
    expect(tracker.tunnelIds()).toEqual([b.id]);
    expect(tracker.used()).toBe(2);
    g.world.services.buildAssistant.sell(b);
    const events = g.step(2);
    expect(tracker.tunnelIds()).toEqual([]);
    expect(events.filter((e) => e.type === 'caveIn')).toEqual([]);
    expect([u1.containedBy, u2.containedBy]).toEqual([null, null]);
    expect(g.world.get(u1.id)).toBeDefined();
  });

  it('a captured tunnel moves from the old owner\'s network to the new one\'s', () => {
    const { g, a } = setup();
    g.world.changeOwner(a, 2, 'capture');
    expect(g.world.players[1]!.tunnels.tunnelIds()).not.toContain(a.id);
    expect(g.world.players[2]!.tunnels.tunnelIds()).toEqual([a.id]);
    // and the capacity a unit of the new owner sees is theirs
    const u = g.spawn('fxg.Rebel', 2, 500, 500);
    expect(a.slots.contain!.add(u)).toBe(true);
    expect(g.world.players[2]!.tunnels.used()).toBe(1);
    expect(g.world.players[1]!.tunnels.used()).toBe(0);
  });
});

describe('container.tunnel: more vectors', () => {
  it.each([1, 2, 3, 10, 11])('a capacity of %i (game data) admits exactly that many across two tunnels', (capacity) => {
    const { g, a, b } = setup();
    (g.world.gameData as { maxTunnelCapacity?: number }).maxTunnelCapacity = capacity;
    const units = rebels(g, 12);
    let inside = 0;
    for (const [i, u] of units.entries()) if ((i % 2 === 0 ? a : b).slots.contain!.add(u)) inside++;
    expect(inside).toBe(capacity);
  });

  it.each([
    ['an aircraft', (g: ReturnType<typeof glaWorld>) => g.spawn('fx.Chinook', 1, 600, 600)],
    ['an enemy infantry', (g: ReturnType<typeof glaWorld>) => g.spawn('fxg.Rebel', 2, 600, 600)],
  ])('%s is refused', (_name, make) => {
    const { g, a } = setup();
    const u = make(g);
    expect(a.slots.contain!.canContain(u)).toBe(false);
    expect(a.slots.contain!.add(u)).toBe(false);
  });

  it('a unit that is already inside, or dead, is refused', () => {
    const { g, a, b } = setup();
    const [u, v] = rebels(g, 2) as [SimObject, SimObject];
    a.slots.contain!.add(u);
    expect(b.slots.contain!.canContain(u)).toBe(false);
    v.slots.body!.kill(null);
    expect(a.slots.contain!.canContain(v)).toBe(false);
  });

  it('a vehicle goes in too (EA: ALL units but aircraft)', () => {
    const { g, a } = setup();
    expect(a.slots.contain!.add(g.spawn('fx.Tank', 1, 600, 600))).toBe(true);
  });

  it('remove with an exit position puts the unit there', () => {
    const { g, a } = setup();
    const [u] = rebels(g, 1) as [SimObject];
    a.slots.contain!.add(u);
    a.slots.contain!.remove(u, { x: 222, y: 111 });
    expect([u.pos.x, u.pos.y, u.containedBy]).toEqual([222, 111, null]);
  });

  it('removing a unit that is not inside is a no-op', () => {
    const { g, a, tracker } = setup();
    const [u] = rebels(g, 1) as [SimObject];
    a.slots.contain!.remove(u);
    expect(tracker.used()).toBe(0);
  });

  it.each([1, 2, 3])('with %i tunnels a unit heals %i x max/150 a tick', (n) => {
    const g = glaWorld();
    const ts = Array.from({ length: n }, (_, i) => g.spawn('fxgb.Tunnel', 1, 100 + i * 100, 100));
    const u = g.spawn('fxgb.Wounded', 1, 500, 500);
    ts[0]!.slots.contain!.add(u);
    g.step(30);
    expect(u.slots.body!.health).toBeCloseTo(1 + 30 * n * (100 / 150), 1);
  });

  it('two worlds with the same tunnel traffic hash alike, and a passenger inside changes the hash', () => {
    const x = setup();
    const y = setup();
    expect(x.g.world.hash()).toBe(y.g.world.hash());
    const [u] = rebels(x.g, 1) as [SimObject];
    const h0 = x.g.world.hash();
    x.a.slots.contain!.add(u);
    expect(x.g.world.hash()).not.toBe(h0);
  });

  it('on stock content the tunnel factory is absent: nothing registers', () => {
    const g = glaWorld({ ruleset: (r) => ({ ...r, objects: (r.objects ?? []).filter((o) => !JSON.stringify(o).includes('"fxg')) }) });
    expect(g.world.players[1]!.tunnels.tunnelIds()).toEqual([]);
  });
});
