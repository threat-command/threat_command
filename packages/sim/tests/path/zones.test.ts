// Connectivity zones (plan 7.2): which cells a mover with a given set of surfaces can ever get between.

import { describe, expect, it } from 'vitest';
import { SURFACE_AIR, SURFACE_CLIFF, SURFACE_GROUND, SURFACE_WATER } from '../../src/path/grid';
import { Zones } from '../../src/path/zones';
import { asciiGrid } from '../fixtures/move';

describe('zones', () => {
  const wall = asciiGrid(['..#..', '..#..', '..#..']);
  const zWall = new Zones(wall);
  const left = wall.index(0, 1);
  const right = wall.index(4, 1);
  const onWall = wall.index(2, 1);

  it('counts one base zone per connected region of one cell type', () => {
    expect(zWall.baseZoneCount).toBe(3);
  });

  it('keeps a ground mover on its side of a cliff wall', () => {
    expect(zWall.reachable(SURFACE_GROUND, left, right)).toBe(false);
    expect(zWall.reachable(SURFACE_GROUND, left, wall.index(1, 0))).toBe(true);
  });

  it('lets a cliff-capable ground mover cross it, and stand on it', () => {
    expect(zWall.reachable(SURFACE_GROUND | SURFACE_CLIFF, left, right)).toBe(true);
    expect(zWall.reachable(SURFACE_GROUND | SURFACE_CLIFF, left, onWall)).toBe(true);
    expect(zWall.reachable(SURFACE_GROUND, left, onWall)).toBe(false);
  });

  it('does not let water-capability help across a cliff', () => {
    expect(zWall.reachable(SURFACE_GROUND | SURFACE_WATER, left, right)).toBe(false);
  });

  it('treats water as a barrier for ground movers and as passable for amphibious ones', () => {
    const river = asciiGrid(['..~..', '..~..', '..~..']);
    const z = new Zones(river);
    expect(z.reachable(SURFACE_GROUND, river.index(0, 1), river.index(4, 1))).toBe(false);
    expect(z.reachable(SURFACE_GROUND | SURFACE_WATER, river.index(0, 1), river.index(4, 1))).toBe(true);
    expect(z.reachable(SURFACE_WATER, river.index(0, 1), river.index(4, 1))).toBe(false);
  });

  it('puts air movers, and movers that cross ground, water and cliff, in one zone', () => {
    expect(zWall.reachable(SURFACE_AIR, left, right)).toBe(true);
    expect(zWall.reachable(SURFACE_GROUND | SURFACE_WATER | SURFACE_CLIFF, left, right)).toBe(true);
  });

  // A walled-in courtyard: (2,2) is clear but ringed by obstacle cells.
  describe('buildings', () => {
    const yard = asciiGrid(['.....', '.XXX.', '.X.X.', '.XXX.', '.....']);
    const z = new Zones(yard);
    const inside = yard.index(2, 2);
    const outside = yard.index(0, 0);

    it('cuts the courtyard off from the outside for a ground mover', () => {
      expect(z.reachable(SURFACE_GROUND, outside, inside)).toBe(false);
    });

    it('lets the terrain view ignore the building (a unit leaving or entering one)', () => {
      expect(z.reachable(SURFACE_GROUND, outside, inside, true)).toBe(true);
    });
  });

  it('recomputes lazily after the grid changes', () => {
    const g = asciiGrid(['..#..']);
    const z = new Zones(g);
    expect(z.reachable(SURFACE_GROUND, g.index(0, 0), g.index(4, 0))).toBe(false);
    g.type[g.index(2, 0)] = 0; // the cliff cell becomes clear (a destroyed obstacle, say)
    expect(z.reachable(SURFACE_GROUND, g.index(0, 0), g.index(4, 0))).toBe(false); // stale until told
    z.markDirty();
    expect(z.dirty).toBe(true);
    expect(z.reachable(SURFACE_GROUND, g.index(0, 0), g.index(4, 0))).toBe(true);
    expect(z.dirty).toBe(false);
  });
});
