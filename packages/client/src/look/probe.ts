// Owner: P0, frozen after it. The pixel-probe kit (docs/plans/milestone-look.md 8.2): the maths the 15 probes (P1..P15) are written with, on a plain RGBA image. Pure and tested on
// synthetic images, so a probe that "passes" has been shown able to fail. The browser side is `__game.probe(points)` / `__game.capture()` (apps/game/src/debug/qaLook.ts); the
// probe definitions are `probes.ts`.

/** An RGBA image, row 0 at the top (canvas order). `data.length === width * height * 4`. */
export interface PixelImage { width: number; height: number; data: Uint8ClampedArray | Uint8Array }
export type Rgba = readonly [number, number, number, number];
export interface ProbePoint { x: number; y: number }

export function pixelAt(img: PixelImage, x: number, y: number): Rgba {
  const px = Math.min(img.width - 1, Math.max(0, Math.round(x)));
  const py = Math.min(img.height - 1, Math.max(0, Math.round(y)));
  const i = (py * img.width + px) * 4;
  return [img.data[i] as number, img.data[i + 1] as number, img.data[i + 2] as number, img.data[i + 3] as number];
}

/** Luminance 0..1 of an 8-bit sRGB pixel: Rec. 709 weights on the gamma-encoded values (a "luma", what a viewer's eye compares). The alpha channel is ignored. */
export const luma = (p: Rgba): number => (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255;

/** Mean luminance of a rectangle (x0, y0 inclusive, x1, y1 exclusive); the whole image when omitted. */
export function meanLuma(img: PixelImage, rect?: { x0: number; y0: number; x1: number; y1: number }): number {
  const r = rect ?? { x0: 0, y0: 0, x1: img.width, y1: img.height };
  let sum = 0;
  let n = 0;
  for (let y = Math.max(0, r.y0); y < Math.min(img.height, r.y1); y++) {
    for (let x = Math.max(0, r.x0); x < Math.min(img.width, r.x1); x++) { sum += luma(pixelAt(img, x, y)); n++; }
  }
  return n === 0 ? 0 : sum / n;
}

/** sRGB byte to linear 0..1. */
const toLinear = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

/** CIE L*a*b* (D65) of an 8-bit sRGB pixel. */
export function toLab(p: Rgba): [number, number, number] {
  const r = toLinear(p[0]); const g = toLinear(p[1]); const b = toLinear(p[2]);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(x); const fy = f(y); const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIE76 colour difference between two pixels. 2.3 is about a just-noticeable difference. */
export function deltaE76(a: Rgba, b: Rgba): number {
  const la = toLab(a); const lb = toLab(b);
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
}

/** How much darker `a` is than `b`, as a fraction of `b`'s luminance (0.12 = 12 percent darker; negative when `a` is lighter). 0 when `b` is black. */
export function darkerFraction(a: Rgba, b: Rgba): number {
  const lb = luma(b);
  return lb === 0 ? 0 : (lb - luma(a)) / lb;
}

/** How much brighter `a` is than `b`, as a fraction of `b`'s luminance (0.25 = 25 percent brighter). Infinite-safe: a black `b` and a lit `a` give 1. */
export function brighterFraction(a: Rgba, b: Rgba): number {
  const lb = luma(b);
  if (lb === 0) return luma(a) > 0 ? 1 : 0;
  return (luma(a) - lb) / lb;
}

export interface ProbeVerdict { ok: boolean; /** The measured number the relation judged. */ measured: number; /** What it was compared with, in words. */ expected: string; detail?: string }

/** Pixel `a` is at least `minFraction` darker than pixel `b` (P1, P2). */
export function expectDarker(a: Rgba, b: Rgba, minFraction: number): ProbeVerdict {
  const measured = darkerFraction(a, b);
  return { ok: measured >= minFraction, measured, expected: `>= ${minFraction} darker` };
}

/** Pixel `a` is at least `minFraction` brighter than pixel `b` (P3, P4). */
export function expectBrighter(a: Rgba, b: Rgba, minFraction: number): ProbeVerdict {
  const measured = brighterFraction(a, b);
  return { ok: measured >= minFraction, measured, expected: `>= ${minFraction} brighter` };
}

/** At least `minCount` of the point pairs differ by `minDeltaE` or more between two images (P5: a burning building against the pristine capture). */
export function expectDiffering(a: PixelImage, b: PixelImage, points: readonly ProbePoint[], minDeltaE: number, minCount: number): ProbeVerdict {
  let count = 0;
  for (const p of points) if (deltaE76(pixelAt(a, p.x, p.y), pixelAt(b, p.x, p.y)) >= minDeltaE) count++;
  return { ok: count >= minCount, measured: count, expected: `>= ${minCount} of ${points.length} points with deltaE >= ${minDeltaE}` };
}

/** Two pixels are within `maxDeltaE` of each other (P9: a junction against a straight road of the same type). */
export function expectClose(a: Rgba, b: Rgba, maxDeltaE: number): ProbeVerdict {
  const measured = deltaE76(a, b);
  return { ok: measured <= maxDeltaE, measured, expected: `deltaE <= ${maxDeltaE}` };
}

/** The mean luminance of `a` is at most `maxRatio` times that of `b` (P7: the night frame against the same frame by day). */
export function expectMeanLumaRatio(a: PixelImage, b: PixelImage, maxRatio: number): ProbeVerdict {
  const lb = meanLuma(b);
  const measured = lb === 0 ? Infinity : meanLuma(a) / lb;
  return { ok: measured <= maxRatio, measured, expected: `mean luminance ratio <= ${maxRatio}` };
}

/** The pixels of `points` that are not `clear` (P10: the sky box must paint over the clear colour). */
export function countNotColor(img: PixelImage, points: readonly ProbePoint[], clear: Rgba, tolerance = 2): number {
  let n = 0;
  for (const p of points) {
    const c = pixelAt(img, p.x, p.y);
    if (Math.abs(c[0] - clear[0]) > tolerance || Math.abs(c[1] - clear[1]) > tolerance || Math.abs(c[2] - clear[2]) > tolerance) n++;
  }
  return n;
}

/** Points on a regular grid inside a rectangle, row by row: the probe points of a region. */
export function gridPoints(x0: number, y0: number, x1: number, y1: number, nx: number, ny: number): ProbePoint[] {
  const out: ProbePoint[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push({ x: x0 + ((x1 - x0) * (i + 0.5)) / nx, y: y0 + ((y1 - y0) * (j + 0.5)) / ny });
  return out;
}

/** Decodes a `canvas.toDataURL('image/png')` result's pixels is the browser's job; this packs `[r, g, b, a][]` (what `__game.probe` returns) into an image of one row. */
export function imageOfPixels(pixels: readonly Rgba[]): PixelImage {
  const data = new Uint8Array(pixels.length * 4);
  pixels.forEach((p, i) => data.set(p, i * 4));
  return { width: pixels.length, height: 1, data };
}
