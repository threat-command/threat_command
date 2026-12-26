// Fixtures for movement and pathfinding tests (WP-B). Synthetic only: tank-like locomotors with literal per-tick
// numbers, templates built in code, a movement-only AI stand-in. Nothing here comes from Zero Hour data.

import type { SimComponentSpec } from '@threat-command/packs/sim';
import { DEFAULT_GAME_DATA, EMPTY_ECONOMY_CONTENT, TEMPLATE_ECONOMY_DEFAULTS, createWorld } from '../../src';
import type { AiGoal, AiSlot, Component, ComponentFactory, Geometry, Layer, MapSource, SimContent, SimObject, TemplateDef, Vec2, World } from '../../src';
import { createTerrain } from '../../src/map/terrain';
import type { TerrainQueries } from '../../src/map/terrain';
import type { LocomotorDef } from '../../src/move/locomotor';
import { locomotionFactory } from '../../src/move/locomotion';
import type { LocomotionImpl } from '../../src/move/locomotion';
import { physicsFactory } from '../../src/move/physics';
import { pathObstacleFactory } from '../../src/path/obstacle';
import { GamePath } from '../../src/path/path';
import { createPathfinder } from '../../src/path/queue';
import type { PathfinderImpl } from '../../src/path/queue';
import { PATH_CELL_CLEAR, PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE, PATH_CELL_WATER } from '../../src';
import { flat, heightField } from '../../src/map/synthetic';
import { AStar } from '../../src/path/astar';
import type { SearchEnv, SearchParams } from '../../src/path/astar';
import { Locomotor } from '../../src/move/locomotor';
import type { MoveEnv } from '../../src/move/locomotor';
import type { PhysicsImpl } from '../../src/move/physics';
import { PathGrid, SURFACE_GROUND } from '../../src/path/grid';
import { Zones } from '../../src/path/zones';
import { withState } from '../../src/persist/registry';

/** Bounding circle 17: a three-cell footprint centred on a cell, like a tank. */
export const TANK_GEOMETRY: Geometry = { shape: 'box', majorRadius: 15, minorRadius: 8, height: 10 };
/** One-cell footprint. */
export const INFANTRY_GEOMETRY: Geometry = { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 };
export const WALL_GEOMETRY: Geometry = { shape: 'box', majorRadius: 20, minorRadius: 10, height: 20 };
export const HELI_GEOMETRY: Geometry = { shape: 'box', majorRadius: 12, minorRadius: 6, height: 8 };

const BASE: LocomotorDef = {
  id: 'fx.base',
  surfaces: ['ground'],
  appearance: 'treads',
  zAxis: 'noZMotiveForce',
  maxSpeed: 3,
  maxSpeedDamaged: 3,
  minSpeed: 0,
  minTurnSpeed: 99999,
  maxTurnRate: 0.2,
  maxTurnRateDamaged: 0.2,
  acceleration: 0.5,
  accelerationDamaged: 0.5,
  braking: 1.5,
  lift: 0,
  liftDamaged: 0,
  preferredHeight: 0,
  preferredHeightDamping: 1,
  speedLimitZ: 999999,
  extra2DFriction: 0,
  closeEnoughDist: 1,
  turnPivotOffset: 0,
  stickToGround: false,
  canMoveBackward: false,
  apply2DFrictionWhenAirborne: false,
  allowAirborneMotiveForce: false,
  airborneTargetingHeight: Number.MAX_SAFE_INTEGER,
};

/** A locomotor with the fixture defaults (speed 3, acceleration 0.5, braking 1.5, turn rate 0.2 per tick). */
export function locomotor(over: Partial<LocomotorDef> = {}): LocomotorDef {
  return { ...BASE, ...over };
}

export const TREADS: LocomotorDef = locomotor({ id: 'fx.treads' });
export const WHEELS: LocomotorDef = locomotor({ id: 'fx.wheels', appearance: 'fourWheels', minTurnSpeed: 1 });
export const LEGS: LocomotorDef = locomotor({ id: 'fx.legs', appearance: 'twoLegs', maxSpeed: 1.5, maxSpeedDamaged: 1.5, braking: 0.5, acceleration: 0.25, stickToGround: true });
/** A helicopter: air only, hover appearance, lift above gravity, surface-relative height 100. */
export const HELI: LocomotorDef = locomotor({
  id: 'fx.heli',
  surfaces: ['air'],
  appearance: 'hover',
  zAxis: 'surfaceRelativeHeight',
  maxSpeed: 4,
  maxSpeedDamaged: 4,
  acceleration: 2,
  accelerationDamaged: 2,
  braking: 8,
  lift: 0.2,
  liftDamaged: 0.2,
  preferredHeight: 100,
  maxTurnRate: 0.1,
  maxTurnRateDamaged: 0.1,
  apply2DFrictionWhenAirborne: true,
  allowAirborneMotiveForce: true,
});

export interface TemplateSpec {
  id: string;
  kinds?: readonly string[];
  geometry?: Geometry;
  layer?: Layer;
  components: readonly SimComponentSpec[];
}

export function spec(type: string, config: unknown = {}): SimComponentSpec {
  return { type, key: type, config };
}

/** physics + locomotion + the movement AI stand-in, in that order. */
export function mover(id: string, loco: LocomotorDef, opts: { kinds?: readonly string[]; geometry?: Geometry; layer?: Layer; physics?: unknown } = {}): TemplateSpec {
  const t: TemplateSpec = {
    id,
    kinds: opts.kinds ?? ['vehicle'],
    geometry: opts.geometry ?? TANK_GEOMETRY,
    components: [spec('physics', opts.physics ?? {}), spec('locomotion', { locomotors: [loco] }), spec('test.moveAi')],
  };
  if (opts.layer !== undefined) t.layer = opts.layer;
  return t;
}

export function wall(id: string, geometry: Geometry = WALL_GEOMETRY): TemplateSpec {
  return { id, kinds: ['structure'], geometry, components: [spec('path.obstacle')] };
}

/** An ally that ignores "move out of the way" requests (it logs them). */
export function stubborn(id: string, loco: LocomotorDef): TemplateSpec {
  return {
    id,
    kinds: ['vehicle'],
    geometry: TANK_GEOMETRY,
    components: [spec('physics'), spec('locomotion', { locomotors: [loco] }), spec('test.moveAi', { stubborn: true })],
  };
}

export function makeMoveContent(templates: readonly TemplateSpec[]): SimContent {
  const defs: TemplateDef[] = templates.map((t, index) => ({
    ...TEMPLATE_ECONOMY_DEFAULTS,
    id: t.id,
    index,
    kinds: t.kinds ?? ['vehicle'],
    geometry: t.geometry ?? TANK_GEOMETRY,
    layer: t.layer ?? 'ground',
    components: t.components,
  }));
  // persist: immutable - the test content's lookup
  const byId = new Map(defs.map((d) => [d.id, d]));
  return { contentHash: '00000000', templates: defs, gameData: DEFAULT_GAME_DATA, template: (id) => byId.get(id), ...EMPTY_ECONOMY_CONTENT };
}

/** Movement-only AI stand-in: `moveTo` sets a locomotion goal; `moveOutOfTheWay` steps 40 units away from the mover. */
export function moveAiFactory(log: string[] = [], world: () => World = () => { throw new Error('no world'); }): ComponentFactory {
  return {
    type: 'test.moveAi',
    phase: 'normal',
    status: 'ported',
    create(obj: SimObject, config: unknown): Component {
      const stubbornAlly = (config as { stubborn?: boolean } | null)?.stubborn === true;
      const loco = (): LocomotionImpl => obj.slots.locomotion as LocomotionImpl;
      const st = {
        current: { kind: 'idle' } as AiGoal,
      };
      const ai: AiSlot = withState({
        stateName: () => loco().state(),
        goal: () => st.current,
        moveTo(to: Vec2) {
          st.current = { kind: 'move', to };
          loco().setGoal({ pos: to, mode: 'path', arriveWithin: 1 });
        },
        attackMove: () => {},
        attackObject: () => {},
        attackPosition: () => {},
        guardPosition: () => {},
        guardObject: () => {},
        stop() {
          st.current = { kind: 'idle' };
          loco().clearGoal();
        },
        moveOutOfTheWay(from: Vec2, how?: { to?: Vec2; guard?: boolean }) {
          log.push(`${obj.id}:moveOutOfTheWay`);
          if (how !== undefined) log.push(`${obj.id}:how:${how.to === undefined ? 'none' : `${Math.round(how.to.x)},${Math.round(how.to.y)}`}:${how.guard === true ? 'guard' : 'idle'}`); // only a 2050 pair sends it
          if (stubbornAlly) return;
          const dx = obj.pos.x - from.x;
          const dy = obj.pos.y - from.y;
          const len = Math.sqrt(dx * dx + dy * dy) || 1;
          // the mover's route, approximated by the line from it through this unit and 60 beyond
          const route = new GamePath();
          route.append(from.x, from.y, 0);
          route.append(obj.pos.x + (dx / len) * 60, obj.pos.y + (dy / len) * 60, 0);
          route.setNextOptimized(0, 1);
          const to = (obj.slots.locomotion as LocomotionImpl | undefined) !== undefined ? ((world().services.pathfinder as PathfinderImpl).moveAwayGoal(obj, route) ?? { x: obj.pos.x + (dx / len) * 40, y: obj.pos.y + (dy / len) * 40 }) : obj.pos;
          st.current = { kind: 'move', to };
          loco().setGoal({ pos: to, mode: 'path', arriveWithin: 1 });
        },
      }, st);
      obj.slots.ai = ai;
      return { type: 'test.moveAi', key: 'test.moveAi', writeHash: () => {} };
    },
  };
}

export interface MoveWorld {
  world: World;
  pf: PathfinderImpl;
  terrain: TerrainQueries;
  map: MapSource;
  aiLog: string[];
}

export interface MoveWorldOptions {
  map: MapSource;
  templates: readonly TemplateSpec[];
  cellBudget?: number;
  seed?: number;
}

/** A world with players 1 and 2 (enemies), physics, locomotion and the obstacle component registered. */
export function moveWorld(opts: MoveWorldOptions): MoveWorld {
  const terrain = createTerrain(opts.map);
  const pfOpts: Parameters<typeof createPathfinder>[0] = { map: opts.map, terrain };
  if (opts.cellBudget !== undefined) pfOpts.cellBudget = opts.cellBudget;
  const pf = createPathfinder(pfOpts);
  const aiLog: string[] = [];
  // persist: setup - the test world's own handle on itself, set once
  const worldRef: { w?: World } = {};
  const world = createWorld({
    seed: opts.seed ?? 1,
    content: makeMoveContent(opts.templates),
    map: opts.map,
    players: [
      { index: 1, faction: 'fx.A', color: 1, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'fx.B', color: 2 },
    ],
    factories: [physicsFactory, locomotionFactory, pathObstacleFactory, moveAiFactory(aiLog, () => worldRef.w as World)],
    services: { terrain, pathfinder: pf },
  });
  worldRef.w = world;
  pf.attach(world);
  return { world, pf, terrain, map: opts.map, aiLog };
}

export function spawn(w: World, template: string, owner: number, x: number, y: number, yaw = 0): SimObject {
  return w.create(template, owner, { x, y, z: w.services.terrain.heightAt(x, y) }, yaw);
}

/** Steps until `done()` is true or `max` ticks pass; returns the number of ticks stepped. */
export function runUntil(w: World, done: () => boolean, max: number): number {
  let n = 0;
  while (n < max && !done()) {
    w.step();
    n++;
  }
  return n;
}

export function runTicks(w: World, ticks: number, each?: (tick: number) => void): void {
  for (let i = 0; i < ticks; i++) {
    w.step();
    each?.(w.tick);
  }
}

export function locoOf(o: SimObject): LocomotionImpl {
  return o.slots.locomotion as LocomotionImpl;
}

export function dist(a: { pos: { x: number; y: number } }, x: number, y: number): number {
  return Math.sqrt((a.pos.x - x) * (a.pos.x - x) + (a.pos.y - y) * (a.pos.y - y));
}

/** Move order through the AI stand-in. */
export function order(o: SimObject, x: number, y: number): void {
  (o.slots.ai as AiSlot).moveTo({ x, y });
}

/** ASCII rows (north at the top) to a grid-sized predicate source: `#` cliff cells, `~` water. Used by classification vectors. */
export function asciiCells(rows: readonly string[]): { cols: number; rows: number; cliff(cx: number, cy: number): boolean; water(cx: number, cy: number): boolean } {
  const h = rows.length;
  const w = (rows[0] as string).length;
  const at = (cx: number, cy: number): string => (rows[h - 1 - cy] as string)[cx] ?? '.';
  return { cols: w, rows: h, cliff: (cx, cy) => at(cx, cy) === '#', water: (cx, cy) => at(cx, cy) === '~' };
}

/**
 * A pathfinding grid drawn in ASCII, north (largest y) at the top: `.` clear, `,` clear and pinched, `#` cliff,
 * `~` water, `X` obstacle, `I` impassable. The map under it is flat, so cell (cx, cy) is world [10 cx, 10 cx + 10).
 */
export function asciiGrid(rows: readonly string[]): PathGrid {
  const h = rows.length;
  const w = (rows[0] as string).length;
  const grid = new PathGrid(flat(w, h));
  for (let cy = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++) {
      const ch = (rows[h - 1 - cy] as string)[cx] as string;
      const i = grid.index(cx, cy);
      grid.type[i] = ch === '#' ? PATH_CELL_CLIFF : ch === '~' ? PATH_CELL_WATER : ch === 'X' ? PATH_CELL_OBSTACLE : ch === 'I' ? PATH_CELL_IMPASSABLE : PATH_CELL_CLEAR;
      grid.pinched[i] = ch === ',' ? 1 : 0;
    }
  }
  return grid;
}

/** A search environment with no units on a flat world. `units` maps ids to who they are for ally/enemy tests. */
// persist: immutable - a test search environment
export function searchEnv(grid: PathGrid, units: ReadonlyMap<number, { owner: number; infantry?: boolean; vehicle?: boolean; hasAi?: boolean }> = new Map()): SearchEnv {
  return {
    grid,
    zones: new Zones(grid),
    unit: (id) => {
      const u = units.get(id);
      return u === undefined ? undefined : { id, owner: u.owner, infantry: u.infantry ?? false, vehicle: u.vehicle ?? true, hasAi: u.hasAi ?? true };
    },
    relationship: (a, b) => (a === b ? 'allies' : 'enemies'),
    groundHeight: () => 0,
  };
}

export function searchParams(grid: PathGrid, start: [number, number], goal: [number, number], over: Partial<SearchParams> = {}): SearchParams {
  return {
    surfaces: SURFACE_GROUND,
    start: grid.index(start[0], start[1]),
    goal: grid.index(goal[0], goal[1]),
    radius: 0,
    center: true,
    isHuman: false,
    self: null,
    attackDistance: 0,
    ignoreObstacle: 0,
    avoid: null,
    tunneling: false,
    accept: null,
    cellCap: 30000,
    ...over,
  };
}

/** Runs one search to completion and returns the status, the cells from start to end as [cx, cy], and the end cell's cost. */
export function solve(grid: PathGrid, env: SearchEnv, params: SearchParams): { status: string; cells: [number, number][]; cost: number; search: AStar } {
  const search = new AStar(env);
  search.begin(params);
  const status = search.run(Infinity);
  const end = search.endCell;
  const cells = end < 0 ? [] : search.chain(end).map((c): [number, number] => [grid.cxOf(c), grid.cyOf(c)]);
  return { status, cells, cost: end < 0 ? -1 : search.costOf(end), search };
}

/**
 * A corridor along x: stored cliff bits on every cell row except 8 to 12, so after cliff growth only row 10 is plain
 * clear (rows 9 and 11 are pinched, rows 8 and 12 are cliffs). `cols` cells long.
 */
export function corridorMap(cols: number): MapSource {
  return heightField(cols + 1, 31, () => 0, { cliff: (_i, j) => j < 8 || j > 12, id: 'fx.corridor' });
}

/** One physics-only object driven by hand: `drive` calls the locomotor then steps the world (so physics integrates). */
export function kinematics(def: LocomotorDef, opts: { yaw?: number; z?: number; map?: MapSource } = {}) {
  const m = moveWorld({ map: opts.map ?? flat(200, 200), templates: [{ id: 't.k', components: [spec('physics')] }] });
  const obj = m.world.create('t.k', 1, { x: 100, y: 100, z: opts.z ?? m.terrain.heightAt(100, 100) }, opts.yaw ?? 0);
  const physics = obj.slots.physics as PhysicsImpl;
  const loco = new Locomotor(def, 0);
  const env = (): MoveEnv => ({ obj, physics, terrain: m.terrain, tick: m.world.tick, gravity: m.world.gameData.gravity, damageState: 'pristine', validTerrain: null });
  return {
    ...m,
    obj,
    physics,
    loco,
    env,
    drive(goal: { x: number; y: number; z?: number }, pathDist: number, speed: number): void {
      loco.setPhysicsOptions(physics);
      loco.moveTowardsPosition(env(), { x: goal.x, y: goal.y, z: goal.z ?? 0 }, pathDist, speed, { value: false });
      m.world.step();
    },
  };
}
