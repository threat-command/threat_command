// Cropping cameos out of an atlas page, including the quarter-turn rule (docs/formats/ui.md). A synthetic atlas: every pixel's
// red channel is its own index, so a wrong crop shows up as a wrong number.
import { describe, expect, it } from 'vitest';
import { cropAtlas, imageSize } from '../../src/ui/atlas';
import type { ImageRef, PixelImage } from '../../src/ui/atlas';

/** An 8 x 6 page; pixel (x, y) has red = 10 * y + x, green = 7, alpha = 255. */
function page(): PixelImage {
  const width = 8;
  const height = 6;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([10 * y + x, 7, 0, 255], (y * width + x) * 4);
  return { width, height, data };
}
const reds = (img: PixelImage): number[][] => {
  const rows: number[][] = [];
  for (let y = 0; y < img.height; y++) rows.push(Array.from({ length: img.width }, (_, x) => img.data[(y * img.width + x) * 4] as number));
  return rows;
};

describe('cropAtlas', () => {
  it('crops an unrotated rectangle as stored', () => {
    const ref: ImageRef = { atlas: 'a', rect: [2, 1, 3, 2], rotated: false };
    expect(reds(cropAtlas(page(), ref))).toEqual([[12, 13, 14], [22, 23, 24]]);
  });

  // The picture   A B      was turned a quarter turn clockwise to   E C A     on the page (page columns 3..5, rows 2..3)
  //               C D                                               F D B
  //               E F
  // so the stored rectangle is 3 wide and 2 high and the picture 2 wide and 3 high.
  it('turns a ROTATED_90_CLOCKWISE rectangle a quarter turn back: counter-clockwise', () => {
    const ref: ImageRef = { atlas: 'a', rect: [3, 2, 3, 2], rotated: true };
    // page(3,2)=23 (E) page(4,2)=24 (C) page(5,2)=25 (A) / page(3,3)=33 (F) page(4,3)=34 (D) page(5,3)=35 (B)
    const pic = cropAtlas(page(), ref);
    expect([pic.width, pic.height]).toEqual([2, 3]);
    expect(reds(pic)).toEqual([[25, 35], [24, 34], [23, 33]]);
  });

  it('carries all four channels', () => {
    const pic = cropAtlas(page(), { atlas: 'a', rect: [1, 1, 1, 1], rotated: false });
    expect([...pic.data]).toEqual([11, 7, 0, 255]);
  });

  it('the picture size of a rotated image swaps the stored width and height', () => {
    expect(imageSize({ atlas: 'a', rect: [0, 0, 120, 96], rotated: false })).toEqual({ width: 120, height: 96 });
    expect(imageSize({ atlas: 'a', rect: [0, 0, 120, 96], rotated: true })).toEqual({ width: 96, height: 120 });
  });

  it('refuses a rectangle that leaves the page and names the atlas', () => {
    expect(() => cropAtlas(page(), { atlas: 'sa_001', rect: [6, 0, 3, 1], rotated: false })).toThrow(/outside the 8x6 atlas "sa_001"/);
    expect(() => cropAtlas(page(), { atlas: 'a', rect: [0, 0, 0, 1], rotated: false })).toThrow(RangeError);
  });
});
