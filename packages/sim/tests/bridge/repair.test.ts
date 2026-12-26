// Repairing a landmark bridge with a dozer (Milestone 3b): the dozer works at a tower, under a scaffold that must be all the way up first; the bridge stays closed until the
// scaffold is gone, then opens. Arithmetic on the fixture: the bridge has 1000 hit points and the dozer repairs 2 percent of the maximum a second, so 20 per second, 2/3 a tick.
// The gully map of bridges.test.ts: plateaus at 30 either side of a valley, the landmark deck x 150..450 at z 30.

import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { heightField } from '../../src/map/synthetic';
import { bridgeControllerOf } from '../../src/bridge';
import { BRIDGE_TEMPLATES } from '../fixtures/bridge';
import { bridgeWorld } from '../fixtures/bridgeWorld';
import type { BridgeWorld } from '../fixtures/bridgeWorld';

const gully = () => heightField(61, 31, (i) => (i <= 18 || i >= 42 ? 30 : 0), { id: 'synthetic.gully', bridgeTemplates: { ...BRIDGE_TEMPLATES, 'fx.BrLandmark': { ...BRIDGE_TEMPLATES['fx.BrLandmark'] } } });

function setup(): { w: BridgeWorld; bridge: SimObject; open(): boolean } {
  const w = bridgeWorld({ map: gully() });
  const bridge = w.world.create('fx.BrLandmark', 0, { x: 300, y: 150, z: 30 }, 0);
  w.world.buildComplete(bridge);
  w.run(2);
  const pf = w.world.services.pathfinder;
  return { w, bridge, open: () => pf.reachable({ x: 100, y: 150 }, { x: 500, y: 150 }, ['ground']) };
}

describe('dozer repair of a bridge', () => {
  it('refuses while bridge repair is switched off', () => {
    const w = bridgeWorld({ map: gully() });
    const gd = w.world.gameData as { bridgeRepair?: boolean };
    gd.bridgeRepair = false; // the game data object is shared by the whole file: put it back
    try {
      const bridge = w.world.create('fx.BrLandmark', 0, { x: 300, y: 150, z: 30 }, 0);
      w.world.buildComplete(bridge);
      bridge.slots.body!.changeHealth(-500);
      const dozer = w.place('fx.BDozer', 1, 100, 200);
      w.world.enqueue({ type: 'repair', player: 1, objects: [dozer.id], target: bridge.id });
      w.run(5);
      expect(w.of('commandRejected').map((e) => e.reason)).toEqual(['busy']);
      expect(dozer.slots.dozer?.task()).toBe('none');
    } finally {
      delete gd.bridgeRepair;
    }
  });

  it('raises a scaffold, restores the health at 20 a second, takes the scaffold down and reopens the bridge', () => {
    const { w, bridge, open } = setup();
    const body = bridge.slots.body!;
    body.kill(null);
    w.run(2);
    expect(body.damageState()).toBe('rubble');
    expect(open()).toBe(false);
    const dozer = w.place('fx.BDozer', 1, 100, 200);
    w.world.enqueue({ type: 'repair', player: 1, objects: [dozer.id], target: bridge.id });
    let healStart = -1;
    let stillTick = -1; // the first tick the scaffold is up and no piece is moving
    let scaffoldSeen = false;
    let closedDuringRepair = true;
    let done = -1;
    for (let t = 0; t < 4000 && done < 0; t++) {
      w.run(1);
      const ctl = bridgeControllerOf(bridge)!;
      if (ctl.scaffoldPresent()) scaffoldSeen = true;
      if (stillTick < 0 && ctl.scaffoldPresent() && !ctl.isScaffoldInMotion()) stillTick = w.world.tick;
      if (body.health > 0 && healStart < 0) healStart = w.world.tick;
      if (body.health > 0 && body.health < 1000 && open()) closedDuringRepair = false;
      if (body.health >= 1000) done = w.world.tick;
    }
    expect(scaffoldSeen).toBe(true);
    expect(stillTick).toBeGreaterThan(0);
    expect(healStart).toBeGreaterThanOrEqual(stillTick); // the healing starts only once the scaffold is all the way up
    expect(healStart).toBeGreaterThan(0);
    expect(done).toBeGreaterThan(healStart);
    // 1000 hit points at 2/3 a tick: 1500 ticks (+-3 for the claim renewals)
    expect(done - healStart + 1).toBeGreaterThanOrEqual(1497);
    expect(done - healStart + 1).toBeLessThanOrEqual(1503);
    expect(closedDuringRepair).toBe(true);
    // the dozer finishes, the scaffold goes, the layer opens
    w.run(600);
    const ctl = bridgeControllerOf(bridge)!;
    expect(ctl.scaffoldPresent()).toBe(false);
    expect(body.damageState()).toBe('pristine');
    expect(open()).toBe(true);
    expect(bridge.template.kinds.includes('bridge')).toBe(true);
    expect(w.world.objects().filter((o) => o.template.id === 'fx.BrScaffold' || o.template.id === 'fx.BrScaffoldSupport')).toHaveLength(0); // all sunk and gone
  });
});
