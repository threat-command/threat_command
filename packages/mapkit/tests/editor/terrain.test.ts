// The editor's ground feed (docs/plans/maps-2050.md 5.4): redrawing part of the ground gives what drawing all of it would, and it is what the compiler makes.
import { describe, expect, it } from 'vitest';
import { compile } from '../../src';
import { CELL_CLIFF, CELL_FORCED_BLOCK, MapDoc, cellClasses, cellData, cellDataRegion, heightBytes, heightBytesRegion } from '../../src/editor';
import type { DocChange } from '../../src/editor';
import { palette } from '../helpers';
import { hill, openDoc } from './helpers';

const flipRows = <T extends Uint8Array | Uint16Array>(a: T, w: number, h: number, per = 1): T => {
  const out = new (a.constructor as new (n: number) => T)(a.length);
  for (let y = 0; y < h; y++) out.set(a.subarray(y * w * per, (y + 1) * w * per), (h - 1 - y) * w * per);
  return out;
};

describe('the ground feed is what the compiler makes', () => {
  it('heights, cells and cliff classes of the whole map equal the compiled pack', async () => {
    const d = openDoc();
    d.apply(hill(1000, 1000, 160));
    d.apply({ op: 'paint.brush', args: { texture: 3, size: 60, points: [[1000, 1000], [1060, 1040]] } });
    d.apply({ op: 'pass.brush', args: { value: 1, size: 25, points: [[700, 900]] } });
    const c = await compile(d.folder, { palette });
    const g = d.folder.doc.grid;
    const h8 = heightBytes(d.folder);
    expect(h8).toEqual(flipRows(c.heights, g.samplesX, g.samplesY));
    expect(cellData(d.folder, h8).cells).toEqual(flipRows(c.cells, g.samplesX - 1, g.samplesY - 1, 4));
    const classes = cellClasses(d.folder, h8);
    const cliffs = flipRows(c.cliffs, g.samplesX, g.samplesY);
    let cliffCells = 0;
    for (let j = 0; j < g.samplesY - 1; j++) for (let i = 0; i < g.samplesX - 1; i++) {
      const cls = classes[j * (g.samplesX - 1) + i] as number;
      const isCliff = cls === CELL_CLIFF || cls === CELL_FORCED_BLOCK;
      expect(isCliff, `cell ${i},${j}`).toBe(cliffs[j * g.samplesX + i] === 255);
      if (isCliff) cliffCells++;
    }
    expect(cliffCells).toBeGreaterThan(0);
  });
});

describe('redrawing a region', () => {
  const edits = [
    hill(700, 1200, 120),
    { op: 'paint.brush', args: { texture: 3, size: 70, points: [[1500, 500], [1560, 540]] } },
    { op: 'height.brush', args: { mode: 'lower', size: 90, strength: 10, points: [[300, 300], [340, 300]] } },
    { op: 'paint.fill', args: { at: [900, 1500], texture: 1 } },
  ] as const;

  it('after each edit the region update leaves the same ground as a full pass', () => {
    const d = openDoc();
    let h8 = heightBytes(d.folder);
    let cells = cellData(d.folder, h8).cells;
    const boxes: DocChange[] = [];
    d.onChange((cs) => boxes.push(...cs));
    for (const e of edits) {
      boxes.length = 0;
      d.apply(e);
      expect(boxes.length).toBeGreaterThan(0);
      for (const b of boxes) {
        if (b.kind !== 'raster') continue;
        heightBytesRegion(d.folder, b, h8);
        cellDataRegion(d.folder, h8, b, cells);
      }
      const full = heightBytes(d.folder);
      expect(h8).toEqual(full);
      expect(cells, `after ${e.op}`).toEqual(cellData(d.folder, full).cells);
    }
    h8 = heightBytes(d.folder);
    cells = cellData(d.folder, h8).cells;
  });

  it('needs the one-cell ring: one painted sample changes the four cells that share it, and the update reaches all four', () => {
    const d = openDoc();
    const g = d.folder.doc.grid;
    const h8 = heightBytes(d.folder);
    const cells = cellData(d.folder, h8).cells;
    const before = cells.slice();
    // sample (130, 130) is the world point (1000, 1000); give it a texture none of its neighbours has
    const i = 130;
    const j = 130;
    const unused = [0, 1, 2, 3].find((t) => ![-1, 0, 1].some((a) => [-1, 0, 1].some((b) => d.folder.paint[(j + b) * g.samplesX + i + a] === t))) as number;
    d.apply({ op: 'paint.brush', args: { texture: unused, size: 1, points: [[1000, 1000]] } });
    const full = cellData(d.folder, h8).cells;
    const changed: string[] = [];
    for (let cj = 0; cj < g.samplesY - 1; cj++) for (let ci = 0; ci < g.samplesX - 1; ci++) {
      const k = (cj * (g.samplesX - 1) + ci) * 4;
      if ([0, 1, 2, 3].some((n) => full[k + n] !== before[k + n])) changed.push(`${ci},${cj}`);
    }
    expect(changed.sort()).toEqual(['129,129', '129,130', '130,129', '130,130']);
    // an update with no ring would write only cell (130, 130); the real one writes the four
    const r = cellDataRegion(d.folder, h8, { x0: i, y0: j, x1: i, y1: j }, cells);
    expect(r).toEqual({ x0: 129, y0: 129, x1: 130, y1: 130 });
    expect(cells).toEqual(full);
  });

  it('a region at the edge of the map is clipped, not wrapped', () => {
    const d = new MapDoc(openDoc().folder);
    const h8 = heightBytes(d.folder);
    const cells = cellData(d.folder, h8).cells;
    d.apply({ op: 'paint.brush', args: { texture: 3, size: 40, points: [[0, 0]] } });
    cellDataRegion(d.folder, h8, { x0: 0, y0: 0, x1: 60, y1: 60 }, cells);
    expect(cells).toEqual(cellData(d.folder, h8).cells);
  });
});
