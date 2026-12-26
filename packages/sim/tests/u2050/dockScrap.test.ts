// 2050 long-term income, track D (docs/plans/2050-long-term-income.md section 3.3): an empty supply dock is a scrap source for Fray's Tinkers. Expected numbers are written out by hand:
// a Tinker takes 7 scrap every 2 seconds at an empty dock and a dock seats two, so the dock gives 7 scrap a second in all; each scrap pays 0.5 money, so 20 seconds are 140 scrap and 70 money (each Tinker carries the odd half, so a window of whole pairs of takes is exact).
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;

const dockWith = (g: U2050World, boxes: number, x: number, y: number): SimObject => {
  const d = g.make('u2050.SupplyDock', 0, x, y);
  d.slots.dock?.setBoxes?.(boxes);
  return d;
};
const scrap = (g: U2050World, p = FRAY): number => g.world.players[p]?.scrap ?? 0;
/** The ids of the Tinkers whose gather target is the dock. */
const workers = (g: U2050World, dock: SimObject): number[] =>
  g.world.objects().filter((o) => o.template.id === 'u2050.Tinker' && (o.components.find((c) => c.type === 'scrapGather') as unknown as { target: number | null }).target === dock.id).map((o) => o.id);
const money = (g: U2050World, p = FRAY): number => g.world.players[p]?.money ?? 0;

/** Runs until both Tinkers stand at the dock and the first take has landed; returns the tick count it took. */
function settle(g: U2050World): void {
  expect(g.until(() => scrap(g) >= 5, 30 * 40)).toBe(true);
}

describe('an empty dock is a scrap source for Tinkers', () => {
  it('two Tinkers at an empty dock gather 7 scrap and 3.5 money a second together, twenty seconds being 140 and 70', () => {
    const g = u2050World(1);
    const dock = dockWith(g, 0, 500, 500);
    const a = g.make('u2050.Tinker', FRAY, 420, 500);
    const b = g.make('u2050.Tinker', FRAY, 580, 500);
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: [a.id, b.id], target: dock.id });
    settle(g);
    g.run(30 * 2); // both are in place and the take cycle is steady
    const s0 = scrap(g);
    const m0 = money(g);
    g.run(30 * 20);
    expect(scrap(g) - s0).toBe(140);
    expect(money(g) - m0).toBe(70);
    expect(workers(g, dock)).toEqual([a.id, b.id]);
  });

  it('a third Tinker is refused a seat, and the dock still gives no more than 7 a second', () => {
    const g = u2050World(1);
    const dock = dockWith(g, 0, 500, 500);
    const ids = [420, 580, 500].map((x, i) => g.make('u2050.Tinker', FRAY, x, 420 + i * 10).id);
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: ids, target: dock.id });
    g.run(30 * 1);
    expect(workers(g, dock)).toHaveLength(2);
    g.run(30 * 14);
    const s0 = scrap(g);
    g.run(30 * 20);
    expect(scrap(g) - s0).toBe(140);
  });

  it('a dock that still holds stock gives no scrap, to an order or to an idle Tinker', () => {
    const g = u2050World(1);
    const dock = dockWith(g, 3, 500, 500);
    const t = g.make('u2050.Tinker', FRAY, 520, 500);
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: [t.id], target: dock.id });
    g.run(30 * 30);
    expect(scrap(g)).toBe(0);
    expect(workers(g, dock)).toEqual([]);
  });

  it('a Tinker with a stocked dock in its reach leaves the empty dock alone', () => {
    const g = u2050World(1);
    dockWith(g, 0, 500, 500);
    dockWith(g, 200, 900, 900);
    g.make('u2050.Tinker', FRAY, 520, 500);
    g.run(30 * 30);
    expect(scrap(g)).toBe(0);
  });

  it('a computer Fray Tinker works its empty home dock when the only stocked dock stands 2400 away, past the unscaled reach of 2000 but inside the AI-doubled 4000', () => {
    const g = u2050World(1, undefined, 600, undefined, [
      { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
      { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
      { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000, type: 'computer' },
    ]);
    const home = dockWith(g, 0, 500, 500);
    dockWith(g, 200, 2900, 500);
    g.make('u2050.Tinker', FRAY, 520, 500);
    g.make('u2050.Tinker', FRAY, 530, 520);
    g.run(30 * 40);
    expect(workers(g, home)).toHaveLength(2);
    expect(scrap(g)).toBeGreaterThan(0);
  });

  it('an idle Tinker with no stocked dock in reach walks to the nearest empty dock by itself, and the second one takes the other seat', () => {
    const g = u2050World(1);
    const near = dockWith(g, 0, 500, 500);
    const far = dockWith(g, 0, 1100, 500);
    const a = g.make('u2050.Tinker', FRAY, 300, 500);
    const b = g.make('u2050.Tinker', FRAY, 310, 520);
    const c = g.make('u2050.Tinker', FRAY, 320, 540);
    g.run(30 * 40);
    expect(workers(g, near)).toHaveLength(2);
    expect(workers(g, far)).toHaveLength(1);
    expect([a, b, c].every((t) => t.slots.supplyTruck !== undefined)).toBe(true);
    expect(scrap(g)).toBeGreaterThan(0);
  });

  it('a Kiln player gets nothing from an empty dock, whatever it does', () => {
    const g = u2050World(1);
    const dock = dockWith(g, 0, 500, 500);
    const hauler = g.make('u2050.Hauler', KILN, 520, 500);
    const k = g.make('u2050.Rattler', KILN, 480, 500);
    g.world.enqueue({ type: 'gatherScrap', player: KILN, objects: [hauler.id, k.id], target: dock.id });
    g.run(30 * 30);
    expect(scrap(g, KILN)).toBe(0);
    expect(money(g, KILN)).toBe(100000);
    expect(workers(g, dock)).toEqual([]);
  });

  it('the dock never runs out', () => {
    const g = u2050World(1);
    const dock = dockWith(g, 0, 500, 500);
    const a = g.make('u2050.Tinker', FRAY, 480, 500);
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: [a.id], target: dock.id });
    g.run(30 * 120);
    // one Tinker takes 5 every 2 seconds once in place: well over 250 in two minutes, and the dock has no stock to run out of
    expect(scrap(g)).toBeGreaterThan(250);
    expect(g.world.get(dock.id)).toBeDefined();
  });
});
