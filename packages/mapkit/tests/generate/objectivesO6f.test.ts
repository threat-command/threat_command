// Objectives slice O6f (generator 1.9.0, not shipped): a generated map ships the fullest fair set of structures it can find. The merge owner's ruling of 2026-12-13: when the earliest passing
// attempt leaves a structure type out, try up to three further attempts and ship the best by most types present, then most structures in total, then the earliest attempt; the earliest stays the
// fallback, so no recipe fails and none ships more than three attempts after the same recipe with the structures off. The garrison buildings give way before any structure type (equalised to the
// same lower count for every start), and a two player map's cannon may be a mirrored pair where a single one cannot stand fairly (pinned in objectivesO6d.test.ts). The pre-structure stages are
// made once per attempt and reused by every build of it, so a failing attempt is not built twice.
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0, MapObjectiveRoleV0 } from '@threat-command/packs';
import { generateChecked } from '../../src';
import { garrisonInstances, nearestStarts, objectiveInstances } from '../../src/analyze/objectives';
import { FURTHER_ATTEMPTS } from '../../src/generate/objectives';
import { fullerFairSet } from '../../src/generate/generate';
import { biome2050, palette2050, settingsOf } from '../helpers';

const TYPES: MapObjectiveRoleV0[] = ['cannon', 'droneTower', 'factory', 'solar'];
type Gen = ReturnType<typeof generateChecked>;
const cache = new Map<string, Gen>();
/** [seed, players, size]; the recipes this slice pins (the whole sweep is in objectivesO6e.test.ts). */
const RECIPES: readonly (readonly [number, number, MapGenSettingsV0['size']])[] = [[5, 2, 'S'], [2, 2, 'S'], [13, 2, 'S'], [2, 8, 'XL'], [10, 8, 'XL']];
const nameOf = (r: (typeof RECIPES)[number]): string => `${r[1]} players ${r[2]} seed ${r[0]}`;

function gen(rec: (typeof RECIPES)[number]): Gen {
  const key = rec.join(':');
  let hit = cache.get(key);
  if (hit === undefined) {
    const extra: Partial<MapGenSettingsV0> = { biome: 'u2050.temperate', players: rec[1], size: rec[2] };
    hit = generateChecked({ settings: settingsOf(rec[0], extra), palette: palette2050, biome: biome2050, version: '1.9.0' });
    cache.set(key, hit);
  }
  return hit;
}

const countsOf = (g: Gen): Record<MapObjectiveRoleV0, number> => {
  const have = { cannon: 0, droneTower: 0, factory: 0, solar: 0 };
  for (const i of objectiveInstances(g.folder.doc.objects.map((o) => ({ object: o.template, position: o.pos })), palette2050)) have[i.role]++;
  return have;
};
const setOf = (have: Record<MapObjectiveRoleV0, number>): { types: number; total: number } => ({ types: TYPES.filter((r) => have[r] > 0).length, total: TYPES.reduce((a, r) => a + have[r], 0) });

/** The best candidate by the ruling's order, worked here from the report: most types, then most structures, then the earliest attempt. */
function bestOf(st: NonNullable<Gen['structures']>): { attempt: number; types: number; total: number } {
  const all = [{ attempt: st.earliest.attempt, types: st.earliest.types, total: st.earliest.total }, ...st.tried.filter((t) => t.passed).map((t) => ({ attempt: t.attempt, types: t.types, total: t.total }))];
  return all.reduce((a, b) => (b.types > a.types || (b.types === a.types && (b.total > a.total || (b.total === a.total && b.attempt < a.attempt))) ? b : a));
}

describe('the fullest fair set rule, as data', () => {
  const at = (cannon: number, droneTower: number, factory: number, solar: number): Record<MapObjectiveRoleV0, number> => ({ cannon, droneTower, factory, solar });
  it('most types present first, then most structures in total; an equal set is not fuller, so the earlier attempt keeps it', () => {
    // more types beats any number of one type
    expect(fullerFairSet(at(1, 1, 0, 0), at(2, 0, 0, 0))).toBe(true);
    expect(fullerFairSet(at(2, 0, 0, 0), at(1, 1, 0, 0))).toBe(false);
    // with the same types, more structures wins
    expect(fullerFairSet(at(2, 0, 0, 0), at(1, 0, 0, 0))).toBe(true);
    expect(fullerFairSet(at(1, 0, 0, 0), at(2, 0, 0, 0))).toBe(false);
    // equal sets are not fuller either way: the earlier attempt keeps it
    expect(fullerFairSet(at(1, 0, 0, 0), at(0, 1, 0, 0))).toBe(false);
    expect(fullerFairSet(at(2, 2, 2, 2), at(2, 2, 2, 2))).toBe(false);
    expect(fullerFairSet(at(0, 0, 0, 0), at(0, 0, 0, 0))).toBe(false);
  });
});

describe('the fullest set is shipped, and the report says which attempt shipped and what was left out', () => {
  it.each(RECIPES)('seed %i, %i players %s', (...r) => {
    const rec = r as unknown as (typeof RECIPES)[number];
    const g = gen(rec);
    expect(g.passed, `${nameOf(rec)} passed`).toBe(true);
    if (g.structures === undefined) {
      // a map that shipped every type needs no search and no line
      expect(setOf(countsOf(g)).types, `${nameOf(rec)}: no type left out, so no structures report`).toBe(TYPES.length);
      return;
    }
    const st = g.structures;
    const have = countsOf(g);
    const shipped = setOf(have);
    // the structured report and the map agree
    expect({ attempt: g.attempt, ...shipped }, `${nameOf(rec)}: the report and the map`).toEqual(st.shipped);
    expect(st.shipped.attempt).toBeLessThanOrEqual(st.earliest.attempt + FURTHER_ATTEMPTS);
    expect(st.tried.length).toBeLessThanOrEqual(FURTHER_ATTEMPTS);
    // the shipped attempt is the fullest fair set the search found, by the ruling's order
    expect(st.shipped, `${nameOf(rec)}: fullest of ${JSON.stringify([st.earliest, ...st.tried])}`).toEqual(bestOf(st));
    // the report line names the shipped attempt and the types left out
    const line = g.features.find((f) => f.startsWith('structures:')) ?? '';
    expect(line, `${nameOf(rec)}: a structures report line`).toContain(`attempt ${st.shipped.attempt + 1} of ${g.attempts} shipped`);
    const absent = TYPES.filter((t) => have[t] === 0);
    if (absent.length > 0) expect(line).toContain('left out:');
  }, 900_000);
});

describe('a type left out is worth up to three more attempts, and the earliest passing attempt stays the fallback', () => {
  it('8 player Extra Large seed 2 ships with structures (it shipped none at the base) and tries exactly the three attempts after the earliest', () => {
    const g = gen([2, 8, 'XL']);
    const st = g.structures;
    expect(st, 'the earliest attempt left the cannon, drone tower and solar tower out').toBeDefined();
    const have = countsOf(g);
    expect(setOf(have).total, `seed 2 ships ${JSON.stringify(have)} (the base shipped 0/0/0/0)`).toBeGreaterThan(0);
    expect(st!.earliest.attempt).toBe(0);
    expect(st!.shipped.attempt).toBe(0);
    expect(st!.tried.map((t) => t.attempt)).toEqual([1, 2, 3]);
    expect(st!.tried.every((t) => !t.passed), 'no later attempt passes').toBe(true);
  }, 900_000);

  it('2 player Small seed 5 ships a genuinely fuller set one attempt after the earliest: attempt 1 has all four types where the earliest had three', () => {
    const g = gen([5, 2, 'S']);
    const st = g.structures;
    expect(st, 'the earliest attempt left a type out').toBeDefined();
    // exact pin (the O4d rules view: cannon 28 by 16, drone tower 14 by 14, factory hall 30 by 30): the earliest passing attempt (index 0) has 3 types and 6 structures;
    // attempt 1 passes with all 4 types and 7 structures. Most types first makes attempt 1 the fuller set, and the shipped set is that attempt, not the earliest fallback.
    expect(st).toEqual({
      earliest: { attempt: 0, types: 3, total: 6 },
      shipped: { attempt: 1, types: 4, total: 7 },
      tried: [
        { attempt: 1, passed: true, types: 4, total: 7 },
      ],
    });
    expect(g.attempt).toBe(1);
    expect(g.attempts).toBe(2);
    expect(countsOf(g)).toEqual({ cannon: 2, droneTower: 1, factory: 2, solar: 2 });
    expect(st!.shipped).toEqual(bestOf(st!));
    expect(st!.shipped.attempt).toBeGreaterThan(st!.earliest.attempt);
    expect(st!.shipped.types).toBeGreaterThan(st!.earliest.types);
    expect(g.features.find((f) => f.startsWith('structures:')) ?? '').toContain('attempt 2 of 2 shipped');
  }, 900_000);
});

describe('the garrison buildings give way before a structure type', () => {
  it.each([[2, 2, 'S'], [13, 2, 'S']] as const)('2 players Small seed %i keeps its drone tower and every start the same number of garrison buildings', (seed) => {
    const g = gen([seed, 2, 'S']);
    const have = countsOf(g);
    expect(g.passed).toBe(true);
    expect(have.droneTower, `seed ${seed}: ${JSON.stringify(have)} (the base had 0)`).toBe(2);
    // O6g's ground-route rule: seed 13's first fair single is 32.8% farther from one start than the other on the ground (straight-line spread 4.7%), so the mirrored pair ships;
    // seed 2's single is 4.71% and ships alone
    expect(have.cannon).toBe(seed === 13 ? 2 : 1);
    expect(have.factory).toBe(2);
    expect(have.solar).toBe(2);
    // the equalised count is the same for every start, and the feature line says the garrison buildings gave way
    const starts = g.folder.doc.players.map((p) => p.start);
    const per = starts.map(() => 0);
    for (const b of garrisonInstances(g.folder.doc.objects.map((o) => ({ object: o.template, position: o.pos })), palette2050)) for (const k of nearestStarts(starts, b)) per[k] = (per[k] as number) + 1;
    expect(new Set(per).size, `per start ${per.join(',')}`).toBe(1);
    // O6g moved both maps. Seed 13 still takes the equalise path (the first attempt fails garrison-unequal), so its line names the mechanism; seed 2's first passing attempt now
    // ships equal garrisons by itself, so there is no line to show and the equal count above is what the test protects.
    if (seed === 13) expect(g.features.some((f) => f.startsWith('objectives garrison buildings gave way:')), 'the feature line says the garrison buildings gave way').toBe(true);
    // no type is left out
    expect(g.report?.warnings.filter((w) => w.code === 'objective-left-out')).toEqual([]);
  }, 900_000);
});
