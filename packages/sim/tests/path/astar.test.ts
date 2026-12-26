// Acceptance criterion 2 (WP-B): A* vectors from hand-drawn grids, with exact cell lists and costs. Every
// expectation was derived by simulating EA's algorithm on paper (the derivation is the comment above each test);
// none was copied from a run. Grids are drawn north-up: `.` clear, `,` pinched, `X` obstacle, `#` cliff.

import { describe, expect, it } from 'vitest';
import { costToGoal } from '../../src/path/astar';
import { SURFACE_AIR, SURFACE_GROUND } from '../../src/path/grid';
import { asciiGrid, searchEnv, searchParams, solve } from '../fixtures/move';

describe('heuristic: 10 * max(dx, dy) + 10 * min(dx, dy) / 2 in integers', () => {
  const g = asciiGrid(['..........', '..........', '..........', '..........', '..........', '..........']);
  const h = (a: [number, number], b: [number, number]) => costToGoal(g, g.index(a[0], a[1]), g.index(b[0], b[1]));
  it('matches hand-worked values', () => {
    expect(h([0, 0], [0, 0])).toBe(0);
    expect(h([0, 0], [1, 0])).toBe(10);
    expect(h([0, 0], [3, 1])).toBe(35); // 30 + 5
    expect(h([0, 0], [2, 2])).toBe(30); // 20 + 10
    expect(h([5, 3], [0, 0])).toBe(65); // 50 + 15
    expect(h([0, 5], [4, 1])).toBe(60); // dx 4, dy 4 -> 40 + 20
  });
});

describe('straight line shortcut', () => {
  // Start (0,0), goal (4,0). Expanding the start opens the four cells of the line at 5 each (EA's examineCellsCallback
  // charges half an orthogonal step), so the goal is reached at cost 20, not 40.
  it('opens a clear straight line at 5 per cell', () => {
    const g = asciiGrid(['.....']);
    const r = solve(g, searchEnv(g), searchParams(g, [0, 0], [4, 0]));
    expect(r.status).toBe('found');
    expect(r.cells).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]);
    expect(r.cost).toBe(20);
  });

  // Cell 2 is pinched, so the line stops before it. Cell 1 comes from the line (5). Cell 2 is entered by a normal
  // step: 5 + 10 (orthogonal) + 14 (pinched in costSoFar) + 10 (pinched in the neighbour scan) = 39. Cells 3 and 4
  // come from the line out of cell 2 (+5 each): 49.
  it('stops at a pinched cell and pays 34 to enter it', () => {
    const g = asciiGrid(['..,..']);
    const r = solve(g, searchEnv(g), searchParams(g, [0, 0], [4, 0]));
    expect(r.cells).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]);
    expect(r.cost).toBe(49);
  });
});

describe('equal-cost routes pop first in, first out (mutation 4)', () => {
  // 3x3 with the middle cell blocked: start (0,1), goal (2,1).
  //   . . .
  //   S X G
  //   . . .
  // Expanding the start queues (0,2)=35, (0,0)=35, (1,2)=29 (queued 3rd), (1,0)=29 (queued 4th). FIFO pops (1,2)
  // first; from it the goal is queued at 14 + 14 + 8 (a 90 degree turn) = 36 with parent (1,2). When (1,0) pops next
  // its diagonal to the goal is skipped (the goal is already queued: cells are labelled once), so the route goes
  // north. A LIFO tie-break would pop (1,0) first and route south.
  it('takes the northern of two equal routes and costs it 36', () => {
    const g = asciiGrid(['...', '.X.', '...']);
    const r = solve(g, searchEnv(g), searchParams(g, [0, 1], [2, 1]));
    expect(r.status).toBe('found');
    expect(r.cells).toEqual([[0, 1], [1, 2], [2, 1]]);
    expect(r.cost).toBe(36);
  });
});

describe('detour around obstacles', () => {
  // 5x3 with a block of three obstacle cells: start (0,1), goal (4,1).
  //   . . . . .
  //   S X X X G
  //   . . . . .
  // Start expansion: (0,2)=10+45, (0,0)=10+45, (1,2)=14+35=49 (first), (1,0)=49 (second). Pop (1,2): the line to the
  // goal opens (2,2) at 19 (+5) then meets the obstacle at (2,1). Pop (2,2) (44): neighbour (3,2) costs 29 (+10, no
  // turn) = 44 total. Pop (3,2): neighbour (4,2) and the diagonal (4,1): 29 + 14 + 4 (45 degree turn) = 47, the
  // lowest total, so the goal pops: north route, cost 47.
  it('goes around the block along the north side at cost 47', () => {
    const g = asciiGrid(['.....', '.XXX.', '.....']);
    const r = solve(g, searchEnv(g), searchParams(g, [0, 1], [4, 1]));
    expect(r.cells).toEqual([[0, 1], [1, 2], [2, 2], [3, 2], [4, 1]]);
    expect(r.cost).toBe(47);
  });

  it('fails when the goal is walled in', () => {
    const g = asciiGrid(['..X..', '..X..', '..X..']);
    expect(solve(g, searchEnv(g), searchParams(g, [0, 1], [4, 1])).status).toBe('failed');
  });

  it('cannot enter cliff or water cells with ground-only surfaces, but can with the matching surface', () => {
    const g = asciiGrid(['.#.', '.#.', '.#.']);
    expect(solve(g, searchEnv(g), searchParams(g, [0, 1], [2, 1])).status).toBe('failed');
    const climber = solve(g, searchEnv(g), searchParams(g, [0, 1], [2, 1], { surfaces: SURFACE_GROUND | 4 }));
    expect(climber.status).toBe('found');
    expect(climber.cells.map(([x]) => x)).toContain(1);
  });

  it('lets an air-capable mover cross anything', () => {
    const g = asciiGrid(['.#X.', '.#X.']);
    const r = solve(g, searchEnv(g), searchParams(g, [0, 0], [3, 0], { surfaces: SURFACE_AIR }));
    expect(r.status).toBe('found');
  });
});

describe('diagonal moves need an open side (mutation 6)', () => {
  // Start (0,0), goal (1,1); both orthogonal neighbours, (1,0) and (0,1), are obstacles, so the diagonal squeezes
  // through a corner and must not be examined: no path.
  it('does not cut a corner between two blocked cells', () => {
    const g = asciiGrid(['X.', '.X']); // (0,1)=X, (1,1)=clear goal, (0,0)=clear start, (1,0)=X
    const r = solve(g, searchEnv(g), searchParams(g, [0, 0], [1, 1]));
    expect(r.status).toBe('failed');
  });

  // Same corner but the north neighbour (0,1) is only pinched, not blocked: the line shortcut refuses to enter a
  // pinched cell, the neighbour scan marks it valid, and the diagonal to the goal is allowed (one open side): cost 14.
  it('cuts a corner when one side is open', () => {
    const g = asciiGrid([',.', '.X']); // (0,1) pinched clear, (1,0) obstacle
    const r = solve(g, searchEnv(g), searchParams(g, [0, 0], [1, 1]));
    expect(r.cells).toEqual([[0, 0], [1, 1]]);
    expect(r.cost).toBe(14);
  });
});

describe('units in the way', () => {
  const me = { id: 1, owner: 1, infantry: false, vehicle: true, hasAi: true } as const;
  const units = new Map([[7, { owner: 1 }], [8, { owner: 2 }], [9, { owner: 1, hasAi: false }]]);

  function corridorWith(posUnit: number, goalUnit: number) {
    const g = asciiGrid(['...']);
    g.posUnit[g.index(1, 0)] = posUnit;
    g.goalUnit[g.index(1, 0)] = goalUnit;
    return g;
  }

  // Ally 7 stands still in cell 1 (goal = position). The line is refused there; the neighbour scan charges
  // 10 + 42 = 52 for cell 1, then the line out of it reaches the goal at 57. The path is flagged as blocked by an ally.
  it('charges 42 for a stationary ally and flags the route', () => {
    const g = corridorWith(7, 7);
    const r = solve(g, searchEnv(g, units), searchParams(g, [0, 0], [2, 0], { self: me }));
    expect(r.cells).toEqual([[0, 0], [1, 0], [2, 0]]);
    expect(r.cost).toBe(57);
    expect(r.search.pathBlockedByAlly(r.search.endCell)).toBe(true);
  });

  // A moving ally (position without goal) is not an obstacle to the line walk and costs nothing along it.
  it('lets the line walk past a moving ally at no charge', () => {
    const g = corridorWith(7, 0);
    const r = solve(g, searchEnv(g, units), searchParams(g, [0, 0], [2, 0], { self: me }));
    expect(r.cost).toBe(10);
    expect(r.search.pathBlockedByAlly(r.search.endCell)).toBe(false);
  });

  it('cannot pass a stationary enemy', () => {
    const g = corridorWith(8, 8);
    expect(solve(g, searchEnv(g, units), searchParams(g, [0, 0], [2, 0], { self: me })).status).toBe('failed');
  });

  it('cannot path through a stationary ally that has no AI', () => {
    const g = corridorWith(9, 9);
    expect(solve(g, searchEnv(g, units), searchParams(g, [0, 0], [2, 0], { self: me })).status).toBe('failed');
  });

  it('infantry walks through stationary infantry', () => {
    const g = corridorWith(7, 7);
    const inf = { id: 1, owner: 1, infantry: true, vehicle: false, hasAi: true } as const;
    const u = new Map([[7, { owner: 1, infantry: true }]]);
    expect(solve(g, searchEnv(g, u), searchParams(g, [0, 0], [2, 0], { self: inf })).cost).toBe(10);
  });
});

describe('footprints', () => {
  // A 3-cell footprint (radius 1, centred) needs every cell of its window on the map; a window that leaves the map
  // makes the cell invalid, so a path may not hug the edge.
  it('keeps a wide mover off the map edge', () => {
    const g = asciiGrid(['.....', '.....', '.....', '.....', '.....']);
    const r = solve(g, searchEnv(g, new Map([[1, { owner: 1 }]])), searchParams(g, [2, 2], [2, 0], { self: { id: 1, owner: 1, infantry: false, vehicle: true, hasAi: true }, radius: 1, center: true }));
    expect(r.status).toBe('failed');
  });
});

describe('tunneling out of a building', () => {
  // The start and the cell next to it are obstacles. Entering the obstacle cell costs 10 + 1000 (obstacle) + 100
  // (invalid while tunnelling) = 1110; the next cell is valid and not pinched, which ends the tunnel (1120), and
  // the line out of it reaches the goal: 1120 + 5 + 5 = 1130.
  it('walks out through an obstacle cell at 1100 extra', () => {
    const g = asciiGrid(['XX...']);
    const r = solve(g, searchEnv(g), searchParams(g, [0, 0], [4, 0], { tunneling: true }));
    expect(r.status).toBe('found');
    expect(r.cells).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]);
    expect(r.cost).toBe(1130);
  });

  it('does not enter obstacle cells without the flag', () => {
    const g = asciiGrid(['XX...']);
    expect(solve(g, searchEnv(g), searchParams(g, [0, 0], [4, 0])).status).toBe('failed');
  });
});

describe('attack search', () => {
  const ATTACK = { start: 0, targetX: 0, targetY: 0, range: 0, mover: 0, radius: 0, center: true, self: { id: 0, owner: 1, infantry: false, vehicle: true, hasAi: true, crusherLevel: 0, crushableLevel: 0, squishable: false } };
  // Twelve cells in a row, target at cell 11 with a weapon range of 40 (4 cells): the search accepts the first
  // popped cell within range, cell 7, after 7 orthogonal steps (70). Every frontier cell has the same total (75), so
  // order cannot matter.
  it('stops at the first cell within weapon range of the target', () => {
    const g = asciiGrid(['............']);
    // the acceptance is data on the search (a checkpoint holds a search in progress) and the environment decides (path/queue.ts: within range, room to stand)
    const r = solve(g, { ...searchEnv(g), accepts: (_a, c) => g.cxOf(c) >= 7 }, searchParams(g, [0, 0], [11, 0], { attackDistance: 40 + 30, accept: ATTACK }));
    expect(r.status).toBe('found');
    expect(r.cells.at(-1)).toEqual([7, 0]);
    expect(r.cost).toBe(70);
  });

  it('fails when no cell in range can be reached', () => {
    const g = asciiGrid(['....X....']);
    const r = solve(g, { ...searchEnv(g), accepts: (_a, c) => g.cxOf(c) >= 6 }, searchParams(g, [0, 0], [8, 0], { attackDistance: 30, accept: ATTACK }));
    expect(r.status).toBe('failed');
  });
});

describe('cell cap', () => {
  // Goal behind a full obstacle wall: the search floods the west side until it has touched `cellCap` cells, stops
  // expanding, drains what is open and reports the best (closest to the goal) cell it closed.
  it('ends as exhausted with the cell nearest the goal', () => {
    const rows = Array.from({ length: 12 }, () => '..........X..........');
    const g = asciiGrid(rows);
    const r = solve(g, searchEnv(g), searchParams(g, [0, 6], [20, 6], { cellCap: 40 }));
    expect(r.status).toBe('exhausted');
    const end = r.cells.at(-1) as [number, number];
    const start = costToGoal(g, g.index(0, 6), g.index(20, 6));
    const best = costToGoal(g, g.index(end[0], end[1]), g.index(20, 6));
    expect(best).toBeLessThan(start);
    expect(end[0]).toBeLessThan(10);
  });
});

describe('canonical scratch: between searches only the current search\'s cells are nonzero (checkpoints stay small)', () => {
  const NAMES = ['stamp', 'state', 'parent', 'cost', 'total', 'seqOf', 'allyBlocked'] as const;
  const nonzero = (search: unknown): Set<number> => {
    const out = new Set<number>();
    for (const n of NAMES) {
      const a = (search as Record<string, ArrayLike<number>>)[n] as ArrayLike<number>;
      for (let i = 0; i < a.length; i++) if (a[i] !== 0) out.add(i);
    }
    return out;
  };

  it('a new begin() clears the finished search\'s cells in all seven arrays', () => {
    const g = asciiGrid(['..........', '..........', '..........', '..........', '..........', '..........']);
    const first = solve(g, searchEnv(g), searchParams(g, [0, 0], [9, 5]));
    const s = first.search;
    const firstCells = nonzero(s);
    expect(firstCells.size).toBeGreaterThan(5);
    s.begin(searchParams(g, [9, 5], [8, 5]));
    // right after begin() only the start cell of the new search is live
    expect([...nonzero(s)]).toEqual([g.index(9, 5)]);
    expect(s.run(Infinity)).toBe('found');
    const second = nonzero(s);
    // every nonzero cell was touched by the second search: a cell far from the second search stays zero
    expect(second.has(g.index(0, 0))).toBe(false);
    expect(second.size).toBeLessThan(firstCells.size);
  });
});
