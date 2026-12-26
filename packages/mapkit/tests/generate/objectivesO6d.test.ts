// Objectives slice O6d (generator 1.9.0, not shipped): maps that passed at 1.8.0 still generate at 1.9.0, a structure count is never above the table's while a fair count at or below it
// exists, and every start has the same number of garrison buildings nearest to it.
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0, MapObjectiveRoleV0 } from '@threat-command/packs';
import { generateChecked } from '../../src';
import { garrisonInstances, nearestStarts, objectiveInstances } from '../../src/analyze/objectives';
import { ROLE_NAME, STRICT_ATTEMPTS, aboveTableAllowed, expectedCounts } from '../../src/generate/objectives';
import { biome2050, palette2050, settingsOf } from '../helpers';

const mk = (seed: number, extra: Partial<MapGenSettingsV0> = {}, version = '1.9.0'): ReturnType<typeof generateChecked> =>
  generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: palette2050, biome: biome2050, version });

describe('the maps that generated at 1.8.0 and failed every attempt at 1.9.0 (npm run map -- generate --seed N --players P --size Z --palette u2050)', () => {
  // The cause: 1.9.0 placed the structures before the road network, so every attempt drew other roads and props than 1.8.0 would have (the 1.8.0 attempt that passed was then a different
  // map, with a bush 15.8 from a road, a road too steep), and a layout with a base in the middle of the map has no fair solar tower in the outskirts at all (its nearest could not be as far as the
  // outer bases'), so every attempt with such a layout was an error.
  it.each([[5, 8, 'XL'], [10, 8, 'XL']] as const)('seed %i, %i players %s (auto layout) passes', (seed, players, size) => {
    const r = mk(seed, { players, size });
    expect(r.report?.errors.map((e) => `${e.code}: ${e.message}`)).toEqual([]);
    expect(r.passed).toBe(true);
  }, 900_000);
});

const ROLES: MapObjectiveRoleV0[] = ['cannon', 'droneTower', 'factory', 'solar'];
const countsOf = (r: ReturnType<typeof mk>): Record<MapObjectiveRoleV0, number> => {
  const have = { cannon: 0, droneTower: 0, factory: 0, solar: 0 };
  for (const i of objectiveInstances(r.folder.doc.objects.map((o) => ({ object: o.template, position: o.pos })), palette2050)) have[i.role]++;
  return have;
};
/** How many garrison buildings stand nearest to each start, a building equally near two starts counting for both, worked here from the document. */
const garrisonsPerStart = (r: ReturnType<typeof mk>): number[] => {
  const starts = r.folder.doc.players.map((p) => p.start);
  const per = starts.map(() => 0);
  for (const g of garrisonInstances(r.folder.doc.objects.map((o) => ({ object: o.template, position: o.pos })), palette2050)) for (const k of nearestStarts(starts, g)) per[k] = (per[k] as number) + 1;
  return per;
};

describe('the counts: the table\'s, else the largest fair count at or below it, above it only when none exists', () => {
  it('the allowed counts run from the table\'s down to one; one per start for the factory, the solar tower and the two player cannon (the drone tower and the cannon of a map with more players never go above the table)', () => {
    expect(expectedCounts(6, 'c2').cannon).toEqual([3, 2, 1]);
    expect(expectedCounts(6, 'c2').droneTower).toEqual([3, 2, 1]);
    expect(expectedCounts(8, 'none').factory).toEqual([4, 3, 2, 1, 8]);
    expect(expectedCounts(4, 'c4').solar).toEqual([2, 1, 4]);
    // O6f restored the two player mirrored pair: one per start where a single cannon cannot stand fairly
    expect(expectedCounts(2, 'c2').cannon).toEqual([1, 2]);
    expect(expectedCounts(2, 'mx').cannon).toEqual([1, 2]);
    expect(expectedCounts(2, 'mx').droneTower).toEqual([1]);
    expect(expectedCounts(2, 'c2').droneTower).toEqual([2, 1]);
    expect(STRICT_ATTEMPTS).toBe(2);
    expect(aboveTableAllowed('factory')).toBe(true);
    expect(aboveTableAllowed('solar')).toBe(true);
    expect(aboveTableAllowed('cannon')).toBe(false);
    expect(aboveTableAllowed('cannon', 2)).toBe(true);
    expect(aboveTableAllowed('cannon', 4)).toBe(false);
    expect(aboveTableAllowed('droneTower', 2)).toBe(false);
  });

  // The tester's 6 player Large maps (seeds 11, 12, 13) ended with 3/3/6/3 or 6 of a role: the fallback was one per start, six cannons that fire on everyone.
  // The merge owner's ruling since: the two armed roles never go above 3; the factory and the solar tower may be one per player where nothing at or below 3 is fair.
  it.each([11, 12, 13] as const)('a two-sided 6 player Large map (seed %i) has at most 3 cannons and 3 drone towers', (seed) => {
    const r = mk(seed, { players: 6, size: 'L' });
    const have = countsOf(r);
    for (const role of ['cannon', 'droneTower'] as const) expect(have[role], `seed ${seed}: ${role} count (${JSON.stringify(have)})`).toBeLessThanOrEqual(3);
    for (const role of ['factory', 'solar'] as const) expect([0, 1, 2, 3, 6], `seed ${seed}: ${role} count (${JSON.stringify(have)})`).toContain(have[role]);
  }, 900_000);

  // O6f (merge owner, 2026-12-13): the two player cannon may be a mirrored pair, one per start, where a single one cannot stand fairly; where one stands, it stays one.
  // O6g's ground-route rule moved seed 12 fronts (its first fair single was 2.07% in a straight line but 11.33% on the ground, so the pair ships); seed 1's single is inside both bars
  it('a two player map gets the mirrored cannon pair where a single cannon cannot stand fairly (seed 16), and keeps a single cannon where one stands (seed 1)', () => {
    const pair = mk(16, { players: 2, size: 'S' });
    expect(pair.report?.errors.map((e) => `${e.code}: ${e.message}`)).toEqual([]);
    const havePair = countsOf(pair);
    expect(havePair.cannon).toBe(2);
    for (const role of ['droneTower', 'factory', 'solar'] as const) expect(havePair[role], `seed 16: ${role} (${JSON.stringify(havePair)})`).toBe(2);
    const pairLine = pair.features.find((f) => f.startsWith('objectives')) ?? '';
    expect(pairLine).toContain('above-table=cannon:2');
    expect(pairLine).toContain('one per start');
    // a single fair cannon is not raised to a pair
    const single = mk(1, { players: 2, size: 'S' });
    expect(single.report?.errors.map((e) => `${e.code}: ${e.message}`)).toEqual([]);
    expect(countsOf(single).cannon).toBe(1);
  }, 600_000);

  // a role absent because no fair place stands for it is a warning with its reason, not a failure; when no later attempt passes fuller, the earliest attempt stays the fallback (O6f)
  it('roles with no fair place are left out with warnings, and the earliest passing attempt stays the fallback when no later attempt passes fuller (4 player Small, seed 3)', () => {
    const r = mk(3, { players: 4, size: 'S' });
    expect(r.report?.errors.map((e) => `${e.code}: ${e.message}`)).toEqual([]);
    const have = countsOf(r);
    expect(have).toEqual({ cannon: 0, droneTower: 0, factory: 0, solar: 4 });
    const line = r.features.find((f) => f.startsWith('objectives')) ?? '';
    for (const role of ROLES) {
      if (have[role] === 0) {
        expect(r.report?.warnings.map((w) => w.message).join('\n'), `${role} is absent`).toContain(`the map has no ${ROLE_NAME[role]} structures: `);
        expect(line, `${role} is absent, so the feature line says why`).toContain(`${ROLE_NAME[role]} (`);
      }
    }
    expect(r.structures?.earliest.attempt).toBe(0);
    expect(r.structures?.shipped.attempt).toBe(0);
  }, 600_000);
});

describe('every start has the same number of garrison buildings nearest to it', () => {
  it.each([[5, 6, 'L'], [2, 8, 'XL'], [5, 8, 'XL']] as const)('seed %i, %i players %s (auto layout)', (seed, players, size) => {
    const per = garrisonsPerStart(mk(seed, { players, size }));
    expect(per.length).toBe(players);
    expect(new Set(per).size, `per start ${per.join(',')}`).toBe(1);
  }, 900_000);

  // the tester's 2 player Small seed 13: 3 garrison buildings split 1 and 2 between the starts
  it('2 players Small seed 13: equal, not 1 and 2', () => {
    const per = garrisonsPerStart(mk(13, { players: 2, size: 'S' }));
    expect(new Set(per).size, `per start ${per.join(',')}`).toBe(1);
  }, 600_000);
});
