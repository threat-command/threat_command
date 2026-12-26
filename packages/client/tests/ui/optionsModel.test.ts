import { describe, expect, it } from 'vitest';
import { OPTION_DEFAULTS, SCROLL_MAX, SCROLL_MIN, changedOptions, clampPercent, clampScroll, gammaOf } from '../../src/ui/optionsModel';
import { DOUBLE_CLICK_MS, groundClickStep } from '../../src/input/groundClick';

describe('the options menu values (OptionsMenu.cpp)', () => {
  it('Defaults are EA\'s: AudioSettings.ini volumes 55, 80 and 70, gamma and scroll at the middle, retaliation on, double click off, Alternate Mouse on (right click orders, solar.io 2026-10-23)', () => {
    expect(OPTION_DEFAULTS).toEqual({ music: 55, sound: 80, voice: 70, gamma: 50, scroll: 50, retaliation: true, doubleClickGuard: false, wasd: true, alternateMouse: true, detail: 'high', res: '', adaptiveQuality: true });
  });

  it('the gamma slider runs 0.6 to 1.0 to 2.0 as OptionsMenu.cpp:1267 computes it', () => {
    expect(gammaOf(0)).toBeCloseTo(0.6, 12);
    expect(gammaOf(25)).toBeCloseTo(1 - 0.4 * (25 / 50), 12); // 0.8
    expect(gammaOf(50)).toBe(1);
    expect(gammaOf(75)).toBeCloseTo(1.5, 12);
    expect(gammaOf(100)).toBeCloseTo(2, 12);
    expect(gammaOf(250)).toBeCloseTo(2, 12); // clamped like the slider
  });

  it('percentages clamp to 0..100 and scroll speed to the slider\'s own 10..145', () => {
    expect([clampPercent(-4), clampPercent(130), clampPercent(Number.NaN)]).toEqual([0, 100, 0]);
    expect([clampScroll(0), clampScroll(500), clampScroll(Number.NaN), clampScroll(96)]).toEqual([SCROLL_MIN, SCROLL_MAX, 50, 96]);
    expect([SCROLL_MIN, SCROLL_MAX]).toEqual([10, 145]);
  });

  it('names the fields the menu changed', () => {
    expect(changedOptions(OPTION_DEFAULTS, { ...OPTION_DEFAULTS, gamma: 60, retaliation: false })).toEqual(['gamma', 'retaliation']);
    expect(changedOptions(OPTION_DEFAULTS, OPTION_DEFAULTS)).toEqual([]);
  });
});

describe('Double Click Guard bookkeeping', () => {
  it('a second click close in time and place guards, and is spent; a slow or distant one starts over', () => {
    const first = groundClickStep(null, { t: 1000, x: 300, y: 200 });
    expect(first).toEqual({ guard: false, next: { t: 1000, x: 300, y: 200 } });
    const second = groundClickStep(first.next, { t: 1000 + DOUBLE_CLICK_MS, x: 304, y: 203 });
    expect(second).toEqual({ guard: true, next: null });
    expect(groundClickStep(first.next, { t: 1000 + DOUBLE_CLICK_MS + 1, x: 300, y: 200 }).guard).toBe(false);
    expect(groundClickStep(first.next, { t: 1100, x: 340, y: 200 }).guard).toBe(false);
    expect(groundClickStep(second.next, { t: 1200, x: 300, y: 200 }).guard).toBe(false); // the spent click is not reused for a triple click
  });
});
