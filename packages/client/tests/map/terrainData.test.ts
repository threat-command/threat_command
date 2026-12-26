import { describe, expect, it } from 'vitest';
import { CELL_NONE, encodeCell } from '@threat-command/packs';
import { flipRows, packCells, packCliffs, packHeightTexels, packSlotInfo, CLIFF_ENTRIES_PER_ROW, MAX_SLOTS } from '../../src/map/terrainData';
import { checkerPixels, packTextureLayers, resizeRgba } from '../../src/map/textureArray';

describe('flipRows', () => {
  it('reverses the row order', () => {
    expect(Array.from(flipRows(Uint8Array.from([1, 2, 3, 4, 5, 6]), 2, 3))).toEqual([5, 6, 3, 4, 1, 2]);
  });
  it('rejects a wrong length', () => {
    expect(() => flipRows(new Uint8Array(5), 2, 3)).toThrow(RangeError);
  });
});

describe('packCells', () => {
  // 2x2 cells, rows north to south
  const north = encodeCell({ base: 3, geomFlip: false, blend: null, extra: null, cliff: 0 });
  const north2 = encodeCell({ base: 4, geomFlip: true, blend: { slot: 5, corners: 6, flip: true }, extra: null, cliff: 7 });
  const south = encodeCell({ base: 1, geomFlip: false, blend: { slot: 2, corners: 3, flip: false }, extra: { slot: 9, corners: 1, flip: false }, cliff: 0 });
  const none = encodeCell({ base: CELL_NONE, geomFlip: false, blend: null, extra: null, cliff: 0 });
  const cells = Uint16Array.from([...north, ...north2, ...south, ...none]);

  it('flips the rows to south-first and keeps the 16-bit values exactly', () => {
    const p = packCells(cells, 2, 2);
    expect(Array.from(p.texels.slice(0, 4))).toEqual(Array.from(south));
    expect(Array.from(p.texels.slice(8, 12))).toEqual(Array.from(north));
    expect(p.texels[4 + 0]).toBe(CELL_NONE); // south row, second cell
  });
  it('marks geometry flips per cell south-first and counts the layers', () => {
    const p = packCells(cells, 2, 2);
    expect(Array.from(p.flips)).toEqual([0, 0, 0, 1]);
    expect(p.stats).toEqual({ cells: 4, blend: 2, extra: 1, cliff: 1, none: 1, flipped: 1 });
  });
  it('rejects the wrong number of values', () => {
    expect(() => packCells(new Uint16Array(15), 2, 2)).toThrow(RangeError);
  });
});

describe('packHeightTexels', () => {
  it('puts each height byte in R', () => {
    expect(Array.from(packHeightTexels(Uint8Array.from([7, 9])))).toEqual([7, 0, 0, 0, 9, 0, 0, 0]);
  });
});

describe('packCliffs', () => {
  it('stores three texels per entry: uv0..1, uv2..3, slot', () => {
    const p = packCliffs([{ slot: 4, uv: [1, 2, 3, 4, 5, 6, 7, 8] }, { slot: 2, uv: [9, 10, 11, 12, 13, 14, 15, 16] }]);
    expect(p.entries).toBe(2);
    expect(p.width).toBe(CLIFF_ENTRIES_PER_ROW * 3);
    expect(p.height).toBe(1);
    expect(Array.from(p.texels.slice(0, 12))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 4, 0, 0, 0]);
    expect(Array.from(p.texels.slice(12, 24))).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 2, 0, 0, 0]);
  });
  it('wraps to a second row after 512 entries and always has a row', () => {
    const many = Array.from({ length: 513 }, (_, i) => ({ slot: i % 7, uv: [i, 0, 0, 0, 0, 0, 0, 0] as [number, number, number, number, number, number, number, number] }));
    const p = packCliffs(many);
    expect(p.height).toBe(2);
    expect(p.texels[(p.width * 1 + 0) * 4]).toBe(512); // entry 512 starts row 1
    expect(packCliffs([]).height).toBe(1);
  });
});

describe('packSlotInfo', () => {
  it('stores W and the present flag per slot in a 256 wide table', () => {
    const t = packSlotInfo([{ type: 'a', tilesAcross: 4 }, { type: 'b', tilesAcross: 2 }], [true, false]);
    expect(t.length).toBe(MAX_SLOTS * 4);
    expect(Array.from(t.slice(0, 8))).toEqual([4, 1, 0, 0, 2, 0, 0, 0]);
  });
});

describe('resizeRgba', () => {
  it('returns a copy at the same size and a bilinear blend when enlarging', () => {
    const img = { width: 2, height: 1, data: Uint8Array.from([0, 0, 0, 255, 200, 100, 50, 255]) };
    expect(Array.from(resizeRgba(img, 2, 1))).toEqual(Array.from(img.data));
    const big = resizeRgba(img, 4, 1);
    // output pixel centres at 0.125, 0.375, 0.625, 0.875 of the width map to source -0.25 -> clamp 0, 0.25, 0.75, 1.25 -> clamp 1
    expect(Array.from(big.slice(0, 4))).toEqual([0, 0, 0, 255]);
    expect(Array.from(big.slice(4, 8))).toEqual([50, 25, 13, 255]);
    expect(Array.from(big.slice(8, 12))).toEqual([150, 75, 38, 255]);
    expect(Array.from(big.slice(12, 16))).toEqual([200, 100, 50, 255]);
  });
});

describe('packTextureLayers', () => {
  const solid = (n: number, v: number) => ({ width: n, height: n, data: new Uint8Array(n * n * 4).fill(v) });
  it('resizes every slot to the largest and fills missing slots with the checker', () => {
    const p = packTextureLayers([solid(2, 100), null, solid(4, 50)]);
    expect(p.size).toBe(4);
    expect(p.layers).toBe(3);
    expect(p.missing).toEqual([1]);
    expect(p.data.length).toBe(3 * 16 * 4);
    expect(p.data[0]).toBe(100);                                   // layer 0 resized solid
    expect(Array.from(p.data.slice(16 * 4, 16 * 4 + 4))).toEqual([255, 0, 255, 255]); // layer 1 checker, magenta first
    expect(p.data[2 * 16 * 4]).toBe(50);
  });
  it('caps the layer size', () => {
    expect(packTextureLayers([solid(8, 1)], 4).size).toBe(4);
  });
  it('checker alternates magenta and black', () => {
    const c = checkerPixels(16);
    expect(Array.from(c.slice(0, 4))).toEqual([255, 0, 255, 255]);
    expect(Array.from(c.slice(2 * 4, 2 * 4 + 4))).toEqual([0, 0, 0, 255]);
  });
});
