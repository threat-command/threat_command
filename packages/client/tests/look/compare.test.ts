// SSIM, mean deltaE and the 8.3 verdict on synthetic images (Look milestone phase 0, packages/client/src/look/compare.ts).
import { describe, expect, it } from 'vitest';
import { DELTA_E_PASS, SSIM_PASS, compareCaptures, diffImage, halve, meanDeltaE, ssim } from '../../src/look/compare';
import type { PixelImage } from '../../src/look/probe';

/** A deterministic textured image: a gradient plus a checker, so a window has real variance. */
function texture(w: number, h: number, seed = 0): PixelImage {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = (x * 5 + y * 3 + ((x >> 2) + (y >> 2)) % 2 * 60 + seed) & 255;
      data.set([v, (v * 3 + 20) & 255, (v + 90) & 255, 255], (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
}
const solid = (w: number, h: number, v: number): PixelImage => ({ width: w, height: h, data: new Uint8Array(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : v)) });

describe('ssim', () => {
  it('is 1 for identical images and drops for a different one', () => {
    const a = texture(64, 48);
    expect(ssim(a, texture(64, 48))).toBeCloseTo(1, 12);
    expect(ssim(a, texture(64, 48, 40))).toBeLessThan(0.999);
    expect(ssim(a, solid(64, 48, 128))).toBeLessThan(0.5);
  });

  it('is symmetric, and a small brightness shift stays near 1 while a structural change does not', () => {
    const a = texture(64, 48);
    const b = texture(64, 48);
    for (let i = 0; i < b.data.length; i++) if (i % 4 !== 3) (b.data as Uint8Array)[i] = Math.min(255, (b.data[i] as number) + 6); // a small brightness shift
    expect(ssim(a, b)).toBeCloseTo(ssim(b, a), 12);
    expect(ssim(a, b)).toBeGreaterThan(0.99);
    const flipped = texture(64, 48);
    for (let y = 0; y < 48; y++) for (let x = 0; x < 32; x++) for (let c = 0; c < 3; c++) (flipped.data as Uint8Array)[(y * 64 + x) * 4 + c] = 255 - (flipped.data[(y * 64 + x) * 4 + c] as number);
    expect(ssim(a, flipped)).toBeLessThan(0.8);
  });

  it('two flat images of the same colour are 1 and of different colours are well below', () => {
    expect(ssim(solid(16, 16, 100), solid(16, 16, 100))).toBeCloseTo(1, 12);
    expect(ssim(solid(16, 16, 100), solid(16, 16, 200))).toBeLessThan(0.9);
  });

  it('refuses images of different sizes', () => {
    expect(() => ssim(texture(8, 8), texture(8, 9))).toThrow(/sizes differ/);
    expect(() => meanDeltaE(texture(8, 8), texture(9, 8))).toThrow(/sizes differ/);
  });
});

describe('halve, meanDeltaE and the verdict', () => {
  it('halve averages 2x2 blocks and drops an odd edge', () => {
    const img: PixelImage = { width: 3, height: 2, data: Uint8Array.from([0, 0, 0, 255, 100, 100, 100, 255, 7, 7, 7, 255, 200, 200, 200, 255, 100, 100, 100, 255, 7, 7, 7, 255]) };
    const h = halve(img);
    expect([h.width, h.height]).toEqual([1, 1]);
    expect([...h.data]).toEqual([100, 100, 100, 255]); // (0 + 100 + 200 + 100) / 4
  });

  it('meanDeltaE is 0 for equal images and 100 for white against black', () => {
    expect(meanDeltaE(texture(8, 8), texture(8, 8))).toBe(0);
    expect(meanDeltaE(solid(4, 4, 255), solid(4, 4, 0))).toBeCloseTo(100, 1);
  });

  it('an identical capture passes; a visibly different one fails on SSIM or deltaE, and the constants are those of plan 8.3', () => {
    expect([SSIM_PASS, DELTA_E_PASS]).toEqual([0.97, 2.0]);
    const base = texture(128, 96);
    const same = compareCaptures(base, texture(128, 96));
    expect(same).toEqual({ ssim: 1, meanDeltaE: 0, pass: true });
    const off = compareCaptures(base, texture(128, 96, 60));
    expect(off.pass).toBe(false);
    const dark = compareCaptures(solid(128, 96, 200), solid(128, 96, 150));
    expect(dark.pass).toBe(false);
    expect(dark.meanDeltaE).toBeGreaterThan(DELTA_E_PASS);
  });

  it('diffImage amplifies the difference by 4 and is opaque; equal images give black', () => {
    const d = diffImage(solid(2, 1, 100), solid(2, 1, 110));
    expect([...d.data.slice(0, 4)]).toEqual([40, 40, 40, 255]);
    const z = diffImage(texture(4, 4), texture(4, 4));
    expect([...z.data.slice(0, 4)]).toEqual([0, 0, 0, 255]);
  });
});
