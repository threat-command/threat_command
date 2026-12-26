// `dynamicShroudClearingRange` (docs/components/dynamic-shroud-range.md; vectors tests/vectors/dynamic-range.json): the Spy Satellite ping's block from the stock INI, with the timeline worked out by hand.
import { describe, expect, it } from 'vitest';
import { shroudRangeOf } from '../../src/vision/lookRange';
import vectors from '../vectors/dynamic-range.json';
import { m6bWorld } from '../fixtures/m6bWorld';

describe('dynamic shroud clearing range', () => {
  it('DR1 the published range follows the timeline: grow 10 per tick (published every 2nd tick), sustain 300, shrink 2 per tick, then the final vision 0', () => {
    const w = m6bWorld();
    const ping = w.spawn('fx.B.Ping', 1, 600, 600);
    expect(shroudRangeOf(ping)).toBe(vectors.native); // before its first update the template's range stands
    const seen = new Map<number, number>();
    for (let tick = 1; tick <= vectors.totalTicks + 3; tick++) {
      w.step(1);
      seen.set(tick, shroudRangeOf(ping));
    }
    for (const v of vectors.samples) expect(seen.get(v.tick), `tick ${v.tick}`).toBe(v.range);
    expect(vectors.samples.length).toBeGreaterThanOrEqual(10);
  });

  it('DR2 what the player sees follows the published range: 7 cells east is clear while sustained and fogged once the ping is over (a look outlives its circle by UnlookPersistDuration)', () => {
    const w = m6bWorld();
    const ping = w.spawn('fx.B.Ping', 1, 620, 620); // cell (15, 15) of 40
    w.step(41);
    expect(w.world.vision.cell(1, 15 + 7, 15)).toBe('clear'); // range 300 = 8 cells
    w.step(vectors.totalTicks);
    w.step(w.world.gameData.vision.unlookPersistTicks + 2);
    expect(w.world.vision.cell(1, 15 + 7, 15)).toBe('fogged');
    expect(shroudRangeOf(ping)).toBe(0);
  });
});
