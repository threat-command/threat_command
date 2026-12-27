// Razorback, hero map 13 (docs/plans/maps-vertical.md): four ridges and the gaps under them.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { createPathProbe, fromMapPack } from '../../../packages/sim/src';
import { GAP_POINT, RAMPS, RELIEF, RIDGE_POINT, SIZE, START_POSITIONS, buildRazorback } from '../hero/razorback';
import { FLOOR, MIDDLE } from '../hero/levels';
import { describeVertical } from './verticalShared';

describeVertical({
  slug: 'razorback', fold: 4, size: SIZE, build: buildRazorback, starts: START_POSITIONS, ramps: RAMPS, relief: RELIEF,
  levels: [{ at: RIDGE_POINT, height: MIDDLE }, { at: START_POSITIONS[0]!, height: FLOOR }, { at: GAP_POINT, height: FLOOR }, { at: [2400, 2400], height: FLOOR }],
});

describe('razorback: the gap under a ridge', () => {
  it('is a way between neighbours about 150 wide', async () => {
    const m = buildRazorback();
    const c = await compile(m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' }), { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs }));
    let clear = 0;
    for (let y = GAP_POINT[1] - 200; y <= GAP_POINT[1] + 200; y += 10) if (probe.isClear(GAP_POINT[0] + 5, y)) { clear++; }
      else if (clear > 0 && y > GAP_POINT[1]) break;
    expect(clear * 10).toBeGreaterThanOrEqual(90);
    expect(clear * 10).toBeLessThanOrEqual(300);
  }, 60_000);
});
