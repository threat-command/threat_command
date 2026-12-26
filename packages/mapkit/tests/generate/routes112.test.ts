// Generator 1.12.0 (docs/plans/gen-routes-1.12.md): hand-written geometry for the pieces that put an armed structure on every neighbouring route. The maps themselves are
// `generatorRoutes112.test.ts`'s (slow).
import { describe, expect, it } from 'vitest';
import type { PtV0 } from '@threat-command/packs';
import { summarize } from '../../src/generate/fuzz';
import type { FuzzOutcome } from '../../src/generate/fuzz';
import { objectiveCounts } from '../../src/analyze/objectives';
import { routeAssignments, routeStations } from '../../src/generate/armedSites';
import { fullerFairSet } from '../../src/generate/generate';
import { GENERATOR_VERSION, GENERATOR_VERSIONS, V_ROUTES, frameOf } from '../../src/generate/frame';
import { aboveTableAllowed, expectedCounts, missingObjectives, mostAllowed, objectiveSiteRules } from '../../src/generate/objectives';
import type { ObjectivesInput } from '../../src/generate/objectives';
import { CANNON_PAIR_MIN, TOWER_PAIR_MIN, routeTowerMargin, towerPairMinOf } from '../../src/generate/startSpread';
import { startRing } from '../../src/analyze/routes';
import { stageRng } from '../../src/generate/rng';
import { placeStarts } from '../../src/generate/starts';
import { makeGroup } from '../../src/generate/symmetry';
import type { GroupName } from '../../src/generate/symmetry';
import { palette2050 } from '../helpers';

const PAD = (palette2050.starts.buildListRadius + 60) * 1.5;

/** n starts on a ring whose neighbour chord is `chord`, and the ring's pairs `[i, i + 1]`. */
const ring = (n: number, chord: number): { starts: PtV0[]; pairs: [number, number][] } => {
  const r = chord / (2 * Math.sin(Math.PI / n));
  return {
    starts: Array.from({ length: n }, (_, i) => [2000 + r * Math.cos((2 * Math.PI * i) / n), 2000 + r * Math.sin((2 * Math.PI * i) / n)] as PtV0),
    pairs: Array.from({ length: n }, (_, i) => [i, (i + 1) % n] as [number, number]),
  };
};

describe('1.12.0 version and tower geometry', () => {
  it('is one constant: the current version, listed last', () => {
    expect(V_ROUTES).toBe('1.12.0');
    expect(GENERATOR_VERSION).toBe('1.12.0');
    expect(GENERATOR_VERSIONS[GENERATOR_VERSIONS.length - 1]).toBe('1.12.0');
    expect(GENERATOR_VERSIONS[GENERATOR_VERSIONS.length - 2]).toBe('1.11.0');
  });

  it('derives the route tower margin from the rules: reach 200 against a 90 unit pad shell, plus 40, is 150', () => {
    expect(PAD).toBe(390);
    expect(routeTowerMargin(palette2050, PAD)).toBe(150);
    expect(towerPairMinOf(PAD, 150)).toBe(1100);
    expect(towerPairMinOf(PAD, 250)).toBe(TOWER_PAIR_MIN);
  });

  it('a palette without the rules keeps the band placer margin', () => {
    const { objectiveRules: _rules, ...bare } = palette2050;
    expect(routeTowerMargin(bare, PAD)).toBe(250);
  });

  // a flat map with one base: only the pad gap decides, so the margin shows exactly where it stands
  const flatGround = (routes: boolean): Omit<ObjectivesInput, 'sink' | 'players'> => {
    const f = frameOf('S', true);
    const n = f.sx * f.sy;
    return {
      g: undefined as never, f, palette: palette2050, st: { starts: [[800, 1200]], rep: [0], elem: [0], teams: [null], padRadius: PAD },
      t: { h: new Float64Array(n), laneDist: new Float64Array(n).fill(1e9), padDist: new Float64Array(n), massif: new Float64Array(n), protect: new Float64Array(n), laneWeight: new Float64Array(n), base: 0, lp: 0, terraces: [] },
      w: { wet: new Uint8Array(n), river: null, bridges: [] } as never, cliff: new Uint8Array(n), avoid: [], ...(routes ? { routes: true } : {}),
    };
  };
  it('a route tower 150 plus its body outside the pad stands, and one 10 units nearer does not (1.10.0 asks 250)', () => {
    const body = 14; // the tower's box half side, axis aligned here: the box faces the map centre
    const stands = (routes: boolean, out: number): string | null => objectiveSiteRules(flatGround(routes)).failure('droneTower', [800 + PAD + out + body, 1200], true);
    expect(stands(true, 150)).toBeNull();
    expect(stands(true, 140)).toBe('pad-gap');
    expect(stands(false, 150)).toBe('pad-gap');
    expect(stands(false, 250)).toBeNull();
  });

  it('the cannon keeps its own rules in 1.12.0: pad-reach stays', () => {
    const f = flatGround(true);
    expect(objectiveSiteRules(f).failure('cannon', [800 + PAD + 400 + 28, 1200], true)).toBe('pad-reach');
  });
});

describe('1.12.0 counts', () => {
  it('the drone tower may reach one per start from 3 players up; nothing else moves', () => {
    expect(objectiveCounts(6, 'c6', true)).toEqual({ cannon: 3, droneTower: 6, factory: 3, solar: 3 });
    expect(objectiveCounts(4, 'c4', true)).toEqual({ cannon: 2, droneTower: 4, factory: 2, solar: 2 });
    expect(objectiveCounts(8, 'd4', true).droneTower).toBe(8);
    expect(objectiveCounts(7, 'c7', true)).toEqual(objectiveCounts(7, 'c7'));
    expect(objectiveCounts(2, 'mx', true)).toEqual(objectiveCounts(2, 'mx'));
    expect(objectiveCounts(6, 'c6')).toEqual({ cannon: 3, droneTower: 3, factory: 3, solar: 3 });
  });

  it('the cannon never goes above the table, the tower may', () => {
    expect(aboveTableAllowed('droneTower', 6)).toBe(false);
    expect(aboveTableAllowed('droneTower', 6, true)).toBe(true);
    expect(aboveTableAllowed('droneTower', 2, true)).toBe(false);
    expect(aboveTableAllowed('cannon', 6, true)).toBe(false);
    expect(mostAllowed('droneTower', 6, objectiveCounts(6, 'c6'), true)).toBe(6);
    expect(mostAllowed('droneTower', 6, objectiveCounts(6, 'c6'))).toBe(3);
  });

  it('a count between the table and one per start is a count a 1.12.0 map may have', () => {
    expect(expectedCounts(6, 'c6', true).droneTower).toEqual([3, 2, 1, 6, 5, 4]);
    expect(expectedCounts(6, 'c6').droneTower).toEqual([3, 2, 1]);
    const have = { cannon: 0, droneTower: 6, factory: 3, solar: 3 };
    expect(missingObjectives(6, 'c6', have, ['cannon'], true)).toEqual([]);
    expect(missingObjectives(6, 'c6', have, ['cannon']).map((m) => m.role)).toEqual(['droneTower']);
  });
});

describe('1.12.0 route assignments', () => {
  const tower = towerPairMinOf(PAD, 150);

  it('4 players at 1,250: no cannon window, so towers take all four routes first', () => {
    const { starts, pairs } = ring(4, 1250);
    const modes = routeAssignments(pairs, starts, tower);
    expect(modes[0]).toEqual({ cannon: [], droneTower: [[0, 1], [1, 2], [2, 3], [3, 0]] });
    expect(modes.some((m) => m.cannon.length > 0)).toBe(false);
  });

  it('6 players at 1,500: six towers, no cannon', () => {
    const { starts, pairs } = ring(6, 1500);
    expect(routeAssignments(pairs, starts, tower)[0]).toEqual({ cannon: [], droneTower: pairs });
  });

  it('8 players at 1,900: the cannons take one matching, the towers the other, in both orders, then towers on all eight', () => {
    const { starts, pairs } = ring(8, 1900);
    const even = pairs.filter((_, i) => i % 2 === 0);
    const odd = pairs.filter((_, i) => i % 2 === 1);
    const modes = routeAssignments(pairs, starts, tower);
    expect(modes.slice(0, 3)).toEqual([{ cannon: even, droneTower: odd }, { cannon: odd, droneTower: even }, { cannon: [], droneTower: pairs }]);
    expect(CANNON_PAIR_MIN).toBe(1800);
  });

  it('a short family cannot take a tower: the cannon matching and the towers on what stands are tried, never a tower on the cannon\'s routes', () => {
    // a 1,900 by 1,000 rectangle of starts: the long sides qualify for a cannon, the short ones are under the tower minimum
    const starts: PtV0[] = [[1000, 1000], [2900, 1000], [2900, 2000], [1000, 2000]];
    const pairs: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 0]];
    const modes = routeAssignments(pairs, starts, tower);
    expect(modes).toEqual([
      { cannon: [[0, 1], [2, 3]], droneTower: [] },
      { cannon: [], droneTower: [[0, 1], [2, 3]] },
    ]);
  });

  it('2 and 3 players keep their roles on every route, with the derived tower minimum', () => {
    const three = ring(3, 1900);
    expect(routeAssignments(three.pairs, three.starts, tower)).toEqual([{ cannon: three.pairs, droneTower: three.pairs }]);
    const small = ring(3, 1150);
    expect(routeAssignments(small.pairs, small.starts, tower)).toEqual([{ cannon: [], droneTower: small.pairs }]);
    const five = ring(5, 1150);
    expect(routeAssignments(five.pairs, five.starts, tower)).toEqual([{ cannon: [], droneTower: five.pairs }]);
    const tooShort = ring(5, 1050);
    expect(routeAssignments(tooShort.pairs, tooShort.starts, tower)).toEqual([{ cannon: [], droneTower: [] }]);
  });
});

describe('1.12.0 tower window for start spreading', () => {
  /** The shortest neighbour chord of the starts `placeStarts` draws at a seed. */
  const shortest = (name: GroupName, players: number, size: 'S' | 'M' | 'L' | 'XL', seed: number, version: 'v1100' | 'v1120'): number => {
    const f = frameOf(size, true);
    const g = makeGroup(name, f.w, f.h);
    const { starts } = placeStarts(g, f, palette2050, stageRng(seed, 'starts', 0), { players, teams: null }, 1.5, true, version === 'v1120');
    const ring = startRing(starts, [f.w, f.h]);
    return Math.min(...ring.slice(0, players === 2 ? 1 : players).map((i, k) => Math.hypot(starts[i]![0] - starts[ring[(k + 1) % players]!]![0], starts[i]![1] - starts[ring[(k + 1) % players]!]![1])));
  };
  const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
  const tower = towerPairMinOf(PAD, 150);

  it.each([
    ['c5', 5, 'M'], ['c5', 5, 'L'], ['c5', 5, 'XL'], ['c7', 7, 'L'], ['c7', 7, 'XL'], ['c6', 6, 'L'], ['c3', 3, 'S'], ['mx', 2, 'S'], ['c2', 2, 'S'], ['mxy', 4, 'S'], ['c4', 4, 'S'],
  ] as const)('%s %ip %s: every draw of 12 seeds has every neighbour chord at the tower minimum', (name, players, size) => {
    for (const seed of SEEDS) expect(shortest(name, players, size, seed, 'v1120'), `seed ${seed}`).toBeGreaterThanOrEqual(tower);
  });

  it('1.10.0 left 5 and 7 players to the ring draw: a Large 7 player draw has chords under the 1.10.0 tower minimum of 1,300 (the test can fail)', () => {
    const under = SEEDS.filter((seed) => shortest('c7', 7, 'L', seed, 'v1100') < TOWER_PAIR_MIN);
    expect(under.length).toBeGreaterThan(0);
  });

  it('a recipe with a cannon window still draws from it: 8 players on XL keep the cannon family at 1,800', () => {
    for (const seed of SEEDS.slice(0, 4)) expect(shortest('d4', 8, 'XL', seed, 'v1120')).toBeGreaterThanOrEqual(tower);
  });
});

describe('1.12.0 placement misses are found again', () => {
  it('the station walk reaches 35% of the route either side of its midpoint, never less than the 400 of 1.10.0', () => {
    const long = Array.from({ length: 101 }, (_, i) => [i * 20, 0] as PtV0); // 2,000 long
    const narrow = [...routeStations(long).keys()];
    const wide = [...routeStations(long, true).keys()];
    expect(Math.max(...narrow)).toBe(400);
    expect(Math.max(...wide)).toBe(700);
    expect(Math.min(...wide)).toBe(-700);
    const short = [[0, 0], [1000, 0]] as PtV0[]; // 35% is 350: the 400 stays
    expect(Math.max(...routeStations(short, true).keys())).toBe(400);
    expect([...routeStations(short, true).keys()]).toEqual([...routeStations(short).keys()]);
    // the walk starts at the midpoint and never leaves the route
    expect([...routeStations([[0, 0], [100, 0]], true).keys()]).toEqual([0, -20, 20, -40, 40]);
  });

  it('retry ranking: fewest uncovered routes first, then the fullest fair set; 1.10.0 callers rank as before', () => {
    const three = { cannon: 1, droneTower: 1, factory: 1, solar: 0 };
    const four = { cannon: 1, droneTower: 1, factory: 1, solar: 1 };
    expect(fullerFairSet(four, three)).toBe(true);
    expect(fullerFairSet(three, four, { a: 0, b: 2 })).toBe(true);
    expect(fullerFairSet(four, three, { a: 2, b: 0 })).toBe(false);
    expect(fullerFairSet(four, three, { a: 1, b: 1 })).toBe(true);
    expect(fullerFairSet(three, three, { a: 1, b: 1 })).toBe(false);
  });
});

describe('the fuzz route bar fails closed', () => {
  const outcome = (over: Partial<FuzzOutcome>): FuzzOutcome => ({
    index: 0, seed: 1, settings: { players: 2 } as FuzzOutcome['settings'], ok: true, firstAttempt: true, attempt: 0, attempts: 1,
    errors: [], warnings: 0, residual: 0, logicHash: 'x', ms: 1, ...over,
  });
  it('a sweep where every case threw has route rate 0', () => {
    const threw = [0, 1, 2].map((index) => outcome({ index, ok: false, firstAttempt: false, attempt: -1, attempts: 0, residual: null, logicHash: '', threw: 'boom' }));
    const sum = summarize(threw, 0);
    expect(sum.routeRate).toBe(0);
    expect(sum.routeCovered).toBe(0);
    expect(sum.routeByPlayers['2']).toEqual({ count: 3, covered: 0 });
  });
  it('an unmeasured map or an empty sweep is not covered, a measured clean one is', () => {
    expect(summarize([outcome({})], 0).routeRate).toBe(0);
    expect(summarize([], 0).routeRate).toBe(0);
    expect(summarize([outcome({ uncovered: [] }), outcome({ index: 1, uncovered: ['1-2'] })], 0).routeRate).toBe(0.5);
  });
});
