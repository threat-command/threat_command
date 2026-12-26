// EA's DiscreteCircle as the vision service draws a look (docs/components/shroud.md). The expected scan lines come from tests/vectors/vision.json, an
// independent port of the C++ written in Python; nothing here is derived from the code under test.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { forEachRow, scanLines } from '../../src/vision/circle';

interface Vectors {
  circles: Record<string, { lines: [number, number, number][]; cellCount: number }>;
}
const vectors = JSON.parse(readFileSync(new URL('../vectors/vision.json', import.meta.url), 'utf8')) as Vectors;

describe('scanLines', () => {
  const radii = Object.keys(vectors.circles).map(Number);

  it('has vectors for six radii', () => {
    expect(radii).toEqual([1, 2, 3, 4, 5, 6]);
  });

  for (const r of radii) {
    it(`radius ${r}: the upper-half lines are the vector's`, () => {
      const got = scanLines(r).map((l) => [l.dxStart, l.dxEnd, l.dy]);
      expect(got).toEqual(vectors.circles[String(r)]?.lines);
    });

    it(`radius ${r}: the rows, with their mirrors, cover the vector's number of distinct cells`, () => {
      const seen = new Set<string>();
      forEachRow(10, 20, r, (y, x0, x1) => {
        for (let x = x0; x <= x1; x++) seen.add(`${x},${y}`);
      });
      expect(seen.size).toBe(vectors.circles[String(r)]?.cellCount);
    });
  }

  it('is centred on the given cell and mirrored about its row: radius 2 around (10, 20)', () => {
    const rows: [number, number, number][] = [];
    forEachRow(10, 20, 2, (y, x0, x1) => rows.push([y, x0, x1]));
    expect(rows).toEqual([[22, 9, 11], [18, 9, 11], [21, 8, 12], [19, 8, 12], [20, 8, 12]]);
  });

  it('never repeats a row, so one look counts a cell once', () => {
    for (const r of [1, 2, 3, 4, 5, 6, 10]) {
      const ys: number[] = [];
      forEachRow(0, 0, r, (y) => ys.push(y));
      expect(new Set(ys).size).toBe(ys.length);
    }
  });
});
