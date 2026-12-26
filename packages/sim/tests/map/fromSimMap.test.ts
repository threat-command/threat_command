// gen.sim-map/0: the validator in @threat-command/packs/sim and the builder in @threat-command/sim (docs/formats/sim-map.md).

import { validateSimMap } from '@threat-command/packs/sim';
import { describe, expect, it } from 'vitest';
import { fromSimMap } from '../../src/map/fromSimMap';
import { cliffWall } from '../../src/map/synthetic';

const base = { schema: 'gen.sim-map/0', id: 'fx.map' } as const;

describe('validateSimMap', () => {
  it('accepts one valid file per recipe kind', () => {
    const files = [
      { ...base, recipe: { kind: 'flat', cells: [8, 6], height: 2 } },
      { ...base, recipe: { kind: 'heightField', samples: [2, 2], heights: [0, 1, 2, 3] } },
      { ...base, recipe: { kind: 'ridge', cells: [8, 6], base: 0, height: 50, width: 40, from: [0, 30], to: [80, 30] } },
      { ...base, recipe: { kind: 'cliffWall', cells: [8, 6], height: 20, x: 40, gapFrom: 10, gapTo: 30 } },
      { ...base, recipe: { kind: 'pool', cells: [8, 6], base: 0, polygon: [[0, 0], [10, 0], [10, 10]], height: 4 } },
    ];
    for (const f of files) expect(validateSimMap(f).errors).toEqual([]);
  });

  it('reports each problem with the path to it', () => {
    const bad = validateSimMap({
      schema: 'gen.sim-map/9',
      id: '',
      recipe: { kind: 'heightField', samples: [2, 2], heights: [0, 1, 2] },
      placements: [{ template: 'x', pos: [1, 2], yawDeg: 'a', owner: 3 }],
      waypoints: [{ name: '', pos: [0, 0, 0] }],
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors.map((e) => e.path).sort()).toEqual([
      'id', 'placements[0].owner', 'placements[0].pos', 'placements[0].yawDeg', 'recipe.heights', 'schema', 'waypoints[0].name',
    ]);
  });

  it('rejects unknown recipe kinds, bad sizes and a gap that ends before it starts', () => {
    expect(validateSimMap({ ...base, recipe: { kind: 'volcano' } }).errors[0]?.path).toBe('recipe.kind');
    expect(validateSimMap({ ...base, recipe: { kind: 'flat', cells: [0, 5], height: 0 } }).errors[0]?.path).toBe('recipe.cells');
    expect(validateSimMap({ ...base, recipe: { kind: 'cliffWall', cells: [8, 6], height: 20, x: 40, gapFrom: 30, gapTo: 10 } }).errors[0]?.path).toBe('recipe.gapTo');
  });
});

describe('fromSimMap', () => {
  it('builds the same wall as the builder it serialises', () => {
    const fromFile = fromSimMap({ ...base, recipe: { kind: 'cliffWall', cells: [40, 30], height: 20, x: 200, gapFrom: 100, gapTo: 160 } });
    const direct = cliffWall({ cells: [40, 30], height: 20, x: 200, gapFrom: 100, gapTo: 160 });
    for (let j = 0; j <= 30; j++) for (let i = 0; i <= 40; i++) expect(fromFile.height(i, j)).toBe(direct.height(i, j));
    expect(fromFile.id).toBe('fx.map');
  });

  it('reads a raw height field row by row', () => {
    const m = fromSimMap({ ...base, recipe: { kind: 'heightField', samples: [3, 2], heights: [1, 2, 3, 4, 5, 6] } });
    expect([m.height(0, 0), m.height(2, 0), m.height(0, 1), m.height(2, 1)]).toEqual([1, 3, 4, 6]);
  });

  it('converts placement yaw from degrees to radians and keeps waypoints', () => {
    const m = fromSimMap({
      ...base,
      recipe: { kind: 'flat', cells: [8, 6], height: 0 },
      placements: [{ template: 'fx.tank', pos: [10, 20, 0], yawDeg: 90, owner: 'p1' }, { template: 'fx.rock', pos: [0, 0, 0], yawDeg: 0, owner: null }],
      waypoints: [{ name: 'player1Start', pos: [5, 5, 0] }],
    });
    expect(m.placements[0]?.yaw).toBeCloseTo(Math.PI / 2, 12);
    expect(m.placements[0]?.owner).toBe('p1');
    expect(m.placements[1]?.owner).toBeNull();
    expect(m.waypoints).toEqual([{ name: 'player1Start', pos: { x: 5, y: 5, z: 0 } }]);
  });

  it('throws with every validation problem for an invalid file', () => {
    expect(() => fromSimMap({ schema: 'nope' })).toThrow(/invalid gen.sim-map\/0: schema:.*id:.*recipe/);
  });
});
