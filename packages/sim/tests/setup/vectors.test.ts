// Setup vectors (tests/vectors/setup.json): the start ring of a start building and the kind priority of map placements.
// The numbers in the file are worked out on paper; nothing here is derived from the code under test.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SPAWN_KINDS, flat, spawnMapObjects, startRingOf } from '../../src';
import type { Geometry } from '../../src';
import { makeWorld } from '../fixtures/core';

const V = JSON.parse(readFileSync(new URL('../vectors/setup.json', import.meta.url), 'utf8')) as {
  rings: { name: string; geometry: Geometry; radius: number; min: number; max: number; anchorDy: number }[];
  kindPriority: { order: string[]; cases: { kinds: string[]; spawned: string | null; skippedAs?: string }[] };
};

describe('setup vectors', () => {
  it('there are six ring vectors and six kind cases (a vacuous loop would pass without them)', () => {
    expect(V.rings).toHaveLength(6);
    expect(V.kindPriority.cases).toHaveLength(6);
  });

  for (const v of V.rings) {
    it(`ring: ${v.name}`, () => {
      const r = startRingOf(v.geometry);
      expect(r.radius).toBeCloseTo(v.radius, 3);
      expect(r.min).toBeCloseTo(v.min, 3);
      expect(r.max).toBeCloseTo(v.max, 3);
      expect(r.anchorDy).toBeCloseTo(v.anchorDy, 3);
    });
  }

  it('the spawn kind order is the file`s', () => {
    expect([...SPAWN_KINDS]).toEqual(V.kindPriority.order);
  });

  V.kindPriority.cases.forEach((c, i) => {
    it(`kinds [${c.kinds.join(', ')}] -> ${c.spawned ?? `scenery (${c.skippedAs})`}`, () => {
      const world = makeWorld({ templates: [{ id: `t${i}`, kinds: c.kinds, components: [] }] });
      const map = { ...flat(10, 10), placements: [{ template: `t${i}`, pos: { x: 5, y: 5, z: 0 }, yaw: 0, owner: null }] };
      const r = spawnMapObjects(world, map);
      if (c.spawned === null) {
        expect(r.created).toEqual([]);
        expect(r.skipped).toEqual({ [c.skippedAs as string]: 1 });
      } else {
        expect(r.created).toHaveLength(1);
        expect(r.byKind).toEqual({ [c.spawned]: 1 });
      }
    });
  });
});
