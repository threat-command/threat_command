// 2050 AI economy plan, C1: Haulers jammed head to head in the lane between a Supply Yard and a warehouse (docs/plans/2050-ai-economy.md). A 2050 truck whose approach makes no headway gives
// way (ai/dock `jam`); before, a blocked approach re-planned for ever and two of these three Haulers never delivered. The spots, headings and loads are the jam measured in a Kiln v Argent game.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

const KILN = 2;

/** Tick of the first supply delivery by each of the three placed Haulers (null: none within `ticks`). */
function jam(ticks: number): (number | null)[] {
  const w = u2050World(2, undefined, 120);
  const yard = w.make('u2050.SupplyYard', KILN, 425, 317);
  const dock = w.make('u2050.SupplyDock', KILN, 450, 377);
  // one empty Hauler for the warehouse, two loaded ones for the yard
  const at: [number, number, number, number][] = [[496, 345, 89, 0], [490, 330, 74, 4], [485, 358, -69, 4]];
  const trucks = at.map(([x, y, deg, boxes]) => {
    const t = w.make('u2050.Hauler', KILN, x, y);
    t.yaw = (deg * Math.PI) / 180;
    t.slots.supplyTruck?.setBoxes(boxes);
    return t;
  });
  w.world.enqueue({ type: 'dock', player: KILN, objects: trucks.slice(0, 1).map((t) => t.id), target: dock.id });
  w.world.enqueue({ type: 'dock', player: KILN, objects: trucks.slice(1).map((t) => t.id), target: yard.id });
  const first = new Map<number, number>();
  for (let i = 0; i < ticks; i++) for (const e of w.run(1)) if (e.type === 'supplyDelivered' && !first.has(e.truck)) first.set(e.truck, e.tick);
  return trucks.map((t) => first.get(t.id) ?? null);
}

describe('three Haulers head to head between the Supply Yard and the warehouse', () => {
  // The bound is 1600 ticks, as in scenario hauler-dock-jam: the footprint fixes moved the dock slots and the third delivery lands later (backlog vsr5cgn07n69, dock-slot timing).
  it('every one of them delivers within 1600 ticks (before the fix the empty one and one loaded one never did)', () => {
    const first = jam(1600);
    expect(first.filter((t) => t === null)).toEqual([]);
    expect(Math.max(...(first as number[]))).toBeLessThanOrEqual(1600);
  });
});
