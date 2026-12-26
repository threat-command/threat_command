// `ai.worker` (EA WorkerAIUpdate): one object that is both dozer and supply gatherer. Literal vectors: fixture:glaA (Bored 5000 ms = 150 ticks, MaxBoxes 1, delays 150 ms = 5 ticks, boost 8, Barracks
// 10 s = 300 frames, which GLA's literal 0/0 energy rule (decision G-S1) doubles to 600), `valuePerSupplyBox` 75.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { workerStatusOf } from '../../src/ai/worker';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const alive = (g: GlaAWorld, id: string): SimObject[] => g.world.objects().filter((o) => o.template.id === id && o.status[0] !== undefined && (o.status[0] & 1) === 0);

function buildOrder(g: GlaAWorld, worker: SimObject, template: string, x: number, y: number): void {
  g.world.enqueue({ type: 'build', player: 1, objects: [worker.id], template, pos: { x, y }, yaw: 0 });
}

describe('ai.worker as a dozer', () => {
  it('builds a Barracks from the ordinary build command; 10 s x 30 x 2 (the literal no-power rate, G-S1) = 600 ticks from the first work tick to the last', () => {
    const g = glaAWorld();
    const w = g.spawn('fxg.WorkerA', 1, 200, 300);
    buildOrder(g, w, 'fxg.BarracksV', 300, 300);
    g.step(900);
    const began = of(g.log, 'constructionBegan')[0]!;
    const done = of(g.log, 'constructionCompleted')[0]!;
    expect(done.tick - began.tick).toBe(600);
    expect(of(g.log, 'constructionPlaced')).toHaveLength(1);
    expect(g.world.get(done.id)?.template.id).toBe('fxg.BarracksV');
  });

  it('charges the cost for a player\'s build (600), unlike a reconstruction', () => {
    const g = glaAWorld({ money: 1000 });
    const w = g.spawn('fxg.WorkerA', 1, 200, 300);
    buildOrder(g, w, 'fxg.BarracksV', 300, 300);
    g.step(2);
    expect(g.world.players[1]!.money).toBe(400);
  });

  it('the dozer slot reports the task: build while it works, none afterwards', () => {
    const g = glaAWorld();
    const w = g.spawn('fxg.WorkerA', 1, 200, 300);
    expect(w.slots.dozer?.task()).toBe('none');
    buildOrder(g, w, 'fxg.BarracksV', 300, 300);
    g.step(100);
    expect(w.slots.dozer?.task()).toBe('build');
    expect(workerStatusOf(w)?.dozerTask).toBe('build');
    g.step(800);
    expect(w.slots.dozer?.task()).toBe('none');
  });

  it('a move order from the player cancels the build task (EA aiDoCommand default branch); the site is left unfinished', () => {
    const g = glaAWorld();
    const w = g.spawn('fxg.WorkerA', 1, 200, 300);
    buildOrder(g, w, 'fxg.BarracksV', 300, 300);
    g.step(100);
    expect(w.slots.dozer?.task()).toBe('build');
    g.world.enqueue({ type: 'move', player: 1, objects: [w.id], to: { x: 100, y: 100 } });
    g.step(60);
    expect(w.slots.dozer?.task()).toBe('none');
    g.step(800);
    expect(of(g.log, 'constructionCompleted')).toHaveLength(0);
  });

  it('a second worker resumes the unfinished site (the `resumeBuild` command) and finishes it', () => {
    const g = glaAWorld();
    const a = g.spawn('fxg.WorkerA', 1, 200, 300);
    buildOrder(g, a, 'fxg.BarracksV', 300, 300);
    g.step(100);
    g.world.enqueue({ type: 'move', player: 1, objects: [a.id], to: { x: 100, y: 100 } });
    g.step(30);
    const site = of(g.log, 'constructionPlaced')[0]!.id;
    const b = g.spawn('fxg.WorkerA', 1, 250, 350);
    g.world.enqueue({ type: 'resumeBuild', player: 1, objects: [b.id], target: site });
    g.step(900);
    expect(of(g.log, 'constructionCompleted').map((e) => e.id)).toEqual([site]);
    expect(of(g.log, 'constructionCompleted')[0]!.builder).toBe(b.id);
  });

  it('repairs a damaged own structure with the repair command: 2 % of its maximum a second', () => {
    const g = glaAWorld();
    const bar = g.spawn('fxg.BarracksV', 1, 300, 300);
    bar.slots.body!.changeHealth(-300);
    const w = g.spawn('fxg.WorkerA', 1, 200, 300);
    g.world.enqueue({ type: 'repair', player: 1, objects: [w.id], target: bar.id });
    g.step(200);
    const before = bar.slots.body!.health;
    expect(before).toBeGreaterThan(400);
    g.step(30);
    expect(bar.slots.body!.health - before).toBeCloseTo(14, 5); // 700 * 2 % = 14 a second
  });

  it('a worker left idle goes bored after BoredTime (5000 ms = 150 ticks), finds a damaged structure within BoredRange (150) and repairs it by itself', () => {
    const g = glaAWorld();
    const bar = g.spawn('fxg.BarracksV', 1, 300, 300);
    bar.slots.body!.changeHealth(-100);
    const w = g.spawn('fxg.WorkerA', 1, 380, 300);
    g.step(120);
    expect(bar.slots.body!.health).toBe(600);
    g.step(200);
    expect(bar.slots.body!.health).toBeGreaterThan(600);
    expect(w.slots.dozer?.task()).toBe('repair');
  });

  it('a damaged structure beyond BoredRange is left alone', () => {
    const g = glaAWorld();
    const bar = g.spawn('fxg.BarracksV', 1, 600, 300);
    bar.slots.body!.changeHealth(-100);
    g.spawn('fxg.WorkerA', 1, 380, 300);
    g.step(500);
    expect(bar.slots.body!.health).toBe(600);
  });
});

describe('ai.worker as a supply gatherer', () => {
  it('a dock order to a supply source starts the loop: boxes from the warehouse, 75 (valuePerSupplyBox x MaxBoxes 1) at the stash, again and again with no further order', () => {
    const g = glaAWorld({ money: 0 });
    g.spawn('fxg.StashA', 1, 200, 200);
    g.spawn('fx.SupplyDock', 0, 500, 200);
    const w = g.spawn('fxg.WorkerA', 1, 300, 200);
    const dock = g.world.objects().find((o) => o.template.id === 'fx.SupplyDock')!;
    g.world.enqueue({ type: 'dock', player: 1, objects: [w.id], target: dock.id });
    g.step(2500);
    const delivered = of(g.log, 'supplyDelivered');
    expect(delivered.length).toBeGreaterThanOrEqual(3);
    expect(delivered.every((d) => d.amount === 75)).toBe(true);
    expect(of(g.log, 'boxGained').length).toBeGreaterThanOrEqual(3);
    expect(workerStatusOf(w)?.master).toBe('supplyTruck');
  });

  it('with Worker Shoes owned a delivery pays UpgradedSupplyBoost (8) more: 83', () => {
    const g = glaAWorld({ money: 0 });
    g.world.players[1]!.upgrades.add('fxg.Upgrade_GLAWorkerShoes');
    g.spawn('fxg.StashA', 1, 200, 200);
    const dock = g.spawn('fx.SupplyDock', 0, 500, 200);
    const w = g.spawn('fxg.WorkerA', 1, 300, 200);
    g.world.enqueue({ type: 'dock', player: 1, objects: [w.id], target: dock.id });
    g.step(1500);
    const delivered = of(g.log, 'supplyDelivered');
    expect(delivered.length).toBeGreaterThanOrEqual(2);
    expect(delivered.every((d) => d.amount === 83)).toBe(true);
  });

  it('the shoes upgrade also swaps the locomotor set: the worker walks 45 a second instead of 30', () => {
    const run = (shoes: boolean): number => {
      const g = glaAWorld();
      const w = g.spawn('fxg.WorkerA', 1, 100, 100);
      g.step(1);
      if (shoes) { g.world.players[1]!.upgrades.add('fxg.Upgrade_GLAWorkerShoes'); g.world.giveObjectUpgrade(w, 'fxg.Upgrade_GLAWorkerShoes'); }
      g.world.enqueue({ type: 'move', player: 1, objects: [w.id], to: { x: 900, y: 100 } });
      g.step(150);
      return w.pos.x - 100;
    };
    const slow = run(false);
    const fast = run(true);
    expect(fast / slow).toBeGreaterThan(1.3);
    expect(fast / slow).toBeLessThan(1.7);
  });

  it('carries one box at a time (MaxBoxes 1): never more than one is gained before a delivery', () => {
    const g = glaAWorld({ money: 0 });
    g.spawn('fxg.StashA', 1, 200, 200);
    const dock = g.spawn('fx.SupplyDock', 0, 500, 200);
    const w = g.spawn('fxg.WorkerA', 1, 300, 200);
    g.world.enqueue({ type: 'dock', player: 1, objects: [w.id], target: dock.id });
    let max = 0;
    for (let i = 0; i < 900; i++) {
      g.step(1);
      max = Math.max(max, w.slots.supplyTruck!.boxes());
    }
    expect(max).toBe(1);
    expect(w.slots.supplyTruck!.maxBoxes()).toBe(1);
  });

  it('a build order takes the worker out of the supply loop (EA newTask): back to the dozer, the preferred dock forgotten, the supply brain reset', () => {
    const g = glaAWorld({ money: 1000 });
    g.spawn('fxg.StashA', 1, 200, 200);
    const dock = g.spawn('fx.SupplyDock', 0, 500, 200);
    const w = g.spawn('fxg.WorkerA', 1, 300, 200);
    g.world.enqueue({ type: 'dock', player: 1, objects: [w.id], target: dock.id });
    g.step(200);
    expect(workerStatusOf(w)?.master).toBe('supplyTruck');
    expect(w.slots.supplyTruck!.preferredDock).toBe(dock.id);
    buildOrder(g, w, 'fxg.BarracksV', 300, 400);
    g.step(10);
    const s = workerStatusOf(w)!;
    expect(s.master).toBe('dozer');
    expect(s.supplyState).toBe('busy');
    expect(w.slots.supplyTruck!.preferredDock).toBeNull();
    g.step(900);
    expect(of(g.log, 'constructionCompleted')).toHaveLength(1);
  });

  it('a forced-wanting worker (startGathering) is a supply truck at once, ferrying supplies; a dozer with no stash to deliver to regroups and keeps trying', () => {
    const g = glaAWorld();
    g.spawn('fx.SupplyDock', 0, 500, 200);
    const w = g.spawn('fxg.WorkerA', 1, 300, 200);
    g.step(2);
    expect(workerStatusOf(w)).toMatchObject({ master: 'dozer', ferryingSupplies: false, forcedIntoWanting: false });
    w.slots.supplyTruck!.startGathering();
    expect(workerStatusOf(w)?.forcedIntoWanting).toBe(true);
    g.step(2);
    expect(workerStatusOf(w)).toMatchObject({ master: 'supplyTruck', forcedIntoWanting: false });
    expect(['wanting', 'docking']).toContain(workerStatusOf(w)?.supplyState);
    expect(workerStatusOf(w)?.ferryingSupplies).toBe(true);
  });

  it('a worker ferrying supplies reports it, an idle one does not (what the AI player reads before it takes a worker as a dozer)', () => {
    const g = glaAWorld({ money: 0 });
    g.spawn('fxg.StashA', 1, 200, 200);
    const dock = g.spawn('fx.SupplyDock', 0, 500, 200);
    const w = g.spawn('fxg.WorkerA', 1, 300, 200);
    const idle = g.spawn('fxg.WorkerA', 1, 100, 100);
    g.world.enqueue({ type: 'dock', player: 1, objects: [w.id], target: dock.id });
    let ferrying = 0;
    for (let i = 0; i < 600; i++) {
      g.step(1);
      if (workerStatusOf(w)?.ferryingSupplies === true) ferrying++;
      expect(workerStatusOf(idle)?.ferryingSupplies).toBe(false);
    }
    expect(ferrying).toBeGreaterThan(300);
  });

  it('workerStatusOf is undefined for an object that is not a worker', () => {
    const g = glaAWorld();
    expect(workerStatusOf(g.spawn('fx.Tank', 2, 100, 100))).toBeUndefined();
    expect(workerStatusOf(undefined)).toBeUndefined();
  });

  it('the supplyTruck slot of a worker is the M5 truck: scan distance 700, doubled for a computer player', () => {
    const g = glaAWorld({ players: [{ index: 1, faction: 'fxg.FactionGla', color: 1, money: 0, type: 'computer' }, { index: 2, faction: 'fx.FactionUsa', color: 2 }] });
    const w = g.spawn('fxg.WorkerA', 1, 100, 100);
    const truck = w.slots.supplyTruck as unknown as { warehouseScanDistance(): number };
    expect(truck.warehouseScanDistance()).toBe(1400);
  });
});

describe('ai.worker state', () => {
  it('is part of the state hash: two workers in different master states hash differently, the same state the same', () => {
    const a = glaAWorld();
    const b = glaAWorld();
    const wa = a.spawn('fxg.WorkerA', 1, 300, 200);
    b.spawn('fxg.WorkerA', 1, 300, 200);
    a.step(3);
    b.step(3);
    expect(a.world.hash()).toBe(b.world.hash());
    a.spawn('fx.SupplyDock', 0, 500, 200);
    b.spawn('fx.SupplyDock', 0, 500, 200);
    wa.slots.supplyTruck!.startGathering();
    a.step(3);
    b.step(3);
    expect(a.world.hash()).not.toBe(b.world.hash());
  });

  it('is deterministic: the same orders give the same hash after 1,000 ticks', () => {
    const run = (): number => {
      const g = glaAWorld({ money: 3000 });
      g.spawn('fxg.StashA', 1, 200, 200);
      const dock = g.spawn('fx.SupplyDock', 0, 500, 200);
      const w = g.spawn('fxg.WorkerA', 1, 300, 200);
      g.world.enqueue({ type: 'dock', player: 1, objects: [w.id], target: dock.id });
      g.step(1000);
      return g.world.hash();
    };
    expect(run()).toBe(run());
  });
});
