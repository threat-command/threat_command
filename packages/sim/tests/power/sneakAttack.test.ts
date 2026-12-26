// The Sneak Attack (EA `GUI_COMMAND_SPECIAL_POWER_CONSTRUCT`, OCL_CreateSneakAttackTunnelStart): the phase 0 `specialPowerConstruct` command places the start object with the REAL `power.spawn`
// (createAtLocation) instead of the phase 0 stand-in; the start object lives 5000 ms = 150 ticks (`lifetime`), then `death.spawn` makes the tunnel, which joins the player's network.
// Literal vectors: fixture:glaA fxg.SneakCC / fxg.SneakStart (5000 ms) / fxg.SneakNet (the stand-in tunnel module), reload 3000 ms = 90 ticks.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const live = (g: GlaAWorld, template: string): SimObject[] => g.world.objects().filter((o) => o.template.id === template && ((o.status[0] ?? 0) & 1) === 0);

function setup() {
  const g = glaAWorld();
  const cc = g.spawn('fxg.SneakCC', 1, 100, 100);
  g.step(95); // a new power module recharges first: 3000 ms = 90 ticks
  return { g, cc };
}
const place = (g: GlaAWorld, cc: SimObject, x: number, y: number, yaw = 0): void =>
  g.world.enqueue({ type: 'specialPowerConstruct', player: 1, objects: [cc.id], power: 'fxg.PowerSneakA', pos: { x, y }, yaw });

describe('Sneak Attack: placement', () => {
  it('a legal spot gets the start object, the player\'s, at that place and heading; the power is used (`specialPowerFired`)', () => {
    const { g, cc } = setup();
    place(g, cc, 200, 150, 1.2);
    g.step(2);
    const start = live(g, 'fxg.SneakStart');
    expect(start).toHaveLength(1);
    expect([start[0]!.pos.x, start[0]!.pos.y, start[0]!.yaw, start[0]!.owner]).toEqual([200, 150, 1.2, 1]);
    expect(of(g.log, 'specialPowerFired')).toEqual([expect.objectContaining({ power: 'fxg.PowerSneakA', player: 1, source: cc.id })]);
  });

  it('on top of a structure it is refused `illegalLocation` and nothing is made or used up', () => {
    const { g, cc } = setup();
    g.spawn('fxg.Trapped', 2, 200, 150);
    place(g, cc, 210, 160);
    g.step(2);
    expect(live(g, 'fxg.SneakStart')).toHaveLength(0);
    expect(of(g.log, 'commandRejected').some((e) => e.reason === 'illegalLocation')).toBe(true);
    place(g, cc, 260, 200);
    g.step(2);
    expect(live(g, 'fxg.SneakStart')).toHaveLength(1); // the power is still ready
  });

  it('before the power is ready it is refused `notReady`; right after use it is not ready again until 90 ticks', () => {
    const g = glaAWorld();
    const cc = g.spawn('fxg.SneakCC', 1, 100, 100);
    g.step(5);
    place(g, cc, 200, 150);
    g.step(2);
    expect(of(g.log, 'commandRejected').some((e) => e.reason === 'notReady')).toBe(true);
    g.step(100);
    place(g, cc, 200, 150);
    g.step(2);
    expect(live(g, 'fxg.SneakStart')).toHaveLength(1);
    place(g, cc, 260, 200);
    g.step(2);
    expect(of(g.log, 'commandRejected').filter((e) => e.reason === 'notReady')).toHaveLength(2);
  });

  it('another player\'s command center is not his to use: `notOwner`', () => {
    const { g, cc } = setup();
    g.world.enqueue({ type: 'specialPowerConstruct', player: 2, objects: [cc.id], power: 'fxg.PowerSneakA', pos: { x: 500, y: 150 }, yaw: 0 });
    g.step(2);
    expect(live(g, 'fxg.SneakStart')).toHaveLength(0);
  });
});

describe('Sneak Attack: the start object becomes the tunnel', () => {
  it('lives 150 ticks (5000 ms), then the tunnel stands where it was, the player\'s, and the start object is gone', () => {
    const { g, cc } = setup();
    place(g, cc, 200, 150, 0.4);
    g.step(1);
    const made = g.world.tick;
    const start = live(g, 'fxg.SneakStart')[0]!;
    g.step(148);
    expect(live(g, 'fxg.SneakStart')).toHaveLength(1);
    expect(live(g, 'fxg.SneakNet')).toHaveLength(0);
    g.step(4);
    expect(live(g, 'fxg.SneakStart')).toHaveLength(0);
    const net = live(g, 'fxg.SneakNet');
    expect(net).toHaveLength(1);
    expect([net[0]!.pos.x, net[0]!.pos.y, net[0]!.owner]).toEqual([200, 150, 1]);
    const born = of(g.log, 'objectCreated').find((e) => e.template === 'fxg.SneakNet')!;
    expect(born.tick - made).toBeGreaterThanOrEqual(149);
    expect(born.tick - made).toBeLessThanOrEqual(152);
    expect(g.world.get(start.id)).toBeUndefined();
  });

  it('the tunnel joins the player\'s network (the stand-in tunnel module registers it with the tracker); the enemy\'s network is untouched', () => {
    const { g, cc } = setup();
    expect(g.world.players[1]!.tunnels.tunnelIds()).toHaveLength(0);
    place(g, cc, 200, 150);
    g.step(160);
    const net = live(g, 'fxg.SneakNet')[0]!;
    expect(g.world.players[1]!.tunnels.tunnelIds()).toEqual([net.id]);
    expect(g.world.players[2]!.tunnels.tunnelIds()).toHaveLength(0);
  });

  it('a second tunnel from the next use shares the network: two tunnels, one capacity', () => {
    const { g, cc } = setup();
    place(g, cc, 200, 150);
    g.step(160);
    place(g, cc, 150, 230);
    g.step(160);
    expect(g.world.players[1]!.tunnels.tunnelIds()).toHaveLength(2);
    expect(g.world.players[1]!.tunnels.capacity()).toBe(10);
  });

  it('the tunnel outlives the command center that placed it', () => {
    const { g, cc } = setup();
    place(g, cc, 200, 150);
    g.step(5);
    g.world.damage(cc.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    g.step(160);
    expect(live(g, 'fxg.SneakNet')).toHaveLength(1);
  });

  it('a start object destroyed before its time still leaves the tunnel (EA death.spawn on any death)', () => {
    const { g, cc } = setup();
    place(g, cc, 200, 150);
    g.step(20);
    const start = live(g, 'fxg.SneakStart')[0]!;
    g.world.damage(start.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    g.step(5);
    expect(live(g, 'fxg.SneakNet')).toHaveLength(1);
  });
});
