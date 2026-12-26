import { describe, expect, it } from 'vitest';
import { CELL_NONE, decodeCell, encodeCell } from '../src/cellCodec';
import type { Cell } from '../src/cellCodec';

const layer = (slot: number, corners: number, flip: boolean) => ({ slot, corners, flip });

describe('cell codec', () => {
  it('packs every field into its documented bits', () => {
    const c: Cell = { base: 0x12, geomFlip: true, blend: layer(0x34, 0b1010, true), extra: layer(0x56, 0b0101, false), cliff: 0x0abc };
    // R = base | 1<<15; G = slot | (corners | flip<<4)<<8; B likewise; A = cliff
    expect(encodeCell(c)).toEqual([0x8012, 0x1a34, 0x0556, 0x0abc]);
  });

  it('decodes hand-written pixels', () => {
    expect(decodeCell(0x00ff, 0, 0, 0)).toEqual({ base: CELL_NONE, geomFlip: false, blend: null, extra: null, cliff: 0 });
    expect(decodeCell(0x8003, 0x0f01, 0x1002, 7)).toEqual({
      base: 3, geomFlip: true, blend: layer(1, 15, false), extra: layer(2, 0, true), cliff: 7,
    });
  });

  it('round-trips a spread of cells', () => {
    const cells: Cell[] = [];
    for (const base of [0, 1, 127, 254, CELL_NONE]) for (const geomFlip of [false, true])
      for (const blend of [null, layer(0, 1, false), layer(255, 15, true), layer(9, 0, true)])
        for (const extra of [null, layer(200, 6, false), layer(1, 9, true)])
          for (const cliff of [0, 1, 255, 256, 65535]) cells.push({ base, geomFlip, blend, extra, cliff });
    expect(cells.length).toBe(5 * 2 * 4 * 3 * 5);
    for (const c of cells) {
      const px = encodeCell(c);
      for (const v of px) expect(v >= 0 && v <= 0xffff).toBe(true);
      expect(decodeCell(...px)).toEqual(c);
    }
  });

  it('keeps fields independent (setting one changes only its own bits)', () => {
    const zero: Cell = { base: 0, geomFlip: false, blend: null, extra: null, cliff: 0 };
    expect(encodeCell({ ...zero, geomFlip: true })).toEqual([0x8000, 0, 0, 0]);
    expect(encodeCell({ ...zero, blend: layer(0, 0, true) })).toEqual([0, 0x1000, 0, 0]);
    expect(encodeCell({ ...zero, extra: layer(0, 8, false) })).toEqual([0, 0, 0x0800, 0]);
    expect(encodeCell({ ...zero, cliff: 1 })).toEqual([0, 0, 0, 1]);
  });

  it('rejects values that do not fit and the one unrepresentable layer', () => {
    const ok: Cell = { base: 0, geomFlip: false, blend: null, extra: null, cliff: 0 };
    expect(() => encodeCell({ ...ok, base: 256 })).toThrow(RangeError);
    expect(() => encodeCell({ ...ok, cliff: 65536 })).toThrow(RangeError);
    expect(() => encodeCell({ ...ok, blend: layer(0, 16, false) })).toThrow(RangeError);
    expect(() => encodeCell({ ...ok, extra: layer(256, 1, false) })).toThrow(RangeError);
    expect(() => encodeCell({ ...ok, blend: layer(0, 0, false) })).toThrow(/absent/);
  });
});
