// The base pocket check (docs/plans/tc-visual/MAP01_BUILD_PLAN.md 2.3, solar.io 2026-12-05: every player needs somewhere defensible, not a full 180 degrees of front). Each check has a fixture that
// fails it, built here: a 200 x 200 cell grid (cells of 10 units), the start in the middle at (1000, 1000), pad 150, far side beyond 800.
import { describe, expect, it } from 'vitest';
import { analyze, invisibleWalls, padCells, pocketBarFailures, pocketOfGrid, spreadOf } from '../src';
import type { PocketBars, PocketGrid, PocketReport } from '../src';
import { analyzeCompiled, host, legacyCompiledOf, palette } from './helpers';

const N = 200;
const START = { x: 1000, y: 1000 };
const OPTS = { padRadius: 150, farRadius: 800 };
/** Cells (x, y) relative to the start's cell, the start being at the corner of cells (100, 100). */
const rel = (c: number): [number, number] => [(c % N) - N / 2, Math.floor(c / N) - N / 2];

function gridOf(blocked: (dx: number, dy: number) => boolean, extra?: Uint8Array): PocketGrid {
  const open = new Uint8Array(N * N);
  for (let c = 0; c < open.length; c++) { const [dx, dy] = rel(c); open[c] = blocked(dx, dy) || extra?.[c] === 1 ? 0 : 1; }
  return { cols: N, rows: N, open, centre: (c) => ({ x: (c % N) * 10 + 5, y: Math.floor(c / N) * 10 + 5 }) };
}

function pocket(g: PocketGrid): PocketReport {
  const r = pocketOfGrid(g, padCells(g, START, OPTS.padRadius), START, OPTS);
  if (r === null) throw new Error('no pad');
  return r;
}

/** A square wall 3 cells thick, 50 cells out from the start (500 units), pierced by the gaps given as [side, from, to] (cells along the wall, relative to the start). */
const GAPS_NEAR = [['e', -6, 5], ['e', 28, 39], ['n', -6, 5]] as const;
function squareRing(gaps: readonly (readonly [string, number, number])[]): (dx: number, dy: number) => boolean {
  return (dx, dy) => {
    const inE = dx >= 50 && dx < 53 && Math.abs(dy) < 53;
    const inW = dx < -50 && dx >= -53 && Math.abs(dy) < 53;
    const inN = dy >= 50 && dy < 53 && Math.abs(dx) < 53;
    const inS = dy < -50 && dy >= -53 && Math.abs(dx) < 53;
    if (!(inE || inW || inN || inS)) return false;
    for (const [side, a, b] of gaps) {
      if (side === 'e' && inE && dy >= a && dy <= b) return false;
      if (side === 'n' && inN && dx >= a && dx <= b) return false;
      if (side === 'w' && inW && dy >= a && dy <= b) return false;
    }
    return true;
  };
}

/** The west half of a round wall 3 cells thick at 50 cells: the east, 180 degrees, is open. */
const halfRing = (dx: number, dy: number): boolean => { const r = Math.hypot(dx + 0.5, dy + 0.5); return r >= 50 && r < 53 && dx < 0; };

const BARS: PocketBars = { mouths: [2, 3], mouthWidth: [80, 200], mouthWidthWithObjects: 60, front: 450, spread: 120 };

describe('pocket: the open front is measured as the minimum cut', () => {
  it('an open plain has no bounded pocket: the front is far above 450', () => {
    const r = pocket(gridOf(() => false));
    expect(r.front).toBeGreaterThan(800);
    expect(pocketBarFailures({ terrain: r }, BARS, 'plain').join('\n')).toContain('front is');
  });

  it('a pocket open over 180 degrees fails the front and spread bars (the half ring, east side open)', () => {
    const r = pocket(gridOf(halfRing));
    expect(r.front).toBeGreaterThan(450);
    expect(r.spread).toBeGreaterThan(170);
    const f = pocketBarFailures({ terrain: r }, BARS, 'half ring');
    expect(f.some((m) => m.includes('front is'))).toBe(true);
    expect(f.some((m) => m.includes('degrees, at most 120'))).toBe(true);
  });

  it('a ridge ring with three 12-cell gaps in about 100 degrees gives three mouths of 120 and passes every bar', () => {
    const r = pocket(gridOf(squareRing(GAPS_NEAR)));
    expect(r.mouths.map((m) => m.width)).toEqual([120, 120, 120]);
    expect(r.front).toBe(360);
    expect(r.spread).toBeGreaterThan(95);
    expect(r.spread).toBeLessThan(110);
    expect(pocketBarFailures({ terrain: r, objects: r }, BARS, 'three gaps')).toEqual([]);
  });

  it('three gaps spread over 180 degrees fail the spread bar alone', () => {
    const r = pocket(gridOf(squareRing([['e', -6, 5], ['n', -6, 5], ['w', -6, 5]])));
    expect(r.mouths.map((m) => m.width)).toEqual([120, 120, 120]);
    expect(r.spread).toBeGreaterThan(170);
    expect(pocketBarFailures({ terrain: r }, BARS, 'wide').length).toBe(1);
    expect(pocketBarFailures({ terrain: r }, BARS, 'wide')[0]).toContain('degrees, at most 120');
  });

  it('closing one gap gives two mouths', () => {
    const r = pocket(gridOf(squareRing(GAPS_NEAR.slice(0, 2))));
    expect(r.mouths.map((m) => m.width)).toEqual([120, 120]);
  });

  it('a ring with no gap seals the pad in: no front, no mouths', () => {
    const r = pocket(gridOf(squareRing([])));
    expect(r.front).toBe(0);
    expect(r.mouths).toEqual([]);
    expect(pocketBarFailures({ terrain: r }, BARS, 'sealed')[0]).toContain('0 mouths');
  });

  it('a gap narrower than the bar fails it, and one wider than the bar fails it', () => {
    const narrow = pocket(gridOf(squareRing([['e', -2, 2], ['e', 28, 39], ['n', -6, 5]])));
    expect(narrow.mouths.map((m) => m.width)).toEqual([50, 120, 120]);
    expect(pocketBarFailures({ terrain: narrow }, BARS, 'narrow')[0]).toContain('is 50 wide');
    const wide = pocket(gridOf(squareRing([['e', -6, 15], ['n', -6, 5]])));
    expect(pocketBarFailures({ terrain: wide }, BARS, 'wide')[0]).toContain('is 220 wide');
  });
});

describe('pocket: objects placed narrow or close a mouth (the second pass)', () => {
  const pad = (g: PocketGrid): Uint8Array => padCells(g, START, OPTS.padRadius);
  const base = gridOf(squareRing(GAPS_NEAR));
  /** A footprint of cells dropped across the north gap (dx -6 to 5 at dy 50 to 52): `w` cells wide from dx = -6. */
  const footprint = (w: number): Uint8Array => { const b = new Uint8Array(N * N); for (let c = 0; c < b.length; c++) { const [dx, dy] = rel(c); if (dy >= 49 && dy <= 53 && dx >= -6 && dx < -6 + w) b[c] = 1; } return b; };

  it('a 4-cell footprint in the 12-cell gap narrows that mouth to 80 and the others stay', () => {
    const g = gridOf(squareRing(GAPS_NEAR), footprint(4));
    const r = pocketOfGrid(g, pad(base), START, OPTS) as PocketReport;
    expect(r.mouths.map((m) => m.width).sort((a, b) => a - b)).toEqual([80, 120, 120]);
  });

  it('a footprint across the whole gap closes the mouth, and the bars say so', () => {
    const g = gridOf(squareRing(GAPS_NEAR), footprint(12));
    const r = pocketOfGrid(g, pad(base), START, OPTS) as PocketReport;
    expect(r.mouths.length).toBe(2);
    const terrain = pocketOfGrid(base, pad(base), START, OPTS) as PocketReport;
    expect(pocketBarFailures({ terrain, objects: r }, BARS, 'closed').join('\n')).toContain('objects close a mouth (3 to 2)');
  });

  it('a 10-cell footprint leaves a 20-wide mouth, under the 60 bar', () => {
    const g = gridOf(squareRing(GAPS_NEAR), footprint(10));
    const r = pocketOfGrid(g, pad(base), START, OPTS) as PocketReport;
    const terrain = pocketOfGrid(base, pad(base), START, OPTS) as PocketReport;
    expect(r.mouths.map((m) => m.width).sort((a, b) => a - b)).toEqual([20, 120, 120]);
    expect(pocketBarFailures({ terrain, objects: r }, BARS, 'narrowed').join('\n')).toContain('with objects the mouth');
  });

  it('objects inside the pad never seal it: the pad stays the terrain pass\'s', () => {
    const inPad = new Uint8Array(N * N);
    for (let c = 0; c < inPad.length; c++) { const [dx, dy] = rel(c); if (Math.abs(dx) < 5 && Math.abs(dy) < 5) inPad[c] = 1; }
    const g = gridOf(squareRing(GAPS_NEAR), inPad);
    expect((pocketOfGrid(g, pad(base), START, OPTS) as PocketReport).mouths.length).toBe(3);
  });
});

describe('pocket: arcs', () => {
  it('the spread of bearings is the smallest arc that holds them, across 0 degrees', () => {
    expect(spreadOf([350, 10])).toBeCloseTo(20, 6);
    expect(spreadOf([0, 90, 180])).toBe(180);
    expect(spreadOf([30])).toBe(0);
  });
});

describe('pocket: invisible walls', () => {
  const sx = 41;
  const sy = 41;
  const cx = sx - 1;
  const cy = sy - 1;
  /** A ridge 3 samples wide that rises 30 units, the first 21 rows only: the cells of its faces are slope cliffs. Force-blocked over the ridge and, optionally, a flat tail beyond it. */
  function ridge(tailRows: number): { height: Uint16Array; passability: Uint8Array } {
    const height = new Uint16Array(sx * sy);
    for (let j = 0; j <= 20; j++) for (let i = 10; i <= 12; i++) height[j * sx + i] = Math.round((30 / 0.625) * 256);
    const passability = new Uint8Array(cx * cy);
    for (let j = 0; j < 22 + tailRows; j++) for (let i = 9; i <= 12; i++) passability[j * cx + i] = 1;
    return { height, passability };
  }

  it('a force-blocked ridge whose faces are steep has none', () => {
    expect(invisibleWalls(ridge(0), sx, sy).count).toBe(0);
  });

  it('a flat force-blocked tail on the end of the ridge is flagged, cell by cell (8 rows of 4)', () => {
    const w = invisibleWalls(ridge(8), sx, sy);
    expect(w.count).toBe(32);
    expect(Math.min(...w.cells.map((c) => Math.floor(c / cx)))).toBe(22);
  });

  it('a blocking prop within a cell of the tail makes it visible', () => {
    const props = new Uint8Array(cx * cy);
    for (let j = 22; j < 30; j++) for (let i = 8; i <= 13; i++) props[j * cx + i] = 1;
    expect(invisibleWalls(ridge(8), sx, sy, props).count).toBe(0);
  });

  it('a force-passable cell is never a wall, and open cells never count', () => {
    const f = ridge(0);
    f.passability.fill(2);
    expect(invisibleWalls(f, sx, sy).count).toBe(0);
  });
});

describe('pocket: through the analyser (the sim\'s classification, the host\'s world)', () => {
  it('perStart.pocket has a terrain pass and, with a host, an objects pass that never opens ground', async () => {
    const c = await legacyCompiledOf(1);
    const input = { map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: 4 };
    // a pad of 60 puts the cut inside the AI build list's footprint: the objects pass must see the buildings and cut through them
    const r = analyze(input, { palette, host, pocket: { padRadius: 60, farRadius: 600 } });
    expect(r.perStart.length).toBe(2);
    for (const p of r.perStart) {
      const t = p.pocket?.terrain;
      const o = p.pocket?.objects;
      expect(t).toBeTruthy();
      expect(o).toBeTruthy();
      expect((o as PocketReport).front).toBeLessThan((t as PocketReport).front);
    }
  });

  it('without the option nothing is measured, and without a host there is no objects pass', async () => {
    const c = await legacyCompiledOf(1);
    const input = { map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: 4 };
    expect(analyzeCompiled(c).perStart[0]?.pocket).toBeUndefined();
    const r = analyze(input, { palette, pocket: { padRadius: 200, farRadius: 600 } });
    expect(r.perStart[0]?.pocket?.terrain).toBeTruthy();
    expect(r.perStart[0]?.pocket?.objects).toBeUndefined();
  });
});
