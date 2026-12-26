// The objectives metric and the counts (docs/plans/2050-objectives-build.md section 4, slice O6a): the analyser's section on synthetic maps whose answers are worked by hand, the count table
// as data, and one real generated map checked against hand-written bounds. The larger maps (4, 6 and 8 players, the layouts, Wild, the 1.8.0 goldens) are generate/objectives19.test.ts.
import { describe, expect, it } from 'vitest';
import type { MapPaletteV0 } from '@threat-command/packs';
import { OBJECTIVE_RULES, edgeShare, garrisonInstances, measureObjectives, nearestStarts, objectiveFindings, objectiveInstances, objectivesLines } from '../src/analyze/objectives';
import { DROP_ORDER, aboveTableAllowed, expectedCounts, missingObjectives, objectiveCounts } from '../src/generate/objectives';
import { generateChecked } from '../src';
import { biome2050, palette2050, settingsOf } from './helpers';

const palette = palette2050;
const T = palette2050.objectives as NonNullable<MapPaletteV0['objectives']>;

describe('the palette names the four structures', () => {
  it('the 2050 palette has the design note\'s ids; the fixture palette places none', () => {
    expect(T).toEqual({ cannon: 'u2050.obj.MisfireCannon', droneTower: 'u2050.obj.DroneTower', factory: 'u2050.obj.WarFactory', solar: 'u2050.obj.SolarTower' });
    expect(objectiveInstances([{ object: T.cannon, position: [1, 2] }], { ...palette, objectives: undefined })).toEqual([]);
  });
});

describe('the count table (solar.io: "on a two person map there should be at least one of each and a 4 player map there should be 2 of each. Eight player could stay with 2 of each")', () => {
  it('2 players: the cannon alone and the rest in pairs (one on the axis of a mirrored map, but two solar towers)', () => {
    expect(objectiveCounts(2, 'c2')).toEqual({ cannon: 1, droneTower: 2, factory: 2, solar: 2 });
    expect(objectiveCounts(2, 'mx')).toEqual({ cannon: 1, droneTower: 1, factory: 1, solar: 2 });
    expect(objectiveCounts(2, 'none')).toEqual({ cannon: 1, droneTower: 2, factory: 2, solar: 2 });
  });
  it('4 players have 2 of each; 3 have 3; 6 have 3 and 8 have 4 (fairness first, the default for open question 2); 5 and 7 have one cannon and one of the rest per start', () => {
    expect(objectiveCounts(4, 'c4')).toEqual({ cannon: 2, droneTower: 2, factory: 2, solar: 2 });
    expect(objectiveCounts(3, 'c3')).toEqual({ cannon: 3, droneTower: 3, factory: 3, solar: 3 });
    expect(objectiveCounts(6, 'c6')).toEqual({ cannon: 3, droneTower: 3, factory: 3, solar: 3 });
    expect(objectiveCounts(8, 'd4')).toEqual({ cannon: 4, droneTower: 4, factory: 4, solar: 4 });
    expect(objectiveCounts(5, 'c5')).toEqual({ cannon: 1, droneTower: 5, factory: 5, solar: 5 });
    expect(objectiveCounts(7, 'c7')).toEqual({ cannon: 1, droneTower: 7, factory: 7, solar: 7 });
  });
  it('a count that is not in the table is reported by role', () => {
    expect(missingObjectives(4, 'c4', { cannon: 2, droneTower: 2, factory: 1, solar: 0 })).toEqual([{ role: 'solar', have: 0, want: [2, 1, 4] }]);
    // the two armed roles never go above the table (merge owner, 2026-12-13), except the two player cannon's mirrored pair (O6f): a 2 player map's cannon is 1 or 2
    expect(missingObjectives(4, 'c4', { cannon: 3, droneTower: 2, factory: 1, solar: 2 })).toEqual([{ role: 'cannon', have: 3, want: [2, 1] }]);
    expect(missingObjectives(4, 'c4', { cannon: 4, droneTower: 4, factory: 4, solar: 4 })).toEqual([{ role: 'cannon', have: 4, want: [2, 1] }, { role: 'droneTower', have: 4, want: [2, 1] }]);
    expect(missingObjectives(2, 'c2', { cannon: 2, droneTower: 2, factory: 2, solar: 2 })).toEqual([]);
    expect(missingObjectives(2, 'c2', { cannon: 3, droneTower: 2, factory: 2, solar: 2 })).toEqual([{ role: 'cannon', have: 3, want: [1, 2] }]);
  });

  it('a role left out on purpose is not missing; a role that is simply absent still is', () => {
    const have = { cannon: 0, droneTower: 0, factory: 2, solar: 2 };
    expect(missingObjectives(4, 'c4', have, ['cannon', 'droneTower'])).toEqual([]);
    expect(missingObjectives(4, 'c4', have, ['cannon'])).toEqual([{ role: 'droneTower', have: 0, want: [2, 1] }]);
    // being left out says nothing about a role that is there in a count the table does not give
    expect(missingObjectives(4, 'c4', { ...have, cannon: 3 }, ['cannon', 'droneTower'])).toEqual([{ role: 'cannon', have: 3, want: [2, 1] }]);
  });

  it('the war factory and the solar tower may be one per start, and the two player cannon a mirrored pair; the drop order is the drone tower, the cannon, the solar tower, the war factory', () => {
    expect(aboveTableAllowed('factory')).toBe(true);
    expect(aboveTableAllowed('solar')).toBe(true);
    expect(aboveTableAllowed('cannon')).toBe(false);
    // O6f restored the two player mirrored pair; a map with more players' cannon never goes above the table
    expect(aboveTableAllowed('cannon', 2)).toBe(true);
    expect(aboveTableAllowed('cannon', 4)).toBe(false);
    expect(aboveTableAllowed('droneTower')).toBe(false);
    expect(aboveTableAllowed('droneTower', 2)).toBe(false);
    expect(expectedCounts(8, 'none')).toEqual({ cannon: [4, 3, 2, 1], droneTower: [4, 3, 2, 1], factory: [4, 3, 2, 1, 8], solar: [4, 3, 2, 1, 8] });
    expect(expectedCounts(2, 'c2').cannon).toEqual([1, 2]);
    expect(DROP_ORDER).toEqual(['droneTower', 'cannon', 'solar', 'factory']);
  });

  it('a count above the table\'s is a finding of the analyser (objective-over-table), at or below it is not; a two-player map has "at least one of each", so it never gets the finding', () => {
    const two = [[400, 1000], [1600, 1000]];
    const starts = [[400, 1000], [1600, 1000], [1000, 400], [1000, 1600]];
    const ground = { isClear: () => true, reachable: () => true };
    const at = (role: 'cannon' | 'droneTower' | 'factory' | 'solar', x: number, y: number): { role: typeof role; pos: [number, number] } => ({ role, pos: [x, y] });
    const three = measureObjectives([at('cannon', 1000, 1000), at('cannon', 1000, 500), at('cannon', 1000, 1500), at('droneTower', 1000, 700)], starts, 390, [2000, 2000]) as NonNullable<ReturnType<typeof measureObjectives>>;
    const found = objectiveFindings(three, starts, ground, objectiveCounts(4, 'c4')).filter((f) => f.code === 'objective-over-table');
    expect(found.map((f) => f.message)).toEqual(["the map has 3 cannon structures, above the table's 2 for 4 players"]);
    expect(objectiveFindings(three, starts, ground).filter((f) => f.code === 'objective-over-table')).toEqual([]);
    const pair = measureObjectives([at('cannon', 1000, 500), at('cannon', 1000, 1500)], two, 390, [2000, 2000]) as NonNullable<ReturnType<typeof measureObjectives>>;
    expect(objectiveFindings(pair, two, ground, objectiveCounts(2, 'c2')).filter((f) => f.code === 'objective-over-table')).toEqual([]);
  });
});

describe('the analyser section, worked by hand on a 2000 x 2000 map with starts at (400, 1000) and (1600, 1000), pads of 390', () => {
  const starts = [[400, 1000], [1600, 1000]];
  const at = (role: 'cannon' | 'droneTower' | 'factory' | 'solar', x: number, y: number): { role: typeof role; pos: [number, number] } => ({ role, pos: [x, y] });
  const sec = measureObjectives([
    at('cannon', 1000, 1000), at('droneTower', 1000, 400), at('droneTower', 1000, 1600), at('factory', 700, 1000), at('solar', 1000, 1950), at('solar', 1000, 1500),
  ], starts, 390, [2000, 2000]);

  it('counts the roles and reads each start\'s nearest distance in a straight line', () => {
    expect(sec?.counts).toEqual({ cannon: 1, droneTower: 2, factory: 1, solar: 2 });
    expect(sec?.nearest.cannon).toEqual([600, 600]);
    expect(sec?.nearest.factory).toEqual([300, 900]);
    expect(sec?.nearest.droneTower?.map((d) => Math.round(d as number))).toEqual([849, 849]);
  });

  it('the spread of a role is (farthest - nearest) / nearest of the starts\' nearest distances', () => {
    expect(sec?.spread.cannon).toBe(0);
    expect(sec?.spread.factory).toBe(2);
  });

  it('the pad gap is the least distance to a pad edge; the outskirts are the least share of the way to the edge', () => {
    expect(sec?.padGap.cannon).toBe(210);
    expect(sec?.padGap.factory).toBe(-90);
    expect(sec?.outskirts).toBe(0.5);
    expect(edgeShare([1000, 1950], 2000, 2000)).toBe(0.95);
    expect(edgeShare([2000, 2000], 2000, 2000)).toBe(1);
    expect(edgeShare([1000, 1000], 2000, 2000)).toBe(0);
  });

  it('a map with none of them has no section', () => {
    expect(measureObjectives([], starts, 390, [2000, 2000])).toBeNull();
  });

  it('findings: a structure in a pad and one off clear ground are errors; a wide spread and a solar tower short of the outskirts are warnings', () => {
    const ground = {
      isClear: (x: number, y: number): boolean => !(Math.abs(x - 1000) < 35 && Math.abs(y - 400) < 35),
      reachable: (_a: { x: number; y: number }, b: { x: number; y: number }): boolean => !(b.x === 1000 && b.y === 1600),
    };
    const f = objectiveFindings(sec as NonNullable<typeof sec>, starts, ground);
    expect(f.map((x) => `${x.severity} ${x.code}`).sort()).toEqual([
      'error objective-blocked', 'error objective-in-pad', 'error objective-unreachable', 'warning objective-outskirts', 'warning objective-spread',
    ]);
    expect(f.find((x) => x.code === 'objective-blocked')?.pos).toEqual([1000, 400]);
    expect(f.find((x) => x.code === 'objective-unreachable')?.pos).toEqual([1000, 1600]);
  });

  it('a fair, clear, outskirt layout has no finding', () => {
    const ok = measureObjectives([at('cannon', 1000, 1000), at('solar', 1000, 1900), at('solar', 1000, 100)], starts, 390, [2000, 2000]) as NonNullable<typeof sec>;
    expect(objectiveFindings(ok, starts, { isClear: () => true, reachable: () => true })).toEqual([]);
  });

  it('the bars are the note\'s: 5% spread, 75% outskirts, 250 outside the pads, 150 from supply, 200 apart', () => {
    expect(OBJECTIVE_RULES.spreadBar).toBe(0.05);
    expect(OBJECTIVE_RULES.outskirts).toBe(0.75);
    expect(OBJECTIVE_RULES.padMargin).toBe(250);
    expect(OBJECTIVE_RULES.supplyGap).toBe(150);
    expect(OBJECTIVE_RULES.apart).toBe(200);
  });
});

describe('a generated 2 player Small map (generator 1.9.0)', () => {
  const r = generateChecked({ settings: settingsOf(3, { biome: 'u2050.temperate', layout: 'star', players: 2, size: 'S' }), palette, biome: biome2050, version: '1.9.0' });
  const doc = r.folder.doc;
  const at = (role: keyof typeof T): [number, number][] => doc.objects.filter((o) => o.template === T[role]).map((o) => [o.pos[0], o.pos[1]]);
  const starts = doc.players.map((p) => p.start);
  const pad = (200 + 60) * 1.5;

  it('has one cannon and two each of the others, owned by the civilian player', () => {
    expect(at('cannon').length).toBe(1);
    expect(at('droneTower').length).toBe(2);
    expect(at('factory').length).toBe(2);
    expect(at('solar').length).toBe(2);
    expect(doc.objects.filter((o) => Object.values(T).includes(o.template)).every((o) => o.owner === 'civilian')).toBe(true);
    expect(doc.meta.lineage.generator?.settings.objectives).toBe('standard');
  });

  it('every start is as far from its nearest structure of each role as the other (within 5%), and none is inside a pad', () => {
    for (const role of ['cannon', 'droneTower', 'factory', 'solar'] as const) {
      const d = starts.map((s) => Math.min(...at(role).map((p) => Math.hypot(p[0] - s[0], p[1] - s[1]))));
      expect((Math.max(...d) - Math.min(...d)) / Math.min(...d), role).toBeLessThanOrEqual(0.05);
      expect(Math.min(...d), role).toBeGreaterThan(pad);
    }
  });

  it('the solar towers are in the outskirts (75% of the way to the edge or more) and the others are not', () => {
    const w = 2400;
    for (const p of at('solar')) expect(edgeShare(p, w, w), `solar ${p}`).toBeGreaterThanOrEqual(0.75);
    for (const role of ['cannon', 'droneTower', 'factory'] as const) for (const p of at(role)) expect(edgeShare(p, w, w), `${role} ${p}`).toBeLessThan(0.75);
  });

  it('the report carries coverage for each armed instance, none for the other roles, and no objective finding', () => {
    const sec = r.report?.objectives;
    expect(sec?.counts).toEqual({ cannon: 1, droneTower: 2, factory: 2, solar: 2 });
    const armed = sec!.instances.filter((i) => i.role === 'cannon' || i.role === 'droneTower');
    expect(armed.map((i) => i.routeCoverage)).toEqual(Array.from({ length: 3 }, () => [
      { from: 1, to: 2, coverage: expect.any(Number), distance: expect.any(Number) },
    ]));
    expect(sec!.instances.filter((i) => i.role === 'factory' || i.role === 'solar').map((i) => i.routeCoverage)).toEqual([undefined, undefined, undefined, undefined]);
    expect([...(r.report?.errors ?? []), ...(r.report?.warnings ?? [])].filter((f) => f.code.startsWith('objective'))).toEqual([]);
  });

  it('the setting `objectives: none` places none; 1.8.0 places none and does not record the setting', () => {
    const none = generateChecked({ settings: settingsOf(3, { biome: 'u2050.temperate', layout: 'star', players: 2, size: 'S', objectives: 'none' }), palette, biome: biome2050, version: '1.9.0', maxAttempts: 1 }).folder.doc;
    expect(none.objects.filter((o) => Object.values(T).includes(o.template))).toEqual([]);
    expect(none.meta.lineage.generator?.settings.objectives).toBe('none');
    const old = generateChecked({ settings: settingsOf(3, { biome: 'u2050.temperate', layout: 'star', players: 2, size: 'S', objectives: 'standard' }), palette, biome: biome2050, version: '1.8.0', maxAttempts: 1 }).folder.doc;
    expect(old.objects.filter((o) => Object.values(T).includes(o.template))).toEqual([]);
    expect('objectives' in (old.meta.lineage.generator?.settings ?? {})).toBe(false);
  });
});

describe('the garrison part of the section, worked by hand (starts at (400, 1000) and (1600, 1000), pads of 390)', () => {
  const starts = [[400, 1000], [1600, 1000]];
  const cannon = { role: 'cannon' as const, pos: [1000, 1000] as [number, number] };
  const ok = { isClear: () => true, reachable: () => true };

  it('names the garrison variants of the palette and no other object', () => {
    const id = (palette2050.garrisons as Record<string, string>)['u2050.prop.CivHouse'] as string;
    expect(id).toBe('u2050.garrison.CivHouse');
    expect(garrisonInstances([{ object: id, position: [5, 6] }, { object: 'u2050.prop.CivHouse', position: [7, 8] }], palette2050)).toEqual([[5, 6]]);
    expect(garrisonInstances([{ object: id, position: [5, 6] }], { ...palette2050, garrisons: undefined })).toEqual([]);
  });

  it('two buildings 400 from a start each: count 2, nearest 400 and 400, pad gap 10, no finding', () => {
    const sec = measureObjectives([cannon], starts, 390, [2000, 2000], [[800, 1000], [1200, 1000]]) as NonNullable<ReturnType<typeof measureObjectives>>;
    expect(sec.garrison).toEqual({ count: 2, nearest: [400, 400], perStart: [1, 1], padGap: 10, spread: 0 });
    expect(objectiveFindings(sec, starts, ok).filter((f) => f.code.startsWith('garrison'))).toEqual([]);
    expect(objectivesLines(sec).at(-1)).toBe('    garrison 2 buildings; nearest 400 400; spread 0.0%');
  });

  it('a building equally near two starts counts for both (within the rounding of positions), not for the first start alone', () => {
    const tie = measureObjectives([cannon], starts, 390, [2000, 2000], [[1000, 1000], [1000, 1000]]) as NonNullable<ReturnType<typeof measureObjectives>>;
    expect(tie.garrison?.perStart).toEqual([2, 2]);
    expect(objectiveFindings(tie, starts, ok).filter((f) => f.code === 'garrison-unequal')).toEqual([]);
    // a unit off the line, on a diagonal, is the rounding of the positions (1.3 farther); two units across the line (4 farther) is a nearer start
    expect(nearestStarts([[400, 1000], [1000, 400]], [700, 701])).toEqual([0, 1]);
    expect(nearestStarts([[400, 1000], [1000, 400]], [700, 702])).toEqual([0]);
    expect(measureObjectives([cannon], starts, 390, [2000, 2000], [[1002, 1000]])?.garrison?.perStart).toEqual([0, 1]);
    expect(nearestStarts(starts, [1000, 1000])).toEqual([0, 1]);
    expect(nearestStarts(starts, [900, 1000])).toEqual([0]);
  });

  it('a building inside a pad is an error; one start much nearer a building than the other is a warning; the palette without garrisons has no part', () => {
    const inside = measureObjectives([cannon], starts, 390, [2000, 2000], [[500, 1000]]) as NonNullable<ReturnType<typeof measureObjectives>>;
    expect(inside.garrison).toEqual({ count: 1, nearest: [100, 1100], perStart: [1, 0], padGap: -290, spread: 10 });
    expect(objectiveFindings(inside, starts, ok).map((f) => `${f.severity}:${f.code}`)).toEqual(['warning:garrison-unequal', 'error:garrison-in-pad', 'warning:garrison-spread']);
    expect(measureObjectives([cannon], starts, 390, [2000, 2000])?.garrison).toBeUndefined();
    expect(measureObjectives([], starts, 390, [2000, 2000], [])).toBeNull();
    expect(measureObjectives([], starts, 390, [2000, 2000], [[800, 1000]])?.garrison?.count).toBe(1);
    const none = measureObjectives([cannon], starts, 390, [2000, 2000], []) as NonNullable<ReturnType<typeof measureObjectives>>;
    expect(none.garrison).toEqual({ count: 0, nearest: [null, null], perStart: [0, 0], padGap: null, spread: null });
  });
});
