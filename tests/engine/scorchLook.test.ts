// The engine-generic scorch look (2050 audit #1: black holes): the sheet the generator writes is soft warm ash, light enough to multiply the ground to about 55-65%, and the pack's `scorch.json`
// tells the layer to multiply, fade and cap. Reads the generator's own output, so a change to the sheet's colours is caught here, not only in the byte-for-byte pack test.
import { beforeAll, describe, expect, it } from 'vitest';
import { decodePng } from '@threat-command/formats';
import type { RawImage } from '@threat-command/formats';
import { buildGenericLook } from '../../tools/world/make-generic-look';

describe('the engine-generic scorch sheet', () => {
  let img: RawImage;
  beforeAll(async () => { img = await decodePng(new Uint8Array(buildGenericLook()['textures/exscorch01.png'] as Uint8Array)); });
  const px = (x: number, y: number): number[] => { const o = (y * img.width + x) * 4; return [img.data[o] as number, img.data[o + 1] as number, img.data[o + 2] as number, img.data[o + 3] as number]; };

  it('is soft ash, not black: light enough to multiply the ground to about 55-65%, and only partly opaque', () => {
    expect(img.channels).toBe(4);
    let maxA = 0; let sumRgb = 0; let n = 0;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const p = px(x, y);
      maxA = Math.max(maxA, p[3] as number);
      if ((p[3] as number) > 100) { sumRgb += ((p[0] as number) + (p[1] as number) + (p[2] as number)) / 3; n++; }
    }
    expect(n).toBeGreaterThan(500); // the marks exist
    const meanRgb = sumRgb / n;
    expect(meanRgb).toBeGreaterThan(80); // the old sheet was RGB about 9
    expect(maxA).toBeLessThanOrEqual(0.8 * 255); // the old sheet was 85% at the core
    // what the multiply blend leaves of the ground at the darkest point of a mark: mix(1, rgb, alpha)
    let darkest = 1;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const p = px(x, y);
      const a = (p[3] as number) / 255;
      const lum = ((p[0] as number) + (p[1] as number) + (p[2] as number)) / (3 * 255);
      darkest = Math.min(darkest, 1 - a * (1 - lum));
    }
    expect(darkest).toBeGreaterThan(0.5);
    expect(darkest).toBeLessThan(0.7);
  });

  it('is warm grey-brown: red above green above blue, so the mark tints the ground', () => {
    const p = px(32, 32); // the middle of the first mark
    expect(p[3]).toBeGreaterThan(100);
    expect(p[0]).toBeGreaterThan(p[1] as number);
    expect(p[1]).toBeGreaterThan(p[2] as number);
  });
});

