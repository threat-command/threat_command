// The pixel-probe kit (Look milestone phase 0, packages/client/src/look/probe.ts): hand-computed values, and each relation shown to pass on a scene that has the effect and fail on the
// same scene without it. A probe that cannot fail proves nothing (the fleet's most expensive failure), so every relation here has both halves.
import { describe, expect, it } from 'vitest';
import {
  brighterFraction, countNotColor, darkerFraction, deltaE76, expectBrighter, expectClose, expectDarker, expectDiffering, expectMeanLumaRatio, gridPoints, imageOfPixels, luma, meanLuma, pixelAt,
  toLab,
} from '../../src/look/probe';
import type { PixelImage, Rgba } from '../../src/look/probe';

/** A WxH image filled with one colour. */
function solid(w: number, h: number, c: Rgba): PixelImage {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(c, i * 4);
  return { width: w, height: h, data };
}
function paint(img: PixelImage, x0: number, y0: number, x1: number, y1: number, c: Rgba): void {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) (img.data as Uint8Array).set(c, (y * img.width + x) * 4);
}

describe('luminance and colour difference (hand computed)', () => {
  it('luma: white is 1, black 0, mid grey 128/255, pure green 0.7152 and alpha is ignored', () => {
    expect(luma([255, 255, 255, 255])).toBeCloseTo(1, 12);
    expect(luma([0, 0, 0, 255])).toBe(0);
    expect(luma([128, 128, 128, 0])).toBeCloseTo(128 / 255, 12);
    expect(luma([0, 255, 0, 255])).toBeCloseTo(0.7152, 12);
    expect(luma([255, 0, 0, 255])).toBeCloseTo(0.2126, 12);
  });

  it('L*a*b*: white is (100, 0, 0), black is (0, 0, 0), sRGB red is about (53.2, 80.1, 67.2)', () => {
    const w = toLab([255, 255, 255, 255]);
    expect(w[0]).toBeCloseTo(100, 1);
    expect(Math.abs(w[1])).toBeLessThan(0.05);
    expect(Math.abs(w[2])).toBeLessThan(0.05);
    expect(toLab([0, 0, 0, 255])).toEqual([0, 0, 0]);
    const r = toLab([255, 0, 0, 255]);
    expect(r[0]).toBeCloseTo(53.24, 1);
    expect(r[1]).toBeCloseTo(80.09, 1);
    expect(r[2]).toBeCloseTo(67.2, 1);
  });

  it('deltaE76: white against black is 100, a colour against itself 0, and it is symmetric', () => {
    expect(deltaE76([255, 255, 255, 255], [0, 0, 0, 255])).toBeCloseTo(100, 1);
    expect(deltaE76([12, 200, 99, 255], [12, 200, 99, 0])).toBe(0);
    const a: Rgba = [200, 30, 30, 255];
    const b: Rgba = [30, 30, 200, 255];
    expect(deltaE76(a, b)).toBeCloseTo(deltaE76(b, a), 12);
    expect(deltaE76(a, b)).toBeGreaterThan(50);
  });

  it('deltaE76 uses all three Lab channels: sRGB red against sRGB green is about 170.6 (L 34.5, a 166.3, b 16.0 apart)', () => {
    expect(deltaE76([255, 0, 0, 255], [0, 255, 0, 255])).toBeCloseTo(170.6, 0);
  });

  it('darker and brighter fractions are relative to the second pixel', () => {
    expect(darkerFraction([100, 100, 100, 255], [200, 200, 200, 255])).toBeCloseTo(0.5, 12);
    expect(darkerFraction([200, 200, 200, 255], [100, 100, 100, 255])).toBeCloseTo(-1, 12);
    expect(brighterFraction([150, 150, 150, 255], [100, 100, 100, 255])).toBeCloseTo(0.5, 12);
    expect(darkerFraction([5, 5, 5, 255], [0, 0, 0, 255])).toBe(0);
    expect(brighterFraction([5, 5, 5, 255], [0, 0, 0, 255])).toBe(1);
    expect(brighterFraction([0, 0, 0, 255], [0, 0, 0, 255])).toBe(0);
  });

  it('pixelAt clamps to the image and reads row 0 at the top', () => {
    const img = solid(4, 2, [10, 20, 30, 255]);
    paint(img, 0, 0, 4, 1, [200, 0, 0, 255]);
    expect(pixelAt(img, 1, 0)).toEqual([200, 0, 0, 255]);
    expect(pixelAt(img, 1, 1)).toEqual([10, 20, 30, 255]);
    expect(pixelAt(img, -5, 99)).toEqual([10, 20, 30, 255]);
  });

  it('meanLuma averages a rectangle: half white half black is 0.5, the right half of it is 1', () => {
    const img = solid(10, 4, [0, 0, 0, 255]);
    paint(img, 5, 0, 10, 4, [255, 255, 255, 255]);
    expect(meanLuma(img)).toBeCloseTo(0.5, 12);
    expect(meanLuma(img, { x0: 5, y0: 0, x1: 10, y1: 4 })).toBeCloseTo(1, 12);
    expect(meanLuma(img, { x0: 20, y0: 0, x1: 30, y1: 4 })).toBe(0);
  });
});

describe('the relations of the probe table (each passes with the effect and fails without it)', () => {
  /** A flat ground with a shadow patch left of x = 30; `withShadow = false` is the scene under the mutation `?look=-shadows`. */
  const ground = (withShadow: boolean): PixelImage => {
    const img = solid(100, 20, [120, 140, 90, 255]);
    if (withShadow) paint(img, 20, 5, 30, 15, [96, 112, 72, 255]);
    return img;
  };
  const shadowPoint = { x: 25, y: 10 };
  const litPoint = { x: 80, y: 10 };

  it('P1 volume shadow: the shadowed ground is at least 12 percent darker than ground 60 units away', () => {
    const on = ground(true);
    expect(expectDarker(pixelAt(on, shadowPoint.x, shadowPoint.y), pixelAt(on, litPoint.x, litPoint.y), 0.12).ok).toBe(true);
    const off = ground(false);
    const v = expectDarker(pixelAt(off, shadowPoint.x, shadowPoint.y), pixelAt(off, litPoint.x, litPoint.y), 0.12);
    expect(v.ok).toBe(false);
    expect(v.measured).toBe(0);
  });

  it('P1 sits right at the threshold: 11 percent darker fails, 13 percent passes', () => {
    const base: Rgba = [200, 200, 200, 255];
    expect(expectDarker([178, 178, 178, 255], base, 0.12).ok).toBe(false); // 0.11
    expect(expectDarker([174, 174, 174, 255], base, 0.12).ok).toBe(true); // 0.13
  });

  it('P3 and P4 flash: a pixel at least 20 / 25 percent brighter on the fire tick than ten ticks later', () => {
    const fire: Rgba = [255, 230, 160, 255];
    const later: Rgba = [140, 130, 100, 255];
    expect(expectBrighter(fire, later, 0.2).ok).toBe(true);
    expect(expectBrighter(later, later, 0.2).ok).toBe(false); // no flash: the show-on-fire line removed
    expect(expectBrighter(fire, later, 0.25).measured).toBeGreaterThan(0.25);
  });

  it('P5 burning building: at least 3 of 5 points differ by deltaE 10 from the pristine capture', () => {
    const pristine = solid(50, 10, [150, 150, 150, 255]);
    const burning = solid(50, 10, [150, 150, 150, 255]);
    const pts = gridPoints(0, 0, 50, 10, 5, 1);
    expect(pts.map((p) => p.x)).toEqual([5, 15, 25, 35, 45]);
    paint(burning, 0, 0, 30, 10, [60, 60, 60, 255]); // smoke over the first three points
    expect(expectDiffering(burning, pristine, pts, 10, 3).ok).toBe(true);
    expect(expectDiffering(burning, pristine, pts, 10, 3).measured).toBe(3);
    expect(expectDiffering(pristine, pristine, pts, 10, 3).ok).toBe(false); // the bone dispatch off
  });

  it('P9 road junction: the junction centre is within deltaE 6 of a straight road, double blending is not', () => {
    const road: Rgba = [90, 90, 90, 255];
    expect(expectClose(road, [92, 90, 91, 255], 6).ok).toBe(true);
    expect(expectClose([60, 60, 60, 255], road, 6).ok).toBe(false); // two strips blended over each other are darker
  });

  it('P7 night: mean luminance at most 0.7 of the same frame by day', () => {
    const day = solid(20, 20, [200, 200, 200, 255]);
    expect(expectMeanLumaRatio(solid(20, 20, [100, 100, 100, 255]), day, 0.7).ok).toBe(true);
    expect(expectMeanLumaRatio(solid(20, 20, [190, 190, 190, 255]), day, 0.7).ok).toBe(false); // the map object lights ignored
    expect(expectMeanLumaRatio(day, solid(20, 20, [0, 0, 0, 255]), 0.7).ok).toBe(false);
  });

  it('P10 sky box: the top-row points are not the clear colour', () => {
    const clear: Rgba = [127, 158, 199, 255];
    const row = solid(30, 4, clear);
    const pts = gridPoints(0, 0, 30, 1, 5, 1);
    expect(countNotColor(row, pts, clear)).toBe(0); // sky box off
    paint(row, 0, 0, 30, 2, [60, 110, 200, 255]); // the top rows
    expect(countNotColor(row, pts, clear)).toBe(5);
    expect(countNotColor(row, pts, [61, 111, 199, 255], 2)).toBe(0); // within tolerance of the sky is "the same colour"
  });

  it('imageOfPixels packs what __game.probe returns into one row', () => {
    const img = imageOfPixels([[1, 2, 3, 4], [5, 6, 7, 8]]);
    expect(img.width).toBe(2);
    expect(img.height).toBe(1);
    expect(pixelAt(img, 1, 0)).toEqual([5, 6, 7, 8]);
  });
});
