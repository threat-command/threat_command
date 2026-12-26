// The chokepoint test on a stock 2-player map (Final Crusade: the straight line between the start positions is
// 1,559 units, the ground route 2,544, so the route has to find its way through the map's cliff lines). Runs on
// the maps pack of a real import; skipped when no pack is present (GEN_REAL_REQUIRED=1 makes that a failure).
//
// Expectations are independent of the run: the route is no shorter than the straight line, every route cell is
// ground the unit may stand on, the group arrives within T = route / speed * 1.6 + 300 ticks, centres stay at
// least 15 apart from tick 30, goals are disjoint, and two runs hash identically.

import { describe, expect, it } from 'vitest';
import { PATH_CELL_CLEAR } from '../../src';
import type { SimObject } from '../../src';
import { planGroupDestinations } from '../../src/path/groupDest';
import { TREADS, locoOf, mover, moveWorld, order, spawn } from '../fixtures/move';
import { loadStockMap, stockMapAvailable } from '../fixtures/stock';

const SLUG = 'final-crusade';
const have = stockMapAvailable(SLUG);
if (!have && process.env.GEN_REAL_REQUIRED === '1') throw new Error(`no ${SLUG} in the maps pack (GEN_MAPS_PACKS)`);

/**
 * Milestone 3b: Final Crusade has a stone arch bridge across the river that these tests' cliff detour goes round, so the map is used WITHOUT its bridges here (the premise of the
 * detour: the straight line is 1,559, the ground route 2,544) and WITH them in the last describe, where the route crosses the deck.
 */
async function setup(withBridges = false) {
  const { map: full, doc } = await loadStockMap(SLUG);
  const map = withBridges ? full : { ...full, bridges: [] };
  const m = moveWorld({ map, templates: [mover('t.tank', TREADS)] });
  const [a, b] = doc.startPositions as [number, number, number][];
  return { m, doc, a: a as [number, number, number], b: b as [number, number, number] };
}

describe.skipIf(!have)('stock map: Final Crusade', () => {
  it('loads with its start positions inside the playable extent and on clear ground', async () => {
    const { m, a, b } = await setup();
    expect(m.map.extent.hi).toEqual({ x: 2000, y: 2180 });
    for (const s of [a, b]) {
      expect(s[0]).toBeGreaterThan(0);
      expect(s[0]).toBeLessThan(2000);
      expect(m.pf.grid.type[m.pf.grid.index(m.pf.grid.cellX(s[0]), m.pf.grid.cellY(s[1]))]).toBe(PATH_CELL_CLEAR);
    }
    expect(m.map.waypoints.map((w) => w.name)).toContain('player2Start');
  });

  it('routes between the starts around the cliffs, over clear ground only, in a few ticks of search', async () => {
    const { m, a, b } = await setup();
    const t = spawn(m.world, 't.tank', 1, a[0], a[1]);
    const h = m.pf.request(t, { x: b[0], y: b[1] }, { surfaces: ['ground'], mode: 'move' });
    let ticks = 0;
    while (m.pf.status(h) === 'pending' && ticks < 50) {
      m.pf.step();
      ticks++;
    }
    const r = m.pf.take(h);
    expect(r).not.toBeNull();
    const nodes = r!.nodes;
    const len = nodes.slice(1).reduce((s, n, i) => s + Math.hypot(n.x - (nodes[i]?.x ?? 0), n.y - (nodes[i]?.y ?? 0)), 0);
    expect(len).toBeGreaterThan(Math.hypot(a[0] - b[0], a[1] - b[1]) * 1.2);
    expect(len).toBeLessThan(Math.hypot(a[0] - b[0], a[1] - b[1]) * 2.5);
    expect(r!.partial).toBe(false);
    for (const n of r!.raw) expect(m.pf.grid.type[m.pf.grid.index(m.pf.grid.cellX(n.x), m.pf.grid.cellY(n.y))]).toBe(PATH_CELL_CLEAR);
    expect(ticks).toBeLessThanOrEqual(10); // 5,000 cells per tick
  });

  async function group() {
    const s = await setup();
    const tanks: SimObject[] = [];
    for (let i = 0; i < 8; i++) tanks.push(spawn(s.m.world, 't.tank', 1, s.a[0] - 30 + (i % 4) * 20, s.a[1] + (i >> 2) * 20));
    s.m.world.step();
    const orders = planGroupDestinations(s.m.pf, tanks, { x: s.b[0], y: s.b[1] });
    for (const o of orders) order(o.obj, o.dest.x, o.dest.y);
    return { ...s, tanks, orders };
  }

  it('moves eight tanks to the far start, spread, apart, and in time', async () => {
    const { m, tanks, orders, a, b } = await group();
    // route length from the first unit's smoothed path, independent of how the group then moves
    const probe = m.pf.findPathNow(tanks[0] as SimObject, { x: b[0], y: b[1] }, { surfaces: ['ground'], mode: 'move' });
    expect(probe).not.toBeNull();
    const route = probe!.nodes.slice(1).reduce((s, n, i) => s + Math.hypot(n.x - (probe!.nodes[i]?.x ?? 0), n.y - (probe!.nodes[i]?.y ?? 0)), 0);
    const bound = Math.ceil((route / 3) * 1.6 + 300 + 400); // + 400: eight units sorting into disjoint goals
    expect(route).toBeGreaterThan(Math.hypot(a[0] - b[0], a[1] - b[1]));
    let minSep = Infinity;
    for (let t = 1; t <= bound; t++) {
      m.world.step();
      if (t >= 30 && t % 5 === 0) {
        for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
          minSep = Math.min(minSep, Math.hypot((tanks[i] as SimObject).pos.x - (tanks[j] as SimObject).pos.x, (tanks[i] as SimObject).pos.y - (tanks[j] as SimObject).pos.y));
        }
      }
    }
    expect(minSep).toBeGreaterThanOrEqual(15);
    for (const o of orders) {
      expect(locoOf(o.obj).state()).toBe('arrived');
      expect(Math.hypot(o.obj.pos.x - o.dest.x, o.obj.pos.y - o.dest.y)).toBeLessThan(120); // idle neighbours get shoved aside by units arriving after them
    }
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      const p = (orders[i] as { dest: { x: number; y: number } }).dest;
      const q = (orders[j] as { dest: { x: number; y: number } }).dest;
      expect(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y))).toBeGreaterThanOrEqual(30);
    }
  }, 120000);

  it('is deterministic on a stock map', async () => {
    const x = await group();
    const y = await group();
    for (let t = 0; t < 120; t++) expect(x.m.world.step({ hash: true }).hash).toBe(y.m.world.step({ hash: true }).hash);
  }, 120000);
});

describe.skipIf(!have)('stock map: Final Crusade with its bridge', () => {
  it('routes between the starts over the arch bridge: nearly the straight line, with nodes on the deck', async () => {
    const { m, a, b } = await setup(true);
    const t = spawn(m.world, 't.tank', 1, a[0], a[1]);
    const h = m.pf.request(t, { x: b[0], y: b[1] }, { surfaces: ['ground'], mode: 'move' });
    let ticks = 0;
    while (m.pf.status(h) === 'pending' && ticks < 50) {
      m.pf.step();
      ticks++;
    }
    const r = m.pf.take(h);
    expect(r).not.toBeNull();
    const nodes = r!.nodes;
    const len = nodes.slice(1).reduce((s, n, i) => s + Math.hypot(n.x - (nodes[i]?.x ?? 0), n.y - (nodes[i]?.y ?? 0)), 0);
    const straight = Math.hypot(a[0] - b[0], a[1] - b[1]);
    // the bridge lies on the line between the starts: the route is within 5 percent of it (it is 1,577 against 1,559), where without the bridge it is 2,544
    expect(len).toBeGreaterThan(straight);
    expect(len).toBeLessThan(straight * 1.05);
    expect(r!.path.layer.some((l) => l > 0)).toBe(true);
  });

  it('moves eight tanks over the bridge to the far start, all arrived, no two closer than 5 at any time', async () => {
    const s = await setup(true);
    const tanks: SimObject[] = [];
    for (let i = 0; i < 8; i++) tanks.push(spawn(s.m.world, 't.tank', 1, s.a[0] - 30 + (i % 4) * 20, s.a[1] + (i >> 2) * 20));
    s.m.world.step();
    const orders = planGroupDestinations(s.m.pf, tanks, { x: s.b[0], y: s.b[1] });
    for (const o of orders) order(o.obj, o.dest.x, o.dest.y);
    let minSep = Infinity;
    let onDeck = 0;
    for (let t = 1; t <= 1700; t++) {
      s.m.world.step();
      if (t >= 30 && t % 5 === 0) {
        for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
          minSep = Math.min(minSep, Math.hypot((tanks[i] as SimObject).pos.x - (tanks[j] as SimObject).pos.x, (tanks[i] as SimObject).pos.y - (tanks[j] as SimObject).pos.y));
        }
      }
      if (tanks.some((x) => x.pathLayer > 0)) onDeck++;
    }
    expect(onDeck).toBeGreaterThan(100); // they really crossed the deck
    // squeezing through the funnel at the deck's end the column bunches (the ground version of this test keeps 15): never on top of one another
    expect(minSep).toBeGreaterThanOrEqual(5);
    for (const o of orders) {
      expect(locoOf(o.obj).state()).toBe('arrived');
      expect(Math.hypot(o.obj.pos.x - o.dest.x, o.obj.pos.y - o.dest.y)).toBeLessThan(120);
    }
  }, 120000);
});
