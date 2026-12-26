// Snapshot v8 (2050 review step 6, K3): the idle bit. One of the viewer's own units is idle when it has no order in hand; an enemy's units never carry the bit to a
// viewer, and structures are never idle. The bit is written to the snapshot only, so it is read here from fixtures that the sim already runs.
import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot } from '../../src';
import { bWorld } from '../fixtures/baseBWorld';

const rowOf = (snap: ReturnType<typeof decodeSnapshot>, id: number): number => [...snap.id].indexOf(id);

describe('snapshot v8: the idle bit', () => {
  it('a fresh unit of the viewer is idle; the same unit is not while it has a move in hand, and is again when it arrives', () => {
    const b = bWorld({ cells: [140, 80] });
    const dozer = b.place('fx.BDozer', 1, 300, 400);
    const idleAt = (): number => {
      const s = decodeSnapshot(encodeSnapshot(b.world, 1));
      return s.idle?.[rowOf(s, dozer.id)] ?? -1;
    };
    b.run(2, () => undefined);
    expect(idleAt()).toBe(1);
    b.world.enqueue({ type: 'move', player: 1, objects: [dozer.id], to: { x: 380, y: 400 } });
    const moving: number[] = [];
    b.run(3, () => moving.push(idleAt()));
    expect(moving.every((v) => v === 0)).toBe(true);
    b.run(600, () => undefined);
    expect(idleAt()).toBe(1);
  });

  it('an enemy unit is never idle to the viewer, and is idle to its own player', () => {
    const b = bWorld({ cells: [140, 80] });
    const enemy = b.place('fx.BDozer', 2, 300, 400);
    b.run(2, () => undefined);
    const forViewer1 = decodeSnapshot(encodeSnapshot(b.world, 1));
    const forViewer2 = decodeSnapshot(encodeSnapshot(b.world, 2));
    expect(forViewer1.idle?.[rowOf(forViewer1, enemy.id)]).toBe(0);
    expect(forViewer2.idle?.[rowOf(forViewer2, enemy.id)]).toBe(1);
  });

  it('a structure is never idle, and the omniscient snapshot sends no idle unit', () => {
    const b = bWorld({ cells: [140, 80] });
    const dock = b.place('fx.BDock', 1, 600, 400);
    const dozer = b.place('fx.BDozer', 1, 300, 400);
    b.run(2, () => undefined);
    const mine = decodeSnapshot(encodeSnapshot(b.world, 1));
    expect(mine.idle?.[rowOf(mine, dock.id)]).toBe(0);
    expect(mine.idle?.[rowOf(mine, dozer.id)]).toBe(1);
    const omniscient = decodeSnapshot(encodeSnapshot(b.world));
    expect(omniscient.idle?.[rowOf(omniscient, dozer.id)]).toBe(0);
  });
});
