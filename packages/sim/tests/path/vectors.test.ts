// Runs the JSON vectors (tests/vectors/pathfinder.json, kinematics.json): the data a port of the engine runs
// against. The inline tests next to them show the derivations; this file proves the JSON still says the same.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { flat } from '../../src/map/synthetic';
import { classifyCells } from '../../src/path/classify';
import { debugGridOf, renderGrid } from '../../src/path/debug';
import { PathGrid } from '../../src/path/grid';
import { HELI, TREADS, kinematics } from '../fixtures/move';
import { asciiCells, asciiGrid, searchEnv, searchParams, solve } from '../fixtures/move';

const read = (n: string) => JSON.parse(readFileSync(new URL(`../vectors/${n}`, import.meta.url), 'utf8'));
const pf = read('pathfinder.json') as {
  classify: { name: string; input: string[]; expect: string[] }[];
  astar: { name: string; grid: string[]; start: [number, number]; goal: [number, number]; cells: [number, number][]; cost: number; status?: string; tunneling?: boolean }[];
};
const kin = read('kinematics.json');

describe('pathfinder vectors', () => {
  it('has the vectors it should', () => {
    expect(pf.classify.length).toBe(3);
    expect(pf.astar.length).toBe(7);
  });

  it.each(pf.classify)('classify: $name', (v) => {
    const src = asciiCells(v.input);
    const grid = new PathGrid(flat(src.cols, src.rows));
    classifyCells(grid, src);
    expect(renderGrid(debugGridOf(grid))).toEqual(v.expect);
  });

  it.each(pf.astar)('astar: $name', (v) => {
    const g = asciiGrid(v.grid);
    const r = solve(g, searchEnv(g), searchParams(g, v.start, v.goal, v.tunneling === true ? { tunneling: true } : {}));
    expect(r.status).toBe(v.status ?? 'found');
    if (v.status === undefined) {
      expect(r.cells).toEqual(v.cells);
      expect(r.cost).toBe(v.cost);
    }
  });
});

describe('kinematics vectors', () => {
  it('falls and lands', () => {
    const k = kinematics(TREADS, { z: kin.fall.startZ });
    const z: number[] = [];
    for (let i = 0; i < 20; i++) {
      k.world.step();
      z.push(k.obj.pos.z);
    }
    expect(z[0]).toBeCloseTo(kin.fall.z['1'], 9);
    expect(z[2]).toBeCloseTo(kin.fall.z['3'], 9);
    expect(z.findIndex((v) => v === 0) + 1).toBe(kin.fall.landsOnTick);
  });

  it('slows under forward friction', () => {
    const k = kinematics(TREADS);
    k.physics.velocity.x = 3;
    for (let i = 1; i <= 10; i++) {
      k.world.step();
      const want = kin.friction.afterTicks[String(i)];
      if (want !== undefined) expect(k.obj.pos.x - 100).toBeCloseTo(want, 5);
    }
  });

  it('accelerates a tank from rest', () => {
    const k = kinematics(TREADS);
    const vel: number[] = [];
    for (let i = 1; i <= 8; i++) {
      k.drive({ x: 5000, y: 100 }, 4900, 99);
      vel.push(+k.physics.velocity.x.toFixed(9));
      const want = kin.treadsFromRest.distances[String(i)];
      if (want !== undefined) expect(k.obj.pos.x - 100).toBeCloseTo(want, 9);
    }
    expect(vel).toEqual(kin.treadsFromRest.speeds);
  });

  it('turns before it drives', () => {
    const k = kinematics(TREADS);
    for (let i = 0; i < 4; i++) k.drive({ x: 100, y: 5000 }, 4900, 99);
    expect(k.obj.yaw).toBeCloseTo(kin.treadsTurnInPlace.yawAfter4, 9);
    k.drive({ x: 100, y: 5000 }, 4900, 99);
    expect(Math.hypot(k.physics.velocity.x, k.physics.velocity.y)).toBeCloseTo(kin.treadsTurnInPlace.speedOnCall5, 5);
  });

  it('keeps the helicopter test locomotor lift above gravity', () => {
    expect(HELI.lift).toBeGreaterThan(-kin.gravity);
  });
});
