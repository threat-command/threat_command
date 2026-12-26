// Partition, geometry radii and distance measures (plan 3.5, 5.6; docs/components/partition.md).
// Expected numbers are hand-computed from the geometry formulas, not read back from the code.
import { describe, expect, it } from 'vitest';
import type { DistanceType, Geometry, SimObject, Vec3 } from '../../src';
import { createRng } from '../../src';
import { distance, distanceSquared } from '../../src/spatial/distance';
import { boundingCircleRadius, boundingSphereRadius, zDeltaToCenter } from '../../src/spatial/geometry';
import { createPartition } from '../../src/spatial/partition';
import { flat } from '../../src/map/synthetic';
import { makeWorld, spec } from '../fixtures/core';

const BOX = (major: number, minor: number, height = 10): Geometry => ({ shape: 'box', majorRadius: major, minorRadius: minor, height });

describe('geometry radii (EA Geometry.cpp calcBoundingStuff)', () => {
  it('box circle radius is sqrt(major^2 + minor^2): a 15 x 8 box is exactly 17', () => {
    expect(boundingCircleRadius(BOX(15, 8))).toBe(17);
    expect(boundingCircleRadius(BOX(15, 10))).toBeCloseTo(18.0277563773, 9); // Crusader footprint, plan 3.5 "18.0"
  });
  it('sphere and cylinder circle radius is the major radius', () => {
    expect(boundingCircleRadius({ shape: 'sphere', majorRadius: 7, minorRadius: 7, height: 7 })).toBe(7);
    expect(boundingCircleRadius({ shape: 'cylinder', majorRadius: 9, minorRadius: 9, height: 40 })).toBe(9);
  });
  it('sphere radius: box adds half the height, cylinder is max(height / 2, major), sphere is major', () => {
    expect(boundingSphereRadius(BOX(3, 4, 24))).toBe(13); // sqrt(9 + 16 + 144)
    expect(boundingSphereRadius({ shape: 'cylinder', majorRadius: 9, minorRadius: 9, height: 40 })).toBe(20);
    expect(boundingSphereRadius({ shape: 'cylinder', majorRadius: 30, minorRadius: 30, height: 40 })).toBe(30);
    expect(boundingSphereRadius({ shape: 'sphere', majorRadius: 7, minorRadius: 7, height: 7 })).toBe(7);
  });
  it('centre height: half the height, except a sphere', () => {
    expect(zDeltaToCenter(BOX(1, 1, 10))).toBe(5);
    expect(zDeltaToCenter({ shape: 'sphere', majorRadius: 7, minorRadius: 7, height: 7 })).toBe(0);
  });
});

describe('distance measures (EA distCalcProc_*)', () => {
  const a: Vec3 = { x: 0, y: 0, z: 0 };
  const b: Vec3 = { x: 30, y: 40, z: 0 };
  it('centre 2D and 3D', () => {
    expect(distance(a, null, b, null, 'center2d')).toBe(50);
    expect(distance(a, null, { x: 30, y: 40, z: 120 }, null, 'center3d')).toBeCloseTo(130, 12);
    expect(distance(a, null, { x: 30, y: 40, z: 120 }, null, 'center2d')).toBe(50); // z ignored
  });
  it('bounding circle 2D subtracts both circle radii: 197 apart, radii 17 and 30 -> 150', () => {
    const tank = BOX(15, 8); // circle radius 17
    const heavy = BOX(24, 18); // circle radius 30
    const d = distance({ x: 0, y: 0, z: 0 }, tank, { x: 197, y: 0, z: 0 }, heavy, 'boundingCircle2d');
    expect(d).toBe(150);
  });
  it('boundary distance never goes negative: overlapping objects are 0 apart', () => {
    expect(distance(a, BOX(15, 8), { x: 5, y: 0, z: 0 }, BOX(15, 8), 'boundingCircle2d')).toBe(0);
  });
  it('bounding sphere 3D measures between geometry centres', () => {
    const cyl: Geometry = { shape: 'cylinder', majorRadius: 5, minorRadius: 5, height: 10 }; // sphere radius 5, centre z = 5
    // centres (0,0,5) and (0,0,5+30): 30 apart, minus 5 + 5
    expect(distance({ x: 0, y: 0, z: 0 }, cyl, { x: 0, y: 0, z: 30 }, cyl, 'boundingSphere3d')).toBeCloseTo(20, 12);
  });
  it('a missing geometry counts as a point', () => {
    expect(distance(a, null, b, BOX(3, 4), 'boundingCircle2d')).toBe(45);
    expect(distanceSquared(a, null, b, BOX(3, 4), 'boundingCircle2d')).toBe(2025);
  });
});

function spawnWorld(count: number, layout: (i: number) => Vec3, map = flat(80, 60)) {
  const w = makeWorld({ map, templates: [{ id: 't', components: [spec('none')] }] });
  const objs: SimObject[] = [];
  for (let i = 0; i < count; i++) objs.push(w.create('t', 1, layout(i), 0));
  return { w, objs };
}

describe('partition queries', () => {
  it('returns objects sorted by (distance^2, id) and excludes those at or beyond the radius', () => {
    const xs = [100, 60, 80, 60, 400, 120];
    const { w } = spawnWorld(xs.length, (i) => ({ x: xs[i] as number, y: 100, z: 0 }));
    const found = w.services.partition.inRange({ x: 40, y: 100, z: 0 }, 80, 'center2d');
    // distances: 60, 20, 40, 20, 360, 80 -> ids 2 (20), 4 (20), 3 (40), 1 (60); id 6 is exactly 80 away: excluded (EA strict <)
    expect(found.map((o) => o.id)).toEqual([2, 4, 3, 1]);
  });

  it('equal distances resolve by id even when the lower id sits in a later cell', () => {
    const xs = [150, 50]; // id 1 in cell 3, id 2 in cell 1; both exactly 50 from x = 100
    const { w } = spawnWorld(xs.length, (i) => ({ x: xs[i] as number, y: 100, z: 0 }));
    expect(w.services.partition.inRange({ x: 100, y: 100, z: 0 }, 80, 'center2d').map((o) => o.id)).toEqual([1, 2]);
  });

  it('closest returns the first hit, null when nothing is in range', () => {
    const { w } = spawnWorld(3, (i) => ({ x: 100 + 50 * i, y: 100, z: 0 }));
    const p = w.services.partition;
    expect(p.closest({ x: 160, y: 100, z: 0 }, 100, 'center2d')?.id).toBe(2);
    expect(p.closest({ x: 700, y: 500, z: 0 }, 50, 'center2d')).toBeNull();
    expect(p.inRange({ x: 100, y: 100, z: 0 }, 0, 'center2d')).toEqual([]);
  });

  it('applies the filter before ordering', () => {
    const { w } = spawnWorld(4, (i) => ({ x: 100 + 10 * i, y: 100, z: 0 }));
    const odd = w.services.partition.inRange({ x: 100, y: 100, z: 0 }, 500, 'center2d', (o) => o.id % 2 === 1);
    expect(odd.map((o) => o.id)).toEqual([1, 3]);
  });

  it('boundary measures use the object radius: a big object whose centre is outside the range is found', () => {
    const { w, objs } = spawnWorld(1, () => ({ x: 200, y: 100, z: 0 }));
    (objs[0] as SimObject).geometry = BOX(30, 40); // circle radius 50
    const p = w.services.partition;
    expect(p.inRange({ x: 100, y: 100, z: 0 }, 60, 'center2d')).toHaveLength(0); // centre 100 away
    expect(p.inRange({ x: 100, y: 100, z: 0 }, 60, 'boundingCircle2d')).toHaveLength(1); // edge 50 away
  });

  it('re-buckets a mover: found at the new place after step, and not the old one', () => {
    const { w, objs } = spawnWorld(1, () => ({ x: 20, y: 20, z: 0 }));
    const o = objs[0] as SimObject;
    o.pos.x = 700;
    o.pos.y = 500;
    w.services.partition.step();
    expect(w.services.partition.inRange({ x: 700, y: 500, z: 0 }, 10, 'center2d').map((x) => x.id)).toEqual([1]);
    expect(w.services.partition.inRange({ x: 20, y: 20, z: 0 }, 10, 'center2d')).toEqual([]);
  });

  it('finds a mover that crossed one cell boundary since the last step (stale bucket slack)', () => {
    const { w, objs } = spawnWorld(1, () => ({ x: 39, y: 100, z: 0 }));
    (objs[0] as SimObject).pos.x = 41; // next cell, no step yet
    expect(w.services.partition.inRange({ x: 41, y: 100, z: 0 }, 5, 'center2d')).toHaveLength(1);
  });

  it('removal and destruction take an object out of every query', () => {
    const { w } = spawnWorld(3, (i) => ({ x: 100 + 10 * i, y: 100, z: 0 }));
    w.destroy(2);
    w.step();
    expect(w.services.partition.inRange({ x: 100, y: 100, z: 0 }, 500, 'center2d').map((o) => o.id)).toEqual([1, 3]);
  });

  it('visibleTo is always true in M4', () => {
    const { w, objs } = spawnWorld(1, () => ({ x: 1, y: 1, z: 0 }));
    expect(w.services.partition.visibleTo(2, objs[0] as SimObject)).toBe(true);
  });

  it('distance(a, b, type) between two objects matches the free function', () => {
    const { w, objs } = spawnWorld(2, (i) => ({ x: 100 + 100 * i, y: 100, z: 0 }));
    const [a, b] = objs as [SimObject, SimObject];
    expect(w.services.partition.distance(a, b, 'center2d')).toBe(100);
    expect(w.services.partition.distance(a, b, 'boundingCircle2d')).toBeCloseTo(100 - 2 * 17, 12);
  });

  it('rejects a non-positive cell size', () => {
    expect(() => createPartition(flat(4, 4), { cellSize: 0 })).toThrow(/cell size/);
  });
});

describe('partition equals brute force (random layouts, every distance measure)', () => {
  const TYPES: DistanceType[] = ['center2d', 'center3d', 'boundingCircle2d', 'boundingSphere3d'];
  it('300 random objects, moving between queries, 40 random queries per measure', () => {
    const rng = createRng(31337);
    const { w, objs } = spawnWorld(300, () => ({ x: rng.real(0, 800), y: rng.real(0, 600), z: rng.real(0, 50) }));
    objs.forEach((o, i) => {
      o.geometry = i % 3 === 0 ? BOX(rng.real(5, 30), rng.real(5, 30), rng.real(5, 40)) : { shape: 'sphere', majorRadius: rng.real(3, 20), minorRadius: 5, height: 5 };
    });
    // Move a third of them by less than a cell, step on every second round (stale buckets on the others).
    for (let round = 0; round < 4; round++) {
      for (const o of objs) {
        if (o.id % 3 === round % 3) {
          o.pos.x = Math.min(799, Math.max(0, o.pos.x + rng.real(-30, 30)));
          o.pos.y = Math.min(599, Math.max(0, o.pos.y + rng.real(-30, 30)));
        }
      }
      if (round % 2 === 1) w.services.partition.step();
      for (const type of TYPES) {
        for (let q = 0; q < 40; q++) {
          const pos = { x: rng.real(0, 800), y: rng.real(0, 600), z: rng.real(0, 50) };
          const radius = rng.real(5, 200);
          const brute = objs
            .map((o) => ({ o, d: distanceSquared(pos, null, o.pos, o.geometry, type) }))
            .filter((h) => h.d < radius * radius)
            .sort((a, b) => (a.d !== b.d ? a.d - b.d : a.o.id - b.o.id))
            .map((h) => h.o.id);
          expect(w.services.partition.inRange(pos, radius, type).map((o) => o.id)).toEqual(brute);
        }
      }
    }
  });
});
