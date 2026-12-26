import { describe, expect, it } from 'vitest';
import { decodeDds } from '../../src/image/dds';
import { buildDds, dxtColourBlock, rgb565 } from '../../src/testing/imageFixtures';

const RED = 0xf800; // r=31 g=0 b=0
const BLUE = 0x001f; // r=0 g=0 b=31

function px(img: { width: number; data: Uint8Array }, x: number, y: number): number[] {
  const o = (y * img.width + x) * 4;
  return Array.from(img.data.slice(o, o + 4));
}

describe('dds decoding', () => {
  it('decodes a DXT1 four-colour block exactly: red/blue endpoints with 2/3 and 1/3 blends', () => {
    // c0 = red > c1 = blue -> four-colour mode.
    //   index 0 = (255,0,0)   index 1 = (0,0,255)
    //   index 2 = (2*c0 + c1)/3 = (170,0,85)    index 3 = (c0 + 2*c1)/3 = (85,0,170)
    // texel (x, y) uses index x: every row is 0,1,2,3
    const indices = Array.from({ length: 16 }, (_, i) => i % 4);
    const dds = buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(RED, BLUE, indices) });
    const img = decodeDds(dds);
    expect(img.width).toBe(4);
    expect(img.height).toBe(4);
    for (let y = 0; y < 4; y++) {
      expect(px(img, 0, y)).toEqual([255, 0, 0, 255]);
      expect(px(img, 1, y)).toEqual([0, 0, 255, 255]);
      expect(px(img, 2, y)).toEqual([170, 0, 85, 255]);
      expect(px(img, 3, y)).toEqual([85, 0, 170, 255]);
    }
  });

  it('uses the first byte of the index word for the top row: texel order is row-major from the low bits', () => {
    // indices: row0 = 0 0 0 0, row1 = 1 1 1 1, row2 = 2 2 2 2, row3 = 3 3 3 3
    const indices = Array.from({ length: 16 }, (_, i) => i >> 2);
    const img = decodeDds(buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(RED, BLUE, indices) }));
    expect(px(img, 2, 0)).toEqual([255, 0, 0, 255]);
    expect(px(img, 2, 1)).toEqual([0, 0, 255, 255]);
    expect(px(img, 2, 2)).toEqual([170, 0, 85, 255]);
    expect(px(img, 2, 3)).toEqual([85, 0, 170, 255]);
  });

  it('decodes DXT1 three-colour mode with 1-bit alpha: c0 <= c1 makes index 3 transparent black', () => {
    // c0 = blue < c1 = red: index 2 = midpoint (127,0,127), index 3 = (0,0,0,0)
    const indices = Array.from({ length: 16 }, (_, i) => i % 4);
    const img = decodeDds(buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(BLUE, RED, indices) }));
    expect(px(img, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(px(img, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(px(img, 2, 0)).toEqual([127, 0, 127, 255]);
    expect(px(img, 3, 0)).toEqual([0, 0, 0, 0]);
  });

  it('expands RGB565 endpoints to 8 bits by bit replication', () => {
    // r=16 -> (16<<3)|(16>>2) = 132, g=32 -> (32<<2)|(32>>4) = 130, b=8 -> (8<<3)|(8>>2) = 66
    const c = rgb565(16 << 3, 32 << 2, 8 << 3);
    const img = decodeDds(buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(c, c, new Array(16).fill(0)) }));
    expect(px(img, 0, 0)).toEqual([132, 130, 66, 255]);
  });

  it('decodes DXT3 explicit 4-bit alpha (low nibble first, scaled by 17) over a four-colour block', () => {
    const alphaBytes = [0x10, 0x32, 0x54, 0x76, 0x98, 0xba, 0xdc, 0xfe]; // texel i has alpha i
    const colour = dxtColourBlock(RED, BLUE, new Array(16).fill(0));
    const img = decodeDds(buildDds({ width: 4, height: 4, fourcc: 'DXT3', data: [...alphaBytes, ...colour] }));
    for (let i = 0; i < 16; i++) expect(px(img, i % 4, i >> 2)).toEqual([255, 0, 0, i * 17]);
  });

  it('decodes DXT5 with the 8-value alpha ramp (a0 > a1)', () => {
    // a0 = 255, a1 = 0: table = 255, 0, 218, 182, 145, 109, 72, 36 (floor((7-i)*255/7))
    const table = [255, 0, 218, 182, 145, 109, 72, 36];
    const idx = Array.from({ length: 16 }, (_, i) => i % 8);
    const img = decodeDds(buildDds({ width: 4, height: 4, fourcc: 'DXT5', data: [255, 0, ...packAlphaIndices(idx), ...dxtColourBlock(BLUE, RED, new Array(16).fill(0))] }));
    for (let i = 0; i < 16; i++) expect(px(img, i % 4, i >> 2)[3]).toBe(table[i % 8]);
    // the colour block of DXT5 is always four-colour: index 0 of (BLUE, RED) is blue, never the 3-colour midpoint
    expect(px(img, 0, 0).slice(0, 3)).toEqual([0, 0, 255]);
  });

  it('decodes DXT5 with the 6-value alpha ramp plus 0 and 255 (a0 <= a1)', () => {
    // a0 = 10, a1 = 200: table = 10, 200, 48, 86, 124, 162, 0, 255
    const table = [10, 200, 48, 86, 124, 162, 0, 255];
    const idx = Array.from({ length: 16 }, (_, i) => (i + 3) % 8);
    const img = decodeDds(buildDds({ width: 4, height: 4, fourcc: 'DXT5', data: [10, 200, ...packAlphaIndices(idx), ...dxtColourBlock(RED, BLUE, new Array(16).fill(0))] }));
    for (let i = 0; i < 16; i++) expect(px(img, i % 4, i >> 2)[3]).toBe(table[idx[i]!]);
  });

  it('clips partial edge blocks and decodes several blocks in row-major order', () => {
    // 6x2 image = 2x1 blocks, the second one is half outside the image
    const b0 = dxtColourBlock(RED, RED, new Array(16).fill(0));
    const b1 = dxtColourBlock(BLUE, BLUE, new Array(16).fill(0));
    const img = decodeDds(buildDds({ width: 6, height: 2, fourcc: 'DXT1', data: [...b0, ...b1] }));
    expect(img.width).toBe(6);
    expect(px(img, 3, 1)).toEqual([255, 0, 0, 255]);
    expect(px(img, 4, 0)).toEqual([0, 0, 255, 255]);
    expect(px(img, 5, 1)).toEqual([0, 0, 255, 255]);
    expect(img.data.length).toBe(6 * 2 * 4);
  });

  it('decodes uncompressed A8R8G8B8 through its channel masks', () => {
    // file bytes are B,G,R,A per pixel
    const data = [10, 20, 30, 40, 50, 60, 70, 80];
    const img = decodeDds(buildDds({ width: 2, height: 1, rgb: { bpp: 32, r: 0x00ff0000, g: 0x0000ff00, b: 0x000000ff, a: 0xff000000 }, data }));
    expect(px(img, 0, 0)).toEqual([30, 20, 10, 40]);
    expect(px(img, 1, 0)).toEqual([70, 60, 50, 80]);
  });

  it('decodes uncompressed 24-bit RGB (alpha 255) and 16-bit R5G6B5', () => {
    const rgb24 = decodeDds(buildDds({ width: 1, height: 1, rgb: { bpp: 24, r: 0xff0000, g: 0xff00, b: 0xff }, data: [1, 2, 3] }));
    expect(px(rgb24, 0, 0)).toEqual([3, 2, 1, 255]);
    // R5G6B5 pure green = 0x07E0 -> little-endian bytes E0 07
    const rgb16 = decodeDds(buildDds({ width: 1, height: 1, rgb: { bpp: 16, r: 0xf800, g: 0x07e0, b: 0x001f }, data: [0xe0, 0x07] }));
    expect(px(rgb16, 0, 0)).toEqual([0, 255, 0, 255]);
  });

  it('rejects cube maps, volume textures, DX10 headers, bad magic and truncated data', () => {
    const block = dxtColourBlock(RED, BLUE, new Array(16).fill(0));
    expect(() => decodeDds(buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: block, caps2: 0x200 }))).toThrow(/cube/i);
    expect(() => decodeDds(buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: block, caps2: 0x200000, depth: 4 }))).toThrow(/volume/i);
    expect(() => decodeDds(buildDds({ width: 4, height: 4, fourcc: 'DX10', data: block }))).toThrow(/DX10/);
    expect(() => decodeDds(buildDds({ width: 4, height: 4, fourcc: 'ATI2', data: block }))).toThrow(/FourCC/);
    const bad = buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: block });
    bad[0] = 0;
    expect(() => decodeDds(bad)).toThrow(/magic/);
    expect(() => decodeDds(buildDds({ width: 8, height: 8, fourcc: 'DXT1', data: block }))).toThrow(/needs/);
  });
});

/** Pack 16 three-bit values little-endian into 6 bytes (independent of the decoder's unpacking). */
function packAlphaIndices(values: number[]): number[] {
  let bits = 0n;
  values.forEach((v, i) => {
    bits |= BigInt(v & 7) << BigInt(3 * i);
  });
  return Array.from({ length: 6 }, (_, k) => Number((bits >> BigInt(8 * k)) & 0xffn));
}
