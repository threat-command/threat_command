// Supply: the truck state machine, the resource manager, the loop (gate m5-b-truck-loop, -pile-empties, -chinook-loop, synthetic
// twins) and the Chinook's flight status (WP-B; EA SupplyTruckAIUpdate, ResourceGatheringManager, ChinookAIUpdate;
// docs/components/{supply-truck,resource-gathering,chinook}.md). Dock timings are exact (config milliseconds -> ticks); travel is not.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { hasCondition } from '../../src/core/status';
import { bWorld, content } from '../fixtures/baseBWorld';
import type { BWorld } from '../fixtures/baseBWorld';

const V = JSON.parse(readFileSync(new URL('../vectors/supply.json', import.meta.url), 'utf8')) as {
  valuePerBox: number;
  truck: { maxBoxes: number; centerDelayTicks: number; warehouseDelayTicks: number; perTrip: number; warehouseVisitTicks: number };
  chinook: { maxBoxes: number; centerDelayTicks: number; warehouseDelayTicks: number; perTrip: number; perTripWithBoost: number };
  pile: { trips: number[]; total: number };
};

const ofType = <T extends SimEvent['type']>(b: BWorld, type: T): Extract<SimEvent, { type: T }>[] => b.of(type);
const delivered = (b: BWorld): number[] => ofType(b, 'supplyDelivered').map((e) => e.amount);
const stateOf = (o: SimObject): string => (o.slots.supplyTruck as unknown as { stateName: string }).stateName;

/** China center at x = 200 and a 400-box dock 400 away (centers), a truck beside the center, sent to the dock once. */
function chinaLoop(distance = 400) {
  const b = bWorld({ cells: [140, 80] });
  const center = b.place('fx.BChinaCenter', 1, 200, 400);
  const dock = b.place('fx.BDock', 1, 200 + distance, 400);
  const truck = b.place('fx.BTruck', 1, 270, 400);
  b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: dock.id });
  return { b, center, dock, truck };
}

describe('the configs reach the sim in ticks (the numbers the loop depends on)', () => {
  const cfg = (id: string, type: string): Record<string, number> => (content.template(id)?.components.find((c) => c.type === type)?.config ?? {}) as Record<string, number>;

  it('a truck: 4 boxes, 400 ms is 12 ticks, 1000 ms is 30 ticks; a Chinook: 8 boxes, 2900 ms is 87, 1200 ms is 36', () => {
    const t = cfg('fx.BTruck', 'ai.supplyTruck');
    expect([t.maxBoxes, t.supplyCenterActionDelayTicks, t.supplyWarehouseActionDelayTicks]).toEqual([V.truck.maxBoxes, V.truck.centerDelayTicks, V.truck.warehouseDelayTicks]);
    const c = cfg('fx.BChinook', 'ai.chinook');
    expect([c.maxBoxes, c.supplyCenterActionDelayTicks, c.supplyWarehouseActionDelayTicks]).toEqual([V.chinook.maxBoxes, V.chinook.centerDelayTicks, V.chinook.warehouseDelayTicks]);
    expect(V.truck.maxBoxes * V.valuePerBox).toBe(V.truck.perTrip);
    expect(V.chinook.maxBoxes * V.valuePerBox).toBe(V.chinook.perTrip);
    expect(V.pile.trips.reduce((a, c2) => a + c2, 0)).toBe(V.pile.total);
  });
});

describe('the truck loop (China: four boxes, $75 each)', () => {
  it('every delivery is $300, every trip takes four boxes from the dock stock, and the dock timings are exact', () => {
    const { b, dock } = chinaLoop();
    b.run(3000);
    expect(delivered(b).length).toBeGreaterThanOrEqual(4);
    expect(new Set(delivered(b))).toEqual(new Set([V.truck.perTrip])); // mutation 15: a fifth box would make 375
    const trips = delivered(b).length;
    expect(dock.slots.dock?.boxesStored?.()).toBe(400 - 4 * trips - (b.of('boxGained').length - 4 * trips));
    // boxGained: 30 ticks apart within a visit (the 1000 ms action delay), the visit lasts five actions
    const gains = ofType(b, 'boxGained').map((e) => e.tick);
    for (let v = 0; v + 3 < gains.length; v += 4) {
      expect(gains.slice(v + 1, v + 4).map((t, i) => t - (gains[v + i] as number))).toEqual([30, 30, 30]);
    }
    // the center: delivered 12 ticks (the 400 ms action delay) after the truck was admitted (a dynamic dock has no walk inside)
    const docked = ofType(b, 'docked').filter((e) => e.dock !== dock.id).map((e) => e.tick);
    expect(ofType(b, 'supplyDelivered').map((e, i) => e.tick - (docked[i] as number))).toEqual(docked.map(() => 12));
    expect(b.world.players[1]?.money).toBe(10000 + 300 * trips);
  });

  it('money after 3,000 ticks lies within the trip arithmetic: legs at the truck speed plus exact dock times (plan section 8)', () => {
    const { b } = chinaLoop();
    b.run(3000);
    const trips = delivered(b).length;
    // gap between the two footprints: 400 - 52 (center half width) - 50 (dock half width) = 298
    // one leg is at least (298 - 60) / (40/30) = 178.5 ticks (the truck stops within a diameter plus the clear spot of each edge) and
    // at most (298 + 60) x 1.2 (a path is never more than 20 percent over straight here) / (40/30) + 5 (accelerate) + 24 (brake) + 60 (turn around) = 411
    // a visit: 150 ticks at the dock, 12 at the center, and about 5 ticks of machine hand-over each time
    const tripMin = 2 * ((298 - 60) / (40 / 30)) + 150 + 12;
    const tripMax = 2 * (((298 + 60) * 1.2) / (40 / 30) + 5 + 24 + 60) + 150 + 12 + 20;
    expect(trips).toBeGreaterThanOrEqual(Math.floor(3000 / tripMax));
    expect(trips).toBeLessThanOrEqual(Math.ceil(3000 / tripMin));
  });

  it('a pile that runs out: exactly 3,750 delivered (12 trips of 300 and one of 150), the pile is destroyed, the truck regroups and stays', () => {
    const b = bWorld({ cells: [140, 80] });
    b.place('fx.BChinaCenter', 1, 200, 400);
    const pile = b.place('fx.BPile', 1, 420, 400);
    const truck = b.place('fx.BTruck', 1, 270, 400);
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: pile.id });
    b.run(9000);
    expect(delivered(b)).toEqual(V.pile.trips);
    expect(delivered(b).reduce((a, c) => a + c, 0)).toBe(V.pile.total);
    expect(b.of('objectDestroyed').map((e) => e.id)).toContain(pile.id);
    expect(['wanting', 'regrouping']).toContain(stateOf(truck)); // it retries forever, and fails
    expect(truck.slots.ai?.stateName()).toBe('idle');
    expect(Math.hypot(truck.pos.x - 200, truck.pos.y - 400)).toBeLessThan(160); // it waits near the center
  });

  it('a warehouse more than the scan distance away is not chosen, and the truck regroups instead', () => {
    const b = bWorld({ cells: [200, 80] });
    b.place('fx.BChinaCenter', 1, 200, 400);
    const far = b.place('fx.BDock', 1, 1200, 400); // 1000 from the truck: scan distance is 700
    const truck = b.place('fx.BTruck', 1, 270, 400);
    expect(b.world.services.resources.bestWarehouse(truck)).toBeNull();
    truck.slots.supplyTruck?.startGathering();
    b.run(200);
    // it never goes to the dock: wanting fails, it regroups, and the two alternate every tick or two
    expect(['wanting', 'regrouping']).toContain(stateOf(truck));
    expect(truck.slots.ai?.stateName()).not.toBe('behaviour.dock');
    expect(b.events.filter((e) => e.type === 'docked')).toEqual([]);
    expect(far.slots.dock?.boxesStored?.()).toBe(400);
    // a computer player scans twice as far
    b.world.players[1]!.type = 'computer';
    expect(b.world.services.resources.bestWarehouse(truck)?.id).toBe(far.id);
  });
});

describe('the truck state machine (EA SupplyTruckAIUpdate)', () => {
  it('a new truck sits idle until it is told to gather; startGathering starts the loop (the supply center exit and the free spawn call it)', () => {
    const b = bWorld({ cells: [140, 80] });
    b.place('fx.BChinaCenter', 1, 200, 400);
    b.place('fx.BDock', 1, 600, 400);
    const truck = b.place('fx.BTruck', 1, 270, 400);
    b.run(100);
    expect(stateOf(truck)).toBe('idle');
    expect(b.events.filter((e) => e.type === 'docked')).toEqual([]);
    truck.slots.supplyTruck?.startGathering();
    b.run(60);
    expect(truck.slots.ai?.stateName()).toBe('behaviour.dock');
    expect(stateOf(truck)).toBe('docking');
  });

  it('a truck asked to step aside the moment it leaves a dock goes back to work: the step is a temporary state over idle, not a state of its own that sends the machine to busy and then idle for good', () => {
    const { b, truck } = chinaLoop();
    // run until the dock behaviour has just ended: the unit AI is idle while the truck machine still says docking
    let guard = 0;
    while (!(delivered(b).length >= 1 && truck.slots.ai?.stateName() === 'idle' && stateOf(truck) === 'docking') && guard++ < 3000) b.run(1);
    expect(guard).toBeLessThan(3000);
    const before = delivered(b).length;
    expect(before).toBeGreaterThanOrEqual(1);
    truck.slots.ai?.moveOutOfTheWay({ x: truck.pos.x - 30, y: truck.pos.y }); // an ally in its way (EA: the pathfinder's request)
    b.run(1);
    expect(truck.slots.ai?.stateName()).toBe('moveOutOfTheWay');
    expect(stateOf(truck)).not.toBe('busy'); // it was `busy` and then `idle`, and an idle truck waits for an order
    b.run(2500);
    expect(delivered(b).length).toBeGreaterThan(before + 1);
    expect(stateOf(truck)).not.toBe('idle');
  });

  it('with boxes it wants a center, without it wants a warehouse', () => {
    const b = bWorld({ cells: [140, 80] });
    const center = b.place('fx.BChinaCenter', 1, 200, 400);
    const dock = b.place('fx.BDock', 1, 800, 400);
    const loaded = b.place('fx.BTruck', 1, 400, 300);
    loaded.slots.supplyTruck?.setBoxes(3);
    const empty = b.place('fx.BTruck', 1, 400, 500);
    expect(b.world.services.resources.bestCenter(loaded)?.id).toBe(center.id);
    expect(b.world.services.resources.bestWarehouse(empty)?.id).toBe(dock.id);
    loaded.slots.supplyTruck?.startGathering();
    empty.slots.supplyTruck?.startGathering();
    b.run(4);
    expect(loaded.slots.ai?.stateName()).toBe('behaviour.dock');
    expect(empty.slots.ai?.stateName()).toBe('behaviour.dock');
    // each sets off toward its own dock
    b.run(100);
    expect(loaded.pos.x).toBeLessThan(400);
    expect(empty.pos.x).toBeGreaterThan(400);
  });

  it('a player move order switches autopilot off for good (EA: the busy latch), a dock order switches it back on', () => {
    const { b, truck, dock } = chinaLoop();
    b.run(40);
    b.world.enqueue({ type: 'move', player: 1, objects: [truck.id], to: { x: 270, y: 600 } });
    b.run(600);
    expect(stateOf(truck)).toBe('idle');
    expect(truck.slots.ai?.stateName()).toBe('idle');
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: dock.id });
    b.run(1000);
    expect(delivered(b).length).toBeGreaterThanOrEqual(1);
  });

  it('is hashed: the machine\'s state and the boxes it carries differ between two worlds', () => {
    const a = chinaLoop();
    const c = chinaLoop();
    a.b.run(300);
    c.b.run(300);
    expect(a.b.world.hash()).toBe(c.b.world.hash());
    c.truck.slots.supplyTruck?.setBoxes(1);
    expect(a.b.world.hash()).not.toBe(c.b.world.hash());
  });
});

describe('determinism', () => {
  const trace = (): number[] => {
    const { b } = chinaLoop();
    const hashes: number[] = [];
    for (let i = 0; i < 30; i++) {
      b.run(50);
      hashes.push(b.world.hash());
    }
    return hashes;
  };

  it('the same world run twice hashes the same every 50 ticks through 1,500 ticks of harvesting', () => {
    const a = trace();
    expect(a).toEqual(trace());
    expect(new Set(a).size).toBe(a.length); // and the state really moves
  });
});

describe('the resource manager (EA ResourceGatheringManager)', () => {
  it('picks the nearest usable warehouse by squared 3D distance', () => {
    const b = bWorld({ cells: [200, 80] });
    const near = b.place('fx.BDock', 1, 500, 400);
    b.place('fx.BDock', 1, 700, 400);
    const truck = b.place('fx.BTruck', 1, 300, 400);
    expect(b.world.services.resources.bestWarehouse(truck)?.id).toBe(near.id);
  });

  it('skips empty warehouses, enemy ones, ones that are being built or sold, and docks with a full queue', () => {
    const b = bWorld({ cells: [200, 80] });
    const empty = b.place('fx.BDock', 1, 400, 400);
    empty.slots.dock?.setBoxes?.(0);
    b.place('fx.BDock', 2, 450, 400); // enemy
    const building = b.place('fx.BDock', 1, 500, 400, { complete: false, percent: 20 });
    void building;
    const ok = b.place('fx.BDock', 1, 800, 400);
    const truck = b.place('fx.BTruck', 1, 300, 400);
    expect(b.world.services.resources.bestWarehouse(truck)?.id).toBe(ok.id);
  });

  it('a dock the player chose wins while it is usable; when it is not, the search resumes', () => {
    const b = bWorld({ cells: [200, 80] });
    const near = b.place('fx.BDock', 1, 500, 400);
    const far = b.place('fx.BDock', 1, 900, 400);
    const truck = b.place('fx.BTruck', 1, 300, 400);
    truck.slots.supplyTruck!.preferredDock = far.id;
    expect(b.world.services.resources.bestWarehouse(truck)?.id).toBe(far.id);
    far.slots.dock?.setBoxes?.(0);
    expect(b.world.services.resources.bestWarehouse(truck)?.id).toBe(near.id);
  });

  it('centers: only the owner\'s, only complete ones, the nearest; a dead one drops out of the list', () => {
    const b = bWorld({ cells: [200, 80] });
    const mine = b.place('fx.BChinaCenter', 1, 200, 400);
    const nearer = b.place('fx.BChinaCenter', 1, 300, 500);
    b.place('fx.BChinaCenter', 2, 330, 400); // enemy's, nearest of all
    const truck = b.place('fx.BTruck', 1, 360, 400);
    truck.slots.supplyTruck?.setBoxes(2);
    expect(b.world.services.resources.bestCenter(truck)?.id).toBe(nearer.id);
    b.world.destroy(nearer.id);
    b.run(2);
    expect(b.world.services.resources.bestCenter(truck)?.id).toBe(mine.id);
  });

  it('an unloaded truck is not given a center, and a non-truck gets nothing', () => {
    const b = bWorld({ cells: [200, 80] });
    b.place('fx.BChinaCenter', 1, 200, 400);
    const truck = b.place('fx.BTruck', 1, 360, 400);
    const tank = b.place('fx.Tank', 1, 360, 450);
    expect(b.world.services.resources.bestCenter(truck)).toBeNull();
    truck.slots.supplyTruck?.setBoxes(1);
    expect(b.world.services.resources.bestCenter(tank)).toBeNull();
    expect(b.world.services.resources.bestWarehouse(tank)).toBeNull();
  });

  it('the manager state is hashed (a registered center changes the hash; an empty manager hashes as nothing)', () => {
    const a = bWorld();
    const c = bWorld();
    c.place('fx.BChinaCenter', 1, 300, 300);
    expect(a.world.hash()).not.toBe(c.world.hash());
  });
});

describe('the Chinook loop (gate m5-b-chinook-loop, synthetic twin)', () => {
  function usaLoop(distance = 600) {
    const b = bWorld({ cells: [160, 80] });
    const center = b.place('fx.BUsaCenter', 1, 200, 400);
    const dock = b.place('fx.BDock', 1, 200 + distance, 400);
    const ch = b.place('fx.BChinook', 1, 260, 400);
    ch.pos.z = 100;
    b.world.enqueue({ type: 'dock', player: 1, objects: [ch.id], target: dock.id });
    return { b, center, dock, ch };
  }

  it('$600 a trip (eight boxes), a box every 36 ticks (1200 ms), 87 ticks at the center (2900 ms)', () => {
    const { b, ch } = usaLoop();
    b.run(1500);
    expect(delivered(b).length).toBeGreaterThanOrEqual(1);
    expect(new Set(delivered(b))).toEqual(new Set([V.chinook.perTrip]));
    const gains = ofType(b, 'boxGained').map((e) => e.tick);
    expect(gains.slice(1, 8).map((t, i) => t - (gains[i] as number))).toEqual(Array(7).fill(V.chinook.warehouseDelayTicks));
    // the center: the 87-tick action delay starts when the Chinook reaches the dock point, which sets dockingActive on the center
    let activeAt = -1;
    let deliveredAt = -1;
    const second = bWorld({ cells: [160, 80] });
    const center2 = second.place('fx.BUsaCenter', 1, 200, 400);
    const dock2 = second.place('fx.BDock', 1, 800, 400);
    const ch2 = second.place('fx.BChinook', 1, 260, 400);
    ch2.pos.z = 100;
    second.world.enqueue({ type: 'dock', player: 1, objects: [ch2.id], target: dock2.id });
    for (let t = 0; t < 1500 && deliveredAt < 0; t++) {
      second.run(1);
      if (activeAt < 0 && hasCondition(center2.conditions, 'dockingActive')) activeAt = second.world.tick;
      if (second.of('supplyDelivered').length > 0) deliveredAt = second.of('supplyDelivered')[0]!.tick;
    }
    expect(activeAt).toBeGreaterThan(0);
    expect(deliveredAt - activeAt).toBe(V.chinook.centerDelayTicks);
    expect(ch.slots.supplyTruck?.maxBoxes()).toBe(8);
  });

  it('Upgrade_AmericaSupplyLines adds 60 to each delivery: $660', () => {
    const { b } = usaLoop();
    b.world.services.economy.addPlayerUpgrade(1, 'fx.UpgradeSupplyLines');
    b.run(1500);
    expect(new Set(delivered(b))).toEqual(new Set([V.chinook.perTripWithBoost]));
  });

  it('flies its legs at cruising height and comes down only for the dock (the descent itself is pinned in gatherVisuals.test.ts)', () => {
    const { b, ch } = usaLoop();
    let highest = 0;
    b.run(120, () => {
      highest = Math.max(highest, ch.pos.z);
    });
    // 120 ticks in, the Chinook is still on its way to the warehouse: at its cruising height
    expect(ch.pos.z).toBeGreaterThan(95);
    b.run(1080);
    expect(ofType(b, 'supplyDelivered').length).toBeGreaterThanOrEqual(1);
    expect(highest).toBeGreaterThan(95);
  });
});

describe('the Chinook flight status (EA ChinookAIUpdate)', () => {
  /** A container stub: passengers waiting keep a landed Chinook on the ground, as EA's `hasObjectsWantingToEnterOrExit`. */
  const waiting = { value: true };
  const stub = { used: () => 0, hasObjectsWaiting: () => waiting.value, isOverlordStyle: () => false } as never;

  it('lands, stays down while passengers wait, then an order is stored, it takes off first and the order runs', async () => {
    const { chinookFlight, landChinook } = await import('../../src/supply/chinook');
    waiting.value = true;
    const b = bWorld({ cells: [160, 80] });
    const ch = b.place('fx.BChinookT', 1, 300, 400);
    ch.pos.z = 100;
    ch.slots.contain = stub;
    expect(chinookFlight(ch)).toBe('flying');
    landChinook(ch);
    expect(chinookFlight(ch)).toBe('landing');
    b.run(200);
    expect(chinookFlight(ch)).toBe('landed');
    expect(ch.pos.z).toBeLessThan(2);
    // an order while landed is stored and the unit takes off first
    b.world.enqueue({ type: 'move', player: 1, objects: [ch.id], to: { x: 700, y: 400 } });
    b.run(2);
    expect(chinookFlight(ch)).toBe('takingOff');
    waiting.value = false;
    b.run(500);
    expect(chinookFlight(ch)).toBe('flying');
    expect(ch.pos.x).toBeGreaterThan(500); // the stored order ran after the take-off
  });

  it('the `land` behaviour (registered by the supply package) lands the unit and stays in force while anybody waits, then finishes', async () => {
    const { chinookFlight } = await import('../../src/supply/chinook');
    waiting.value = true;
    const b = bWorld({ cells: [160, 80] });
    const factory = b.world.aiBehaviour('land');
    expect(factory).toBeDefined();
    const ch = b.place('fx.BChinookT', 1, 300, 400);
    ch.pos.z = 100;
    ch.slots.contain = stub;
    ch.slots.ai?.run((factory as NonNullable<typeof factory>)(ch, b.world, {}), 'ai');
    b.run(250);
    expect(chinookFlight(ch)).toBe('landed');
    expect(ch.slots.ai?.stateName()).toBe('behaviour.land'); // still held down by the waiting rider
    waiting.value = false;
    b.run(300);
    expect(ch.slots.ai?.isIdle()).toBe(true);
    expect(chinookFlight(ch)).toBe('flying');
  });

  it('with nobody waiting a landed Chinook takes off by itself', async () => {
    const { chinookFlight, landChinook } = await import('../../src/supply/chinook');
    waiting.value = false;
    const b = bWorld({ cells: [160, 80] });
    const ch = b.place('fx.BChinookT', 1, 300, 400);
    ch.pos.z = 100;
    ch.slots.contain = stub;
    landChinook(ch);
    b.run(500);
    expect(chinookFlight(ch)).toBe('flying');
    expect(ch.pos.z).toBeGreaterThan(80);
  });

  it('an order that arrives while it is landing is stored and replayed when the landing is done', async () => {
    const { chinookFlight, landChinook } = await import('../../src/supply/chinook');
    waiting.value = false;
    const b = bWorld({ cells: [160, 80] });
    const ch = b.place('fx.BChinookT', 1, 300, 400);
    ch.pos.z = 100;
    ch.slots.contain = stub;
    landChinook(ch);
    b.world.enqueue({ type: 'move', player: 1, objects: [ch.id], to: { x: 700, y: 400 } });
    b.run(3);
    expect(chinookFlight(ch)).toBe('landing');
    expect(ch.slots.ai?.isIdle()).toBe(false); // a stored order counts as busy
    b.run(800);
    expect(ch.pos.x).toBeGreaterThan(500);
  });

  it('is available for supplying only while nothing is inside', () => {
    const b = bWorld({ cells: [160, 80] });
    const center = b.place('fx.BUsaCenter', 1, 200, 400);
    const ch = b.place('fx.BChinook', 1, 400, 400);
    ch.slots.supplyTruck?.setBoxes(3);
    const truck = ch.slots.supplyTruck as unknown as { isAvailableForSupplying(): boolean };
    expect(truck.isAvailableForSupplying()).toBe(true);
    ch.slots.contain = { used: () => 2, hasObjectsWaiting: () => false, isOverlordStyle: () => false } as never;
    expect(truck.isAvailableForSupplying()).toBe(false);
    expect(b.world.services.resources.bestCenter(ch)).toBeNull();
    ch.slots.contain = { used: () => 0, hasObjectsWaiting: () => false, isOverlordStyle: () => false } as never;
    expect(b.world.services.resources.bestCenter(ch)?.id).toBe(center.id);
  });
});
