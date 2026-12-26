// Tick budget: Partition.inRange collects into scratch arrays by insertion. Held against the plain implementation (a record per hit, a comparator sort)
// on random layouts, and against a filter that queries again (which must not trample the outer query's hits).
import { describe, expect, it } from 'vitest';
import type { DistanceType, SimObject } from '../../src';
import { createRng } from '../../src';
import { distanceSquared } from '../../src/spatial/distance';
import { flat } from '../../src/map/synthetic';
import { makeWorld, spec } from '../fixtures/core';

function world(count: number, seed: number) {
  const w = makeWorld({ map: flat(80, 60), templates: [{ id: 't', components: [spec('none')] }] });
  const rng = createRng(seed);
  const objs: SimObject[] = [];
  for (let i = 0; i < count; i++) {
    const o = w.create('t', 1, { x: rng.int(0, 79) * 10 + (rng.int(0, 1) === 0 ? 0 : 5), y: rng.int(0, 59) * 10, z: 0 }, 0);
    objs.push(o);
  }
  return { w, objs };
}

/** The original `inRange`, reading the same objects: filter, then sort by (distance squared, id). */
function plain(objs: readonly SimObject[], pos: { x: number; y: number; z: number }, radius: number, type: DistanceType, filter?: (o: SimObject) => boolean): number[] {
  const hits: { id: number; d: number }[] = [];
  for (const o of objs) {
    const d = distanceSquared(pos, null, o.pos, o.geometry, type);
    if (!(d < radius * radius)) continue;
    if (filter !== undefined && !filter(o)) continue;
    hits.push({ id: o.id, d });
  }
  hits.sort((a, b) => (a.d !== b.d ? a.d - b.d : a.id - b.id));
  return hits.map((h) => h.id);
}

describe('inRange with scratch arrays', () => {
  it('returns the same ids in the same order as the plain version: 300 random queries over 150 objects, many at equal distances', () => {
    const { w, objs } = world(150, 11);
    const rng = createRng(5);
    let tied = 0;
    for (let k = 0; k < 300; k++) {
      const pos = { x: rng.int(0, 79) * 10, y: rng.int(0, 59) * 10, z: 0 };
      const radius = rng.int(1, 200);
      const type: DistanceType = rng.int(0, 1) === 0 ? 'center2d' : 'boundingCircle2d';
      const even = rng.int(0, 1) === 0;
      const filter = even ? (o: SimObject): boolean => o.id % 2 === 0 : undefined;
      const want = plain(objs, pos, radius, type, filter);
      const got = w.services.partition.inRange(pos, radius, type, filter).map((o) => o.id);
      expect(got).toEqual(want);
      const ds = want.map((id) => distanceSquared(pos, null, (objs[id - 1] as SimObject).pos, (objs[id - 1] as SimObject).geometry, type));
      if (ds.some((d, i) => i > 0 && d === ds[i - 1])) tied++;
    }
    expect(tied).toBeGreaterThan(20); // the id tie-break was really exercised
  });

  it('a returned array is the caller\'s: a later query does not change it', () => {
    const { w } = world(30, 2);
    const p = w.services.partition;
    const first = p.inRange({ x: 400, y: 300, z: 0 }, 150, 'center2d');
    const copy = first.map((o) => o.id);
    p.inRange({ x: 100, y: 100, z: 0 }, 300, 'center2d');
    p.inRange({ x: 700, y: 500, z: 0 }, 90, 'center2d');
    expect(first.map((o) => o.id)).toEqual(copy);
    expect(first.length).toBeGreaterThan(2);
  });

  it('a filter that queries again leaves the outer result intact', () => {
    const { w, objs } = world(60, 8);
    const p = w.services.partition;
    const pos = { x: 400, y: 300, z: 0 };
    const want = plain(objs, pos, 200, 'center2d', (o) => o.id % 3 !== 0);
    const got = p.inRange(pos, 200, 'center2d', (o) => {
      p.inRange(o.pos, 120, 'center2d'); // an inner query for every candidate
      return o.id % 3 !== 0;
    });
    expect(got.map((o) => o.id)).toEqual(want);
    expect(want.length).toBeGreaterThan(3);
  });
});
