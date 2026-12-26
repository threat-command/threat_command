// The minimap's terrain picture (Milestone 6 plan 7.4 item 3): colours from the base texture of each cell, slope shade, water, north up, size.
import { describe, expect, it } from 'vitest';
import type { RgbaImage } from '@threat-command/formats';
import { bakeMinimap, meanColor } from '../../src/map/minimapBake';
import type { MinimapBakeInput } from '../../src/map/minimapBake';

const solid = (r: number, g: number, b: number, a = 255): RgbaImage => ({ width: 2, height: 2, data: Uint8Array.from([r, g, b, a, r, g, b, a, r, g, b, a, r, g, b, a]) });

/** A 5 x 5 sample grid with no border: 4 x 4 cells of 10 units, a 40 x 40 playable map. Cell values: base slot = column < 2 ? 0 : 1. Rows of cells are north first. */
function input(over: Partial<MinimapBakeInput> = {}): MinimapBakeInput {
  const cells = new Uint16Array(4 * 4 * 4);
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) cells[(row * 4 + col) * 4] = col < 2 ? 0 : 1;
  return {
    map: { grid: { samplesX: 5, samplesY: 5, cellSize: 10, heightStep: 0.625, border: 0 }, boundaries: [[4, 4]], waterAreas: [] },
    heights: new Uint8Array(25),
    cells,
    slotImages: [solid(200, 100, 50), solid(40, 120, 200)],
    ...over,
  };
}
const px = (img: ReturnType<typeof bakeMinimap>, x: number, y: number): number[] => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

describe('meanColor', () => {
  it('is the mean of the opaque pixels; transparent ones do not count; no image is a neutral grey', () => {
    expect(meanColor(solid(10, 20, 30))).toEqual([10, 20, 30]);
    expect(meanColor({ width: 2, height: 1, data: Uint8Array.from([100, 100, 100, 255, 0, 0, 0, 0]) })).toEqual([100, 100, 100]);
    expect(meanColor(null)).toEqual([112, 118, 96]);
    expect(meanColor({ width: 1, height: 1, data: Uint8Array.from([5, 5, 5, 0]) })).toEqual([112, 118, 96]);
  });
});

describe('bakeMinimap', () => {
  it('covers the playable extent at the asked size and reports its world size', () => {
    const img = bakeMinimap(input(), 64);
    expect([img.width, img.height]).toEqual([64, 64]);
    expect(img.world).toEqual({ width: 40, height: 40 });
    expect(img.data).toHaveLength(64 * 64 * 4);
    const wide = bakeMinimap(input({ map: { grid: { samplesX: 9, samplesY: 5, cellSize: 10, heightStep: 0.625, border: 0 }, boundaries: [[8, 4]], waterAreas: [] }, heights: new Uint8Array(45), cells: new Uint16Array(8 * 4 * 4) }), 64);
    expect([wide.width, wide.height]).toEqual([64, 32]);
  });

  it('takes each pixel\'s colour from the base slot of its cell: slot 0 on the west half, slot 1 on the east', () => {
    const img = bakeMinimap(input(), 40);
    expect(px(img, 5, 20)).toEqual([200, 100, 50, 255]);
    expect(px(img, 35, 20)).toEqual([40, 120, 200, 255]);
  });

  it('puts north at the top: a slot that only the north row has is in the top rows of the picture', () => {
    const cells = new Uint16Array(4 * 4 * 4); // all slot 0 ...
    for (let col = 0; col < 4; col++) cells[col * 4] = 1; // ... except the first stored row, which is the north one
    const img = bakeMinimap(input({ cells }), 40);
    expect(px(img, 20, 2)).toEqual([40, 120, 200, 255]);
    expect(px(img, 20, 37)).toEqual([200, 100, 50, 255]);
  });

  it('shades by slope: a ridge lights the side facing the north-west and darkens the south-east', () => {
    const heights = new Uint8Array(25);
    for (let row = 0; row < 5; row++) for (let col = 0; col < 5; col++) heights[row * 5 + col] = col >= 2 ? 40 : 0; // a step rising to the east
    const img = bakeMinimap(input({ heights }), 40);
    const flat = px(bakeMinimap(input(), 40), 12, 20);
    const onStep = px(img, 15, 20);
    expect(onStep[0]).toBeGreaterThan(flat[0] ?? 0);
  });

  it('tints ground below a standing-water sheet blue and leaves higher ground dry', () => {
    const heights = new Uint8Array(25);
    for (let row = 0; row < 5; row++) for (let col = 0; col < 5; col++) heights[row * 5 + col] = col >= 3 ? 100 : 0;
    const area = { name: 'lake', kind: 'standing' as const, height: 10, riverStart: null, points: [[0, 0, 0], [40, 0, 0], [40, 40, 0], [0, 40, 0]] as [number, number, number][] };
    const img = bakeMinimap(input({ heights, map: { grid: { samplesX: 5, samplesY: 5, cellSize: 10, heightStep: 0.625, border: 0 }, boundaries: [[4, 4]], waterAreas: [area] } }), 40);
    const base = bakeMinimap(input({ heights }), 40);
    expect(px(img, 3, 20)).not.toEqual(px(base, 3, 20)); // height 0 < the sheet at 10: tinted
    expect(px(img, 3, 20)[2] ?? 0).toBeGreaterThan(px(img, 3, 20)[0] ?? 255);
    expect(px(img, 38, 20)).toEqual(px(base, 38, 20)); // 62.5 above the sheet: untouched
  });

  it('a river is not tinted (it has no width in the data)', () => {
    const area = { name: 'r', kind: 'river' as const, height: 99, riverStart: 0, points: [[0, 0, 0], [40, 0, 0], [40, 40, 0], [0, 40, 0]] as [number, number, number][] };
    const dry = bakeMinimap(input(), 40);
    const withRiver = bakeMinimap(input({ map: { grid: { samplesX: 5, samplesY: 5, cellSize: 10, heightStep: 0.625, border: 0 }, boundaries: [[4, 4]], waterAreas: [area] } }), 40);
    expect([...withRiver.data]).toEqual([...dry.data]);
  });

  it('skips the border: a map with a one-cell border reads its cells from inside it', () => {
    const cells = new Uint16Array(6 * 6 * 4); // 6 x 6 cells: a border of 1 around a 4 x 4 playable area
    for (let row = 0; row < 6; row++) for (let col = 0; col < 6; col++) cells[(row * 6 + col) * 4] = col === 0 || col === 5 || row === 0 || row === 5 ? 1 : 0;
    const img = bakeMinimap({
      map: { grid: { samplesX: 7, samplesY: 7, cellSize: 10, heightStep: 0.625, border: 1 }, boundaries: [[4, 4]], waterAreas: [] },
      heights: new Uint8Array(49), cells, slotImages: [solid(200, 100, 50), solid(40, 120, 200)],
    }, 40);
    expect(px(img, 0, 0)).toEqual([200, 100, 50, 255]); // slot 0, the border's slot 1 is not drawn
    expect(px(img, 39, 39)).toEqual([200, 100, 50, 255]);
  });
});
