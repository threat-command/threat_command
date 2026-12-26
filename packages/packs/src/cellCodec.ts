// One cells.png pixel (RGBA, 16 bits per channel) <-> one terrain cell (Milestone 3 plan section 5.3). Pure; shared by
// the importer (encode) and the viewer (decode).
//
//   R = base | geomFlip << 15
//   G = blend ? slot | (corners | flip << 4) << 8 : 0        (B: the same for `extra`)
//   A = cliff
//
// A layer is "absent" when its whole channel is 0, so a present layer must not be {slot 0, corners 0, flip false};
// encodeCell rejects that one value (a layer that blends no corner is meaningless anyway).

export const CELL_NONE = 0xff;                       // texture slot meaning "no texture class"
export interface CellLayer { slot: number; corners: number /* bit i = corner i alpha 255 */; flip: boolean }
export interface Cell { base: number /* slot */; geomFlip: boolean; blend: CellLayer | null; extra: CellLayer | null; cliff: number /* 0 none, i → cliffUvs[i-1] */ }

function int(name: string, v: number, max: number): number {
  if (!Number.isInteger(v) || v < 0 || v > max) throw new RangeError(`cell ${name} ${v} is outside 0..${max}`);
  return v;
}

function encodeLayer(name: string, l: CellLayer | null): number {
  if (l === null) return 0;
  const v = int(`${name}.slot`, l.slot, 0xff) | ((int(`${name}.corners`, l.corners, 0xf) | (l.flip ? 0x10 : 0)) << 8);
  if (v === 0) throw new RangeError(`cell ${name} {slot 0, corners 0, flip false} is indistinguishable from an absent layer`);
  return v;
}

function decodeLayer(g: number): CellLayer | null {
  if (g === 0) return null;
  return { slot: g & 0xff, corners: (g >> 8) & 0xf, flip: ((g >> 12) & 1) === 1 };
}

export function encodeCell(c: Cell): [number, number, number, number] {
  const r = int('base', c.base, 0xff) | (c.geomFlip ? 0x8000 : 0);
  return [r, encodeLayer('blend', c.blend), encodeLayer('extra', c.extra), int('cliff', c.cliff, 0xffff)];
}

export function decodeCell(r: number, g: number, b: number, a: number): Cell {
  return { base: r & 0xff, geomFlip: (r & 0x8000) !== 0, blend: decodeLayer(g), extra: decodeLayer(b), cliff: a };
}
