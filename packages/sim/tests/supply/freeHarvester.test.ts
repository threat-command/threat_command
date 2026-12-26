// M5 integration seam: a supply center spawns its free harvester through WP-C's one-shot `spawn` and WP-A's supply-center exit
// slot, and WP-B's `startGathering` runs once. One harvester exists, it was started exactly once, and it gathers on its own.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { makeCWorld } from '../fixtures/baseC';

const trucks = (w: ReturnType<typeof makeCWorld>): SimObject[] => w.world.objects().filter((o) => o.template.id === 'fx.Truck');

describe('the supply center free harvester (spawn + exit slot + startGathering)', () => {
  for (const center of ['fx.C.CenterExit', 'fx.ChinaSupplyCenter']) {
    it(`${center}: one harvester, started once, gathering without a command`, () => {
      const w = makeCWorld();
      // count startGathering on the supply truck class (a throwaway truck gives the prototype)
      const probe = w.make('fx.Truck', 1, 700, 700);
      const proto = Object.getPrototypeOf(probe.slots.supplyTruck) as { startGathering(): void };
      const original = proto.startGathering;
      let starts = 0;
      proto.startGathering = function patched(this: unknown): void {
        starts++;
        original.call(this);
      };
      try {
        w.world.destroy(probe.id);
        w.make('fx.SupplyDock', 0, 800, 300);
        w.make(center, 1, 200, 300);
        let boxes = 0;
        let docked = 0;
        for (let i = 0; i < 900; i++) {
          const r = w.world.step();
          boxes += r.events.filter((e) => e.type === 'boxGained').length;
          docked += r.events.filter((e) => e.type === 'docked').length;
        }
        expect(trucks(w)).toHaveLength(1); // the one-shot spawn made exactly one
        expect(starts).toBe(1); // the exit slot (or, without one, the spawn itself) started it once, not twice
        expect(boxes).toBeGreaterThan(0); // it went to the dock by itself
        expect(docked).toBeGreaterThan(0);
      } finally {
        proto.startGathering = original;
      }
    });
  }
});
