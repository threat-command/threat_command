// Owner: P0, frozen after it. Regression comparison of two captures (docs/plans/milestone-look.md 8.3): SSIM at half resolution and the mean CIE76 colour difference. Pure TypeScript with
// no dependency; `scripts/look-compare.mjs` is the command line over it. Our own approved captures only: EA-derived images are never committed (decision L-D10).
import { deltaE76 } from './probe';
import type { PixelImage, Rgba } from './probe';

/** Half-resolution copy by 2x2 box average (odd edges are dropped). */
export function halve(img: PixelImage): PixelImage {
  const w = Math.floor(img.width / 2);
  const h = Math.floor(img.height / 2);
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 4; c++) {
        const i = (2 * y * img.width + 2 * x) * 4 + c;
        const row = img.width * 4;
        data[(y * w + x) * 4 + c] = Math.round(((img.data[i] as number) + (img.data[i + 4] as number) + (img.data[i + row] as number) + (img.data[i + row + 4] as number)) / 4);
      }
    }
  }
  return { width: w, height: h, data };
}

const lumaByte = (img: PixelImage, i: number): number => 0.299 * (img.data[i] as number) + 0.587 * (img.data[i + 1] as number) + 0.114 * (img.data[i + 2] as number);

/**
 * Mean structural similarity of two same-size images over their luminance, 8x8 windows moved by 4 pixels, the standard constants (K1 0.01, K2 0.03, L 255). 1 = identical.
 * An image smaller than one window is compared as a single window.
 */
export function ssim(a: PixelImage, b: PixelImage): number {
  if (a.width !== b.width || a.height !== b.height) throw new RangeError(`ssim: sizes differ (${a.width}x${a.height} against ${b.width}x${b.height})`);
  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const win = Math.min(8, a.width, a.height);
  const step = Math.max(1, Math.floor(win / 2));
  let total = 0;
  let n = 0;
  for (let y0 = 0; y0 + win <= a.height; y0 += step) {
    for (let x0 = 0; x0 + win <= a.width; x0 += step) {
      let sa = 0; let sb = 0; let saa = 0; let sbb = 0; let sab = 0;
      for (let y = 0; y < win; y++) {
        for (let x = 0; x < win; x++) {
          const i = ((y0 + y) * a.width + x0 + x) * 4;
          const va = lumaByte(a, i);
          const vb = lumaByte(b, i);
          sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb;
        }
      }
      const m = win * win;
      const ma = sa / m; const mb = sb / m;
      const va = saa / m - ma * ma; const vb = sbb / m - mb * mb; const cov = sab / m - ma * mb;
      total += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
      n++;
    }
  }
  return n === 0 ? 1 : total / n;
}

/** Mean CIE76 colour difference over all pixels of two same-size images. */
export function meanDeltaE(a: PixelImage, b: PixelImage): number {
  if (a.width !== b.width || a.height !== b.height) throw new RangeError(`meanDeltaE: sizes differ (${a.width}x${a.height} against ${b.width}x${b.height})`);
  let sum = 0;
  const n = a.width * a.height;
  for (let i = 0; i < n; i++) {
    const pa: Rgba = [a.data[i * 4] as number, a.data[i * 4 + 1] as number, a.data[i * 4 + 2] as number, 255];
    const pb: Rgba = [b.data[i * 4] as number, b.data[i * 4 + 1] as number, b.data[i * 4 + 2] as number, 255];
    sum += deltaE76(pa, pb);
  }
  return n === 0 ? 0 : sum / n;
}

export const SSIM_PASS = 0.97;
export const DELTA_E_PASS = 2.0;

export interface CompareResult { ssim: number; meanDeltaE: number; pass: boolean }

/** The 8.3 verdict: half-resolution SSIM >= 0.97 and mean deltaE <= 2.0. */
export function compareCaptures(baseline: PixelImage, capture: PixelImage): CompareResult {
  const a = halve(baseline);
  const b = halve(capture);
  const s = ssim(a, b);
  const d = meanDeltaE(a, b);
  return { ssim: s, meanDeltaE: d, pass: s >= SSIM_PASS && d <= DELTA_E_PASS };
}

/** A diff image: the absolute per-channel difference amplified by 4, opaque. Same size as the inputs. */
export function diffImage(a: PixelImage, b: PixelImage): PixelImage {
  if (a.width !== b.width || a.height !== b.height) throw new RangeError('diffImage: sizes differ');
  const data = new Uint8Array(a.width * a.height * 4);
  for (let i = 0; i < a.width * a.height; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.min(255, 4 * Math.abs((a.data[i * 4 + c] as number) - (b.data[i * 4 + c] as number)));
    data[i * 4 + 3] = 255;
  }
  return { width: a.width, height: a.height, data };
}
