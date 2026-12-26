// A new Supply Stash spawns one free worker and forces it into "wanting" (EA SupplyCenterProductionExitUpdate.cpp:135, SpawnBehavior one-shot): it gathers by itself, with no order.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { stepOutOfProducer, workerStatusOf } from '../../src/ai/worker';
import { glaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const workers = (objs: readonly SimObject[], owner = 1): SimObject[] => objs.filter((o) => o.template.id === 'fxg.WorkerA' && o.owner === owner && (o.status[0]! & 1) === 0);

describe('Supply Stash free worker', () => {
  it('a finished stash makes exactly one worker', () => {
    const g = glaAWorld();
    g.spawn('fxg.StashA', 1, 200, 200);
    g.step(100);
    expect(workers(g.world.objects())).toHaveLength(1);
    g.step(900);
    expect(workers(g.world.objects())).toHaveLength(1); // the one-shot spawn does not make another
  });

  it('the worker leaves at the exit\'s create point (0, 40) of the stash and is the stash\'s product', () => {
    const g = glaAWorld();
    const stash = g.spawn('fxg.StashA', 1, 200, 200);
    g.step(20);
    const w = workers(g.world.objects())[0]!;
    expect(w.producer).toBe(stash.id);
    expect(Math.abs(w.pos.x - 200)).toBeLessThan(10);
    expect(w.pos.y).toBeGreaterThan(235);
  });

  it('with a supply source in reach it gathers with no order: a box within 500 ticks and a delivery of 75 after it', () => {
    const g = glaAWorld({ money: 0 });
    g.spawn('fx.SupplyDock', 0, 500, 200);
    g.spawn('fxg.StashA', 1, 200, 200);
    g.step(1500);
    expect(of(g.log, 'boxGained').length).toBeGreaterThan(0);
    expect(of(g.log, 'boxGained')[0]!.tick).toBeLessThan(500);
    expect(of(g.log, 'supplyDelivered').length).toBeGreaterThan(0);
    expect(of(g.log, 'supplyDelivered')[0]!.amount).toBe(75);
    expect(g.world.players[1]!.money).toBeGreaterThanOrEqual(75);
  });

  it('it is forced into wanting when it leaves (the master machine enters the supply brain at once), walks off its exit path, uses the force up (one try per force) and docks', () => {
    const g = glaAWorld();
    g.spawn('fx.SupplyDock', 0, 500, 200);
    g.spawn('fxg.StashA', 1, 200, 200);
    let forcedTicks = 0;
    let sawTruck = false;
    let ferrying = false;
    for (let i = 0; i < 150; i++) {
      g.step(1);
      const w = workers(g.world.objects())[0];
      if (w === undefined) continue;
      const s = workerStatusOf(w)!;
      if (s.forcedIntoWanting) forcedTicks++;
      if (s.master === 'supplyTruck') sawTruck = true;
      if (s.ferryingSupplies) ferrying = true;
    }
    expect(sawTruck).toBe(true);
    expect(forcedTicks).toBeGreaterThan(0); // held until its exit walk is over
    expect(forcedTicks).toBeLessThan(80); // then consumed
    expect(ferrying).toBe(true);
  });

  it('two stashes make two workers; a stash of the enemy makes the enemy\'s', () => {
    const g = glaAWorld();
    g.spawn('fxg.StashA', 1, 200, 200);
    g.spawn('fxg.StashA', 1, 600, 600);
    g.spawn('fxg.StashA', 2, 900, 900);
    g.step(100);
    expect(workers(g.world.objects(), 1)).toHaveLength(2);
    expect(workers(g.world.objects(), 2)).toHaveLength(1);
  });

  it('a stash under construction makes none until it is finished', () => {
    const g = glaAWorld({ money: 2000 });
    const w0 = g.spawn('fxg.WorkerA', 1, 100, 200);
    g.world.enqueue({ type: 'build', player: 1, objects: [w0.id], template: 'fxg.StashA', pos: { x: 180, y: 200 }, yaw: 0 });
    g.step(300);
    expect(workers(g.world.objects())).toHaveLength(1); // only the builder
    g.step(500);
    expect(of(g.log, 'constructionCompleted')).toHaveLength(1);
    g.step(100);
    expect(workers(g.world.objects())).toHaveLength(2);
  });

  it('with nothing to gather from, the free worker regroups near the stash and stays alive', () => {
    const g = glaAWorld();
    const stash = g.spawn('fxg.StashA', 1, 200, 200);
    g.step(600);
    const w = workers(g.world.objects())[0]!;
    expect(Math.hypot(w.pos.x - stash.pos.x, w.pos.y - stash.pos.y)).toBeLessThan(200);
    expect(of(g.log, 'boxGained')).toHaveLength(0);
  });
});

describe('worker supply-truck slot (read by the GLA AI)', () => {
  it('reports forced wanting right after the stash makes it, and ferrying once it heads for a source', () => {
    const g = glaAWorld();
    g.spawn('fx.SupplyDock', 0, 500, 200);
    g.spawn('fxg.StashA', 1, 200, 200);
    g.step(2);
    const slot = workers(g.world.objects())[0]!.slots.supplyTruck!;
    expect(slot.isForcedIntoWantingState()).toBe(true);
    let ferried = false;
    for (let i = 0; i < 100 && !ferried; i++) {
      g.step(1);
      ferried = workers(g.world.objects())[0]!.slots.supplyTruck!.isCurrentlyFerryingSupplies();
    }
    expect(ferried).toBe(true);
  });
});

describe('stepOutOfProducer', () => {
  it('moves a unit standing inside its producer\'s footprint just outside it, and returns true', () => {
    const g = glaAWorld();
    const stash = g.spawn('fxg.StashA', 1, 200, 200);
    const w = g.spawn('fxg.WorkerA', 1, 200, 200);
    w.producer = stash.id;
    expect(stepOutOfProducer(g.world, w)).toBe(true);
    expect(Math.hypot(w.pos.x - 200, w.pos.y - 200)).toBeGreaterThan(Math.max(stash.geometry.majorRadius, stash.geometry.minorRadius)); // clear of the box
    expect(Math.hypot(w.pos.x - 200, w.pos.y - 200)).toBeLessThan(120);
  });

  it('leaves a unit that is already outside, or has no producer, where it is, and returns false', () => {
    const g = glaAWorld();
    const stash = g.spawn('fxg.StashA', 1, 200, 200);
    const out = g.spawn('fxg.WorkerA', 1, 300, 200);
    out.producer = stash.id;
    expect(stepOutOfProducer(g.world, out)).toBe(false);
    expect(out.pos.x).toBe(300);
    const free = g.spawn('fxg.WorkerA', 1, 200, 200);
    expect(stepOutOfProducer(g.world, free)).toBe(false);
    expect(free.pos.x).toBe(200);
  });
});
