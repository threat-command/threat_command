// Bridges on a synthetic gully map (Milestone 3b): a 30-high plateau on both sides of a valley floor at 0 that is open to the north and south. A 60-wide bridge joins the plateaus
// (deck 30.25 at both ends), so the valley floor is 30 under the deck. Every expectation is arithmetic on that map, not a sim run.
//
//   map: 60 x 30 cells (600 x 300 units). Sample height 30 for i <= 18 or i >= 42, else 0, so the cells at i = 18 and i = 41 are cliffs (30 > 9.8) and the valley floor is the
//   cells 19..40 (world x 190..410). The bridge: (160, 150) -> (440, 150), width 60, so the deck is x 160..440, y 120..180.

import { describe, expect, it } from 'vitest';
import type { MapBridge, SimObject } from '../../src';
import { heightField } from '../../src/map/synthetic';
import { BridgeGeometry, cornersFromBox } from '../../src/bridge/geometry';
import { BRIDGE_TEMPLATES } from '../fixtures/bridge';
import { bridgeWorld } from '../fixtures/bridgeWorld';
import type { BridgeWorld } from '../fixtures/bridgeWorld';

const bridgeAcross = (name?: string): MapBridge => ({ template: 'fx.Bridge', from: { x: 160, y: 150 }, to: { x: 440, y: 150 }, scale: 1, minY: -30, maxY: 30, ...(name === undefined ? {} : { name }) });

function gully(withBridge = true) {
  return heightField(61, 31, (i) => (i <= 18 || i >= 42 ? 30 : 0), {
    id: 'synthetic.gully',
    ...(withBridge ? { bridges: [bridgeAcross('deck')] } : {}),
    bridgeTemplates: { ...BRIDGE_TEMPLATES, 'fx.BrLandmark': { ...BRIDGE_TEMPLATES['fx.BrLandmark'] } },
  });
}

const layerOf = (o: SimObject): number => o.pathLayer;
const to = (w: BridgeWorld, o: SimObject, x: number, y: number): void => w.world.enqueue({ type: 'move', player: 1, objects: [o.id], to: { x, y } });

describe('bridge geometry (EA Bridge)', () => {
  const g = new BridgeGeometry({
    from: { x: 160, y: 150, z: 30.25 }, to: { x: 440, y: 150, z: 30.25 },
    fromLeft: { x: 160, y: 180, z: 30.25 }, fromRight: { x: 160, y: 120, z: 30.25 },
    toLeft: { x: 440, y: 180, z: 30.25 }, toRight: { x: 440, y: 120, z: 30.25 }, width: 60,
  });

  it('is on the deck exactly inside its rectangle', () => {
    expect(g.isPointOnBridge(300, 150)).toBe(true);
    expect(g.isPointOnBridge(161, 121)).toBe(true);
    expect(g.isPointOnBridge(159, 150)).toBe(false);
    expect(g.isPointOnBridge(300, 119)).toBe(false);
    expect(g.isPointOnBridge(300, 181)).toBe(false);
  });

  it('has the deck plane through its corners: level across, sloping along', () => {
    expect(g.heightAt(300, 150)).toBeCloseTo(30.25, 9);
    const sloped = new BridgeGeometry({
      from: { x: 0, y: 0, z: 10 }, to: { x: 100, y: 0, z: 20 }, fromLeft: { x: 0, y: 20, z: 10 }, fromRight: { x: 0, y: -20, z: 10 },
      toLeft: { x: 100, y: 20, z: 20 }, toRight: { x: 100, y: -20, z: 20 }, width: 40,
    });
    expect(sloped.heightAt(50, 0)).toBeCloseTo(15, 9);
    expect(sloped.heightAt(50, 15)).toBeCloseTo(15, 9); // level across
    expect(sloped.heightAt(25, -10)).toBeCloseTo(12.5, 9);
    const n = sloped.normal();
    expect(n.x).toBeLessThan(0); // the deck rises toward +x, so its normal leans back
    expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 9);
  });

  it('builds a landmark bridge from its box: corners at the object height', () => {
    const c = cornersFromBox({ x: 300, y: 150, z: 30 }, 1, 0, 150, 40);
    expect(c.fromLeft).toEqual({ x: 150, y: 190, z: 30 });
    expect(c.toRight).toEqual({ x: 450, y: 110, z: 30 });
    expect(c.width).toBe(80);
  });
});

describe('bridge layers in the pathfinder', () => {
  it('without the bridge the plateaus are not connected, with it they are', () => {
    const without = bridgeWorld({ map: gully(false) });
    const a = without.place('fx.BrTank', 1, 100, 150);
    expect(without.world.services.pathfinder.reachable({ x: 100, y: 150 }, { x: 500, y: 150 }, ['ground'])).toBe(false);
    const withB = bridgeWorld({ map: gully() });
    expect(withB.world.services.pathfinder.reachable({ x: 100, y: 150 }, { x: 500, y: 150 }, ['ground'])).toBe(true);
    expect(a.pathLayer).toBe(0);
  });

  it('a tank crosses the deck at the deck height and arrives on the far plateau on the ground', () => {
    const w = bridgeWorld({ map: gully() });
    const tank = w.place('fx.BrTank', 1, 100, 150);
    w.run(2);
    to(w, tank, 500, 150);
    let onDeck = 0;
    let zOnDeck = 0;
    for (let t = 0; t < 600; t++) {
      w.run(1);
      if (layerOf(tank) === 1) {
        onDeck++;
        if (tank.pos.x > 280 && tank.pos.x < 320) zOnDeck = tank.pos.z;
      }
      if (tank.pos.x > 495) break;
    }
    expect(onDeck).toBeGreaterThan(80); // 240 units of deck at 2 per tick
    expect(zOnDeck).toBeCloseTo(30.25 + 2.5, 1); // the deck plane plus the 2.5 a unit stands above it
    expect(tank.pos.x).toBeGreaterThan(495);
    expect(layerOf(tank)).toBe(0);
    expect(tank.pos.z).toBeCloseTo(30, 1);
  });

  it('a unit passes under the deck on the valley floor while another stands on it', () => {
    const w = bridgeWorld({ map: gully() });
    const under = w.place('fx.BrTank', 1, 300, 150);
    const over = w.place('fx.BrTank', 1, 100, 150);
    w.run(2);
    expect(under.pos.z).toBeCloseTo(0, 1);
    expect(layerOf(under)).toBe(0);
    to(w, over, 500, 150);
    let crossedOverIt = false;
    // 400 units at 2 a tick is 200 ticks: a unit held by the one under the deck would not be across in 280
    for (let t = 0; t < 280 && over.pos.x < 495; t++) {
      w.run(1);
      if (Math.hypot(over.pos.x - under.pos.x, over.pos.y - under.pos.y) < 10) {
        crossedOverIt = true;
        expect(layerOf(over)).toBe(1);
        expect(over.pos.z - under.pos.z).toBeGreaterThan(30);
      }
    }
    expect(crossedOverIt).toBe(true);
    expect(under.pos.x).toBeCloseTo(300, 0); // never pushed
    expect(under.pos.y).toBeCloseTo(150, 0);
    expect(over.pos.x).toBeGreaterThan(495);
  });

  it('the ground under a ramp end is not walkable but the entry cells beside the deck are', () => {
    const w = bridgeWorld({ map: gully() });
    const g = w.world.services.pathfinder as unknown as { grid: import('../../src/path/grid').PathGrid };
    const cell = (x: number, y: number): number => g.grid.index(g.grid.cellX(x), g.grid.cellY(y));
    // the ground at (175, 150) is under the first metres of deck, 0.25 below it: a bridge piece
    expect(g.grid.type[cell(175, 150)]).toBe(6);
    // ... and the layer there is clear
    expect(g.grid.type[g.grid.cellOn(1, g.grid.cellX(175), g.grid.cellY(150))]).toBe(0);
    // the valley floor under the middle of the deck is plain ground
    expect(g.grid.type[cell(300, 150)]).toBe(0);
    // an entry cell joins the two layers in both directions
    const entries = [...Array(g.grid.total).keys()].filter((i) => g.grid.layerOf[i] === 1 && g.grid.connect[i] !== -1);
    expect(entries.length).toBeGreaterThan(6);
    for (const e of entries) expect(g.grid.connect[g.grid.connect[e] as number]).toBe(e);
  });
});

describe('a landmark bridge: damage, rubble, reopening', () => {
  const landmarkMap = (): ReturnType<typeof gully> => gully(false);

  function setup() {
    const w = bridgeWorld({ map: landmarkMap() });
    const bridge = w.world.create('fx.BrLandmark', 0, { x: 300, y: 150, z: 30 }, 0);
    w.world.buildComplete(bridge);
    w.run(2);
    return { w, bridge };
  }

  it('registers a layer from its box and four towers at its corners', () => {
    const { w, bridge } = setup();
    const pf = w.world.services.pathfinder as unknown as { grid: import('../../src/path/grid').PathGrid };
    expect(pf.grid.layers).toHaveLength(1);
    const towers = w.world.objects().filter((o) => o.template.id === 'fx.BrTower');
    expect(towers).toHaveLength(4);
    // a tower sits at a corner, pushed out along the end line by half its box (5): the left corners are at y = 190, the right at 110
    expect(towers.map((t) => [Math.round(t.pos.x), Math.round(t.pos.y)]).sort()).toEqual([[150, 105], [150, 195], [450, 105], [450, 195]]);
    expect(w.world.services.pathfinder.reachable({ x: 100, y: 150 }, { x: 500, y: 150 }, ['ground'])).toBe(true);
    expect(bridge.slots.body?.damageState()).toBe('pristine');
  });

  it('shares damage with its towers: a hit on the bridge hurts every tower in proportion', () => {
    const { w, bridge } = setup();
    const body = bridge.slots.body!;
    body.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 100, weapon: null });
    expect(body.health).toBe(900);
    // towers have one hit point; 10 percent of the bridge is 10 percent of a tower, which an immortal body floors at 1
    expect(w.world.objects().filter((o) => o.template.id === 'fx.BrTower').every((t) => (t.slots.body?.health ?? 0) === 1)).toBe(true);
  });

  it('rubble closes the layer, kills what stands on it and sends the rest around: the plateaus are cut', () => {
    const { w, bridge } = setup();
    const tank = w.place('fx.BrTank', 1, 100, 150);
    const other = w.place('fx.BrTank', 1, 520, 150);
    w.run(2);
    to(w, tank, 500, 150);
    let guard = 0;
    while (layerOf(tank) !== 1 && guard++ < 400) w.run(1);
    expect(layerOf(tank)).toBe(1);
    // the bridge is destroyed while the tank is on it
    bridge.slots.body!.kill(null);
    w.run(3);
    expect(bridge.slots.body?.damageState()).toBe('rubble');
    expect(w.world.objects().includes(tank) && tank.slots.body!.health > 0).toBe(false); // it fell and died
    expect(w.of('objectDied').some((e) => e.victim === tank.id && e.deathType === 'splatted')).toBe(true);
    expect(other.slots.body!.health).toBeGreaterThan(0);
    expect(w.world.services.pathfinder.reachable({ x: 100, y: 150 }, { x: 500, y: 150 }, ['ground'])).toBe(false);
  });

  it('a unit on its way gets a new path when the bridge goes down', () => {
    const { w, bridge } = setup();
    const tank = w.place('fx.BrTank', 1, 100, 150);
    w.run(2);
    to(w, tank, 500, 150);
    w.run(20); // still on the west plateau, heading for the bridge
    expect(tank.pos.x).toBeLessThan(180);
    bridge.slots.body!.kill(null);
    w.run(5);
    // the route through the closed deck is planned again at once: the goal is unreachable, so the tank stops where it is instead of walking on at the closed deck
    expect((tank.slots.locomotion as { state(): string }).state()).toBe('idle');
    const stoppedAt = tank.pos.x;
    w.run(195);
    // there is no way across now: the tank has stopped short of the far plateau and is not on a layer
    expect(tank.pos.x).toBeLessThan(200);
    expect(Math.abs(tank.pos.x - stoppedAt)).toBeLessThan(1);
    expect(layerOf(tank)).toBe(0);
  });
});
