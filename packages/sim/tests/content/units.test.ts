// Unit conversions (plan 5.10, WP-A acceptance criterion 3): every conversion has a literal-value test.
// Literals come from docs/formats/ruleset.md and plan 5.10, not from running the converter.
import { describe, expect, it } from 'vitest';
import {
  buildTimeToTicks, convertUnits, degPerSecToRadPerTick, msToTicks, percentToMultiplier, perSec2ToPerTick2, perSecToPerTick, realMsToTicks,
} from '../../src/content/units';

describe('integer milliseconds to ticks: ceil(ms * 3 / 100)', () => {
  it.each([
    [2000, 60],
    [300, 9],
    [0, 0],
    [1, 1], // 0.03 rounds up to a whole frame
    [33, 1], // 0.99 -> 1
    [34, 2], // 1.02 -> 2
    [500, 15],
    [1000, 30],
    [10000, 300],
  ])('%i ms -> %i ticks', (ms, ticks) => {
    expect(msToTicks(ms)).toBe(ticks);
  });
});

describe('real milliseconds to ticks: ms * fround(0.03), no rounding', () => {
  it('2000 ms gives 59.99999866 (the float32 0.03 is 0.0299999993...), not exactly 60', () => {
    expect(realMsToTicks(2000)).toBeCloseTo(59.99999866, 7);
    expect(realMsToTicks(2000)).not.toBe(60);
  });
  it('is not rounded', () => {
    expect(realMsToTicks(100)).toBeCloseTo(3, 5);
    expect(Number.isInteger(realMsToTicks(50))).toBe(false);
  });
});

describe('build time: trunc(fround(fround(sec) * 30))', () => {
  it.each([
    [2.1, 62], // exact decimal would give 63
    [10, 300],
    [1, 30],
    [0, 0],
    [0.5, 15],
    [45, 1350],
  ])('%f s -> %i frames', (sec, frames) => {
    expect(buildTimeToTicks(sec)).toBe(frames);
  });
  it('differs from plain decimal arithmetic for 2.1 s', () => {
    expect(Math.trunc(2.1 * 30)).toBe(63);
    expect(buildTimeToTicks(2.1)).toBe(62);
  });
});

describe('rates', () => {
  it('30 per second is 1 per tick', () => {
    expect(perSecToPerTick(30)).toBe(1);
    expect(perSecToPerTick(120)).toBe(4); // Comanche speed
    expect(perSecToPerTick(300)).toBe(10); // Overlord shell
  });
  it('per second squared divides by 900', () => {
    expect(perSec2ToPerTick2(900)).toBe(1);
    expect(perSec2ToPerTick2(60)).toBeCloseTo(1 / 15, 15); // Comanche acceleration
    expect(perSec2ToPerTick2(-64)).toBeCloseTo(-0.07111111111111111, 15); // gravity
  });
  it('180 deg per second is pi/30 radians per tick', () => {
    expect(degPerSecToRadPerTick(180)).toBeCloseTo(0.10471975511965977, 15);
    expect(degPerSecToRadPerTick(90)).toBeCloseTo(0.05235987755982988, 15);
    expect(degPerSecToRadPerTick(0)).toBe(0);
  });
  it('percent to multiplier', () => {
    expect(percentToMultiplier(125)).toBe(1.25);
    expect(percentToMultiplier(100)).toBe(1);
    expect(percentToMultiplier(0)).toBe(0);
  });
});

describe('convertUnits (field-name suffix convention)', () => {
  it('renames and converts each suffix', () => {
    const out = convertUnits({
      moodCheckRateMs: 2000,
      turnRateDegPerSec: 180,
      naturalYawDeg: 90,
      speedPerSec: 30,
      accelPerSec2: 900,
      bonusPercent: 120,
      sinkDelayMsReal: 100,
      plain: 'x',
      flag: true,
      count: 3,
    });
    expect(out).toEqual({
      moodCheckRateTicks: 60,
      turnRateRadPerTick: degPerSecToRadPerTick(180),
      naturalYawRad: expect.closeTo(1.5707963267948966, 15),
      speedPerTick: 1,
      accelPerTick2: 1,
      bonusFraction: 1.2,
      sinkDelayTicks: expect.closeTo(2.99999993, 6), // real ms: ms * fround(0.03), no rounding
      plain: 'x',
      flag: true,
      count: 3,
    });
  });

  it('converts inside nested objects and arrays, and number arrays under a suffix', () => {
    const out = convertUnits({ turrets: [{ slot: 'main', turnRateDegPerSec: 180 }], delaysMs: [100, 2000] }) as Record<string, unknown>;
    expect(out).toEqual({ delaysTicks: [3, 60], turrets: [{ slot: 'main', turnRateRadPerTick: degPerSecToRadPerTick(180) }] });
  });

  it('leaves a suffix-looking field alone when the value is not a number', () => {
    expect(convertUnits({ factionMs: 'x' })).toEqual({ factionMs: 'x' });
  });

  it('does not rename a field that is only the suffix', () => {
    expect(convertUnits({ Ms: 5 })).toEqual({ Ms: 5 });
  });
});
