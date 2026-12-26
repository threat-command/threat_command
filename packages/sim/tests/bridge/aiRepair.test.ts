// The skirmish AI's bridge repair (Milestone 3b): `checkBridges` finds a destroyed bridge that joins the team's land to a waypoint, `update` sends a dozer to repair it and sends the dozer
// home. The AI player itself is a stand-in with the few members `BridgeRepair` uses (world view, economy, orders), so the test is about the repair logic and the pathfinder's
// `findBrokenBridge`, not about building a whole skirmish AI.

import { describe, expect, it } from 'vitest';
import type { ObjectView, SimObject } from '../../src';
import { heightField } from '../../src/map/synthetic';
import { BridgeRepair } from '../../src/aiplayer/bridges';
import { pathfinderOf } from '../../src/construction/queries';
import { BRIDGE_TEMPLATES } from '../fixtures/bridge';
import { bridgeWorld } from '../fixtures/bridgeWorld';

const gully = () => heightField(61, 31, (i) => (i <= 18 || i >= 42 ? 30 : 0), { id: 'synthetic.gully', bridgeTemplates: { ...BRIDGE_TEMPLATES, 'fx.BrLandmark': { ...BRIDGE_TEMPLATES['fx.BrLandmark'] } } });

function setup() {
  const w = bridgeWorld({ map: gully() });
  const bridge = w.world.create('fx.BrLandmark', 0, { x: 300, y: 150, z: 30 }, 0);
  w.world.buildComplete(bridge);
  w.run(2);
  const tank = w.place('fx.BrTank', 1, 100, 150);
  const dozer = w.place('fx.BDozer', 1, 100, 200);
  const econ = {
    repairDozer: 0,
    findDozer: (): ObjectView | null => dozer as unknown as ObjectView,
    queueDozer: (): void => { econ.queued++; },
    queued: 0,
  };
  const orders: unknown[] = [];
  const ai = {
    w: w.world as never,
    player: 1,
    econ,
    base: { center: { x: 60, y: 60 } },
    issue: (c: { type: string }) => { orders.push(c); w.world.enqueue(c as never); },
  };
  const repair = new BridgeRepair(ai as never);
  return { w, bridge, tank, dozer, econ, orders, repair };
}

describe('AI bridge repair', () => {
  it('finds nothing to repair while the bridge stands, and the bridge that joins the two sides once it is destroyed', () => {
    const { w, bridge, tank, repair } = setup();
    const pf = pathfinderOf(w.world)!;
    expect(pf.findBrokenBridge({ x: 100, y: 150 }, { x: 500, y: 150 }, ['ground'])).toBe(0);
    expect(repair.checkBridges(tank as unknown as ObjectView, [{ x: 500, y: 150 }])).toBe(false);
    bridge.slots.body!.kill(null);
    w.run(2);
    expect(pf.findBrokenBridge({ x: 100, y: 150 }, { x: 500, y: 150 }, ['ground'])).toBe(bridge.id);
    // two points on the same side need no bridge
    expect(pf.findBrokenBridge({ x: 100, y: 150 }, { x: 100, y: 250 }, ['ground'])).toBe(0);
    expect(repair.checkBridges(tank as unknown as ObjectView, [{ x: 100, y: 250 }, { x: 500, y: 150 }])).toBe(true);
    expect(repair.pending()).toEqual([bridge.id]);
    // queued once
    repair.checkBridges(tank as unknown as ObjectView, [{ x: 500, y: 150 }]);
    expect(repair.pending()).toEqual([bridge.id]);
  });

  it('sends the dozer, waits while it works, and sends it home when the bridge is whole', () => {
    const { w, bridge, tank, dozer, econ, orders, repair } = setup();
    bridge.slots.body!.kill(null);
    w.run(2);
    repair.checkBridges(tank as unknown as ObjectView, [{ x: 500, y: 150 }]);
    let ordered = -1;
    let home = -1;
    for (let t = 0; t < 4000 && home < 0; t++) {
      repair.update();
      w.run(1);
      if (ordered < 0 && orders.some((o) => (o as { type: string }).type === 'repair')) ordered = w.world.tick;
      if (orders.some((o) => (o as { type: string }).type === 'move')) home = w.world.tick;
    }
    expect(ordered).toBeGreaterThan(0);
    expect(home).toBeGreaterThan(ordered + 1400); // the repair itself takes 1500 ticks
    expect(bridge.slots.body!.damageState()).toBe('pristine');
    expect(repair.pending()).toEqual([]);
    expect(econ.repairDozer).toBe(0);
    expect((orders.find((o) => (o as { type: string }).type === 'move') as { to: { x: number; y: number } }).to).toEqual({ x: 60, y: 60 });
    void dozer as SimObject;
  });

  it('asks for a dozer when there is none', () => {
    const { w, bridge, tank, econ, repair } = setup();
    econ.findDozer = () => null;
    bridge.slots.body!.kill(null);
    w.run(2);
    repair.checkBridges(tank as unknown as ObjectView, [{ x: 500, y: 150 }]);
    repair.update();
    expect(econ.queued).toBe(1);
  });
});
