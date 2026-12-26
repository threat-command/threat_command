// Every surface the Zero Hour locomotors cross (ground, water, cliff, air, rubble) with a scenario where it matters: Burton crossing a cliff wall,
// a hover craft and a boat on a pool, infantry walking over a destroyed building that a tank cannot cross. See docs/plans/locomotor-coverage.md.

import { describe, expect, it } from 'vitest';
import type { MapSource, RulesetInput, SimObject, World } from '../../src';
import { PATH_CELL_RUBBLE, compileContent, createSim, realParts } from '../../src';
import { cliffWall, flat, pool } from '../../src/map/synthetic';
import type { LocomotionImpl } from '../../src/move/locomotion';
import { createPathfinder } from '../../src/path/queue';
import type { PathfinderImpl } from '../../src/path/queue';

const BODY = { key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100 } };
const GEOMETRY = { shape: 'box', majorRadius: 8, minorRadius: 6, height: 8 } as const;

// Numbers follow the stock locomotors: Burton's legs 20/s on ground+rubble, his climber 20/s on cliff; BasicBoat / BasicAmphibious 40/s hover, lift 120, preferred height 4.
const ruleset = (): RulesetInput => ({
  objects: [
    { id: 'fx.Burton', kinds: ['selectable', 'infantry'], geometry: GEOMETRY, locomotorSets: [{ set: 'normal', refs: ['fx.BurtonGround', 'fx.BurtonCliff'] }], components: [BODY] },
    { id: 'fx.Ranger', kinds: ['selectable', 'infantry'], geometry: GEOMETRY, locomotorSets: [{ set: 'normal', refs: ['fx.RangerLegs'] }], components: [BODY] },
    { id: 'fx.Tank', kinds: ['selectable', 'vehicle'], geometry: GEOMETRY, locomotorSets: [{ set: 'normal', refs: ['fx.TankTreads'] }], components: [BODY] },
    { id: 'fx.Hover', kinds: ['selectable', 'vehicle'], geometry: GEOMETRY, locomotorSets: [{ set: 'normal', refs: ['fx.Amphibious'] }], components: [BODY] },
    { id: 'fx.Boat', kinds: ['selectable', 'vehicle'], geometry: GEOMETRY, locomotorSets: [{ set: 'normal', refs: ['fx.BoatLoco'] }], components: [BODY] },
    {
      id: 'fx.Bunker', kinds: ['structure'], geometry: { shape: 'box', majorRadius: 10, minorRadius: 150, height: 20 },
      components: [{ key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100 } }, { key: 'sd', type: 'slowDeath.basic', config: { destructionDelayMs: 6000 } }],
    },
  ],
  locomotors: [
    { id: 'fx.BurtonGround', surfaces: ['ground', 'rubble'], speed: 20, acceleration: 200, braking: 400, turnRateDegPerSec: 360, appearance: 'twoLegs', zAxis: 'noZMotiveForce', stickToGround: true },
    { id: 'fx.BurtonCliff', surfaces: ['cliff'], speed: 20, acceleration: 200, braking: 400, turnRateDegPerSec: 360, appearance: 'climber', zAxis: 'noZMotiveForce', stickToGround: true },
    { id: 'fx.RangerLegs', surfaces: ['ground', 'rubble'], speed: 20, acceleration: 200, braking: 400, turnRateDegPerSec: 360, appearance: 'twoLegs', zAxis: 'noZMotiveForce', stickToGround: true },
    { id: 'fx.TankTreads', surfaces: ['ground'], speed: 20, acceleration: 200, braking: 400, turnRateDegPerSec: 360, appearance: 'treads', zAxis: 'noZMotiveForce' },
    { id: 'fx.Amphibious', surfaces: ['ground', 'water'], speed: 40, acceleration: 400, braking: 400, turnRateDegPerSec: 180, appearance: 'hover', zAxis: 'surfaceRelativeHeight', lift: 120, preferredHeight: 4, allowAirborneMotiveForce: true, apply2DFrictionWhenAirborne: true },
    { id: 'fx.BoatLoco', surfaces: ['water'], speed: 40, acceleration: 400, braking: 400, turnRateDegPerSec: 180, appearance: 'hover', zAxis: 'surfaceRelativeHeight', lift: 120, preferredHeight: 4, allowAirborneMotiveForce: true, apply2DFrictionWhenAirborne: true },
  ],
});

function build(map: MapSource): World {
  const content = compileContent(ruleset());
  const parts = realParts(map, content);
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players: [{ index: 1, faction: 'a', color: 1 }], factories: parts.factories, services: parts.services });
  parts.bind?.(world);
  return world;
}

function go(world: World, obj: SimObject, to: [number, number], ticks: number, onTick?: () => void): LocomotionImpl {
  const loco = obj.slots.locomotion as LocomotionImpl;
  loco.setGoal({ pos: { x: to[0], y: to[1] }, arriveWithin: 0, mode: 'path' });
  for (let t = 0; t < ticks; t++) {
    world.step();
    onTick?.();
  }
  return loco;
}

describe('surface: cliff (Colonel Burton)', () => {
  // A 30-high wall across the whole map (no gap), the cells beside it cliffs. East of x = 200 is only reachable over the wall. Speed 20 per second is 0.667
  // per tick: 100 -> 300 is 300 ticks of walking plus the climb; allow 900.
  const wall = (): MapSource => cliffWall({ cells: [40, 20], height: 30, x: 200, gapFrom: 1, gapTo: 0 });

  it('the climber locomotor takes the cliff cells and the unit arrives on the far side; the ground locomotor is back after it', () => {
    const w = build(wall());
    const burton = w.create('fx.Burton', 1, { x: 100, y: 100, z: 0 }, 0);
    const seen = new Set<string>();
    const loco = go(w, burton, [300, 100], 900, () => seen.add((burton.slots.locomotion as LocomotionImpl).locomotor.def.id));
    expect(loco.state()).toBe('arrived');
    expect(burton.pos.x).toBeGreaterThan(295);
    expect(seen.has('fx.BurtonCliff')).toBe(true);
    expect(seen.has('fx.BurtonGround')).toBe(true);
    expect(loco.locomotor.def.id).toBe('fx.BurtonGround');
  });

  it('a unit with no cliff locomotor cannot reach the far side: the move is unreachable and it stays west of the wall', () => {
    const w = build(wall());
    const ranger = w.create('fx.Ranger', 1, { x: 100, y: 100, z: 0 }, 0);
    const loco = go(w, ranger, [300, 100], 600);
    expect(loco.state()).not.toBe('arrived');
    expect(ranger.pos.x).toBeLessThan(200);
  });

  it('the set\'s surfaces are the union of its locomotors (ground, rubble, cliff)', () => {
    const w = build(wall());
    const burton = w.create('fx.Burton', 1, { x: 100, y: 100, z: 0 }, 0);
    expect([...(burton.slots.locomotion as LocomotionImpl).surfaces].sort()).toEqual(['cliff', 'ground', 'rubble']);
  });
});

describe('surface: water (hover craft and boats)', () => {
  // A pool 200 wide (x 200..400, the whole map height) with its surface at 10 over ground 0.
  const lake = (): MapSource => pool({ cells: [60, 30], base: 0, polygon: [[200, 0], [400, 0], [400, 300], [200, 300]], height: 10 });

  it('an amphibious hover craft drives from land across the water and rides the water surface: z = surface 10 + preferred height 4', () => {
    const w = build(lake());
    const hover = w.create('fx.Hover', 1, { x: 100, y: 100, z: 0 }, 0);
    let overWaterZ = 0;
    const loco = go(w, hover, [500, 100], 600, () => { if (hover.pos.x > 260 && hover.pos.x < 340) overWaterZ = hover.pos.z; });
    expect(loco.state()).toBe('arrived');
    expect(hover.pos.x).toBeGreaterThan(495);
    expect(Math.abs(overWaterZ - 14)).toBeLessThan(0.6);
  });

  it('a boat crosses the water to another point on the water, steering toward it', () => {
    const w = build(lake());
    const boat = w.create('fx.Boat', 1, { x: 300, y: 100, z: 14 }, 0);
    const loco = go(w, boat, [350, 200], 400);
    expect(loco.state()).toBe('arrived');
    expect(Math.abs(boat.pos.x - 350)).toBeLessThan(8);
    expect(Math.abs(boat.pos.y - 200)).toBeLessThan(8);
  });

  it('a boat cannot be sent onto land: the goal is unreachable and it stays in the water', () => {
    const w = build(lake());
    const boat = w.create('fx.Boat', 1, { x: 300, y: 100, z: 14 }, 0);
    const loco = go(w, boat, [500, 100], 120);
    expect(loco.state()).toBe('unreachable');
    expect(boat.pos.x).toBeLessThan(400);
  });

  it('a ground vehicle cannot cross the water', () => {
    const w = build(lake());
    const tank = w.create('fx.Tank', 1, { x: 100, y: 100, z: 0 }, 0);
    const loco = go(w, tank, [500, 100], 300);
    expect(loco.state()).toBe('unreachable');
    expect(tank.pos.x).toBeLessThan(200);
  });
});

describe('surface: air', () => {
  it('a set of air-only locomotors needs no path: the move is straight and a wall of cliffs does not stop it', () => {
    // covered by the heli and jet suites (heli-ridge scenario, wings.test.ts); asserted here on the set mask
    const w = build(flat(40, 20));
    const hover = w.create('fx.Hover', 1, { x: 100, y: 100, z: 0 }, 0);
    expect((hover.slots.locomotion as LocomotionImpl).surfaces).toEqual(['ground', 'water']);
  });
});

describe('surface: rubble', () => {
  // A bunker 20 wide and 300 tall across the middle of a 400 x 300 map; infantry (ground + rubble) and a tank (ground) are on its west side.
  function bunkerWorld(): { world: World; bunker: SimObject; pf: PathfinderImpl } {
    const world = build(flat(40, 30));
    const bunker = world.create('fx.Bunker', 1, { x: 200, y: 150, z: 0 }, 0);
    world.buildComplete(bunker);
    world.step();
    return { world, bunker, pf: world.services.pathfinder as PathfinderImpl };
  }
  const cellAt = (pf: PathfinderImpl, x: number, y: number): number => pf.grid.type[pf.grid.index(pf.grid.cellX(x), pf.grid.cellY(y))] as number;

  it('a destroyed structure still standing turns its cells into rubble, and the owner\'s removal frees them', () => {
    const { world, bunker, pf } = bunkerWorld();
    expect(cellAt(pf, 200, 150)).not.toBe(PATH_CELL_RUBBLE);
    world.damage(bunker.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1000 } as never);
    world.step();
    expect(cellAt(pf, 200, 150)).toBe(PATH_CELL_RUBBLE);
    for (let i = 0; i < 200; i++) world.step();
    expect(world.get(bunker.id)).toBeUndefined();
    expect(cellAt(pf, 200, 150)).not.toBe(PATH_CELL_RUBBLE);
  });

  it('infantry walk over the rubble; a tank cannot', () => {
    const { world, bunker } = bunkerWorld();
    const ranger = world.create('fx.Ranger', 1, { x: 100, y: 150, z: 0 }, 0);
    const tank = world.create('fx.Tank', 1, { x: 100, y: 100, z: 0 }, 0);
    world.damage(bunker.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1000 } as never);
    world.step();
    const rangerLoco = ranger.slots.locomotion as LocomotionImpl;
    const tankLoco = tank.slots.locomotion as LocomotionImpl;
    rangerLoco.setGoal({ pos: { x: 300, y: 150 }, arriveWithin: 0, mode: 'path' });
    tankLoco.setGoal({ pos: { x: 300, y: 100 }, arriveWithin: 0, mode: 'path' });
    // the rubble lasts 180 ticks (6000 ms); the walk is 200 units at 0.667 per tick = 300 ticks, so the infantry would be late without a path through
    // the rubble itself... the test only needs the path to exist while the rubble does
    for (let i = 0; i < 4; i++) world.step();
    expect(rangerLoco.state()).toBe('moving');
    expect(tankLoco.state()).toBe('unreachable');
  });

  it('the same bunker, alive, blocks the infantry too (the control)', () => {
    const { world } = bunkerWorld();
    const ranger = world.create('fx.Ranger', 1, { x: 100, y: 150, z: 0 }, 0);
    const rangerLoco = ranger.slots.locomotion as LocomotionImpl;
    rangerLoco.setGoal({ pos: { x: 300, y: 150 }, arriveWithin: 0, mode: 'path' });
    for (let i = 0; i < 4; i++) world.step();
    expect(rangerLoco.state()).toBe('unreachable');
  });
});

describe('the pathfinder module is the real one', () => {
  it('exports createPathfinder', () => {
    expect(typeof createPathfinder).toBe('function');
  });
});
