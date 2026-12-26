import { describe, expect, it } from 'vitest';
import { CELL_NONE, decodeCell } from '@threat-command/packs';
import { convertCells } from '../../src/maps/cells';
import type { CellsResult } from '../../src/maps/cells';
import { cliffGrid, northFirst } from '../../src/maps/cliffs';
import { H, W, blendDesc, posTile, rawMap } from './rawFixture';

const all = () => true;
const CW = W - 1;
const CH = H - 1;

/** The decoded cell (x, y) of a result; result rows run north to south. */
function cellAt(r: CellsResult, x: number, y: number) {
  const o = ((r.height - 1 - y) * r.width + x) * 4;
  return decodeCell(r.pixels[o]!, r.pixels[o + 1]!, r.pixels[o + 2]!, r.pixels[o + 3]!);
}
const ndx = (x: number, y: number): number => y * W + x;
const rock = (x: number, y: number): number => posTile(4, 1, x, y);

describe('convertCells', () => {
  it('a fully positional map is all base cells of slot 0, no diagnostics, rows north first', () => {
    const r = convertCells(rawMap(), all);
    expect([r.width, r.height]).toEqual([CW, CH]);
    expect(r.pixels.length).toBe(CW * CH * 4);
    expect(r.diagnostics).toEqual([]);
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) expect(cellAt(r, x, y)).toEqual({ base: 0, geomFlip: false, blend: null, extra: null, cliff: 0 });
    expect(r.textures).toEqual([{ name: 'GrassA', tilesAcross: 2, defined: true }, { name: 'RockA', tilesAcross: 1, defined: true }]);
  });

  it('a horizontal blend lands on the right cell: cell (1, 0) is the south row, which is the LAST png row', () => {
    const raw = rawMap();
    raw.blendTiles.blendTileNdx[ndx(1, 0)] = 1;
    raw.blendTiles.blendedTiles[1] = blendDesc({ blendNdx: rock(1, 0), horiz: 1 });
    const r = convertCells(raw, all);
    expect(cellAt(r, 1, 0).blend).toEqual({ slot: 1, corners: 0b0110, flip: false });
    const o = (( CH - 1) * CW + 1) * 4; // png row CH-1, column 1
    expect(r.pixels[o + 1]).toBe(1 | (0b0110 << 8));
    expect(cellAt(r, 0, 0).blend).toBeNull();
    expect(cellAt(r, 1, 1).blend).toBeNull();
    expect(r.stats.blendCells).toBe(1);
  });

  it('a three-way layer is read from the extra table', () => {
    const raw = rawMap();
    raw.blendTiles.extraBlendTileNdx[ndx(2, 2)] = 1;
    raw.blendTiles.blendedTiles[1] = blendDesc({ blendNdx: rock(2, 2), leftDiagonal: 1 });
    const c = cellAt(convertCells(raw, all), 2, 2);
    expect(c.extra).toEqual({ slot: 1, corners: 0b1000, flip: false });
    expect(c.blend).toBeNull();
  });

  it('a non-positional cell is an error with its coordinates and renders without a texture', () => {
    const raw = rawMap();
    raw.blendTiles.tileNdx[ndx(2, 3)] = posTile(0, 2, 0, 0); // not what (2, 3) tiles to
    const r = convertCells(raw, all);
    const d = r.diagnostics.find((x) => x.code === 'non-positional-cell');
    expect(d?.severity).toBe('error');
    expect(d?.message).toContain('cell (2, 3)');
    expect(cellAt(r, 2, 3).base).toBe(CELL_NONE);
    expect(cellAt(r, 3, 3).base).toBe(0);
    expect(r.stats.nonPositional).toBe(1);
  });

  it('a non-positional blend tile is caught too, and keeps the layer with no texture', () => {
    const raw = rawMap();
    raw.blendTiles.blendTileNdx[ndx(1, 1)] = 1;
    raw.blendTiles.blendedTiles[1] = blendDesc({ blendNdx: rock(0, 0), horiz: 1 }); // (1,1) wants quarter 3
    const r = convertCells(raw, all);
    expect(r.diagnostics.map((d) => d.code)).toContain('non-positional-cell');
    expect(cellAt(r, 1, 1).blend).toEqual({ slot: CELL_NONE, corners: 0b0110, flip: false });
  });

  it('a class with no Terrain definition is one warning for the class; its cells use CELL_NONE', () => {
    const raw = rawMap();
    raw.blendTiles.blendTileNdx[ndx(0, 0)] = 1;
    raw.blendTiles.blendTileNdx[ndx(3, 3)] = 2;
    raw.blendTiles.blendedTiles[1] = blendDesc({ blendNdx: rock(0, 0), vert: 1 });
    raw.blendTiles.blendedTiles[2] = blendDesc({ blendNdx: rock(3, 3), vert: 1 });
    const r = convertCells(raw, (name) => name !== 'RockA');
    expect(r.diagnostics.filter((d) => d.code === 'undefined-terrain-class')).toHaveLength(1);
    expect(cellAt(r, 0, 0).blend?.slot).toBe(CELL_NONE);
    expect(cellAt(r, 3, 3).blend?.slot).toBe(CELL_NONE);
    expect(r.textures[1]!.defined).toBe(false);
    expect(r.stats.undefinedClass).toBe(2);
  });

  it('an edge-class blend is an error and leaves the layer out', () => {
    const raw = rawMap();
    raw.blendTiles.blendTileNdx[ndx(1, 2)] = 1;
    raw.blendTiles.blendedTiles[1] = blendDesc({ blendNdx: rock(1, 2), horiz: 1, customBlendEdgeClass: 3 });
    const r = convertCells(raw, all);
    expect(r.diagnostics.find((d) => d.code === 'edge-class-blend')?.severity).toBe('error');
    expect(cellAt(r, 1, 2).blend).toBeNull();
    expect(r.stats.edgeClassBlends).toBe(1);
  });

  it('a descriptor that does not exist is an error', () => {
    const raw = rawMap();
    raw.blendTiles.blendTileNdx[ndx(1, 2)] = 9;
    const r = convertCells(raw, all);
    expect(r.diagnostics.map((d) => d.code)).toContain('bad-blend-index');
  });

  it('the triangle split follows the blend descriptor flip (uninverted right diagonal flips)', () => {
    const raw = rawMap();
    raw.blendTiles.blendTileNdx[ndx(1, 1)] = 1;
    raw.blendTiles.blendedTiles[1] = blendDesc({ blendNdx: rock(1, 1), rightDiagonal: 1 });
    const r = convertCells(raw, all);
    expect(cellAt(r, 1, 1)).toMatchObject({ geomFlip: true, blend: { corners: 0b0100, flip: true } });
    expect(cellAt(r, 2, 1).geomFlip).toBe(false);
  });

  it('a stretched cell flips when |h0-h2| > |h1-h3| (EA stretch rule), and only past the stretch limit', () => {
    // one high corner (x+1, y+1) of cell (2, 2): 30 steps = 1.875 units of stretch (limit 1.5)
    const tall = convertCells(rawMap({ heights: (x, y) => (x === 3 && y === 3 ? 30 : 0) }), all);
    expect(cellAt(tall, 2, 2).geomFlip).toBe(true);   // |h0-h2| = 30 > |h1-h3| = 0
    expect(cellAt(tall, 3, 2).geomFlip).toBe(false);  // the high corner is its (x, y+1): |h0-h2| = 0 < |h1-h3| = 30
    const small = convertCells(rawMap({ heights: (x, y) => (x === 3 && y === 3 ? 20 : 0) }), all);
    expect(cellAt(small, 2, 2).geomFlip).toBe(false); // 20 steps = 1.25 < 1.5: not stretched
  });

  it('cliff entries are renumbered in first-use order, only referenced ones are kept, UVs become class-image units', () => {
    const raw = rawMap();
    const uv = (k: number): [number, number, number, number, number, number, number, number] => [0, 0, 0.25 * k, 0, 0.25 * k, 0.25 * k, 0, 0.25 * k];
    raw.blendTiles.cliffInfo = [
      { tileIndex: 0, uv: [0, 0, 0, 0, 0, 0, 0, 0], flip: 0, mutant: 0 },
      { tileIndex: 4, uv: uv(1), flip: 0, mutant: 0 },      // class 0 (tile 4>>2 = 1: inside GrassA)
      { tileIndex: 8, uv: uv(2), flip: 0, mutant: 0 },      // class 0 (tile 2)
      { tileIndex: 12, uv: uv(3), flip: 0, mutant: 0 },     // never referenced
    ];
    raw.blendTiles.cliffInfoNdx[ndx(4, 0)] = 2; // first in grid order
    raw.blendTiles.cliffInfoNdx[ndx(0, 2)] = 1;
    raw.blendTiles.cliffInfoNdx[ndx(2, 2)] = 2;
    const r = convertCells(raw, all);
    expect(r.cliffUvs).toHaveLength(2);
    // class GrassA has width 2: u = u * 32/2, v = 1 + v * 32/2
    expect(r.cliffUvs[0]).toEqual({ slot: 0, uv: [0, 1, 8, 1, 8, 9, 0, 9] });
    expect(r.cliffUvs[1]).toEqual({ slot: 0, uv: [0, 1, 4, 1, 4, 5, 0, 5] });
    expect(cellAt(r, 4, 0).cliff).toBe(1);
    expect(cellAt(r, 0, 2).cliff).toBe(2);
    expect(cellAt(r, 2, 2).cliff).toBe(1);
    expect(cellAt(r, 1, 1).cliff).toBe(0);
    expect(r.stats.cliffMappedCells).toBe(3);
  });

  it('a cliff entry in another class than the cell does not map', () => {
    const raw = rawMap();
    raw.blendTiles.cliffInfo = [raw.blendTiles.cliffInfo[0]!, { tileIndex: 16, uv: [0, 0, 1, 0, 1, 1, 0, 1], flip: 1, mutant: 0 }]; // tile 4 = RockA
    raw.blendTiles.cliffInfoNdx[ndx(1, 1)] = 1;
    const r = convertCells(raw, all);
    expect(r.cliffUvs).toEqual([]);
    expect(cellAt(r, 1, 1).cliff).toBe(0);
    expect(r.stats.cliffInfoCells).toBe(1);
    expect(r.stats.cliffMappedCells).toBe(0);
  });

  it('a mapped cliff entry with flip set decides the split from the heights', () => {
    const raw = rawMap({ heights: (x, y) => (x === 2 && y === 2 ? 100 : 0) });
    raw.blendTiles.cliffInfo = [raw.blendTiles.cliffInfo[0]!, { tileIndex: 4, uv: [0, 0, 1, 0, 1, 1, 0, 1], flip: 1, mutant: 0 }];
    raw.blendTiles.cliffInfoNdx[ndx(1, 1)] = 1; // corner (2,2) is the NE corner of cell (1,1): |h0-h2| = 100 > |h1-h3| = 0
    expect(cellAt(convertCells(raw, all), 1, 1).geomFlip).toBe(true);
    raw.blendTiles.cliffInfo[1]!.flip = 0;
    expect(cellAt(convertCells(raw, all), 1, 1).geomFlip).toBe(false); // flip 0: EA does not stretch, so no height rule
  });
});

describe('cliff grid (logic cliffs.png data)', () => {
  const wide = () => rawMap({ width: 10, height: 4 });
  const set = (raw: ReturnType<typeof rawMap>, x: number, y: number): void => {
    const stride = (raw.heightMap.width + 7) >> 3;
    raw.blendTiles.cliffState[y * stride + (x >> 3)]! |= 1 << (x & 7);
  };

  it('unpacks bit x&7 of byte x>>3 of row y, over the full grid including the border', () => {
    const raw = wide();
    set(raw, 0, 0); set(raw, 9, 0); set(raw, 3, 2); set(raw, 8, 3);
    const g = cliffGrid(raw);
    const hits: string[] = [];
    g.mask.forEach((v, i) => { if (v === 255) hits.push(`${i % 10},${Math.floor(i / 10)}`); });
    expect(hits).toEqual(['0,0', '9,0', '3,2', '8,3']);
    expect(g.count).toBe(4);
    expect(g.derived).toBe(false);
  });

  it('flags bits derived by the reader for versions before 7', () => {
    expect(cliffGrid(rawMap({ blendVersion: 5 })).derived).toBe(true);
  });

  it('north-first puts grid row 0 in the last png row', () => {
    const g = new Uint8Array([1, 2, 3, 4, 5, 6]); // 3 wide, 2 high; row 0 = [1,2,3]
    expect([...northFirst(g, 3, 2)]).toEqual([4, 5, 6, 1, 2, 3]);
  });
});
