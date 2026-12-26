// A 2050 walker whose centre has slipped into the corner of a pond (a smoothed route cuts the corner between two clear nodes) goes on along its path. It used to stand there for ever:
// `backOntoTerrain` pushed it back to the nearest dry cell, which was behind it, every tick (a Cipher stood on a lake shore for 9 minutes, seed 3 v Fray, FI-6).
// Layout: a 60 x 60 cell map whose one pond is the 2 x 2 cells under world x 290..310, y 300..320. The unit starts dry at (325, 325), is ordered to a far point, and after 8 ticks is placed
// in the pond's cells (what momentum does). Each case here is one of the 59 of a 392-case sweep that stood still for the 500 ticks on the old code; all arrive on the new.
import { describe, expect, it } from 'vitest';
import { pool } from '../../src/map/synthetic';
import { createHashWriter, PATH_CELL_CLEAR, PATH_CELL_WATER } from '../../src';
import type { SimObject } from '../../src';
import { LEGS, locoOf, locomotor, mover, moveWorld, order, runTicks, spawn, spec, wall } from '../fixtures/move';
import type { MoveWorld, TemplateSpec } from '../fixtures/move';

const POND = [[300, 310], [310, 310], [310, 320], [300, 320]] as const;
const WRECK = wall('wreck', { shape: 'sphere', majorRadius: 6, minorRadius: 6, height: 4 });
const WALKER = mover('u2050.walker', LEGS);

const pondWorld = (template: TemplateSpec = WALKER) => moveWorld({
  map: pool({ cells: [60, 60], base: 0, polygon: POND as never, height: 10 }),
  templates: [template, WRECK],
});

function beginClip(template = WALKER, desiredSpeed?: number) {
  const m = pondWorld(template);
  const u = spawn(m.world, template.id, 1, 325, 325);
  m.world.step();
  const loco = locoOf(u);
  loco.setGoal({ pos: { x: 340, y: 250 }, mode: 'path', arriveWithin: 1, ...(desiredSpeed === undefined ? {} : { desiredSpeed }) });
  runTicks(m.world, 8, undefined);
  u.pos.x = 291;
  u.pos.y = 313;
  expect(loco.state()).toBe('moving');
  expect(surfaceAt(m.pf, u)).toBe(PATH_CELL_WATER);
  return { ...m, u, loco };
}

function surfaceAt({ grid }: MoveWorld['pf'], { pos }: SimObject) {
  return grid.type[grid.index(grid.cellX(pos.x), grid.cellY(pos.y))];
}

function locomotionHash(u: SimObject) {
  const hash = createHashWriter();
  u.components.find((c) => c.type === 'locomotion')!.writeHash(hash);
  return hash.digest();
}

function slipIn(template: string, slip: [number, number], goal: [number, number]) {
  const map = pool({ cells: [60, 60], base: 0, polygon: POND as never, height: 10 });
  const m = moveWorld({ map, templates: [mover(template, LEGS)] });
  const u = spawn(m.world, template, 1, 325, 325);
  m.world.step();
  order(u, goal[0], goal[1]);
  runTicks(m.world, 8, undefined);
  u.pos.x = slip[0];
  u.pos.y = slip[1];
  const g = m.pf.grid;
  const wet = g.type[g.index(g.cellX(slip[0]), g.cellY(slip[1]))];
  runTicks(m.world, 500, undefined);
  return { u, wet, loco: locoOf(u) };
}

describe('a 2050 walker in the corner of a pond', () => {
  it.each([
    { slip: [291, 313] as [number, number], goal: [340, 250] as [number, number] },
    { slip: [294, 304] as [number, number], goal: [340, 340] as [number, number] },
    { slip: [291, 319] as [number, number], goal: [330, 200] as [number, number] },
  ])('placed at $slip it walks on to $goal', ({ slip, goal }) => {
    const r = slipIn('u2050.walker', slip, goal);
    expect(r.wet, 'the slip point is a water cell').toBe(1);
    expect(r.loco.state()).toBe('arrived');
    expect(Math.hypot(r.u.pos.x - goal[0], r.u.pos.y - goal[1])).toBeLessThan(12);
  });

  it('reaches the same goal when a new obstacle crosses its route during the water clip', () => {
    const { world, pf, u, loco } = beginClip();
    const goal = loco.goalPos();
    const wreck = spawn(world, 'wreck', 2, 325, 285);
    expect(pf.isObstacleCell(32, 28)).toBe(true);
    runTicks(world, 500, () => expect(Math.hypot(u.pos.x - wreck.pos.x, u.pos.y - wreck.pos.y)).toBeGreaterThan(6));
    expect(loco.state()).toBe('arrived');
    expect(loco.goalPos()).toEqual(goal);
    expect(Math.hypot(u.pos.x - 340, u.pos.y - 250)).toBeLessThan(12);
  });

  it('replans an attack route immediately when a new obstacle crosses it during the water clip', () => {
    const { world, pf } = pondWorld();
    const u = spawn(world, WALKER.id, 1, 325, 325);
    const target = spawn(world, 'wreck', 2, 240, 313);
    world.step();
    const loco = locoOf(u);
    loco.setGoal({ pos: target.pos, mode: 'path', arriveWithin: 35, attackTarget: target.id });
    runTicks(world, 8);
    u.pos.x = 291;
    u.pos.y = 313;
    expect(loco.state()).toBe('moving');
    expect(surfaceAt(pf, u)).toBe(PATH_CELL_WATER);

    spawn(world, 'wreck', 2, 305, 335);
    expect(pf.isObstacleCell(30, 33)).toBe(true);
    expect(loco.state()).toBe('waitingForPath');
    expect(loco.currentPath()).toBeNull();
    expect(pf.queued).toBe(1);
    expect(loco).toHaveProperty('$state.obstacleRepathDeadline', undefined);

    runTicks(world, 2);
    expect(loco.state()).toBe('moving');
    expect(loco.goalUnreachable).toBe(false);
    const end = loco.path().at(-1)!;
    expect(Math.hypot(end.x - target.pos.x, end.y - target.pos.y)).toBeLessThanOrEqual(35);
  });

  it('round-trips the active deferral through the world checkpoint codec', () => {
    const { world, pf, u, loco } = beginClip();
    const goal = loco.goalPos();
    const path = loco.currentPath();
    const hash = locomotionHash(u);
    spawn(world, 'wreck', 2, 325, 285);
    expect(loco.currentPath()).toBe(path);
    expect(loco.goalPos()).toEqual(goal);
    expect(locomotionHash(u)).not.toBe(hash); // only the active deadline changed on the mover
    expect(pf.queued).toBe(0);

    const restored = pondWorld();
    const checkpoint = JSON.parse(JSON.stringify(world.checkpoint()));
    restored.world.restore(checkpoint);
    expect(restored.world.hash()).toBe(world.hash());
    const copy = restored.world.get(u.id)!;
    expect(locoOf(copy).goalPos()).toEqual(goal);
    expect(restored.pf.isObstacleCell(32, 28)).toBe(true);

    let requested = 0;
    for (let i = 0; i < 500; i++) {
      world.step();
      restored.world.step();
      expect(restored.world.hash()).toBe(world.hash());
      if (loco.state() === 'waitingForPath') {
        requested++;
        expect(surfaceAt(pf, u)).toBe(PATH_CELL_CLEAR);
        expect(loco.goalPos()).toEqual(goal);
      }
    }
    expect(requested).toBe(1);
    expect(loco.state()).toBe('arrived');
    expect(locoOf(copy).state()).toBe('arrived');
    expect(loco.goalPos()).toEqual(goal);
  });

  it('fails at the original deadline when the walker cannot leave the clip', () => {
    const { world, pf, u, loco } = beginClip(WALKER, 0); // no headway even though the goal is active
    spawn(world, 'wreck', 2, 325, 285);
    runTicks(world, 30, undefined);
    const beforeRepeat = locomotionHash(u);
    spawn(world, 'wreck', 2, 345, 300);
    expect(pf.isObstacleCell(34, 30)).toBe(true);
    expect(locomotionHash(u)).toBe(beforeRepeat);
    runTicks(world, 29, undefined);
    expect(surfaceAt(pf, u)).toBe(PATH_CELL_WATER);
    expect(loco.state()).toBe('moving');
    world.step();
    expect(loco.state()).toBe('unreachable');
    expect(loco.currentPath()).toBeNull();
    expect(pf.queued).toBe(0);
  });

  it.each(['cancel', 'new goal', 'death'] as const)('clears the deferral on %s', (action) => {
    const active = beginClip();
    const control = beginClip();
    spawn(active.world, 'wreck', 2, 325, 285);
    expect(locomotionHash(active.u)).not.toBe(locomotionHash(control.u));
    for (const { world, u, loco } of [active, control]) {
      if (action === 'new goal') loco.setGoal({ pos: { x: 250, y: 350 }, mode: 'direct', arriveWithin: 1 });
      else if (action === 'cancel') loco.clearGoal();
      else world.kill(u.id, { killer: null, damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1, weapon: null } });
    }
    expect(locomotionHash(active.u)).toBe(locomotionHash(control.u));
  });

  it('keeps bridge-closure invalidation immediate, even during an obstacle deferral', () => {
    const { world, pf, loco } = beginClip();
    spawn(world, 'wreck', 2, 325, 285);
    expect(loco.state()).toBe('moving');
    pf.invalidateRoutes((x, y) => x > 315 && y > 270 && y < 310); // the entry point used by bridge closure
    expect(loco.state()).toBe('waitingForPath');
    expect(loco.currentPath()).toBeNull();
  });

  it('keeps obstacle invalidation immediate when a second locomotor supports water', () => {
    const amphibious = {
      ...WALKER,
      components: [spec('physics'), spec('locomotion', { locomotors: [LEGS, locomotor({ id: 'fx.hover', appearance: 'hover', surfaces: ['water'] })] }), spec('test.moveAi')],
    };
    const { world, loco } = beginClip(amphibious);
    expect(loco.locomotor.surfaces).toEqual(['ground']); // chooseLocomotor has not run since the slip
    spawn(world, 'wreck', 2, 325, 285);
    expect(loco.state()).toBe('waitingForPath');
    expect(loco.currentPath()).toBeNull();
  });

  it('a unit that is not a 2050 one keeps the old push (Zero Hour hashes are part of the contract)', () => {
    const r = slipIn('zh.walker', [291, 313], [340, 250]);
    expect(r.loco.state()).not.toBe('arrived');
  });
});
