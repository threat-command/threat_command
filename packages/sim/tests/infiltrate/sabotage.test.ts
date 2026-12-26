// The seven sabotage collides (docs/components/sabotage.md, plan 5.7, mutation 20). Arithmetic (fixture, the stock numbers): power plant 30,000 ms = 900 ticks; supply centre 1,000 cash;
// military factory 30,000 ms = 900 ticks; Internet Center 15,000 ms = 450 ticks; the command centre's power reloads in 3,000 ms = 90 ticks, the superweapon's in 4,500 ms = 135.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { disabledBit } from '@threat-command/packs/sim';
import { hasStatus } from '../../src/core/status';
import { cWorld } from '../fixtures/glaCWorld';

type W = ReturnType<typeof cWorld>;
const sabotage = (w: W, who: SimObject, target: SimObject, player = 1) =>
  w.world.enqueue({ type: 'enterAndCollide', player, objects: [who.id], target: target.id, kind: 'sabotage' });
const has = (o: SimObject, type: 'sabotaged' | 'hacked'): boolean => ((o.disabled[0] ?? 0) & (1 << disabledBit(type))) !== 0;
const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed');
const sabotaged = (events: readonly { type: string }[]) => events.filter((e) => e.type === 'sabotaged') as unknown as { target: number; by: number; building: string; until: number }[];

/** A Saboteur of GLA 80 away from the target, ordered in; returns the tick of the contact. */
function strike(w: W, target: SimObject, owner = 1) {
  const sab = w.spawn('fxgc.Saboteur', owner, target.pos.x - 90, target.pos.y);
  sabotage(w, sab, target, owner);
  const events = w.until(() => gone(sab), 400);
  return { sab, events, at: w.world.tick };
}

describe('power plant', () => {
  it('the owner has no power for 900 ticks from the contact, then it comes back; the Saboteur is used up', () => {
    const w = cWorld();
    const plant = w.spawn('fxgc.Plant', 2, 600, 600);
    const radio = w.spawn('fxg.Radio', 2, 700, 600);
    w.step(3);
    expect(w.world.services.economy.supplyRatio(2)).toBeGreaterThan(0);
    expect(has(radio, 'sabotaged')).toBe(false);
    const { sab, events, at } = strike(w, plant);
    expect(gone(sab)).toBe(true);
    expect(sabotaged(events)).toEqual([expect.objectContaining({ target: plant.id, by: sab.id, building: 'powerPlant', until: at + 900 })]);
    expect(w.world.services.economy.supplyRatio(2)).toBe(0);
    expect(w.world.players[2]?.brownOut).toBe(true);
    w.step(890);
    expect(w.world.players[2]?.brownOut).toBe(true);
    w.step(20);
    expect(w.world.players[2]?.brownOut).toBe(false);
    expect(w.world.services.economy.supplyRatio(2)).toBeGreaterThan(0);
  });
});

describe('supply centre (mutation 20: stealing from the wrong player)', () => {
  it('1,000 moves from the victim to the Saboteur\'s owner', () => {
    const w = cWorld({ money: 5000 });
    const depot = w.spawn('fxgc.Depot', 2, 600, 600);
    const before = [w.world.players[1]?.money, w.world.players[2]?.money, w.world.players[3]?.money];
    const { events } = strike(w, depot);
    expect(w.world.players[1]?.money).toBe((before[0] as number) + 1000);
    expect(w.world.players[2]?.money).toBe((before[1] as number) - 1000);
    expect(w.world.players[3]?.money).toBe(before[2]);
    expect(sabotaged(events)).toEqual([expect.objectContaining({ target: depot.id, building: 'supplyCenter' })]);
  });
  it('a victim with less than 1,000 loses what it has', () => {
    const w = cWorld({ money: 5000 });
    const depot = w.spawn('fxgc.Depot', 2, 600, 600);
    w.world.enqueue({ type: 'debug.giveMoney', player: 2, to: 2, amount: -4600 });
    w.step(2);
    const have = w.world.players[2]?.money as number;
    expect(have).toBeLessThan(1000);
    const mine = w.world.players[1]?.money as number;
    strike(w, depot);
    expect(w.world.players[2]?.money).toBe(0);
    expect(w.world.players[1]?.money).toBe(mine + have);
  });
});

describe('military factories', () => {
  it('a barracks and a war factory are paused for 900 ticks: the queue does not advance, then it does', () => {
    for (const template of ['fxgc.Barracks', 'fxgc.Factory']) {
      const w = cWorld();
      if (template === 'fxgc.Factory') w.spawn('fx.WarFactory', 2, 900, 900); // the tank's prerequisite is a war factory by its stock id
      const factory = w.spawn(template, 2, 600, 600);
      const unit = template === 'fxgc.Barracks' ? 'fx.Ranger' : 'fx.Tank';
      w.world.enqueue({ type: 'train', player: 2, objects: [factory.id], template: unit });
      w.step(10);
      const { events, at } = strike(w, factory);
      expect(sabotaged(events)).toEqual([expect.objectContaining({ target: factory.id, building: 'militaryFactory', until: at + 900 })]);
      expect(has(factory, 'sabotaged')).toBe(true);
      const stalled = factory.slots.production?.entries()[0]?.percent ?? 0;
      w.step(600);
      expect(factory.slots.production?.entries()[0]?.percent ?? 0).toBe(stalled);
      expect(stalled).toBeGreaterThan(0); // it was under way when it was hit
      w.step(310);
      expect(has(factory, 'sabotaged')).toBe(false);
      const after = w.step(700);
      expect(after.filter((e) => e.type === 'unitProduced')).toHaveLength(1); // and finishes once it is released
    }
  });
});

describe('command centre and superweapon: the powers recharge from scratch', () => {
  it('a command centre\'s power that was ready is not ready for 90 ticks', () => {
    const w = cWorld();
    const hq = w.spawn('fxgc.Hq', 2, 600, 600);
    w.step(5);
    const slot = w.world.powers.slotsOf(hq)[0];
    expect(slot?.isReady()).toBe(true);
    const { events, at } = strike(w, hq);
    expect(slot?.isReady()).toBe(false);
    expect(slot?.readyTick()).toBe(at + 90);
    expect(sabotaged(events)).toEqual([expect.objectContaining({ target: hq.id, building: 'commandCenter' })]);
    w.step(100);
    expect(slot?.isReady()).toBe(true);
  });
  it('a superweapon\'s power (a strategy centre too) recharges its full 135 ticks', () => {
    const w = cWorld();
    const silo = w.spawn('fxgc.Silo', 2, 600, 600);
    w.step(5);
    const slot = w.world.powers.slotsOf(silo)[0];
    const { events, at } = strike(w, silo);
    expect(slot?.readyTick()).toBe(at + 135);
    expect(sabotaged(events)).toEqual([expect.objectContaining({ target: silo.id, building: 'superweapon' })]);
  });
});

describe('Internet Center', () => {
  it('is disabled for 450 ticks and so are the hackers inside', () => {
    const w = cWorld();
    const net = w.spawn('fxgc.Net', 2, 600, 600);
    const hacker = w.spawn('fx.Ranger', 2, 560, 600);
    w.world.enqueue({ type: 'enter', player: 2, objects: [hacker.id], target: net.id });
    w.until(() => hacker.containedBy === net.id, 200);
    expect(hacker.containedBy).toBe(net.id);
    const { events, at } = strike(w, net);
    expect(sabotaged(events)).toEqual([expect.objectContaining({ target: net.id, building: 'internetCenter', until: at + 450 })]);
    expect(has(net, 'sabotaged')).toBe(true);
    expect(has(hacker, 'hacked')).toBe(true);
    w.step(440);
    expect(has(net, 'sabotaged')).toBe(true);
    w.step(20);
    expect(has(net, 'sabotaged')).toBe(false);
    expect(has(hacker, 'hacked')).toBe(false);
  });
});

describe('fake building', () => {
  it('is destroyed outright (its full health in unresistable damage)', () => {
    const w = cWorld();
    const fake = w.spawn('fxgc.Fake', 2, 600, 600);
    const { events } = strike(w, fake);
    w.step(3);
    expect(gone(fake)).toBe(true);
    expect(sabotaged(events)).toEqual([expect.objectContaining({ target: fake.id, building: 'fakeBuilding' })]);
  });
});

describe('what a Saboteur refuses', () => {
  const refuses = (make: (w: W) => SimObject) => {
    const w = cWorld();
    const target = make(w);
    const sab = w.spawn('fxgc.Saboteur', 1, target.pos.x - 90, target.pos.y);
    sabotage(w, sab, target);
    const events = w.step(300);
    return { sab, target, events };
  };
  it('a building that is none of the seven', () => {
    const { sab, events } = refuses((w) => w.spawn('fxgc.Wall', 2, 600, 600));
    expect(gone(sab)).toBe(false);
    expect(events.filter((e) => e.type === 'commandRejected')).toHaveLength(1);
    expect(sabotaged(events)).toHaveLength(0);
  });
  it('its own, an ally\'s and a civilian\'s building of a type it serves', () => {
    for (const owner of [1, 4, 5]) {
      const { sab, events } = refuses((w) => w.spawn('fxgc.Plant', owner, 600, 600));
      expect(gone(sab)).toBe(false);
      expect(sabotaged(events)).toHaveLength(0);
    }
  });
  it('a vehicle', () => {
    const { sab, events } = refuses((w) => w.spawn('fxgc.Jeep', 2, 600, 600));
    expect(gone(sab)).toBe(false);
    expect(sabotaged(events)).toHaveLength(0);
  });
  it('a building under construction', () => {
    const w = cWorld();
    const plant = w.world.create('fxgc.Plant', 2, { x: 600, y: 600, z: 0 }, 0, { underConstruction: true });
    const sab = w.spawn('fxgc.Saboteur', 1, 510, 600);
    sabotage(w, sab, plant);
    const events = w.step(200);
    expect(sabotaged(events)).toHaveLength(0);
  });
});
