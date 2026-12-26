import { describe, expect, it } from 'vitest';
import { decodeCell } from '@threat-command/packs';
import { buildStubMapInput, stubCells, stubProbes, STUB_SAMPLES } from '../../src/map/stubMap';
import { packCells } from '../../src/map/terrainData';

describe('stub map data', () => {
  it('is an 11x11 sample grid with a one-cell border and three texture slots', () => {
    const input = buildStubMapInput();
    expect(input.map.grid).toMatchObject({ samplesX: 11, samplesY: 11, border: 1 });
    expect(STUB_SAMPLES).toBe(11);
    expect(input.heights.length).toBe(121);
    expect(input.cells.length).toBe(10 * 10 * 4);
    expect(input.look.textures).toHaveLength(3);
    expect(input.slotImages).toHaveLength(3);
    expect(input.map.waterAreas).toHaveLength(1);
  });

  it('puts the planned cell shapes at their cells (decoded from the encoded cells, rows north-first)', () => {
    const cells = stubCells();
    const at = (x: number, y: number) => { const o = ((9 - y) * 10 + x) * 4; return decodeCell(cells[o]!, cells[o + 1]!, cells[o + 2]!, cells[o + 3]!); };
    expect(at(1, 1)).toEqual({ base: 0, geomFlip: false, blend: null, extra: null, cliff: 0 });
    expect(at(3, 1).base).toBe(1);
    expect(at(5, 1).blend).toEqual({ slot: 1, corners: 0b0110, flip: false });
    expect(at(1, 3).blend).toEqual({ slot: 1, corners: 0b0100, flip: false });
    expect(at(3, 3).blend).toEqual({ slot: 1, corners: 0b0100, flip: true });
    expect(at(5, 3).extra).toEqual({ slot: 2, corners: 0b1100, flip: false });
    expect(at(2, 5)).toMatchObject({ base: 2, cliff: 1 });
    expect(at(6, 5)).toMatchObject({ base: 1, geomFlip: true });
    expect(packCells(cells, 10, 10).stats).toEqual({ cells: 100, blend: 4, extra: 1, cliff: 1, none: 0, flipped: 1 });
  });
});

describe('stub map probes: the colours the reference code predicts', () => {
  // Lighting is ambient 0.3 + 0.6 * 0.7 = 0.72 -> byte 183 on flat ground; the macro is a solid 204/255 = 0.8.
  const byName = Object.fromEntries(stubProbes().map((p) => [p.name, p]));

  it('lists nine probes (eight terrain, one water)', () => {
    expect(Object.keys(byName)).toHaveLength(9);
  });
  it('red and green cells: texture x vertex light x macro', () => {
    expect(byName['red cell centre']!.expected).toEqual([146, 0, 0]);
    expect(byName['green cell centre']!.expected).toEqual([0, 146, 0]);
  });
  it('horizontal blend, alpha = s', () => {
    expect(byName['horizontal blend at s=0.75']!.expected).toEqual([37, 110, 0]);
  });
  it('right diagonal blend: min(s, t) on the 0-2 split (a bilinear blend would give 0.375 -> [92, 55, 0])', () => {
    expect(byName['diagonal blend, split 0-2, at (0.75, 0.5)']!.expected).toEqual([73, 73, 0]);
  });
  it('right diagonal blend on the 1-3 split: max(0, s + t - 1) = 0.2', () => {
    expect(byName['diagonal blend, split 1-3, at (0.6, 0.6)']!.expected).toEqual([117, 29, 0]);
  });
  it('three-way cell and cliff cell', () => {
    expect(byName['three-way cell at (0.5, 0.75)']!.expected).toEqual([128, 18, 110]);
    expect(byName['cliff cell centre']!.expected).toEqual([146, 0, 146]);
  });
  it('flipped-diagonal cell: the 1-3 split averages the two flat corners (183), not the dark and bright ones (76 and 198)', () => {
    expect(byName['flipped-diagonal cell centre']!.expected).toEqual([0, 146, 0]);
  });
  it('water over the red cell: shore opacity 2 / 4.8 mixed with the lit water colour', () => {
    expect(byName['water over red cell, depth 2']!.expected).toEqual([102, 25, 45]);
  });
  it('places each probe at the world position of its cell (border 1)', () => {
    expect(byName['red cell centre']!.world).toEqual([5, 5]);
    expect(byName['horizontal blend at s=0.75']!.world).toEqual([47.5, 5]);
    expect(byName['water over red cell, depth 2']!.world).toEqual([65, 5]);
  });
});
