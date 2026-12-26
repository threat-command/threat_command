// Bridges on the stock maps (Milestone 3b gate): Winding River has no ground route between its starts without its bridges; with them the route exists and
// crosses a deck. Runs on the maps pack of a real import (GEN_MAPS_PACKS, `roads.json` included); skipped when no pack is present.

import { describe, expect, it } from 'vitest';
import { TREADS, mover, moveWorld, spawn } from '../fixtures/move';
import { loadStockMap, stockMapAvailable } from '../fixtures/stock';

const SLUG = 'winding-river';
const have = stockMapAvailable(SLUG);
if (!have && process.env.GEN_REAL_REQUIRED === '1') throw new Error(`no ${SLUG} in the maps pack (GEN_MAPS_PACKS)`);

describe.skipIf(!have)('stock map: Winding River bridges', () => {
  it('has four bridges and a layer for each', async () => {
    const { map } = await loadStockMap(SLUG);
    expect(map.bridges).toHaveLength(4);
    const m = moveWorld({ map, templates: [mover('t.tank', TREADS)] });
    expect(m.pf.grid.layers.map((l) => l.layer)).toEqual([1, 2, 3, 4]);
  });

  it('routes the first start to the second over a bridge', async () => {
    const { map, doc } = await loadStockMap(SLUG);
    const m = moveWorld({ map, templates: [mover('t.tank', TREADS)] });
    const [a, b] = doc.startPositions as [number, number, number][];
    const t = spawn(m.world, 't.tank', 1, a![0], a![1]);
    const h = m.pf.request(t, { x: b![0], y: b![1] }, { surfaces: ['ground'], mode: 'move' });
    let ticks = 0;
    while (m.pf.status(h) === 'pending' && ticks < 60) {
      m.pf.step();
      ticks++;
    }
    const r = m.pf.take(h);
    expect(r).not.toBeNull();
    expect(r!.partial).toBe(false);
    const path = (r as unknown as { path: { layer: number[] } }).path;
    expect(path.layer.some((l) => l > 0)).toBe(true);
  });

  it('the ground zones of the two starts are one zone', async () => {
    const { map, doc } = await loadStockMap(SLUG);
    const m = moveWorld({ map, templates: [mover('t.tank', TREADS)] });
    const [a, b] = doc.startPositions as [number, number, number][];
    expect(m.pf.reachable({ x: a![0], y: a![1] }, { x: b![0], y: b![1] }, ['ground'])).toBe(true);
  });
});
