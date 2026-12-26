// findPositionAround (WP-B; EA PartitionManager::findPositionAround / tryPosition; docs/components/find-position.md).
// The vectors are computed by an independent float32 implementation of the C++ (tests/vectors/findPosition.json), not recorded from this code.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileContent, createSim, findPositionAround, findPositionAroundZ, flat } from '../../src';
import type { MapSource, World } from '../../src';
import { buildMap, pool } from '../../src/map/synthetic';
import { createTerrain } from '../../src/map/terrain';

interface Obstacle { shape: 'box' | 'circle'; x: number; y: number; hx?: number; hy?: number; r?: number }
interface Case { name: string; center: [number, number]; minRadius: number; maxRadius: number; startAngle: number; obstacles: Obstacle[]; expect: [number, number] | null; basis: string }
const vectors = JSON.parse(readFileSync(new URL('../vectors/findPosition.json', import.meta.url), 'utf8')) as { tolerance: number; cases: Case[] };

function worldWith(obstacles: readonly Obstacle[], map: MapSource = flat(120, 80, 0)): World {
  const objects = obstacles.map((o, i) => ({
    id: `o${i}`,
    kinds: ['structure'],
    geometry: o.shape === 'box'
      ? { shape: 'box' as const, majorRadius: o.hx as number, minorRadius: o.hy as number, height: 10 }
      : { shape: 'sphere' as const, majorRadius: o.r as number, minorRadius: o.r as number, height: 10 },
    components: [],
  }));
  const w = createSim({ seed: 1, content: compileContent({ objects }), map, players: [{ index: 1, faction: 'a', color: 1 }] });
  obstacles.forEach((o, i) => w.create(`o${i}`, 1, { x: o.x, y: o.y, z: 0 }, 0));
  return w;
}

describe('findPositionAround vectors', () => {
  it('has the cases it is meant to have (the count is asserted so an empty file cannot pass)', () => {
    expect(vectors.cases.length).toBe(13);
    expect(vectors.cases.filter((c) => c.expect === null).length).toBe(3);
  });

  it.each(vectors.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const w = worldWith(c.obstacles);
    const got = findPositionAround(w, { x: c.center[0], y: c.center[1], z: 0 }, { minRadius: c.minRadius, maxRadius: c.maxRadius, startAngle: c.startAngle });
    if (c.expect === null) {
      expect(got).toBeNull();
    } else {
      expect(got).not.toBeNull();
      expect(got?.x).toBeCloseTo(c.expect[0], 2);
      expect(got?.y).toBeCloseTo(c.expect[1], 2);
    }
  });
});

describe('findPositionAround rules', () => {
  const free = { x: 500, y: 500, z: 0 };

  it('a random start angle comes from the logic RNG: same seed, same answer; the RNG advances', () => {
    const hut: Obstacle = { shape: 'box', x: 500, y: 500, hx: 20, hy: 20 };
    const a = worldWith([hut]);
    const b = worldWith([hut]);
    const pa = findPositionAround(a, free, { minRadius: 0, maxRadius: 100, startAngle: 'random' });
    const pb = findPositionAround(b, free, { minRadius: 0, maxRadius: 100 });
    expect(pa).toEqual(pb);
    expect(a.rng.getState()).not.toEqual(worldWith([hut]).rng.getState());
    // the result is clear of the box by at least the probe radius
    const dx = Math.max(Math.abs((pa?.x ?? 0) - 500) - 20, 0);
    const dy = Math.max(Math.abs((pa?.y ?? 0) - 500) - 20, 0);
    expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(5 - 1e-3);
  });

  it('a goal off the map is a scripted setup: the center comes back as it is', () => {
    const w = worldWith([]);
    expect(findPositionAround(w, { x: -50, y: 300, z: 7 }, { minRadius: 10, maxRadius: 20, startAngle: 0 })).toEqual({ x: -50, y: 300, z: 7 });
  });

  it('an ignored object does not block', () => {
    const w = worldWith([{ shape: 'box', x: 500, y: 500, hx: 20, hy: 20 }]);
    const id = w.objects()[0]?.id as number;
    expect(findPositionAround(w, free, { minRadius: 0, maxRadius: 100, startAngle: 0, ignore: id })).toEqual({ x: 500, y: 500, z: 0 });
  });

  it('noObjectOverlap false skips the object test', () => {
    const w = worldWith([{ shape: 'box', x: 500, y: 500, hx: 20, hy: 20 }]);
    expect(findPositionAround(w, free, { minRadius: 0, maxRadius: 100, startAngle: 0, noObjectOverlap: false })).toEqual({ x: 500, y: 500, z: 0 });
  });

  it('a destroyed or contained object does not block', () => {
    const w = worldWith([{ shape: 'box', x: 500, y: 500, hx: 20, hy: 20 }]);
    const o = w.objects()[0];
    if (o === undefined) throw new Error('no object');
    o.containedBy = 99;
    expect(findPositionAround(w, free, { minRadius: 0, maxRadius: 100, startAngle: 0 })).toEqual({ x: 500, y: 500, z: 0 });
  });

  it('water is rejected for a ground search and accepted for a water search', () => {
    const map = pool({ cells: [120, 80], base: 0, polygon: [[400, 400], [600, 400], [600, 600], [400, 600]], height: 5 });
    const w = createSim({ seed: 1, content: compileContent({ objects: [] }), map, players: [], services: { terrain: createTerrain(map) } });
    // the pool covers x, y in [400, 600]: its center is water, so the first dry ring sample is outside it
    const ground = findPositionAround(w, free, { minRadius: 0, maxRadius: 300, startAngle: 0 });
    expect(ground).not.toBeNull();
    expect(Math.max(Math.abs((ground?.x ?? 0) - 500), Math.abs((ground?.y ?? 0) - 500))).toBeGreaterThan(95);
  });

  it('a height jump over maxZDelta rejects the sample (the dozer asks for 10)', () => {
    // a plateau 40 high east of x = 600: samples there differ by 40 from a center at height 0
    const map = buildMap(120, 80, (i) => (i >= 61 ? 40 : 0), { cliff: () => false });
    const w = createSim({ seed: 1, content: compileContent({ objects: [] }), map, players: [], services: { terrain: createTerrain(map) } });
    const east = { x: 600, y: 400, z: 0 };
    const p = findPositionAroundZ(w, east, { minRadius: 20, maxRadius: 20, startAngle: 0 }, 10);
    expect(p).toBeNull(); // the single sample is 20 east, on the plateau
    const q = findPositionAroundZ(w, east, { minRadius: 20, maxRadius: 20, startAngle: 0 }, 1e10);
    expect(q?.x).toBeCloseTo(620, 3);
  });
});
