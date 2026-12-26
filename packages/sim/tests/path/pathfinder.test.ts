// The pathfinder service (plan 7, 15): requests and the queue under the per-tick cell budget, path building,
// goal cells and destination adjustment, attack and aircraft paths, obstacles. Numbers are derived by hand in the
// comments; the structural checks (cells are clear, nodes lie where the geometry says) are independent of the code.

import { describe, expect, it } from 'vitest';
import { PATH_CELL_CLEAR } from '../../src';
import { cliffWall, flat } from '../../src/map/synthetic';
import { debugGridOf, renderGrid } from '../../src/path/debug';
import { GamePath } from '../../src/path/path';
import { PATHFIND_CELLS_PER_TICK, PATHFIND_QUEUE_LENGTH } from '../../src/path/queue';
import type { PathResultEx } from '../../src/path/queue';
import { HELI, TREADS, mover, moveWorld, spawn, wall } from '../fixtures/move';

const GROUND = ['ground'] as const;
const post = { shape: 'box', majorRadius: 5, minorRadius: 5, height: 10 } as const;

function solve(m: ReturnType<typeof moveWorld>, id: number, x: number, y: number, opts: Partial<Parameters<typeof m.pf.request>[2]> = {}): PathResultEx {
  const obj = m.world.get(id);
  if (obj === undefined) throw new Error('no such object');
  const h = m.pf.request(obj, { x, y }, { surfaces: GROUND, mode: 'move', ...opts });
  for (let i = 0; i < 50 && m.pf.status(h) === 'pending'; i++) m.pf.step();
  const r = m.pf.take(h) as PathResultEx | null;
  if (r === null) throw new Error(`no path: ${m.pf.status(h)}`);
  return r;
}

describe('constants', () => {
  it('serves 5000 cells per tick from a queue of 511 (EA PATHFIND_CELLS_PER_FRAME, PATHFIND_QUEUE_LEN - 1)', () => {
    expect(PATHFIND_CELLS_PER_TICK).toBe(5000);
    expect(PATHFIND_QUEUE_LENGTH).toBe(511);
  });
});

describe('open ground', () => {
  const m = moveWorld({ map: flat(80, 60), templates: [mover('t.tank', TREADS)] });
  const tank = spawn(m.world, 't.tank', 1, 105, 105);

  // The goal snaps to the centre of its cell, (505, 205); the unit's own position starts the path; nothing in
  // between survives smoothing on empty ground.
  it('is a straight two-node path from the unit to the centre of the goal cell', () => {
    const r = solve(m, tank.id, 500, 200);
    expect(r.nodes.map(({ x, y }) => [x, y])).toEqual([[105, 105], [505, 205]]);
    expect(r.goal).toEqual({ x: 505, y: 205 });
    expect(r.partial).toBe(false);
    expect(r.unreachable).toBe(false);
    expect(r.blockedByAlly).toBe(false);
  });

  it('starts at the exact position of a unit that is not on a cell centre', () => {
    const odd = spawn(m.world, 't.tank', 1, 212, 98);
    expect(solve(m, odd.id, 600, 300).nodes[0]).toMatchObject({ x: 212, y: 98 });
  });

  it('keeps the raw path on cell centres, one node per cell', () => {
    const r = solve(m, tank.id, 205, 105);
    expect(r.raw.map(({ x }) => x)).toEqual([105, 115, 125, 135, 145, 155, 165, 175, 185, 195, 205].slice(r.raw[0]?.x === 105 ? 0 : 1));
  });
});

describe('the request lifecycle', () => {
  const m = moveWorld({ map: flat(80, 60), templates: [mover('t.tank', TREADS)] });
  const a = spawn(m.world, 't.tank', 1, 105, 105);

  it('is pending until the next step, ready after it, and a result can be taken once', () => {
    const h = m.pf.request(a, { x: 500, y: 100 }, { surfaces: GROUND, mode: 'move' });
    expect(m.pf.status(h)).toBe('pending');
    expect(m.pf.take(h)).toBeNull();
    m.pf.step();
    expect(m.pf.status(h)).toBe('ready');
    expect(m.pf.take(h)).not.toBeNull();
    expect(m.pf.take(h)).toBeNull();
  });

  it('forgets a cancelled request', () => {
    const h = m.pf.request(a, { x: 500, y: 100 }, { surfaces: GROUND, mode: 'move' });
    m.pf.cancel(h);
    m.pf.step();
    expect(m.pf.status(h)).toBe('failed');
    expect(m.pf.take(h)).toBeNull();
  });

  it('replaces the pending request of an object that asks again', () => {
    const h1 = m.pf.request(a, { x: 500, y: 100 }, { surfaces: GROUND, mode: 'move' });
    const h2 = m.pf.request(a, { x: 300, y: 300 }, { surfaces: GROUND, mode: 'move' });
    expect(m.pf.status(h1)).toBe('failed');
    expect(m.pf.queued).toBe(1);
    m.pf.step();
    expect((m.pf.take(h2) as PathResultEx).goal).toEqual({ x: 305, y: 305 });
  });

  it('drops the requests of an object that is destroyed', () => {
    const h = m.pf.request(a, { x: 500, y: 100 }, { surfaces: GROUND, mode: 'move' });
    m.world.destroy(a.id);
    m.world.step();
    expect(m.pf.status(h)).toBe('failed');
  });
});

describe('a chokepoint', () => {
  // 90 x 40 cells, cliff wall in column 30 with a 6-cell gap (rows 17..22). After growth and the pinched ring the
  // plain rows through the wall are 19 and 20 (world y 190..210); rows 18 and 21 are pinched, 17 and 22 are cliffs.
  const map = cliffWall({ cells: [90, 40], height: 20, x: 300, gapFrom: 170, gapTo: 230 });
  const m = moveWorld({ map, templates: [mover('t.tank', TREADS)] });
  const tank = spawn(m.world, 't.tank', 1, 105, 305);

  it('routes through the plain rows of the gap and never over a cliff', () => {
    const r = solve(m, tank.id, 705, 305);
    expect(r.partial).toBe(false);
    for (const n of r.raw) {
      const i = m.pf.grid.index(Math.floor(n.x / 10), Math.floor(n.y / 10));
      expect(m.pf.grid.type[i]).toBe(PATH_CELL_CLEAR);
    }
    const inWall = r.raw.filter((n) => n.x >= 290 && n.x <= 320);
    expect(inWall.length).toBeGreaterThan(0);
    for (const n of inWall) expect(n.y).toBeGreaterThanOrEqual(195), expect(n.y).toBeLessThanOrEqual(205);
    // the unit has to come down from y = 305 to the gap and back: the smoothed path bends at least twice
    expect(r.nodes.length).toBeGreaterThanOrEqual(4);
  });

  it('knows a ground mover cannot cross where there is no gap, but an aircraft can', () => {
    expect(m.pf.reachable({ x: 105, y: 305 }, { x: 705, y: 305 }, ['ground'])).toBe(true);
    const sealed = cliffWall({ cells: [90, 40], height: 20, x: 300, gapFrom: -20, gapTo: -10 });
    const m2 = moveWorld({ map: sealed, templates: [mover('t.tank', TREADS)] });
    expect(m2.pf.reachable({ x: 105, y: 305 }, { x: 705, y: 305 }, ['ground'])).toBe(false);
    expect(m2.pf.reachable({ x: 105, y: 305 }, { x: 705, y: 305 }, ['air'])).toBe(true);
  });

  // The east bank is walled off; the goal (column 33) is a few cells from the wall, so the nearest cell in the unit's own zone lies on
  // the west side and the path ends there, flagged unreachable.
  it('leads to the closest reachable cell when the goal is on the far side of a sealed wall', () => {
    const sealed = cliffWall({ cells: [90, 40], height: 20, x: 300, gapFrom: -20, gapTo: -10 });
    const m2 = moveWorld({ map: sealed, templates: [mover('t.tank', TREADS)] });
    const t = spawn(m2.world, 't.tank', 1, 105, 305);
    const r = solve(m2, t.id, 335, 305);
    expect(r.unreachable).toBe(true);
    expect(r.partial).toBe(true);
    expect(r.goal.x).toBeLessThan(290);
  });
});

describe('obstacle objects', () => {
  const m = moveWorld({ map: flat(60, 40), templates: [mover('t.tank', TREADS), wall('t.wall')] });
  const tank = spawn(m.world, 't.tank', 1, 105, 205);
  const w = spawn(m.world, 't.wall', 0, 300, 200);

  it('turns the footprint into obstacle cells and pushes the path around them', () => {
    const straight = 400;
    const r = solve(m, tank.id, 505, 205);
    for (const n of r.raw) expect(m.pf.grid.type[m.pf.grid.index(Math.floor(n.x / 10), Math.floor(n.y / 10))]).not.toBe(3);
    const length = r.nodes.slice(1).reduce((s, n, i) => s + Math.hypot(n.x - (r.nodes[i]?.x ?? 0), n.y - (r.nodes[i]?.y ?? 0)), 0);
    expect(length).toBeGreaterThan(straight + 2);
    expect(r.nodes.length).toBeGreaterThan(2);
  });

  it('clears the cells again when the object is destroyed, and the path goes straight', () => {
    m.world.destroy(w.id);
    m.world.step();
    expect(Array.from(m.pf.grid.obstacle).some((id) => id !== 0)).toBe(false);
    const r = solve(m, tank.id, 505, 205);
    expect(r.nodes.map((n) => n.y)).toEqual([205, 205]);
  });
});

describe('the cell budget', () => {
  // A long detour through a cliff wall with a gap costs a few hundred cells; with a budget of 100 per tick the
  // search must span several ticks.
  const map = cliffWall({ cells: [90, 60], height: 20, x: 450, gapFrom: 500, gapTo: 560 });
  const mk = (budget: number) => moveWorld({ map, templates: [mover('t.tank', TREADS)], cellBudget: budget });

  it('stops a tick at the budget, carries the request on, and ends with the same path an unbudgeted search finds', () => {
    const m = mk(100);
    const t = spawn(m.world, 't.tank', 1, 105, 105);
    const h = m.pf.request(t, { x: 805, y: 105 }, { surfaces: GROUND, mode: 'move' });
    const used: number[] = [];
    while (m.pf.status(h) === 'pending' && used.length < 200) {
      m.pf.step();
      used.push(m.pf.lastStepCells);
    }
    expect(used.length).toBeGreaterThan(2);
    // every tick but the last used the whole budget; one expansion can overshoot by the cells of a straight-line
    // shortcut (at most a map width, 90)
    for (const u of used.slice(0, -1)) {
      expect(u).toBeGreaterThanOrEqual(100);
      expect(u).toBeLessThanOrEqual(100 + 90);
    }
    const slow = m.pf.take(h) as PathResultEx;
    const m2 = mk(100000);
    const t2 = spawn(m2.world, 't.tank', 1, 105, 105);
    const fast = solve(m2, t2.id, 805, 105);
    expect(slow.raw).toEqual(fast.raw);
    expect(slow.nodes).toEqual(fast.nodes);
  });

  it('previews an adjusted move without claiming a cell or disturbing an in-flight search', () => {
    const m = mk(100);
    const busy = spawn(m.world, 't.tank', 1, 105, 105);
    const mover = spawn(m.world, 't.tank', 1, 105, 205);
    const blocker = spawn(m.world, 't.tank', 1, 305, 205);
    const goal = { x: 305, y: 205 };
    m.pf.claimGoalExact(blocker, goal);
    const h = m.pf.request(busy, { x: 805, y: 105 }, { surfaces: GROUND, mode: 'move' });
    m.pf.step();
    expect(m.pf.status(h)).toBe('pending');
    const before = m.world.hash();
    const preview = m.pf.previewMove(mover, goal);
    expect(preview?.partial).toBe(false);
    expect(preview?.goal).not.toEqual(goal);
    expect(m.pf.goalPosition(mover)).toBeNull();
    expect(m.world.hash()).toBe(before);
    expect(m.pf.status(h)).toBe('pending');
    const dest = m.pf.claimGoal(mover, goal);
    expect(preview?.goal).toEqual(dest);
    const move = solve(m, mover.id, dest.x, dest.y);
    expect(preview?.nodes).toEqual(move.nodes);
    expect(m.pf.take(h)?.goal).toEqual({ x: 805, y: 105 });
  });

  it('serves requests first in, first out', () => {
    const m = mk(100);
    const a = spawn(m.world, 't.tank', 1, 105, 105);
    const b = spawn(m.world, 't.tank', 1, 105, 155);
    const ha = m.pf.request(a, { x: 805, y: 105 }, { surfaces: GROUND, mode: 'move' });
    const hb = m.pf.request(b, { x: 805, y: 155 }, { surfaces: GROUND, mode: 'move' });
    let readyA = -1;
    let readyB = -1;
    for (let tick = 1; tick <= 300 && (readyA < 0 || readyB < 0); tick++) {
      m.pf.step();
      if (readyA < 0 && m.pf.status(ha) === 'ready') readyA = tick;
      if (readyB < 0 && m.pf.status(hb) === 'ready') readyB = tick;
      if (readyA < 0) expect(m.pf.status(hb)).toBe('pending');
    }
    expect(readyA).toBeGreaterThan(1);
    expect(readyB).toBeGreaterThanOrEqual(readyA);
  });

  it('finishes short requests of one tick together, up to the budget', () => {
    const m = moveWorld({ map: flat(80, 60), templates: [mover('t.tank', TREADS)] });
    const units = [105, 155, 205].map((y) => spawn(m.world, 't.tank', 1, 105, y));
    const hs = units.map((u) => m.pf.request(u, { x: 505, y: u.pos.y }, { surfaces: GROUND, mode: 'move' }));
    m.pf.step();
    expect(hs.map((h) => m.pf.status(h))).toEqual(['ready', 'ready', 'ready']);
  });
});

describe('goal cells', () => {
  const m = moveWorld({ map: flat(80, 60), templates: [mover('t.tank', TREADS)] });
  const a = spawn(m.world, 't.tank', 1, 105, 105);
  const b = spawn(m.world, 't.tank', 1, 105, 205);
  const c = spawn(m.world, 't.tank', 1, 105, 305);

  // A tank claims a 3 x 3 cell footprint. The second claimant of the same point walks EA's square spiral from the
  // goal cell (right 1, up 1, left 2, down 2, right 3, up 3, left 4, down 4, right 5): the first cell whose whole
  // footprint is free is the 17th step, 3 cells east and 2 cells south of the goal.
  it('shifts a second claimant along the spiral to the first free footprint, (+30, -20)', () => {
    const first = m.pf.claimGoal(a, { x: 405, y: 305 });
    expect(first).toEqual({ x: 405, y: 305 });
    const second = m.pf.claimGoal(b, { x: 405, y: 305 });
    expect(second).toEqual({ x: 435, y: 285 });
  });

  it('gives a third claimant a footprint that overlaps neither', () => {
    const third = m.pf.claimGoal(c, { x: 405, y: 305 });
    const centres = [[405, 305], [435, 285], [third.x, third.y]];
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const dx = Math.abs((centres[i] as number[])[0]! - (centres[j] as number[])[0]!);
      const dy = Math.abs((centres[i] as number[])[1]! - (centres[j] as number[])[1]!);
      expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(30);
    }
  });

  it('hands the cell back when the owner releases it', () => {
    m.pf.releaseGoal(a);
    expect(m.pf.hasGoal(a)).toBe(false);
    const d = spawn(m.world, 't.tank', 1, 105, 405);
    expect(m.pf.claimGoal(d, { x: 405, y: 305 })).toEqual({ x: 405, y: 305 });
  });

  it('claims the same cell again for the same unit without moving it', () => {
    const e = spawn(m.world, 't.tank', 1, 105, 55);
    const once = m.pf.claimGoal(e, { x: 605, y: 105 });
    expect(m.pf.claimGoal(e, once)).toEqual(once);
  });
});

describe('attack paths', () => {
  const m = moveWorld({ map: flat(80, 40), templates: [mover('t.tank', TREADS)] });
  const t = spawn(m.world, 't.tank', 1, 105, 105);

  // Target at cell (50,10). Range 100: the first cell on the row whose centre is within 100 of the target centre
  // (505, 105) is cell 40 (centre 405, distance 100); cell 39 is 110 away.
  it('ends at the first cell within weapon range of the target', () => {
    const r = solve(m, t.id, 505, 105, { mode: 'attack', attackDistance: 100 });
    const end = r.nodes.at(-1) as { x: number; y: number };
    expect(end).toMatchObject({ x: 405, y: 105 });
  });

  it('answers a target already almost in range with a short step', () => {
    const near = spawn(m.world, 't.tank', 1, 105, 305);
    const r = solve(m, near.id, 175, 305, { mode: 'attack', attackDistance: 50 });
    const end = r.nodes.at(-1) as { x: number; y: number };
    expect(Math.hypot(end.x - 175, end.y - 305)).toBeLessThanOrEqual(50);
    expect(r.raw.length).toBeLessThanOrEqual(3);
  });
});

describe('aircraft', () => {
  const m = moveWorld({ map: flat(80, 60, 7), templates: [mover('t.heli', HELI, { layer: 'air' })] });
  const h = spawn(m.world, 't.heli', 1, 100, 100);

  it('is a straight two-node path at the goal terrain height, to the exact goal', () => {
    const hd = m.pf.request(h, { x: 333, y: 444 }, { surfaces: ['air'], mode: 'move' });
    m.pf.step();
    const r = m.pf.take(hd) as PathResultEx;
    expect(r.nodes).toEqual([{ x: 100, y: 100, z: 7 }, { x: 333, y: 444, z: 7 }]);
  });
});

describe('moving out of the way', () => {
  // A path along row 10 from x = 105 to x = 305. Cells within one cell of it (rows 8..12 for a 3-cell footprint
  // centred on a row) are on the route; the nearest free cell for an ally at (205,105), scanning rings outward
  // row by row from the south-west, is ring 3 at (-3,-3): cell (17,7), centre (175, 75).
  it('finds the nearest free cell off the route', () => {
    const m = moveWorld({ map: flat(60, 40), templates: [mover('t.tank', TREADS)] });
    const ally = spawn(m.world, 't.tank', 1, 205, 105);
    const route = new GamePath();
    for (let cx = 10; cx <= 30; cx++) route.append(10 * cx + 5, 105, 0);
    expect(m.pf.moveAwayGoal(ally, route)).toEqual({ x: 175, y: 75 });
  });

  // A 2 x 2 ally (radius 1, not centred) standing at x = 205, y = 125 is in cell (20,12) but anchored at the cell its body rounds to, (21,13): a goal there is "already
  // arrived" and the ally never leaves. Route nodes at cells (19,12) and (23,11) wall off every other ring-1 cell, so the old scan reached (21,13) first and returned it.
  // The next free cell in scan order is (22,13), centre-corner (220.5, 130.5).
  it('never sends the ally to the cell it is already anchored to', () => {
    const m = moveWorld({ map: flat(60, 40), templates: [mover('t.tank', TREADS), mover('t.walker', TREADS, { geometry: { shape: 'cylinder', majorRadius: 8, minorRadius: 8, height: 8 } })] });
    const ally = spawn(m.world, 't.walker', 1, 205, 125);
    expect(m.pf.footprint(ally)).toEqual({ radius: 1, center: false });
    const route = new GamePath();
    route.append(195, 125, 0);
    route.append(235, 115, 0);
    const to = m.pf.moveAwayGoal(ally, route) as { x: number; y: number };
    expect(to).not.toBeNull();
    expect(Math.floor(0.5 + to.x / 10) === 21 && Math.floor(0.5 + to.y / 10) === 13).toBe(false);
    expect(to).toEqual({ x: 220.5, y: 130.5 });
  });

  // The same route, now for a requester three cells wide (the Assembler's 28 x 20 box: footprint radius 1, centred), whose body covers rows 9..11 as it drives
  // along row 10. A 2 x 2 ally (the Stalker's cylinder: radius 1, not centred) at cell index r covers rows r-1 and r, so it must stop at r >= 13 or r <= 8.
  // Standing at row 12, the old margin (the ally's own footprint around the nodes, rows 8..11) let it step to (19,12), which its body shares with the requester's row 11.
  it('keeps the ally clear of the whole body of a wide requester, not only the route\'s centre line', () => {
    const m = moveWorld({ map: flat(60, 40), templates: [mover('t.tank', TREADS), mover('t.dozer', TREADS, { geometry: { shape: 'box', majorRadius: 14, minorRadius: 10, height: 8 } }), mover('t.walker', TREADS, { geometry: { shape: 'cylinder', majorRadius: 8, minorRadius: 8, height: 8 } })] });
    const ally = spawn(m.world, 't.walker', 1, 200, 120);
    const dozer = spawn(m.world, 't.dozer', 1, 105, 105);
    expect(m.pf.footprint(dozer)).toEqual({ radius: 1, center: true });
    expect(m.pf.footprint(ally)).toEqual({ radius: 1, center: false });
    const route = new GamePath();
    for (let cx = 10; cx <= 30; cx++) route.append(10 * cx + 5, 105, 0);
    const to = m.pf.moveAwayGoal(ally, route, dozer) as { x: number; y: number };
    expect(to).not.toBeNull();
    const row = Math.floor(to.y / 10); // the ally's cell index; its body covers rows row-1 and row
    expect(row - 1 > 11 || row < 9).toBe(true);
  });
});

describe('the debug grid', () => {
  // A 10 x 10 post at (55, 55) covers cells (5,5) and (5,6). The clear cells beside it on the four orthogonal sides
  // are pinched, nothing else is.
  it('shows the obstacle and its pinched neighbours, and forgets them when the object goes', () => {
    const m = moveWorld({ map: flat(11, 11), templates: [wall('t.post', post)] });
    const p = spawn(m.world, 't.post', 0, 55, 55);
    expect(renderGrid(debugGridOf(m.pf.grid))).toEqual([
      '...........',
      '...........',
      '...........',
      '.....,.....', // (5,7)
      '....,X,....', // (4,6) (5,6) (6,6)
      '....,X,....', // (4,5) (5,5) (6,5)
      '.....,.....', // (5,4)
      '...........',
      '...........',
      '...........',
      '...........',
    ]);
    m.world.destroy(p.id);
    m.world.step();
    expect(renderGrid(debugGridOf(m.pf.grid)).every((row) => row === '...........')).toBe(true);
  });

  it('reports the grid size, cell size and origin', () => {
    const m = moveWorld({ map: flat(11, 7), templates: [] });
    const d = m.pf.debugGrid();
    expect([d.cols, d.rows, d.cellSize, d.origin]).toEqual([11, 7, 10, { x: 0, y: 0 }]);
    expect(d.cells.length).toBe(77);
  });
});
