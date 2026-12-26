// Snapshot v6 (supply visuals, docs/components/supply-visuals.md): the supply count and the gather byte of every object, so the client can draw cargo, a shrinking pile and a winch.
import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot, unpackGather } from '../../src';
import { bWorld } from '../fixtures/baseBWorld';

const rowOf = (snap: ReturnType<typeof decodeSnapshot>, id: number): number => [...snap.id].indexOf(id);

describe('snapshot v6: supply and gather', () => {
  it('a truck sends the boxes it carries, a warehouse its stock, anything else 0', () => {
    const b = bWorld({ cells: [140, 80] });
    const truck = b.place('fx.BTruck', 1, 270, 400);
    const dock = b.place('fx.BDock', 1, 600, 400);
    const center = b.place('fx.BChinaCenter', 1, 200, 400);
    truck.slots.supplyTruck?.setBoxes(3);
    dock.slots.dock?.setBoxes?.(250);
    const snap = decodeSnapshot(encodeSnapshot(b.world));
    expect(snap.supply[rowOf(snap, truck.id)]).toBe(3);
    expect(snap.supply[rowOf(snap, dock.id)]).toBe(250);
    expect(snap.supply[rowOf(snap, center.id)]).toBe(0);
    expect(snap.gather[rowOf(snap, truck.id)]).toBe(0);
  });

  it('a Chinook at a warehouse sends the gather mode and a progress that rises through the dock action interval', () => {
    const b = bWorld({ cells: [160, 80] });
    b.place('fx.BUsaCenter', 1, 200, 400);
    const dock = b.place('fx.BDock', 1, 800, 400);
    const ch = b.place('fx.BChinook', 1, 260, 400);
    ch.pos.z = 100;
    b.world.enqueue({ type: 'dock', player: 1, objects: [ch.id], target: dock.id });
    const seen: { mode: string | null; progress: number; supply: number }[] = [];
    b.run(420, () => {
      const snap = decodeSnapshot(encodeSnapshot(b.world));
      const i = rowOf(snap, ch.id);
      const g = unpackGather(snap.gather[i] as number);
      seen.push({ mode: g.mode, progress: g.progress, supply: snap.supply[i] as number });
    });
    const gathering = seen.filter((s) => s.mode === 'gather');
    expect(gathering.length).toBeGreaterThan(100);
    expect(Math.max(...gathering.map((s) => s.progress))).toBeGreaterThan(0.95);
    expect(Math.max(...seen.map((s) => s.supply))).toBeGreaterThanOrEqual(5);
    // the count rises in whole boxes and never falls while gathering
    for (let i = 1; i < seen.length; i++) expect((seen[i] as { supply: number }).supply).toBeGreaterThanOrEqual((seen[i - 1] as { supply: number }).supply);
  });
});
