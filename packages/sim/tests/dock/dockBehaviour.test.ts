// The docker's behaviour (WP-B; EA AIDock.cpp): approach, wait, advance, enter, dock, process, exit, and the `dock` command.

import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { bWorld } from '../fixtures/baseBWorld';
import type { BWorld } from '../fixtures/baseBWorld';

const kinds = (b: BWorld, ...types: SimEvent['type'][]): { tick: number; type: string }[] =>
  b.events.filter((e) => types.includes(e.type)).map((e) => ({ tick: e.tick, type: e.type }));

describe('docking at a warehouse', () => {
  it('one truck: docked, four boxes 30 ticks apart (the 1000 ms action delay), undocked; the stock falls by four', () => {
    const b = bWorld({ cells: [140, 80] });
    const dock = b.place('fx.BDock', 1, 600, 400);
    const truck = b.place('fx.BTruck', 1, 260, 400);
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: dock.id });
    b.run(500);
    const seq = kinds(b, 'docked', 'boxGained', 'undocked');
    expect(seq.map((e) => e.type)).toEqual(['docked', 'boxGained', 'boxGained', 'boxGained', 'boxGained', 'undocked']);
    const gains = seq.filter((e) => e.type === 'boxGained').map((e) => e.tick);
    expect(gains.slice(1).map((t, i) => t - (gains[i] as number))).toEqual([30, 30, 30]); // mutation 16: all boxes at once
    // the first box is one action delay after the truck is at the dock point; the fifth action finds the truck full and ends the dock
    const done = seq[5] as { tick: number };
    expect(done.tick - (gains[3] as number)).toBe(30);
    expect(dock.slots.dock?.boxesStored?.()).toBe(396);
    expect(truck.slots.supplyTruck?.boxes()).toBe(4);
  });

  it('two trucks, one dynamic dock: the second waits at its slot and enters only after the first has left', () => {
    const b = bWorld({ cells: [140, 80] });
    const dock = b.place('fx.BDock', 1, 600, 400);
    const t1 = b.place('fx.BTruck', 1, 260, 400);
    const t2 = b.place('fx.BTruck', 1, 260, 460);
    b.world.enqueue({ type: 'dock', player: 1, objects: [t1.id, t2.id], target: dock.id });
    b.run(900);
    const events = b.events.filter((e) => e.type === 'docked' || e.type === 'undocked') as Extract<SimEvent, { type: 'docked' | 'undocked' }>[];
    // never two inside at once: docked / undocked strictly alternate
    expect(events.map((e) => e.type)).toEqual(['docked', 'undocked', 'docked', 'undocked']);
    expect(events[0]?.docker).not.toBe(events[2]?.docker);
    expect(dock.slots.dock?.boxesStored?.()).toBe(392);
    expect(t1.slots.supplyTruck?.boxes()).toBe(4);
    expect(t2.slots.supplyTruck?.boxes()).toBe(4);
  });

  it('an order that interrupts a queued docker releases its slot', () => {
    const b = bWorld({ cells: [140, 80] });
    const dock = b.place('fx.BDock', 1, 600, 400);
    const t1 = b.place('fx.BTruck', 1, 260, 400);
    const t2 = b.place('fx.BTruck', 1, 260, 460);
    const t3 = b.place('fx.BTruck', 1, 260, 520);
    b.world.enqueue({ type: 'dock', player: 1, objects: [t1.id, t2.id, t3.id], target: dock.id });
    b.run(100);
    b.world.enqueue({ type: 'move', player: 1, objects: [t1.id], to: { x: 100, y: 700 } });
    b.run(900);
    // t1 never gets any: the other two do
    expect(t1.slots.supplyTruck?.boxes()).toBe(0);
    expect(t2.slots.supplyTruck?.boxes()).toBe(4);
    expect(t3.slots.supplyTruck?.boxes()).toBe(4);
    expect(b.events.filter((e) => e.type === 'docked').length).toBe(2);
  });

  it('a dock that disappears while the truck is on its way ends the behaviour; the truck goes idle', () => {
    const b = bWorld({ cells: [140, 80] });
    const dock = b.place('fx.BDock', 1, 600, 400);
    const truck = b.place('fx.BTruck', 1, 260, 400);
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: dock.id });
    b.run(60);
    expect(truck.slots.ai?.stateName()).toBe('behaviour.dock');
    b.world.destroy(dock.id);
    b.run(10);
    expect(truck.slots.ai?.stateName()).not.toBe('behaviour.dock');
  });
});

describe('docking at a repair dock', () => {
  it('a damaged vehicle drives in, is healed over 300 ticks, and drives out', () => {
    const b = bWorld({ cells: [140, 80] });
    const bay = b.place('fx.RepairBay', 1, 600, 400);
    const tank = b.place('fx.Wrecked', 1, 300, 400);
    tank.slots.body?.changeHealth(-200);
    b.world.enqueue({ type: 'dock', player: 1, objects: [tank.id], target: bay.id });
    b.run(900);
    expect(tank.slots.body?.health).toBeCloseTo(300, 0);
    expect(kinds(b, 'docked', 'undocked').map((e) => e.type)).toEqual(['docked', 'undocked']);
    expect(tank.slots.ai?.stateName()).toBe('idle');
  });

  it('an undamaged vehicle is not sent to the repair dock', () => {
    const b = bWorld();
    const bay = b.place('fx.RepairBay', 1, 600, 400);
    const tank = b.place('fx.Wrecked', 1, 300, 400);
    b.world.enqueue({ type: 'dock', player: 1, objects: [tank.id], target: bay.id });
    b.run(3);
    expect(b.of('commandRejected').map((e) => e.reason)).toEqual(['invalidTarget']);
  });
});

describe('the dock command', () => {
  const refused = (b: BWorld, who: SimObject, target: SimObject): boolean => {
    b.events.length = 0;
    b.world.enqueue({ type: 'dock', player: 1, objects: [who.id], target: target.id });
    b.run(2);
    return b.of('commandRejected').some((e) => e.reason === 'invalidTarget');
  };

  it('refuses what a truck cannot use: an empty warehouse, a center with nothing to unload, an enemy warehouse, an ally\'s center, a non-dock', () => {
    const b = bWorld();
    const truck = b.place('fx.BTruck', 1, 300, 300);
    const empty = b.place('fx.BDock', 1, 600, 300);
    empty.slots.dock?.setBoxes?.(0);
    const own = b.place('fx.BChinaCenter', 1, 600, 500);
    const enemyDock = b.place('fx.BDock', 2, 900, 300);
    const enemyCenter = b.place('fx.BChinaCenter', 2, 900, 600);
    const hut = b.place('fx.Hut', 1, 300, 600);
    expect(refused(b, truck, empty)).toBe(true);
    expect(refused(b, truck, own)).toBe(true); // boxes 0: nothing to deliver
    expect(refused(b, truck, enemyDock)).toBe(true); // the dock belongs to the enemy, who has boxes: enemies refuse
    expect(refused(b, truck, enemyCenter)).toBe(true);
    expect(refused(b, truck, hut)).toBe(true);
    truck.slots.supplyTruck?.setBoxes(2);
    expect(refused(b, truck, own)).toBe(false); // loaded: its own center is fine
    expect(refused(b, truck, enemyCenter)).toBe(true); // a center of another player never
  });

  it('a computer player\'s dock order is EA\'s `aiDock`, which asks nothing of `canDockAt`: an empty truck can be sent back to its supply centre (the player\'s order is refused)', () => {
    const b = bWorld({ cells: [140, 80] });
    const truck = b.place('fx.BTruck', 1, 300, 400);
    const center = b.place('fx.BChinaCenter', 1, 600, 400);
    b.events.length = 0;
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: center.id });
    b.run(2);
    expect(b.of('commandRejected').some((e) => e.reason === 'invalidTarget')).toBe(true);
    expect(truck.slots.ai?.stateName()).toBe('idle');
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: center.id }, 'ai');
    b.run(2);
    expect(truck.slots.ai?.stateName()).toBe('behaviour.dock');
    expect(truck.slots.supplyTruck?.preferredDock).toBe(center.id);
  });

  it('a player order makes that dock the truck\'s preferred one (EA privateDock)', () => {
    const b = bWorld();
    const truck = b.place('fx.BTruck', 1, 300, 300);
    const far = b.place('fx.BDock', 1, 900, 300);
    b.place('fx.BDock', 1, 500, 300); // nearer
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: far.id });
    b.run(2);
    expect(truck.slots.supplyTruck?.preferredDock).toBe(far.id);
    expect(b.world.services.resources.bestWarehouse(truck)?.id).toBe(far.id);
  });

  it('a stop order from the player takes a truck off autopilot: it does not go gathering on its own afterwards', () => {
    const b = bWorld({ cells: [140, 80] });
    const center = b.place('fx.BChinaCenter', 1, 200, 400);
    const dock = b.place('fx.BDock', 1, 600, 400);
    void center;
    const truck = b.place('fx.BTruck', 1, 260, 400);
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: dock.id });
    b.run(60);
    b.world.enqueue({ type: 'stop', player: 1, objects: [truck.id] });
    b.run(600);
    expect(truck.slots.ai?.stateName()).toBe('idle');
    expect(b.events.filter((e) => e.type === 'docked').length).toBe(0);
  });
});
