import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0, PtV0 } from '@threat-command/packs';
import { generateChecked } from '../../src';
import { sourceHashOf } from '../../src/compile';
import { resolveSettings } from '../../src/generate/frame';
import type { LaneGraph } from '../../src/generate/lanes';
import { ObjectSink } from '../../src/generate/objects';
import { slideReservedSite } from '../../src/generate/resources';
import { makeGroup } from '../../src/generate/symmetry';
import { placeTech } from '../../src/generate/tech';
import { biome2050, palette2050, settingsOf } from '../helpers';

const dist = (a: PtV0, b: PtV0): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

function witness(seed: number, size: NonNullable<MapGenSettingsV0['size']>, symmetry: NonNullable<MapGenSettingsV0['symmetry']>, version = '1.10.0') {
  const result = generateChecked({
    settings: settingsOf(seed, { players: 2, size, symmetry, layout: seed % 2 ? 'star' : 'ring', biome: biome2050.id, objectives: 'standard' }),
    palette: palette2050, biome: biome2050, version,
  });
  expect(result.passed).toBe(true);
  expect(result.attempt).toBe(0);
  const { doc } = result.folder;
  const supplies = doc.objects.filter(({ template }) => template === palette2050.supply.main).map(({ pos }) => pos);
  const roles = doc.meta.lineage.generator?.objectiveRoutes?.map((row) => [row.role, row.status, row.status === 'noRouteSite' ? row.reason : null]);
  return { ...result, supplies, roles };
}

function expectSupplyReport(result: ReturnType<typeof witness>, count: number, near: number): void {
  const { supplies, report } = result;
  expect(supplies).toHaveLength(count);
  expect(report!.perStart.map(({ supplyNear, supplyDistances }) => [supplyNear, supplyDistances.length])).toEqual([[near, count], [near, count]]);
  const shares = report!.perStart.map(({ contested }) => contested);
  expect(Math.abs(shares[0]! - shares[1]!)).toBeLessThan(0.3);
  expect(report!.warnings.map(({ code }) => code).filter((code) => /supply|contested|tech/.test(code))).toEqual([]);
}

function expectMovedGap(supplies: readonly PtV0[], moved: readonly number[], gap: number): void {
  for (const i of moved) {
    expect(Math.min(...supplies.filter((_, j) => i !== j).map((other) => dist(supplies[i]!, other)))).toBeGreaterThanOrEqual(gap);
  }
}

const armedOnRoutes = [['cannon', 'routeSite', null], ['droneTower', 'routeSite', null]];

describe('reserved supply slides (1.10.0)', () => {
  it('2L-mx seed 4 clears both reservations by moving just the two singleton docks along the mirror axis', () => {
    const result = witness(4, 'L', 'mirror-x');
    expect(result.roles).toEqual(armedOnRoutes);
    expectSupplyReport(result, 12, 4);
    expect(result.supplies).toEqual([
      [712, 2282], [3288, 2282], [526, 2479], [3474, 2479], [1601, 2896], [2399, 2896], [1375, 3071], [2625, 3071],
      [2000, 2508], [2000, 3168], [2000, 3420], [2000, 3360],
    ]);
    expectMovedGap(result.supplies, [8, 9], 192);
  });

  it('2L-mx seed 1 rescues the hub orbit tangentially at its original radius', () => {
    const result = witness(1, 'L', 'mirror-x');
    expect(result.roles).toEqual(armedOnRoutes);
    expectSupplyReport(result, 14, 5);
    expect(result.supplies.slice(8, 10)).toEqual([[1868, 1993], [2132, 1993]]);
    expect(dist(result.supplies[8]!, [2000, 2000])).toBeCloseTo(132, 0);
    expectMovedGap(result.supplies, [8, 9], 100);
  });

  it('2S-md seed 2 rejects the naive [751,751] rescue less than 17 units from a pending original', () => {
    const result = witness(2, 'S', 'mirror-diag');
    expect(result.supplies[9]).toEqual([739, 739]);
    expect(dist([751, 751], result.supplies[9]!)).toBeLessThan(17);
    expect(result.supplies).not.toContainEqual([751, 751]);
    expect(result.supplies[8]).toEqual([661, 661]);
    expectSupplyReport(result, 12, 4);
    expectMovedGap(result.supplies, [8], 100);
    expect(result.roles).toEqual([['cannon', 'noRouteSite', 'standing-room'], ['droneTower', 'routeSite', null]]);
  });

  it('2M-mxy seed 3 slides the hub supply orbit and clears both armed reservations', () => {
    const result = witness(3, 'M', 'mirror-xy');
    expect(result.supplies.slice(12, 16)).toEqual([[1780, 1533], [1420, 1533], [1780, 1667], [1420, 1667]]);
    expectSupplyReport(result, 24, 8);
    expectMovedGap(result.supplies, [12, 13, 14, 15], 100);
    // Planning on the compiled grid also gives the tower enough finished-route coverage.
    expect(result.roles).toEqual(armedOnRoutes);
  });

  it('does not change the clear 2L-mx seed 2 or the 1.9.0 seed 4 source folders', async () => {
    const clear = witness(2, 'L', 'mirror-x');
    expect(clear.roles).toEqual(armedOnRoutes);
    // Both the docks and the whole source match f43ff6b6e, after the grid fix but before supply rescue.
    expect(clear.supplies).toEqual([
      [496, 2166], [3504, 2166], [279, 2327], [3721, 2327], [1431, 3027], [2569, 3027], [1118, 3142], [2882, 3142],
      [1995, 2928], [2005, 2928], [2123, 3008], [1877, 3008], [1995, 3617], [2005, 3617], [1995, 3557], [2005, 3557],
    ]);
    expect(await sourceHashOf(clear.folder)).toBe('f115551b27eb0702f1fc1675b37859c69eb02c40d4eec6f3280eb2182932f022');
    const previous = witness(4, 'L', 'mirror-x', '1.9.0');
    expect(previous.roles).toBeUndefined();
    expect(await sourceHashOf(previous.folder)).toBe('bfc02b4dbe3dc9c9bab695179e2a5550c82d8f52f879aae872e3eed517719c39');
  });

  it('keeps an initially clear site and takes the first valid legacy slide before trying a rescue', () => {
    const sink = new ObjectSink(makeGroup('mx', 1000, 1000));
    const lane: PtV0[] = [[500, 100], [500, 900]];
    const reserve = [{ pos: [500, 500] as PtV0, radius: 10 }];
    expect(slideReservedSite([500, 750], lane, 0, sink, reserve, () => false)).toEqual([500, 750]);
    expect(slideReservedSite([500, 500], lane, 0, sink, reserve, () => true)).toEqual([500, 340]);
  });

  it('declines a move when the only clear candidate would crowd a sibling image', () => {
    const sink = new ObjectSink(makeGroup('mx', 1000, 1000));
    const lane: PtV0[] = [[520, 100], [520, 900]];
    const reserve = [{ pos: [500, 500] as PtV0, radius: 10 }];
    expect(slideReservedSite([520, 500], lane, 0, sink, reserve, () => true)).toEqual([520, 500]);
  });

  it('uses the same axis rescue for tech and gives the later clear tech site room', () => {
    const g = makeGroup('mx', 1000, 1000);
    const sink = new ObjectSink(g);
    const lg: LaneGraph = {
      centre: [500, 500], lanes: [], routes: [], exits: [], centerRoutes: [], next: [], prev: [], hasNext: true, hasPrev: true,
      arcs: [
        { from: 0, to: 1, inner: [[100, 470], [900, 470]], outer: null },
        { from: 1, to: 0, inner: [[900, 370], [100, 370]], outer: null },
      ],
    };
    const palette = { ...palette2050, tech: [{ role: 'test', template: 'test.tech' }] };
    const s = resolveSettings(settingsOf(1, { tech: 'some' }));
    expect(placeTech(g, palette, lg, s, sink, [{ pos: [500, 500], radius: 10 }])).toEqual([[500, 660], [500, 340]]);
    expect(sink.list.map(({ template, owner }) => [template, owner])).toEqual([['test.tech', 'civilian'], ['test.tech', 'civilian']]);
  });

  it('rejects a same-size orbit on a different mirror axis', () => {
    const sink = new ObjectSink(makeGroup('mxy', 1000, 1000));
    const lane: PtV0[] = [[500, 600], [500, 500], [900, 500]];
    const reserve = [{ pos: [500, 600] as PtV0, radius: 10 }];
    expect(slideReservedSite([500, 600], lane, 0, sink, reserve, () => true)).toEqual([500, 760]);
  });
});
