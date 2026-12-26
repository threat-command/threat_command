// Selling and cancelling a construction (WP-B; EA BuildAssistant::sellObject / update, MSG_DOZER_CANCEL_CONSTRUCT;
// docs/components/sell.md). The 45 + 135 tick timeline is in tests/vectors/construction.json.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ProductionSlot, SimObject } from '../../src';
import { bWorld } from '../fixtures/baseBWorld';
import type { BWorld } from '../fixtures/baseBWorld';

const vec = (JSON.parse(readFileSync(new URL('../vectors/construction.json', import.meta.url), 'utf8')) as { sell: { scaffoldTicks: number; countdownTicks: number; objectDestroyedAfterSellTick: number } }).sell;

const sellAt = (b: BWorld, obj: SimObject, player = 1): void => b.world.enqueue({ type: 'sell', player, objects: [obj.id] });

describe('sell (gate m5-b-sell, synthetic twin)', () => {
  it('a barracks (cost 600, no refund set) pays half, a supply center (refund 400) pays 400, and each is gone 180 ticks after the order', () => {
    const b = bWorld();
    const barracks = b.place('fx.Barracks', 1, 300, 300);
    const center = b.place('fx.BUsaCenter', 1, 700, 300);
    b.run(2);
    const start = b.world.tick + 1;
    sellAt(b, barracks);
    sellAt(b, center);
    b.run(vec.objectDestroyedAfterSellTick + 5);
    expect(b.of('sold').map((e) => [e.id, e.refund])).toEqual([[center.id, 400], [barracks.id, 300]]); // newest sale first, as EA's list
    expect(b.world.players[1]?.money).toBe(10000 + 300 + 400);
    for (const o of [barracks, center]) {
      const gone = b.of('objectDestroyed').find((e) => e.id === o.id);
      expect(gone?.tick).toBe(start + vec.objectDestroyedAfterSellTick);
    }
  });

  it('the refund is the template\'s own when it has one, never "always 50 percent" (mutation 17)', () => {
    const b = bWorld();
    const center = b.place('fx.BUsaCenter', 1, 700, 300); // cost 2000: half would be 1000
    sellAt(b, center);
    b.run(200);
    expect(b.world.players[1]?.money).toBe(10000 + 400);
  });

  it('the construction percent runs 99.9 for 45 ticks, then falls by 100 / 90 per tick to -50', () => {
    const b = bWorld();
    const barracks = b.place('fx.Barracks', 1, 300, 300);
    sellAt(b, barracks);
    b.run(1);
    expect(barracks.constructionPercent).toBeCloseTo(99.9, 3);
    b.run(vec.scaffoldTicks - 1); // tick 45 after the order: the first decrement happens when 45 ticks have passed
    expect(barracks.constructionPercent).toBeCloseTo(99.9, 3);
    b.run(1);
    expect(barracks.constructionPercent).toBeCloseTo(99.9 - 100 / 90, 2);
    b.run(89 - 0);
    expect(barracks.constructionPercent).toBeCloseTo(99.9 - (1 + 89) * (100 / 90), 1); // 90 decrements: about -0.1
    expect(barracks.constructionPercent).toBeLessThan(0.5);
    expect(barracks.constructionPercent).toBeGreaterThan(-2.5);
    b.run(1);
    expect(b.of('sold').length).toBe(0); // still selling: payment comes at -50
  });

  it('while selling: sold status, scaffold conditions, unselectable; the building still counts for power until it is gone', () => {
    const b = bWorld();
    const center = b.place('fx.BUsaCenter', 1, 300, 300); // consumes 1 power
    expect(b.world.players[1]?.energyConsumption).toBe(1);
    sellAt(b, center);
    b.run(60);
    expect((center.status[0] ?? 0) & (1 << 21)).not.toBe(0); // sold
    expect((center.status[0] ?? 0) & (1 << 4)).not.toBe(0); // unselectable
    expect(b.world.players[1]?.energyConsumption).toBe(1);
    b.run(130);
    expect(b.world.players[1]?.energyConsumption).toBe(0); // destroyed: no longer counted
  });

  it('production is cancelled and refunded when the sale starts and again (as a no-op) when it ends', () => {
    const b = bWorld();
    const barracks = b.place('fx.Barracks', 1, 300, 300);
    const calls: boolean[] = [];
    barracks.slots.production = { cancelAll: (refund: boolean) => void calls.push(refund) } as unknown as ProductionSlot;
    sellAt(b, barracks);
    b.run(1);
    expect(calls).toEqual([true]);
    b.run(200);
    expect(calls).toEqual([true, true]);
  });

  it('refuses: a second sale of the same building, a structure still under construction, a non-structure, a foreign building', () => {
    const b = bWorld();
    const barracks = b.place('fx.Barracks', 1, 300, 300);
    const site = b.place('fx.Barracks', 1, 500, 300, { complete: false, percent: 30 });
    const tank = b.place('fx.Tank', 1, 600, 600);
    const enemy = b.place('fx.Barracks', 2, 800, 300);
    sellAt(b, barracks);
    sellAt(b, barracks);
    sellAt(b, site);
    sellAt(b, tank);
    sellAt(b, enemy);
    b.run(2);
    const reasons = b.of('commandRejected').map((e) => [e.objects[0], e.reason]);
    // the verdict is WP-A's `canSell`, the same one the control bar draws: a sale in progress and a site are `busy`
    expect(reasons).toContainEqual([barracks.id, 'busy']);
    expect(reasons).toContainEqual([site.id, 'busy']);
    expect(reasons).toContainEqual([tank.id, 'notInCommandSet']);
    expect(reasons).toContainEqual([enemy.id, 'notOwner']);
  });

  it('the sale is part of the state hash (a world with a sale in progress hashes differently)', () => {
    const a = bWorld();
    const c = bWorld();
    const sa = a.place('fx.Barracks', 1, 300, 300);
    c.place('fx.Barracks', 1, 300, 300);
    sellAt(a, sa);
    a.run(3);
    c.run(3);
    expect(a.world.hash()).not.toBe(c.world.hash());
  });

  it('a building destroyed during its sale is not paid for', () => {
    const b = bWorld();
    const barracks = b.place('fx.Barracks', 1, 300, 300);
    sellAt(b, barracks);
    b.run(20);
    b.world.destroy(barracks.id);
    b.run(250);
    expect(b.of('sold')).toEqual([]);
    expect(b.world.players[1]?.money).toBe(10000);
  });
});

describe('cancel a construction', () => {
  it('refunds the full cost (GameLogicDispatch.cpp:1458), kills the site, and frees the dozer', () => {
    const b = bWorld();
    const dozer = b.place('fx.BDozer', 1, 300, 300);
    b.place('fx.PowerPlant', 1, 100, 100);
    b.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.Barracks', pos: { x: 400, y: 300 }, yaw: 0 });
    b.run(100);
    const site = b.world.objects().find((o) => o.template.id === 'fx.Barracks') as SimObject;
    expect(b.world.players[1]?.money).toBe(10000 - 600);
    b.world.enqueue({ type: 'cancelBuild', player: 1, objects: [site.id] });
    b.run(3);
    expect(b.world.players[1]?.money).toBe(10000);
    expect(b.of('constructionCancelled')).toEqual([{ type: 'constructionCancelled', tick: b.world.tick - 2, id: site.id, refund: 600 }]);
    expect(b.of('objectDied').map((e) => e.victim)).toContain(site.id);
    expect(dozer.slots.dozer?.task()).toBe('none');
  });

  it('refuses a finished structure', () => {
    const b = bWorld();
    const barracks = b.place('fx.Barracks', 1, 300, 300);
    b.world.enqueue({ type: 'cancelBuild', player: 1, objects: [barracks.id] });
    b.run(2);
    expect(b.of('commandRejected').map((e) => e.reason)).toEqual(['invalidTarget']);
    expect(b.world.players[1]?.money).toBe(10000);
  });
});
