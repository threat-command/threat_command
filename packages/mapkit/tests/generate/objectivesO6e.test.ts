// Objectives slice O6e (generator 1.9.0, not shipped): the capturable structures never make a generated map fail, the two armed ones never go above the table (except the two player cannon's
// mirrored pair, ruled back in by O6f), and the solar tower stays in the outskirts. The merge owner's rulings of 2026-12-13: a recipe that passes without the structures passes with them on the
// same attempt or sooner, and (O6f) at most three attempts later to ship a fuller set; where no fair count at or below the table exists the cannon and the drone tower are left out (a warning
// with the reason); no fallback moves the solar tower out of the outskirts; the drop order is the drone tower, the cannon, the solar tower, the war factory last.
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0, MapObjectiveRoleV0 } from '@threat-command/packs';
import { generateChecked, symmetryOf } from '../../src';
import { OBJECTIVE_RULES, edgeShare, garrisonInstances, nearestStarts, objectiveCounts, objectiveInstances } from '../../src/analyze/objectives';
import { DROP_ORDER, FURTHER_ATTEMPTS, ROLE_NAME, expectedCounts, mostAllowed } from '../../src/generate/objectives';
import { biome2050, palette2050, settingsOf } from '../helpers';

const ROLES: MapObjectiveRoleV0[] = ['cannon', 'droneTower', 'factory', 'solar'];

/** [seed, players, size, layout]: the recipes that fail at generator 1.9.0 on the base of this slice (npm run map -- generate --seed N --players P --size Z --palette u2050) and ones that pass. */
const SWEEP: readonly (readonly [number, number, 'S' | 'M' | 'L' | 'XL', MapGenSettingsV0['layout']?])[] = [
  // seed 5 2p Small is the O6f later-attempt recipe: the ground-route rule leaves the cannon out of the earliest passing attempt and a later one ships the full set
  [1, 2, 'S'], [12, 2, 'S'], [13, 2, 'S'], [2, 2, 'S'], [5, 2, 'S'], [1, 2, 'M', 'star'],
  [2, 4, 'L', 'star'], [13, 4, 'L', 'star'], [1, 4, 'M'], [1, 4, 'L', 'star'], [3, 4, 'S'],
  [2, 6, 'L', 'star'], [5, 6, 'L'], [10, 6, 'L'], [11, 6, 'L'], [12, 6, 'L'], [13, 6, 'L'],
  [1, 8, 'L', 'star'], [2, 8, 'XL'], [5, 8, 'XL'], [10, 8, 'XL'], [13, 8, 'XL'],
];
const nameOf = (r: (typeof SWEEP)[number]): string => `${r[1]} players ${r[2]}${r[3] === undefined ? '' : ` ${r[3]}`} seed ${r[0]}`;

type Gen = ReturnType<typeof generateChecked>;
const cache = new Map<string, Gen>();
function gen(r: (typeof SWEEP)[number], withoutStructures = false): Gen {
  const key = `${r.join(':')}|${withoutStructures}`;
  let hit = cache.get(key);
  if (hit === undefined) {
    const extra: Partial<MapGenSettingsV0> = { biome: 'u2050.temperate', players: r[1], size: r[2], ...(r[3] === undefined ? {} : { layout: r[3] }) };
    hit = generateChecked({ settings: settingsOf(r[0], extra), palette: palette2050, biome: biome2050, version: '1.9.0', ...(withoutStructures ? { structures: 'off' as const } : {}) });
    cache.set(key, hit);
  }
  return hit;
}
const objectsOf = (g: Gen): { object: string; position: readonly number[] }[] => g.folder.doc.objects.map((o) => ({ object: o.template, position: o.pos }));
const countsOf = (g: Gen): Record<MapObjectiveRoleV0, number> => {
  const have = { cannon: 0, droneTower: 0, factory: 0, solar: 0 };
  for (const i of objectiveInstances(objectsOf(g), palette2050)) have[i.role]++;
  return have;
};
const leftOut = (g: Gen): { role: MapObjectiveRoleV0; message: string }[] =>
  (g.report?.warnings ?? []).filter((w) => w.code === 'objective-left-out').map((w) => ({ role: ROLES.find((r) => w.message.startsWith(`the map has no ${ROLE_NAME[r]} structures:`)) as MapObjectiveRoleV0, message: w.message }));

describe('a structure never makes a recipe fail: it passes on the same attempt as without the structures, or at most three later for a fuller set', () => {
  it.each(SWEEP)('seed %i, %i players %s %s', (...r) => {
    const rec = r as unknown as (typeof SWEEP)[number];
    const without = gen(rec, true);
    const withS = gen(rec);
    // the structures-off run is the same recipe, the same attempts, no structure and nothing to say about them
    expect(countsOf(without)).toEqual({ cannon: 0, droneTower: 0, factory: 0, solar: 0 });
    if (without.passed) {
      expect(withS.report?.errors.map((e) => `${e.code}: ${e.message}`), `${nameOf(rec)} with structures, attempt ${withS.attempt}`).toEqual([]);
      expect(withS.passed).toBe(true);
      // O6f: the earliest passing attempt is the fallback; a fuller set may be sought for up to three attempts after it, never later than three after the structures-off run
      expect(withS.attempt, `attempt with structures (${withS.attempt}) against without (${without.attempt})`).toBeLessThanOrEqual(without.attempt + FURTHER_ATTEMPTS);
    }
  }, 1_800_000);

  it('6 players Large seed 13 (a two-sided layout) generates on the first attempt, the one 1.8.0 used, and the report names the types it kept and left out', () => {
    const rec = [13, 6, 'L'] as const;
    const g = gen(rec);
    expect(g.passed).toBe(true);
    expect(g.attempt).toBe(0);
    expect(g.report?.errors).toEqual([]);
    const have = countsOf(g);
    const table = objectiveCounts(6, symmetryOf(g.folder.doc)?.group ?? 'none');
    expect(have.cannon).toBeLessThanOrEqual(table.cannon);
    expect(have.droneTower).toBeLessThanOrEqual(table.droneTower);
    for (const role of ROLES) if (have[role] === 0) expect(leftOut(g).map((l) => l.role), `${role} is absent, so the report says why`).toContain(role);
    const line = g.features.find((f) => f.startsWith('objectives')) ?? '';
    for (const l of leftOut(g)) expect(line).toContain(`${ROLE_NAME[l.role]} (`);
  }, 900_000);
});

describe('the sweep: armed roles at or below the table, solar towers in the outskirts, absent roles explained, the drop order kept', () => {
  it.each(SWEEP)('seed %i, %i players %s %s', (...r) => {
    const rec = r as unknown as (typeof SWEEP)[number];
    const g = gen(rec);
    const doc = g.folder.doc;
    const sym = symmetryOf(doc);
    const table = objectiveCounts(sym?.players ?? 2, sym?.group ?? 'none');
    const have = countsOf(g);
    const tag = `${nameOf(rec)}: ${JSON.stringify(have)} (table ${JSON.stringify(table)})`;
    // the two armed types never go above the table, except the two player cannon's mirrored pair (one per start where a single one cannot stand fairly)
    expect(have.cannon, tag).toBeLessThanOrEqual(mostAllowed('cannon', sym?.players ?? 2, table));
    expect(have.droneTower, tag).toBeLessThanOrEqual(mostAllowed('droneTower', sym?.players ?? 2, table));
    // the factory and the solar tower: the table's count, a fair smaller one, one per player, or none (left out)
    const want = expectedCounts(sym?.players ?? 2, sym?.group ?? 'none');
    for (const role of ['factory', 'solar'] as const) expect(have[role] === 0 || want[role].includes(have[role]), tag).toBe(true);
    // a solar tower stands in the outskirts, with no fallback
    const side = (doc.grid.samplesX - 1 - 2 * doc.grid.border) * 10;
    for (const i of objectiveInstances(objectsOf(g), palette2050)) if (i.role === 'solar') expect(edgeShare(i.pos, side, side), `${tag}: solar at ${i.pos}`).toBeGreaterThanOrEqual(OBJECTIVE_RULES.outskirts);
    // every absent role is a warning with its reason, not an error; a role that is there is not left out
    if (g.passed) {
      const left = leftOut(g).map((l) => l.role);
      for (const role of ROLES) {
        if (have[role] === 0) expect(left, `${tag}: ${role} is absent`).toContain(role);
        else expect(left, `${tag}: ${role} is there`).not.toContain(role);
      }
      expect(g.report?.errors.filter((e) => e.code === 'objective-missing')).toEqual([]);
      // a role left out because it competes with the others or fails a check is left out after every role the order puts before it
      for (const l of leftOut(g)) {
        if (!/compete|passes without them/.test(l.message)) continue;
        for (const earlier of DROP_ORDER.slice(0, DROP_ORDER.indexOf(l.role))) expect(left, `${tag}: ${l.role} is left out for competing, so ${earlier} is too`).toContain(earlier);
      }
    }
  }, 1_800_000);
});

describe('every start has the same number of garrison buildings, a building equally near two starts counting for both', () => {
  it.each(SWEEP)('seed %i, %i players %s %s', (...r) => {
    const rec = r as unknown as (typeof SWEEP)[number];
    const g = gen(rec);
    if (!g.passed) return;
    const starts = g.folder.doc.players.map((p) => p.start);
    const per = starts.map(() => 0);
    for (const b of garrisonInstances(objectsOf(g), palette2050)) for (const k of nearestStarts(starts, b)) per[k] = (per[k] as number) + 1;
    expect(new Set(per).size, `per start ${per.join(',')}`).toBe(1);
  }, 1_800_000);
});
