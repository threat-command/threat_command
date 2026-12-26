// The Spy Satellite ping's timeline, one test per hand-computed sample of tests/vectors/dynamic-range.json (a sample that moves names itself in the failure).
import { describe, expect, it } from 'vitest';
import { shroudRangeOf } from '../../src/vision/lookRange';
import vectors from '../vectors/dynamic-range.json';
import { m6bWorld } from '../fixtures/m6bWorld';

const seen = new Map<number, number>();
const w = m6bWorld();
const ping = w.spawn('fx.B.Ping', 1, 600, 600);
for (let tick = 1; tick <= vectors.totalTicks + 3; tick++) {
  w.step(1);
  seen.set(tick, shroudRangeOf(ping));
}

describe('dynamic range samples', () => {
  it('has the samples the vector lists', () => {
    expect(vectors.samples.length).toBe(12);
  });
  it.each(vectors.samples.map((s) => [s.tick, s.range] as const))('tick %i publishes range %i', (tick, range) => {
    expect(seen.get(tick)).toBe(range);
  });
});
