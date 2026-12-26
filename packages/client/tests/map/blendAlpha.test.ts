import { describe, expect, it } from 'vitest';
import { blendAlpha, cornerAlpha, interpolateCell } from '../../src/map/blendAlpha';

// Corner masks: bit i = corner i has alpha 255. Corners: 0 = (0,0) SW, 1 = (1,0) SE, 2 = (1,1) NE, 3 = (0,1) NW.
const close = (a: number, b: number): void => expect(a).toBeCloseTo(b, 6);

describe('cornerAlpha', () => {
  it('reads one bit per corner', () => {
    expect([0, 1, 2, 3].map((i) => cornerAlpha(0b0110, i))).toEqual([0, 1, 1, 0]);
    expect([0, 1, 2, 3].map((i) => cornerAlpha(0b1001, i))).toEqual([1, 0, 0, 1]);
  });
});

describe('interpolateCell reproduces the corner values', () => {
  it('on both triangle splits', () => {
    for (const flip of [false, true]) {
      close(interpolateCell(0, 0, flip, 1, 2, 3, 4), 1);
      close(interpolateCell(1, 0, flip, 1, 2, 3, 4), 2);
      close(interpolateCell(1, 1, flip, 1, 2, 3, 4), 3);
      close(interpolateCell(0, 1, flip, 1, 2, 3, 4), 4);
    }
  });
  it('is continuous across the split diagonal', () => {
    const e = 1e-9;
    close(interpolateCell(0.3 + e, 0.3, false, 1, 5, 2, 9), interpolateCell(0.3, 0.3 + e, false, 1, 5, 2, 9));
    close(interpolateCell(0.7 + e, 0.3, true, 1, 5, 2, 9), interpolateCell(0.7, 0.3 + e, true, 1, 5, 2, 9));
  });
});

describe('blendAlpha per triangle (not bilinear)', () => {
  it('horizontal blend (corners 1,2) grows with s on the 0-2 split', () => {
    close(blendAlpha(0, 0.5, 0b0110, false), 0);
    close(blendAlpha(1, 0.5, 0b0110, false), 1);
    close(blendAlpha(0.75, 0.25, 0b0110, false), 0.75); // lower-right triangle
    close(blendAlpha(0.25, 0.75, 0b0110, false), 0.25); // upper-left triangle
  });
  it('right diagonal (corner 2 only) is min(s, t) on the 0-2 split; bilinear would give s * t', () => {
    close(blendAlpha(0.75, 0.25, 0b0100, false), 0.25); // bilinear: 0.1875
    close(blendAlpha(0.5, 0.5, 0b0100, false), 0.5);    // bilinear: 0.25
    close(blendAlpha(0.25, 0.75, 0b0100, false), 0.25);
    close(blendAlpha(0.75, 0.5, 0b0100, false), 0.5);   // bilinear: 0.375
  });
  it('right diagonal on the 1-3 split is max(0, s + t - 1)', () => {
    close(blendAlpha(0.5, 0.5, 0b0100, true), 0);
    close(blendAlpha(0.25, 0.25, 0b0100, true), 0);
    close(blendAlpha(0.75, 0.75, 0b0100, true), 0.5);
    close(blendAlpha(0.6, 0.6, 0b0100, true), 0.2);
    close(blendAlpha(1, 1, 0b0100, true), 1);
  });
  it('left diagonal (corner 3 only) on the 0-2 split is max(0, t - s)', () => {
    close(blendAlpha(0.25, 0.75, 0b1000, false), 0.5);
    close(blendAlpha(0.75, 0.25, 0b1000, false), 0);
    close(blendAlpha(0, 1, 0b1000, false), 1);
  });
  it('the inverted horizontal mask (corners 0,3) is the complement', () => {
    for (const [s, t] of [[0.1, 0.9], [0.5, 0.5], [0.8, 0.2]] as const) {
      close(blendAlpha(s, t, 0b1001, false) + blendAlpha(s, t, 0b0110, false), 1);
    }
  });
  it('a cell with all four corners set is fully blended everywhere', () => {
    close(blendAlpha(0.3, 0.8, 0b1111, true), 1);
    close(blendAlpha(0.9, 0.1, 0b1111, false), 1);
  });
});
