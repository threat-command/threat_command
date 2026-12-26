// One availability path (decision M5-D1) in the merged engine: WP-A's `buttonStatus` gates the `build`, `sell` and `cancelBuild` commands
// that WP-B's dozer and build assistant carry out, and the control bar's verdict equals what the sim does. Real parts (A and B bound).
import { describe, expect, it } from 'vitest';
import type { CommandRejectReason, SimObject } from '../../src';
import { actionButton, buildButton, buttonStatus } from '../../src/commands';
import { aWorld } from '../fixtures/baseA';
import { bWorld } from '../fixtures/baseBWorld';
import type { BWorld } from '../fixtures/baseBWorld';

const rejections = (b: BWorld): CommandRejectReason[] => b.of('commandRejected').map((e) => e.reason);
const build = (b: BWorld, dozer: SimObject, template: string, x = 420, y = 300): void =>
  b.world.enqueue({ type: 'build', player: dozer.owner, objects: [dozer.id], template, pos: { x, y }, yaw: 0 });

describe('build: the command is accepted exactly when the bar\'s button is active', () => {
  it('active button: the structure is placed and money is withdrawn once', () => {
    const b = bWorld();
    b.place('fx.PowerPlant', 1, 100, 100);
    const dozer = b.place('fx.BDozer', 1, 300, 300);
    const button = buildButton(b.world, dozer, 'fx.Barracks');
    expect(button && buttonStatus(b.world, dozer, button).state).toBe('active');
    const before = b.world.players[1]?.money as number;
    build(b, dozer, 'fx.Barracks');
    b.run(2);
    expect(rejections(b)).toEqual([]);
    expect(b.world.objects().filter((o) => o.template.id === 'fx.Barracks')).toHaveLength(1);
    expect(before - (b.world.players[1]?.money as number)).toBe(b.world.content.template('fx.Barracks')?.cost.money);
  });

  it('a button the bar shows as busy / unaffordable / locked is refused with the same reason and costs nothing', () => {
    const b = bWorld({ money: 100 });
    const dozer = b.place('fx.BDozer', 1, 300, 300);
    const button = buildButton(b.world, dozer, 'fx.Barracks');
    const verdict = button === undefined ? undefined : buttonStatus(b.world, dozer, button);
    expect(verdict?.state).not.toBe('active');
    build(b, dozer, 'fx.Barracks');
    b.run(2);
    expect(rejections(b)).toEqual([verdict?.reason]);
    expect(b.world.objects().filter((o) => o.template.id === 'fx.Barracks')).toHaveLength(0);
    expect(b.world.players[1]?.money).toBe(100);
  });

  it('while the dozer builds, the bar and the command both say busy; the slot itself still takes a replacement order', () => {
    const b = bWorld();
    b.place('fx.PowerPlant', 1, 100, 100);
    const dozer = b.place('fx.BDozer', 1, 300, 300);
    build(b, dozer, 'fx.Barracks');
    b.run(40);
    const button = buildButton(b.world, dozer, 'fx.Barracks');
    expect(button && buttonStatus(b.world, dozer, button)).toMatchObject({ state: 'restricted', reason: 'busy' });
    build(b, dozer, 'fx.Barracks', 420, 500);
    b.run(2);
    expect(rejections(b)).toEqual(['busy']);
    expect(dozer.slots.dozer?.construct('fx.Barracks', { x: 420, y: 500 }, 0).ok).toBe(true);
  });
});

describe('sell and cancelBuild go through the same verdict, then WP-B\'s build assistant', () => {
  it('sell: refused when the bar says so (a subdued building), carried out otherwise', () => {
    const b = bWorld();
    const ok = b.place('fx.Barracks', 1, 300, 300);
    const subdued = b.place('fx.Barracks', 1, 600, 300);
    b.world.setDisabled(subdued, 'subdued', true);
    const sellButton = actionButton(b.world, subdued, 'sell');
    expect(sellButton && buttonStatus(b.world, subdued, sellButton)).toMatchObject({ state: 'restricted', reason: 'busy' });
    b.world.enqueue({ type: 'sell', player: 1, objects: [ok.id, subdued.id] });
    b.run(3);
    expect(rejections(b)).toEqual(['busy']);
    expect(b.of('sold').length).toBe(0);
    b.run(200);
    expect(b.of('sold').map((e) => e.id)).toEqual([ok.id]);
  });

  it('cancelBuild: the full cost comes back exactly once (EA GameLogicDispatch.cpp:1458), not half, not twice', () => {
    const b = bWorld();
    b.place('fx.PowerPlant', 1, 100, 100);
    const dozer = b.place('fx.BDozer', 1, 300, 300);
    const start = b.world.players[1]?.money as number;
    const cost = b.world.content.template('fx.Barracks')?.cost.money as number;
    build(b, dozer, 'fx.Barracks');
    b.run(60);
    const site = b.world.objects().find((o) => o.template.id === 'fx.Barracks') as SimObject;
    expect(b.world.players[1]?.money).toBe(start - cost);
    b.world.enqueue({ type: 'cancelBuild', player: 1, objects: [site.id] });
    b.run(5);
    expect(b.of('constructionCancelled').map((e) => e.refund)).toEqual([cost]);
    expect(b.world.players[1]?.money).toBe(start);
    b.run(200);
    expect(b.world.players[1]?.money).toBe(start); // nothing else refunds it later
  });
});

describe('WP-A\'s production exits use WP-B\'s pieces', () => {
  it('a produced unit\'s rally goal is snapped by the pathfinder\'s adjustDestination, not left on a footprint obstacle', () => {
    const b = bWorld();
    const pf = b.world.services.pathfinder as unknown as { adjustDestination?: (o: SimObject, g: { x: number; y: number }) => { x: number; y: number } };
    expect(typeof pf.adjustDestination).toBe('function');
    const wall = b.place('fx.Barracks', 1, 600, 400); // a structure's footprint is an obstacle (sweep in the build assistant)
    const tank = b.place('fx.Tank', 1, 300, 300);
    const snapped = pf.adjustDestination!(tank, { x: wall.pos.x, y: wall.pos.y });
    expect(Math.hypot(snapped.x - wall.pos.x, snapped.y - wall.pos.y)).toBeGreaterThan(5);
  });

  it('a truck trained at a supply-center exit starts gathering on its own (the real truck, not a stand-in): it leaves idle', () => {
    const a = aWorld();
    const factory = a.world.create('fx.TruckFactory', 1, { x: 300, y: 300, z: 0 }, 0);
    a.world.buildComplete(factory);
    a.world.create('fx.SupplyDock', 1, { x: 700, y: 300, z: 0 }, 0);
    a.world.create('fx.PowerPlant', 1, { x: 900, y: 600, z: 0 }, 0);
    a.world.enqueue({ type: 'train', player: 1, objects: [factory.id], template: 'fx.Truck' });
    a.step(310);
    const made = a.ofType('unitProduced')[0];
    expect(made).toBeDefined();
    const truck = a.world.get(made!.id) as SimObject;
    expect(truck.slots.supplyTruck).toBeDefined();
    a.step(400); // an idle truck would still be standing at the end of its exit path
    expect(a.ofType('docked').filter((e) => e.docker === truck.id).length).toBeGreaterThan(0);
  });
});
