import { describe, expect, it } from 'vitest';
import { decodeTga } from '../../src/image/tga';
import { buildTga } from '../../src/testing/imageFixtures';

function px(img: { width: number; data: Uint8Array }, x: number, y: number): number[] {
  const o = (y * img.width + x) * 4;
  return Array.from(img.data.slice(o, o + 4));
}

describe('tga decoding', () => {
  // File pixel order, left to right. With a bottom-left origin the FIRST file row is the BOTTOM row.
  const row0 = [255, 0, 0, 0, 255, 0]; // file row 0: BGR blue, green
  const row1 = [0, 0, 255, 255, 255, 255]; // file row 1: BGR red, white

  it('flips a bottom-left-origin 24-bit image so row 0 of the output is the top row', () => {
    const img = decodeTga(buildTga({ width: 2, height: 2, type: 2, bpp: 24, pixels: [...row0, ...row1] }));
    // top row = file row 1: red, white. bottom row = file row 0: blue, green
    expect(px(img, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(img, 1, 0)).toEqual([255, 255, 255, 255]);
    expect(px(img, 0, 1)).toEqual([0, 0, 255, 255]);
    expect(px(img, 1, 1)).toEqual([0, 255, 0, 255]);
  });

  it('keeps file order for a top-left-origin image (descriptor bit 5)', () => {
    const img = decodeTga(buildTga({ width: 2, height: 2, type: 2, bpp: 24, descriptor: 0x20, pixels: [...row0, ...row1] }));
    expect(px(img, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(px(img, 0, 1)).toEqual([255, 0, 0, 255]);
  });

  it('mirrors a right-to-left image (descriptor bit 4)', () => {
    const img = decodeTga(buildTga({ width: 2, height: 1, type: 2, bpp: 24, descriptor: 0x30, pixels: [...row0] }));
    expect(px(img, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(px(img, 1, 0)).toEqual([0, 0, 255, 255]);
  });

  it('reads 32-bit BGRA and keeps the stored alpha', () => {
    const img = decodeTga(buildTga({ width: 2, height: 2, type: 2, bpp: 32, descriptor: 0x28, pixels: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16] }));
    expect(px(img, 0, 0)).toEqual([3, 2, 1, 4]);
    expect(px(img, 1, 0)).toEqual([7, 6, 5, 8]);
    expect(px(img, 0, 1)).toEqual([11, 10, 9, 12]);
    expect(px(img, 1, 1)).toEqual([15, 14, 13, 16]);
  });

  it('decodes run-length encoded truecolour (type 10): a run packet and a raw packet', () => {
    // 4x1: run of 3 x BGR(1,2,3) then one raw pixel BGR(9,8,7)
    const img = decodeTga(buildTga({ width: 4, height: 1, type: 10, bpp: 24, pixels: [0x82, 1, 2, 3, 0x00, 9, 8, 7] }));
    for (let x = 0; x < 3; x++) expect(px(img, x, 0)).toEqual([3, 2, 1, 255]);
    expect(px(img, 3, 0)).toEqual([7, 8, 9, 255]);
  });

  it('lets an RLE packet span rows', () => {
    // 2x2 as one run of 4
    const img = decodeTga(buildTga({ width: 2, height: 2, type: 10, bpp: 24, pixels: [0x83, 10, 20, 30] }));
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) expect(px(img, x, y)).toEqual([30, 20, 10, 255]);
  });

  it('decodes greyscale (type 3, 8 bit) and RLE greyscale (type 11)', () => {
    const grey = decodeTga(buildTga({ width: 2, height: 2, type: 3, bpp: 8, descriptor: 0x20, pixels: [0, 85, 170, 255] }));
    expect(px(grey, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(px(grey, 1, 0)).toEqual([85, 85, 85, 255]);
    expect(px(grey, 1, 1)).toEqual([255, 255, 255, 255]);
    const rle = decodeTga(buildTga({ width: 3, height: 1, type: 11, bpp: 8, descriptor: 0x20, pixels: [0x82, 77] }));
    expect(px(rle, 2, 0)).toEqual([77, 77, 77, 255]);
  });

  it('decodes colour-mapped images (type 1) through a 24-bit palette', () => {
    const img = decodeTga(
      buildTga({
        width: 2,
        height: 1,
        type: 1,
        bpp: 8,
        descriptor: 0x20,
        colourMap: { entryBits: 24, entries: 2, bytes: [1, 2, 3, 4, 5, 6] },
        pixels: [1, 0],
      }),
    );
    expect(px(img, 0, 0)).toEqual([6, 5, 4, 255]);
    expect(px(img, 1, 0)).toEqual([3, 2, 1, 255]);
  });

  it('decodes 16-bit A1R5G5B5', () => {
    // 0x7C00 = r31 -> (255,0,0); with alpha bit set 0xFC00
    const img = decodeTga(buildTga({ width: 2, height: 1, type: 2, bpp: 16, descriptor: 0x21, pixels: [0x00, 0xfc, 0x00, 0x7c] }));
    expect(px(img, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(img, 1, 0)).toEqual([255, 0, 0, 0]);
  });

  it('skips the image-id field', () => {
    const img = decodeTga(buildTga({ width: 1, height: 1, type: 2, bpp: 24, idLength: 5, pixels: [3, 2, 1] }));
    expect(px(img, 0, 0)).toEqual([1, 2, 3, 255]);
  });

  it('throws on truncated or unsupported files', () => {
    expect(() => decodeTga(new Uint8Array(5))).toThrow(/shorter/);
    expect(() => decodeTga(buildTga({ width: 2, height: 2, type: 2, bpp: 24, pixels: [1, 2, 3] }))).toThrow(/cut off/);
    expect(() => decodeTga(buildTga({ width: 2, height: 2, type: 2, bpp: 12, pixels: [] }))).toThrow(/depth/);
    expect(() => decodeTga(buildTga({ width: 2, height: 2, type: 7, bpp: 24, pixels: [] }))).toThrow(/type/);
    expect(() => decodeTga(buildTga({ width: 4, height: 1, type: 10, bpp: 24, pixels: [0x82, 1, 2, 3] }))).toThrow(/RLE/);
  });
});
