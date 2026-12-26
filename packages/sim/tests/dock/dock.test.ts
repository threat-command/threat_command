// The dock core and the three dock kinds (WP-B; EA DockUpdate, SupplyCenterDockUpdate, SupplyWarehouseDockUpdate,
// RepairDockUpdate; docs/components/dock.md). Bone positions are the fixture's own numbers (fx.BUsaCenter), the expected world
// positions are typed here from them: world = dock position + the local bone turned by the dock's yaw.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DockSlot, SimObject } from '../../src';
import { hasCondition } from '../../src/core/status';
import { bWorld } from '../fixtures/baseBWorld';
import type { BWorld } from '../fixtures/baseBWorld';

const V = JSON.parse(readFileSync(new URL('../vectors/dock.json', import.meta.url), 'utf8')) as {
  dock: { x: number; y: number };
  yaw0: { slots: { index: number; world: [number, number] }[]; enter: [number, number, number]; action: [number, number, number]; exit: [number, number, number] };
  yaw90: { slots: { index: number; world: [number, number] }[]; enter: [number, number, number] };
  queue: { slots: number };
};
const pt = (a: readonly number[]): { x: number; y: number; z: number } => ({ x: a[0] as number, y: a[1] as number, z: a[2] ?? 0 });

const dockOf = (o: SimObject): DockSlot & { isClearToAdvance(d: SimObject, i: number): boolean } => o.slots.dock as DockSlot & { isClearToAdvance(d: SimObject, i: number): boolean };

/** A USA-style center (nine bones, yaw 0) at (500, 500) and `n` trucks in the open to the west. */
function usa(n: number, yaw = 0): { b: BWorld; center: SimObject; trucks: SimObject[] } {
  const b = bWorld();
  const center = b.place('fx.BUsaCenter', 1, 500, 500, { yaw });
  const trucks = Array.from({ length: n }, (_, i) => b.place('fx.BTruck', 1, 200 + 40 * i, 200));
  b.run(1);
  return { b, center, trucks };
}

describe('approach positions (bones)', () => {
  // slot i of fx.BUsaCenter sits at local (round(90 cos(40 i)), round(90 sin(40 i))): (90, 0), (69, 58), (16, 89), ...
  it('slots go to dockers in order, at the bone moved into the world', () => {
    const { center, trucks } = usa(3);
    const dock = dockOf(center);
    const r0 = dock.reserveApproach(trucks[0] as SimObject);
    const r1 = dock.reserveApproach(trucks[1] as SimObject);
    const r2 = dock.reserveApproach(trucks[2] as SimObject);
    expect([r0?.index, r1?.index, r2?.index]).toEqual([0, 1, 2]);
    expect(V.yaw0.slots.map((s) => s.index)).toEqual([0, 1, 2]);
    for (const [r, slot] of [[r0, V.yaw0.slots[0]], [r1, V.yaw0.slots[1]], [r2, V.yaw0.slots[2]]] as const) expect(r?.pos).toEqual({ x: slot?.world[0], y: slot?.world[1] });
  });

  it('a docker that asks again keeps its slot', () => {
    const { center, trucks } = usa(2);
    const dock = dockOf(center);
    dock.reserveApproach(trucks[0] as SimObject);
    const second = dock.reserveApproach(trucks[1] as SimObject);
    expect(dock.reserveApproach(trucks[1] as SimObject)?.index).toBe(second?.index);
    expect(dock.reserveApproach(trucks[0] as SimObject)?.index).toBe(0);
  });

  it('a dock turned 90 degrees turns its bones with it: local (90, 0) is world (0, 90) from the center', () => {
    const { center, trucks } = usa(2, Math.PI / 2);
    const dock = dockOf(center);
    for (const [i, slot] of V.yaw90.slots.entries()) {
      const r = dock.reserveApproach(trucks[i] as SimObject);
      expect(r?.index).toBe(slot.index);
      expect(r?.pos.x).toBeCloseTo(slot.world[0], 1);
      expect(r?.pos.y).toBeCloseTo(slot.world[1], 1);
    }
  });

  it('nine slots, then the dock is full: no ninth reservation, and it says so before a docker commits', () => {
    const b = bWorld();
    const center = b.place('fx.BUsaCenter', 1, 500, 500);
    const trucks = Array.from({ length: 10 }, (_, i) => b.place('fx.BTruck', 1, 100 + 30 * i, 100));
    b.run(1);
    const dock = dockOf(center);
    for (let i = 0; i < V.queue.slots; i++) expect(dock.reserveApproach(trucks[i] as SimObject)).not.toBeNull();
    expect(dock.isClearToApproach(trucks[9] as SimObject)).toBe(false);
    expect(dock.reserveApproach(trucks[9] as SimObject)).toBeNull();
    expect(dock.isClearToApproach(trucks[3] as SimObject)).toBe(true); // an owner is always clear
    dock.cancel(trucks[4] as SimObject);
    expect(dock.isClearToApproach(trucks[9] as SimObject)).toBe(true);
    expect(dock.reserveApproach(trucks[9] as SimObject)?.index).toBe(4);
  });
});

describe('the queue: reached, admitted, advance (EA DockUpdate)', () => {
  it('the dock admits a docker once it has reached its slot, and only that one at a time', () => {
    const { b, center, trucks } = usa(2);
    const [t0, t1] = trucks as [SimObject, SimObject];
    const dock = dockOf(center);
    dock.reserveApproach(t0);
    dock.reserveApproach(t1);
    b.run(2);
    expect(dock.isClearToEnter(t0)).toBe(false); // nobody has arrived yet
    dock.onApproachReached(t0);
    dock.onApproachReached(t1);
    b.run(2);
    expect(dock.isClearToEnter(t0)).toBe(true); // slot 0 is checked first
    expect(dock.isClearToEnter(t1)).toBe(false);
    dock.onEnterReached(t0);
    dock.onDockReached(t0);
    b.run(2);
    expect(dock.isClearToEnter(t1)).toBe(false); // t0 is still the active docker
    dock.onExitReached(t0);
    b.run(2);
    expect(dock.isClearToEnter(t1)).toBe(true);
  });

  it('an order of arrival, not of slot: the first docker to reach its slot is admitted even from a later slot', () => {
    const { b, center, trucks } = usa(2);
    const [t0, t1] = trucks as [SimObject, SimObject];
    const dock = dockOf(center);
    dock.reserveApproach(t0);
    dock.reserveApproach(t1);
    dock.onApproachReached(t1);
    b.run(2);
    expect(dock.isClearToEnter(t1)).toBe(true);
    expect(dock.isClearToEnter(t0)).toBe(false);
  });

  it('advancing: a docker moves up when the slot before it is free, and only if it has reached its own', () => {
    const { b, center, trucks } = usa(3);
    const [t0, t1, t2] = trucks as [SimObject, SimObject, SimObject];
    const dock = dockOf(center);
    dock.reserveApproach(t0);
    dock.reserveApproach(t1);
    dock.reserveApproach(t2);
    dock.onApproachReached(t2);
    expect(dock.isClearToAdvance(t2, 2)).toBe(false); // slot 1 is taken
    expect(dock.advanceApproach(t2, 2)).toBeNull();
    dock.cancel(t1); // slot 1 free
    expect(dock.isClearToAdvance(t2, 2)).toBe(true);
    const moved = dock.advanceApproach(t2, 2);
    expect(moved?.index).toBe(1);
    expect(moved?.pos).toEqual({ x: 569, y: 558 });
    expect(dock.isClearToAdvance(t2, 1)).toBe(false); // the move has not been completed yet
    dock.onApproachReached(t2);
    b.run(1);
    expect(dock.isClearToAdvance(t2, 1)).toBe(false); // slot 0 is still t0's
    expect(dock.advanceApproach(t2, 0)).toBeNull(); // index 0 cannot advance
    expect(dock.isClearToAdvance(t0, 0)).toBe(false);
  });

  it('cancelling the docker inside releases the dock and tells the world (undocked)', () => {
    const { b, center, trucks } = usa(2);
    const [t0, t1] = trucks as [SimObject, SimObject];
    const dock = dockOf(center);
    dock.reserveApproach(t0);
    dock.reserveApproach(t1);
    dock.onApproachReached(t0);
    dock.onApproachReached(t1);
    b.run(2);
    dock.onEnterReached(t0);
    dock.cancel(t0);
    b.run(2);
    expect(b.of('undocked').map((e) => e.docker)).toEqual([t0.id]);
    expect(dock.isClearToEnter(t1)).toBe(true);
  });

  it('docking sets the model conditions on both: beginning + docking at the entry, active at the dock point, ending at the exit', () => {
    const { center, trucks } = usa(1);
    const t = trucks[0] as SimObject;
    const dock = dockOf(center);
    const has = (o: SimObject, name: string): boolean => hasCondition(o.conditions, name);
    dock.reserveApproach(t);
    dock.onApproachReached(t);
    dock.onEnterReached(t);
    for (const o of [center, t]) {
      expect(has(o, 'dockingBeginning')).toBe(true);
      expect(has(o, 'docking')).toBe(true);
      expect(has(o, 'dockingEnding')).toBe(false);
    }
    dock.onDockReached(t);
    for (const o of [center, t]) {
      expect(has(o, 'dockingActive')).toBe(true);
      expect(has(o, 'dockingBeginning')).toBe(false);
      expect(has(o, 'docking')).toBe(true);
    }
    dock.onExitReached(t);
    for (const o of [center, t]) {
      expect(has(o, 'dockingEnding')).toBe(true);
      expect(has(o, 'dockingActive')).toBe(false);
      expect(has(o, 'docking')).toBe(false);
    }
  });
});

describe('enter, dock and exit positions (mutation 18: geometry ignored)', () => {
  it('bones: enter and exit are 60 east of the center, the dock point is the center (a flying docker)', () => {
    const { center, trucks } = usa(1);
    const t = trucks[0] as SimObject;
    const dock = dockOf(center);
    // a ground docker whose bone lies inside the building's footprint docks where it stands
    expect(dock.dockPos(t)).toEqual({ x: t.pos.x, y: t.pos.y, z: t.pos.z });
    const b = bWorld();
    const c = b.place('fx.BUsaCenter', 1, 500, 500);
    const ch = b.place('fx.BChinook', 1, 200, 500);
    b.run(1);
    const d = dockOf(c);
    expect(d.enterPos(ch)).toEqual(pt(V.yaw0.enter));
    expect(d.dockPos(ch)).toEqual(pt(V.yaw0.action));
    expect(d.exitPos(ch)).toEqual(pt(V.yaw0.exit));
  });

  it('a ground docker whose enter bone is outside every footprint is sent there', () => {
    const { b, center, trucks } = usa(1);
    const t = trucks[0] as SimObject;
    b.run(1);
    // (500 + 60, 500) is beyond the center's east edge at 500 + 44: a ground unit can drive there
    expect(dockOf(center).enterPos(t)).toEqual(pt(V.yaw0.enter));
  });

  it('a turned dock turns its dock line: at yaw 90 degrees the enter point is 60 north of the center', () => {
    const { b, center, trucks } = usa(1, Math.PI / 2);
    b.run(1);
    const p = dockOf(center).enterPos(trucks[0] as SimObject);
    expect(p.x).toBeCloseTo(V.yaw90.enter[0], 3);
    expect(p.y).toBeCloseTo(V.yaw90.enter[1], 3);
  });

  it('no bones (a dynamic dock): ground dockers dock where they stand, aircraft come to the dock at the enter point only', () => {
    const b = bWorld();
    const dock = b.place('fx.BDock', 1, 500, 500);
    const truck = b.place('fx.BTruck', 1, 200, 200);
    const ch = b.place('fx.BChinook', 1, 300, 300);
    b.run(1);
    const d = dockOf(dock);
    expect(d.enterPos(truck)).toEqual({ x: 200, y: 200, z: 0 });
    expect(d.dockPos(truck)).toEqual({ x: 200, y: 200, z: 0 });
    expect(d.exitPos(truck)).toEqual({ x: 200, y: 200, z: 0 });
    expect(d.enterPos(ch)).toEqual({ x: 500, y: 500, z: 0 });
    expect(d.dockPos(ch)).toEqual({ x: ch.pos.x, y: ch.pos.y, z: ch.pos.z });
  });
});

describe('dynamic docks (no bones, NumberApproachPositions -1)', () => {
  it('the queue has no end: every docker gets a slot, appended in order', () => {
    const b = bWorld();
    const dock = b.place('fx.BDock', 1, 800, 400);
    const trucks = Array.from({ length: 12 }, (_, i) => b.place('fx.BTruck', 1, 100, 60 + 50 * i));
    b.run(1);
    const d = dockOf(dock);
    const slots = trucks.map((t) => d.reserveApproach(t)?.index);
    expect(slots).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(d.isClearToApproach(b.place('fx.BTruck', 1, 100, 700))).toBe(true);
  });

  it('a boneless dock leans toward the docker: the approach point is on the docker\'s side, clear of the building', () => {
    const b = bWorld();
    const dock = b.place('fx.BDock', 1, 800, 400);
    const west = b.place('fx.BTruck', 1, 200, 400);
    b.run(1);
    const r = dockOf(dock).reserveApproach(west);
    // the dock is 100 x 122 (half 50 x 61); the working point is the center moved 25 toward the truck (half the major radius),
    // then the nearest free spot: the first one west of the footprint's edge at x = 750, 5 clear of it
    expect(r?.pos.x).toBeLessThan(745.5);
    expect(r?.pos.x).toBeGreaterThan(700);
    expect(Math.abs((r?.pos.y ?? 0) - 400)).toBeLessThan(40);
  });
});

describe('what each dock does (action)', () => {
  const truckWith = (b: BWorld, boxes: number, x = 200, y = 200): SimObject => {
    const t = b.place('fx.BTruck', 1, x, y);
    t.slots.supplyTruck?.setBoxes(boxes);
    return t;
  };

  it('a supply center unloads every box at once: boxes x 75, deposited to the center\'s owner, and the dock is done', () => {
    const b = bWorld();
    const center = b.place('fx.BChinaCenter', 1, 500, 500);
    const t = truckWith(b, 3);
    expect(dockOf(center).action(t)).toBe(false);
    expect(b.world.players[1]?.money).toBe(10000 + 225);
    expect(t.slots.supplyTruck?.boxes()).toBe(0);
    b.run(1);
    expect(b.of('supplyDelivered')).toEqual([{ type: 'supplyDelivered', tick: 0, truck: t.id, center: center.id, amount: 225 }]);
  });

  it('the supply-lines boost is added to a Chinook delivery once, only while the player owns the upgrade', () => {
    const b = bWorld();
    const center = b.place('fx.BUsaCenter', 1, 500, 500);
    const ch = b.place('fx.BChinook', 1, 200, 200);
    ch.slots.supplyTruck?.setBoxes(8);
    dockOf(center).action(ch);
    expect(b.world.players[1]?.money).toBe(10000 + 600);
    ch.slots.supplyTruck?.setBoxes(8);
    b.world.services.economy.addPlayerUpgrade(1, 'fx.UpgradeSupplyLines');
    dockOf(center).action(ch);
    expect(b.world.players[1]?.money).toBe(10000 + 600 + 660);
  });

  it('an empty truck at a center pays nothing and emits nothing', () => {
    const b = bWorld();
    const center = b.place('fx.BChinaCenter', 1, 500, 500);
    const t = truckWith(b, 0);
    expect(dockOf(center).action(t)).toBe(false);
    b.run(1);
    expect(b.of('supplyDelivered')).toEqual([]);
    expect(b.world.players[1]?.money).toBe(10000);
  });

  it('a warehouse gives one box per action while the truck has room, and the action that finds it full ends the dock (mutation 15)', () => {
    const b = bWorld();
    const dock = b.place('fx.BDock', 1, 500, 500);
    const t = truckWith(b, 0, 440, 500); // beside the dock: 60 from its edge is too far for the one-diameter rule, 5 is fine
    t.pos.x = 445;
    const d = dockOf(dock);
    expect(d.boxesStored?.()).toBe(400);
    const results = [1, 2, 3, 4, 5].map(() => d.action(t));
    expect(results).toEqual([true, true, true, true, false]);
    expect(t.slots.supplyTruck?.boxes()).toBe(4);
    expect(d.boxesStored?.()).toBe(396); // the fifth action took nothing back from the stock
    b.run(1);
    expect(b.of('boxGained').map((e) => [e.boxes, e.stock])).toEqual([[1, 399], [2, 398], [3, 397], [4, 396]]);
  });

  it('a warehouse refuses a docker that is too far away (it twitches and tries again) and an empty one ends at once', () => {
    const b = bWorld();
    const dock = b.place('fx.BDock', 1, 500, 500);
    const t = truckWith(b, 0, 100, 100);
    const d = dockOf(dock);
    const before = { x: t.pos.x, y: t.pos.y };
    expect(d.action(t)).toBe(false);
    expect(d.boxesStored?.()).toBe(400);
    expect(Math.hypot(t.pos.x - before.x, t.pos.y - before.y)).toBeLessThan(6); // twitched by at most 4 on each axis
    d.setBoxes?.(0);
    t.pos.x = 445;
    t.pos.y = 500;
    expect(d.action(t)).toBe(false);
  });

  it('a pile that runs out is destroyed with its last box, if it is a pile (DeleteWhenEmpty)', () => {
    const b = bWorld();
    const pile = b.place('fx.BPile', 1, 500, 500);
    const t = truckWith(b, 0, 460, 500);
    const d = dockOf(pile);
    d.setBoxes?.(1);
    expect(d.action(t)).toBe(false);
    b.run(2);
    expect(b.of('objectDestroyed').map((e) => e.id)).toContain(pile.id);
    expect(t.slots.supplyTruck?.boxes()).toBe(1);
  });

  it('a repair dock heals a docked unit over TimeForFullHeal from the health it arrived with (10 s = 300 ticks)', () => {
    const b = bWorld();
    const bay = b.place('fx.RepairBay', 1, 500, 500);
    const tank = b.place('fx.Wrecked', 1, 200, 200);
    tank.slots.body?.changeHealth(-250); // 50 of 300 left
    const d = dockOf(bay);
    let ticks = 0;
    while (d.action(tank)) ticks++;
    // 250 missing over 300 ticks is 0.8333 a tick: 300 actions heal it, a 301st when the rounded per-tick amount falls a hair short; the next one ends the dock
    expect(ticks).toBeGreaterThanOrEqual(300);
    expect(ticks).toBeLessThanOrEqual(301);
    expect(tank.slots.body?.health).toBeCloseTo(300, 1);
  });

  it('a repair dock\'s healing rate is fixed when the docker arrives, whatever its health later', () => {
    const b = bWorld();
    const bay = b.place('fx.RepairBay', 1, 500, 500);
    const tank = b.place('fx.Wrecked', 1, 200, 200);
    tank.slots.body?.changeHealth(-150);
    const d = dockOf(bay);
    d.action(tank); // heals 150 / 300 = 0.5
    expect(tank.slots.body?.health).toBeCloseTo(150.5, 3);
    tank.slots.body?.changeHealth(-100); // damaged again while docked
    d.action(tank);
    expect(tank.slots.body?.health).toBeCloseTo(51 - 0.5 + 0.5 + 0, 0); // still +0.5 per action
  });
});
