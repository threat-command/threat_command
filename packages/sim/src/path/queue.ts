// The pathfinder service: grid, request queue under the per-tick cell budget, path construction, goal and
// position cells (plan 7; EA `Pathfinder`). Implements `Pathfinder` from contracts.ts and adds what movement
// and the group-move planner need (`PathfinderImpl`).
//
// Queue and budget (EA `processPathfindQueue`, `PATHFIND_CELLS_PER_FRAME = 5000`): requests are served first in,
// first out; before each request the cells touched so far this tick are compared with the budget and the queue
// stops when it is used up. EA always finishes the request it started; here a request that reaches the budget
// pauses and continues next tick (the search is resumable), which yields the identical path one or more ticks
// later. A request asked again by the same object replaces the pending one (EA queues each object once).

import type { DebugGrid, HashWriter, MapSource, Pathfinder, PathHandle, PathRequestOptions, PathResult, PathStatus, PlayerIndex, Relationship, SimObject, Surface, Vec2, World } from '../contracts';
import { PATH_CELL_BRIDGE_IMPASSABLE, PATH_CELL_CLIFF, PATH_CELL_OBSTACLE, PATH_CELL_RUBBLE, PATH_CELL_WATER } from '../contracts';
import { hasStatus } from '../core/status';
import { noticeRuns } from '../combat/finalNotice';
import type { LocomotionImpl } from '../move/locomotion';
import { aircraftPath } from './aircraft';
import { AStar, MV_ALLY_FIXED, MV_ENEMY_FIXED, MV_OK, NO_ATTACK, SEARCH_CELL_CAP, checkDestination, iterateCellsAlongLine, scanMovement, validMovement } from './astar';
import type { SearchEnv, SearchParams, UnitInfo } from './astar';
import { classifyGrid, fenceCells, footprintCells, insertObstacle, removeObstacle } from './classify';
import { debugGridOf } from './debug';
import { PathLayers } from './layers';
import type { Bridge } from '../bridge/set';
import { standHeight } from '../bridge/stand';
import { UnitCells, adjustDestination, adjustToPossibleDestination, footprintOf, goalCellOf, quickPathExists, snapClosestGoalPosition } from './goalCells';
import type { AdjustContext, Footprint } from './goalCells';
import { CELL_SIZE, PathGrid, SURFACE_AIR, UNITS_PRESENT_FIXED, surfaceMask } from './grid';
import { optimizePath } from './optimize';
import { GamePath } from './path';
import { Zones } from './zones';
import { createTerrain } from '../map/terrain';
import type { TerrainQueries } from '../map/terrain';
import { withState } from '../persist/registry';

/** Cells examined per tick across all requests (EA `PATHFIND_CELLS_PER_FRAME`). */
export const PATHFIND_CELLS_PER_TICK = 5000;
/** Cells around a new obstacle in which a followed path counts as crossing it: a unit's radius in cells (3) plus one. */
export const OBSTACLE_CLEARANCE = 4;
/**
 * 2050: cells the square spiral may visit when a unit looks for a goal cell of its own near the point it was ordered to (EA stops at 400, `MAX_CELLS_TO_TRY`). One move order sends a whole
 * group to one point and 400 cells hold about 20 big vehicles (a 5 x 5 cell footprint each); the rest found no spot, were answered `unreachable` and went idle where they stood. 2500 cells
 * hold about 100 of the biggest, and the search stops at the first free cell, so a small group pays nothing for it. Zero Hour units keep 400 (gated on the `u2050.` id, as `askAllyToMove` is).
 */
export const CELLS_TO_TRY_2050 = 2500;
/** Queue length (EA `PATHFIND_QUEUE_LEN` minus the ring-buffer slot). */
export const PATHFIND_QUEUE_LENGTH = 511;

export interface PathRequestOptionsEx extends PathRequestOptions {
  /** Cells that cost extra (a detour around whatever blocked the unit). */
  avoid?: ReadonlySet<number>;
  /** Obstacle object id the mover may enter (EA `ignoreObstacle`). */
  ignoreObstacle?: number;
  /** Milestone 3b: the layer of the goal (0 = ground). Absent: the open bridge deck over the goal point if there is one, else the ground (EA `getLayerForDestination`). */
  goalLayer?: number;
}

/** What `take` returns: the contract's result plus the path object locomotion follows. */
export interface PathResultEx extends PathResult {
  path: GamePath;
  /** A cell on the route is held by a stationary ally (ask it to move). */
  blockedByAlly: boolean;
  /** True when the goal itself cannot be reached and the path leads to the closest reachable cell. */
  unreachable: boolean;
}

export interface PathfinderOptions {
  map: MapSource;
  terrain?: TerrainQueries;
  /** Computer-controlled players may path outside the playable extent. Default: nobody. */
  isComputer?: (player: PlayerIndex) => boolean;
  /** Cells per tick; default `PATHFIND_CELLS_PER_TICK`. */
  cellBudget?: number;
  /** `gameData.symmetricFootprints`: box footprints are centred and unbiased (2050); default false (EA's raster). */
  symmetricFootprints?: boolean;
}

export interface PathfinderImpl extends Pathfinder {
  readonly grid: PathGrid;
  readonly zones: Zones;
  readonly terrain: TerrainQueries;
  /** Cells touched by searches in the most recent `step()`. */
  readonly lastStepCells: number;
  /** Requests waiting (including one in progress). */
  readonly queued: number;
  attach(world: World): void;
  /** Synchronous search that ignores the queue and budget (vectors, group-move cost checks). Null: no path at all. */
  findPathNow(obj: SimObject, goal: Vec2, opts: PathRequestOptionsEx): PathResultEx | null;
  /** Preview the route of a normal move order without claiming a destination or disturbing an in-flight search. */
  previewMove(obj: SimObject, goal: Vec2): PathResult | null;
  updatePos(obj: SimObject): void;
  removePos(obj: SimObject): void;
  hasGoal(obj: SimObject): boolean;
  /** EA `adjustDestination` without claiming: the nearest free goal cell for `obj` near `goal` (WP-A's production exits snap a rally point with it). */
  adjustDestination(obj: SimObject, goal: Vec2): Vec2;
  /** Like `claimGoal` but with EA's group destination rules (tighten toward `groupDest`, reject long detours). */
  claimGoalNear(obj: SimObject, goal: Vec2, groupDest: Vec2): Vec2;
  /** Marks the object's footprint as obstacle cells, recomputes the zones and makes units whose path crosses it plan again. */
  addObstacle(obj: SimObject): void;
  /**
   * A structure that is in the world but destroyed (damage state `rubble`) stops being an obstacle and becomes rubble cells: locomotors with the
   * `rubble` surface walk over it, the rest still cannot (EA `ActiveBody::setCorrectDamageState` removes and re-adds the object, `PathfindCell::setTypeAsObstacle`).
   */
  rubbleObstacle(obj: SimObject): void;
  /** Marks a map fence (`template.fence`) as obstacle cells the way EA's `classifyFence` does; `removeObstacle` / destruction frees them. */
  addFence(obj: SimObject): void;
  /** Frees the footprint cells `addObstacle` marked (an object that is destroyed is freed by `removeObject`). */
  removeObstacle(obj: SimObject): void;
  /** True when the cell holds an obstacle. */
  isObstacleCell(cx: number, cy: number): boolean;
  /** Same corner-cutting line test the smoother and the follower use, on a layer (default: the object's own). */
  linePassable(obj: SimObject, surfaces: readonly Surface[], ax: number, ay: number, bx: number, by: number, allowPinched: boolean, layer?: number): boolean;
  /** Asks idle allies standing on `path` to get out of the way; returns whether any request was made. */
  moveAllies(obj: SimObject, path: GamePath): boolean;
  /**
   * A free cell near `ally` that is off the cells of `path` (EA `getMoveAwayFromPath`, simplified), or null. With the `requester` whose path it is, the cells kept clear are widened by
   * its footprint: the ally must not stop where the requester's body will pass, not only off the path's centre line.
   */
  moveAwayGoal(ally: SimObject, path: GamePath, requester?: SimObject): Vec2 | null;
  /** Recomputes the zones if obstacles changed. */
  refreshZones(): void;
  /** The mover footprint in cells. */
  footprint(obj: SimObject): Footprint;
  /** Claims exactly this position as the unit's goal (no adjustment): used when a unit stops where it is. */
  claimGoalExact(obj: SimObject, pos: Vec2, layer?: number): void;
  /** World position of the centre of the unit's claimed goal cell, or null. */
  goalPosition(obj: SimObject): Vec2 | null;
  /** The position snapped to the grid cell the unit's footprint centres on (EA `snapPosition`). */
  snapPosition(obj: SimObject, pos: Vec2): Vec2;
  /** Id of a stationary unit holding the footprint at (x, y) that `obj` cannot pass, or 0. */
  unitAhead(obj: SimObject, x: number, y: number): number;
  /**
   * Asks one idle ally to step aside; false if it is busy, moving, attacking or not an ally. With the requester's `path`, a 2050 ally is sent to a cell off that path (`moveAwayGoal`)
   * rather than straight away from the requester, which at a choke leads along the choke or into its wall, and a 2050 ally holding a guard-area post with no enemy engaged yields too.
   */
  askAllyToMove(requester: SimObject, ally: SimObject, path?: GamePath | null): boolean;
  /** Grid cells within 2 cells of (x, y) that currently hold unit `id`. */
  cellsHeldBy(id: number, x: number, y: number): number[];
  /** Milestone 3b: adds a bridge's layer to the grid (EA `Pathfinder::addBridge`). Map bridges are added when the pathfinder is built, landmark bridges when their objects are. */
  addBridge(bridge: Bridge): void;
  /** EA `changeBridgeState`: closes the layer (a bridge destroyed or under its scaffold) or reopens it (repaired). Returns whether anything changed. */
  changeBridgeState(layer: number, repaired: boolean): boolean;
  /** EA `Pathfinder::updateLayer`: puts the object on `layer` if it is really on that bridge, else on the ground, and moves its position cells with it. */
  updateLayer(obj: SimObject, layer: number): void;
  /** The layer a goal point is on when the request names none: the highest open bridge deck over it, else the ground. */
  layerAt(x: number, y: number): number;
  /** Every unit following a path through a point `reach` accepts plans again immediately (a bridge closed). */
  invalidateRoutes(reach: (x: number, y: number) => boolean): void;
  /**
   * EA `Pathfinder::findBrokenBridge`: when the terrain does not join `from` and `to` for a mover with `surfaces`, the object id of a closed bridge whose two ends are on the two
   * sides (so repairing it would join them), else 0. A bridge counts as joining zones the way EA's `PathfindLayer::connectsZones` does: its end points' ground zones are the two.
   */
  findBrokenBridge(from: Vec2, to: Vec2, surfaces: readonly Surface[]): number;
}

interface Request {
  handle: PathHandle;
  obj: SimObject;
  goalX: number;
  goalY: number;
  opts: PathRequestOptionsEx;
}

interface Active {
  req: Request;
  fp: Footprint;
  self: UnitInfo;
  surfaces: number;
  startIdx: number;
  goalIdx: number;
  attack: boolean;
  targetX: number;
  targetY: number;
  unreachable: boolean;
  usedFallback: boolean;
  /** Layer of the goal cell. */
  goalLayer: number;
}

interface Resolved {
  status: PathStatus;
  result: PathResultEx | null;
}

const DEFAULT_AIR: readonly Surface[] = ['air'];

export function createPathfinder(options: PathfinderOptions): PathfinderImpl {
  const { map } = options;
  const terrain = options.terrain ?? createTerrain(map);
  const budget = options.cellBudget ?? PATHFIND_CELLS_PER_TICK;
  const symmetricFootprints = options.symmetricFootprints ?? false;
  const isComputer = options.isComputer ?? (() => false);
  const grid = new PathGrid(map);
  if (symmetricFootprints) grid.cornerShift = 0;
  classifyGrid(grid, map, terrain);
  const bridges = terrain.bridges;
  const st = {
    layers: new PathLayers(grid, (x, y) => terrain.heightAt(x, y)),
    obstacleCells: new Map<number, number[]>(),
    world: null as World | null,
    queue: [] as Request[],
    resolved: new Map<PathHandle, Resolved>(),
    nextHandle: 1,
    active: null as Active | null,
    lastStepCells: 0,
  };
  if (bridges !== undefined) for (const b of bridges.bridges) st.layers.add(b);
  const zones = new Zones(grid);
  const units = new UnitCells(grid);
  // `squish` is a module of the template, so the answer is the same for every object of it: look once per template, not once per unit lookup of every search step
  // persist: cache - per template, whether it has a squish module (a fact of the content)
  const squishable = new WeakMap<object, boolean>();

  const isSquishable = (o: SimObject): boolean => {
    let v = squishable.get(o.template);
    if (v === undefined) {
      v = o.components.some((c) => c.type === 'squish');
      squishable.set(o.template, v);
    }
    return v;
  };
  const unitInfo = (o: SimObject): UnitInfo => ({
    id: o.id,
    owner: o.owner,
    infantry: o.template.kinds.includes('infantry'),
    vehicle: o.template.kinds.includes('vehicle'),
    hasAi: o.slots.ai !== undefined,
    crusherLevel: o.template.crush?.crusherLevel ?? 0,
    crushableLevel: o.template.crush?.crushableLevel ?? 0,
    squishable: isSquishable(o),
    passThrough: noticeRuns(o),
  });

  const env: SearchEnv = {
    grid,
    zones,
    unit(id) {
      const o = st.world?.get(id);
      return o === undefined || hasStatus(o.status, 'destroyed') ? undefined : unitInfo(o);
    },
    relationship(a, b): Relationship {
      return st.world === null ? (a === b ? 'allies' : 'neutral') : st.world.relationship(a, b);
    },
    groundHeight: (x, y) => terrain.heightAt(x, y),
    accepts(a, cell): boolean {
      if (cell === a.start) return false;
      const cx = grid.cxOf(cell);
      const cy = grid.cyOf(cell);
      const wx = grid.worldX(cx, a.center);
      const wy = grid.worldY(cy, a.center);
      if ((wx - a.targetX) * (wx - a.targetX) + (wy - a.targetY) * (wy - a.targetY) > a.range * a.range) return false;
      if (!checkDestination(env, a.self, cx, cy, a.radius, a.center, 0, grid.layerOf[cell] as number)) return false;
      const mover = st.world?.get(a.mover);
      if (mover === undefined) return false;
      const ox = wx - mover.pos.x;
      const oy = wy - mover.pos.y;
      return ox * ox + oy * oy >= (CELL_SIZE * 0.5) * (CELL_SIZE * 0.5);
    },
  };

  const searcher = new AStar(env);
  // persist: derived - a synchronous preview always starts a fresh search on the live grid
  let previewSearcher: AStar | undefined;

  const surfacesOf = (obj: SimObject, opts?: PathRequestOptions): readonly Surface[] => {
    if (opts !== undefined && opts.surfaces.length > 0) return opts.surfaces;
    const loco = obj.slots.locomotion as { surfaces?: readonly Surface[] } | undefined;
    return loco?.surfaces ?? ['ground'];
  };

  const footprint = (obj: SimObject, diameter?: number): Footprint => footprintOf(obj.geometry, diameter);

  function adjustCtx(obj: SimObject, surfaces: number, fp: Footprint, layer = 0): AdjustContext {
    const from = searchFrom(obj, surfaces);
    const ctx: AdjustContext = { env, surfaces, self: unitInfo(obj), fp, isHuman: !isComputer(obj.owner), fromX: from.x, fromY: from.y, fromLayer: obj.pathLayer, layer };
    if (obj.template.id.startsWith('u2050.')) ctx.cellsToTry = CELLS_TO_TRY_2050;
    return ctx;
  }

  const cellOfPoint = (x: number, y: number): number => grid.index(grid.cellX(x), grid.cellY(y));
  /** The cell at a world point on a layer; the ground cell when the layer has none there (a unit that left its bridge). */
  const cellOfPointOn = (layer: number, x: number, y: number): number => {
    if (layer === 0) return cellOfPoint(x, y);
    const c = grid.cellOn(layer, Math.floor((x - grid.originX) / CELL_SIZE), Math.floor((y - grid.originY) / CELL_SIZE));
    return c >= 0 ? c : cellOfPoint(x, y);
  };
  /**
   * The point a ground unit's searches start from: where it stands, or, for a 2050 unit whose centre is on a shore or bridge-side cell it cannot stand on (water, a cliff or a bridge piece, a node of a route lies on the
   * cell edge, so a unit walking a bank is often a hair over it), the middle of the nearest cell it can. Water is another zone, so from there every goal read as unreachable and a unit
   * stopped on the edge ignored all orders for good (three Jacks on the Marrowdyke boardwalk; the Audit beside a Saltreach bridge in mission 4.2). Two cells at most: further out it is no slip. Zero Hour units start where they stand.
   */
  const searchFrom = (obj: SimObject, surfaces: number): { x: number; y: number } => {
    if (obj.pathLayer !== 0 || !obj.template.id.startsWith('u2050.')) return obj.pos;
    const here = cellOfPoint(obj.pos.x, obj.pos.y);
    const type = grid.type[here];
    if ((type !== PATH_CELL_WATER && type !== PATH_CELL_CLIFF && type !== PATH_CELL_BRIDGE_IMPASSABLE) || validMovement(env, surfaces, here, 0)) return obj.pos;
    const cx = grid.cxOf(here);
    const cy = grid.cyOf(here);
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (let j = cy - 2; j <= cy + 2; j++) {
      for (let i = cx - 2; i <= cx + 2; i++) {
        if (!grid.contains(i, j) || !validMovement(env, surfaces, grid.index(i, j), 0)) continue;
        const x = grid.worldX(i, true);
        const y = grid.worldY(j, true);
        const d = (x - obj.pos.x) * (x - obj.pos.x) + (y - obj.pos.y) * (y - obj.pos.y);
        if (d < bestD) {
          bestD = d;
          best = { x, y };
        }
      }
    }
    return best ?? obj.pos;
  };

  /** The highest open bridge deck over (x, y), else the ground. */
  const layerAt = (x: number, y: number): number => {
    if (bridges === undefined) return 0;
    for (let k = bridges.size; k >= 1; k--) {
      const b = bridges.forLayer(k) as Bridge;
      if (!b.closed && grid.layerWindow(k) !== undefined && b.geometry.isPointOnBridge(x, y)) return k;
    }
    return 0;
  };

  function linePassableCells(self: UnitInfo | null, fp: Footprint, surfaces: number, ax: number, ay: number, bx: number, by: number, allowPinched: boolean, ignoreObstacle = 0, layer = 0): boolean {
    const ret = iterateCellsAlongLine(grid, grid.cellX(ax), grid.cellY(ay), grid.cellX(bx), grid.cellY(by), (_from, to, x, y) => {
      const mv = scanMovement(env, self, x, y, fp.radius, fp.center, false, 0, layer);
      if ((mv & MV_OK) === 0) return 1;
      if ((mv & (MV_ALLY_FIXED | MV_ENEMY_FIXED)) !== 0) return 1;
      if (!allowPinched && grid.pinched[to] === 1) return 1;
      if (!validMovement(env, surfaces, to, ignoreObstacle)) return 1;
      return 0;
    }, layer);
    return ret === 0;
  }

  /** World z of a path node on a layer: the height a ground object stands at there. */
  const nodeZ = (x: number, y: number, layer: number): number => (layer === 0 ? terrain.heightAt(x, y) : standHeight(terrain, x, y, layer));

  /** EA `buildActualPath` + `prependCells` + `Path::optimize`. */
  function buildPath(a: Active, endCell: number, search: AStar): GamePath {
    const o = a.req.opts;
    let end = endCell;
    const chain = search.chain(end);
    // A pinched goal backs off one cell when the cell before it is not pinched.
    if (chain.length > 1 && grid.pinched[end] === 1 && grid.pinched[chain[chain.length - 2] as number] !== 1) {
      end = chain[chain.length - 2] as number;
      chain.pop();
    }
    const path = new GamePath();
    const obj = a.req.obj;
    const center = a.fp.center;
    const nodeFor = (cell: number): { x: number; y: number } => ({ x: grid.worldX(grid.cxOf(cell), center), y: grid.worldY(grid.cyOf(cell), center) });
    // Walk goal -> start, skipping the start cell (its place is the unit's own position).
    let prevCell = -1;
    for (let k = chain.length - 1; k >= 1; k--) {
      const cell = chain[k] as number;
      const { x, y } = nodeFor(cell);
      let canOptimize = true;
      if (grid.type[cell] === PATH_CELL_CLIFF) {
        if (prevCell >= 0 && grid.type[prevCell] !== PATH_CELL_CLIFF && path.length > 0) path.canOptimize[0] = false;
      } else if (prevCell >= 0 && grid.type[prevCell] === PATH_CELL_CLIFF) {
        canOptimize = false;
      }
      const layer = grid.layerOf[cell] as number;
      path.prepend(x, y, nodeZ(x, y, layer), canOptimize, layer);
      if (search.cellBlocked(cell)) path.blockedByAlly = true;
      prevCell = cell;
    }
    if (chain.length === 1) {
      const first = chain[0] as number;
      const { x, y } = nodeFor(first);
      const layer = grid.layerOf[first] as number;
      path.prepend(x, y, nodeZ(x, y, layer), true, layer);
    }
    if (obj.pos.x !== path.x[0] || obj.pos.y !== path.y[0]) path.prepend(obj.pos.x, obj.pos.y, nodeZ(obj.pos.x, obj.pos.y, obj.pathLayer), true, obj.pathLayer);
    const ignore = o.ignoreObstacle ?? 0;
    optimizePath(path, {
      passable: (ax, ay, bx, by, layer) => linePassableCells(a.self, a.fp, a.surfaces, ax, ay, bx, by, false, ignore, layer),
      freeCliff: (x, y, layer) => {
        const c = cellOfPointOn(layer, x, y);
        return grid.type[c] === PATH_CELL_CLIFF && grid.pinched[c] !== 1;
      },
    });
    return path;
  }

  function resultOf(a: Active, endCell: number, partial: boolean, search: AStar): PathResultEx {
    const path = buildPath(a, endCell, search);
    const last = path.length - 1;
    return {
      nodes: path.smoothed(),
      raw: path.raw(),
      goal: { x: path.x[last] as number, y: path.y[last] as number },
      partial,
      path,
      blockedByAlly: path.blockedByAlly,
      unreachable: a.unreachable,
    };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Starting a request

  type Started = { kind: 'search'; active: Active; params: SearchParams } | { kind: 'done'; resolved: Resolved };

  const failed = (status: PathStatus): Started => ({ kind: 'done', resolved: { status, result: null } });

  function startMove(req: Request, base: Partial<Active> | null): Started {
    const obj = req.obj;
    const o = req.opts;
    const surfaces = surfaceMask(surfacesOf(obj, o));
    const fp = footprint(obj, o.diameter);
    const self = unitInfo(obj);
    zones.refreshIfDirty();
    const from = searchFrom(obj, surfaces);
    const startIdx = cellOfPointOn(obj.pathLayer, from.x, from.y);
    const toX = req.goalX + (fp.center ? 0 : CELL_SIZE / 2);
    const toY = req.goalY + (fp.center ? 0 : CELL_SIZE / 2);
    const gcx = grid.cellX(toX);
    const gcy = grid.cellY(toY);
    const wantLayer = o.goalLayer ?? layerAt(toX, toY);
    const goalIdx = wantLayer === 0 ? grid.index(gcx, gcy) : grid.cellOn(wantLayer, gcx, gcy);
    const goalLayer = grid.layerOf[goalIdx] as number; // a bridge's own cell, else the ground one
    const ignore = o.ignoreObstacle ?? 0;
    let tunneling = grid.type[startIdx] === PATH_CELL_OBSTACLE;
    const a: Active = {
      req,
      fp,
      self,
      surfaces,
      startIdx,
      goalIdx,
      attack: false,
      targetX: req.goalX,
      targetY: req.goalY,
      unreachable: base?.unreachable ?? false,
      usedFallback: base?.usedFallback ?? false,
      goalLayer,
    };
    const goalOk = checkDestination(env, self, gcx, gcy, fp.radius, fp.center, 0, goalLayer);
    const goalIgnored = ignore !== 0 && grid.type[goalIdx] === PATH_CELL_OBSTACLE && grid.obstacle[goalIdx] === ignore;
    const terrainZones = goalIgnored || tunneling;
    const sameZone = zones.reachable(surfaces, startIdx, goalIdx, terrainZones);
    if (!goalOk || !sameZone || !validMovement(env, surfaces, goalIdx, ignore)) return fallback(a, !sameZone);
    if (!validMovement(env, surfaces, startIdx, ignore)) tunneling = true;
    const params: SearchParams = {
      surfaces,
      start: startIdx,
      goal: goalIdx,
      radius: fp.radius,
      center: fp.center,
      isHuman: !isComputer(obj.owner),
      self,
      attackDistance: NO_ATTACK,
      ignoreObstacle: ignore,
      avoid: o.avoid ?? null,
      tunneling,
      accept: null,
      cellCap: SEARCH_CELL_CAP,
    };
    return { kind: 'search', active: a, params };
  }

  /** The goal cannot be used: head for the nearest reachable free cell instead (EA `findClosestPath`, simplified). */
  function fallback(a: Active, zoneUnreachable: boolean): Started {
    if (a.usedFallback) return failed('unreachable');
    const dest = { x: a.req.goalX, y: a.req.goalY };
    const ctx = adjustCtx(a.req.obj, a.surfaces, a.fp);
    if (!adjustToPossibleDestination(ctx, dest)) return failed('unreachable');
    const next: Request = { ...a.req, goalX: dest.x, goalY: dest.y };
    return startMove(next, { unreachable: zoneUnreachable, usedFallback: true });
  }

  function startAttack(req: Request): Started {
    const obj = req.obj;
    const o = req.opts;
    const surfaces = surfaceMask(surfacesOf(obj, o));
    const fp = footprint(obj, o.diameter);
    const self = unitInfo(obj);
    const from = searchFrom(obj, surfaces);
    const startIdx = cellOfPointOn(obj.pathLayer, from.x, from.y);
    const range = o.attackDistance ?? 0;
    const tx = req.goalX;
    const ty = req.goalY;
    const a: Active = { req, fp, self, surfaces, startIdx, goalIdx: cellOfPoint(tx, ty), attack: true, targetX: tx, targetY: ty, unreachable: false, usedFallback: false, goalLayer: 0 };
    const within = (x: number, y: number): boolean => (x - tx) * (x - tx) + (y - ty) * (y - ty) <= range * range;

    // Quick check: a couple of cells straight toward the target.
    const dx0 = tx - obj.pos.x;
    const dy0 = ty - obj.pos.y;
    const len = Math.sqrt(dx0 * dx0 + dy0 * dy0);
    if (len > 0) {
      const sx = (dx0 / len) * CELL_SIZE;
      const sy = (dy0 / len) * CELL_SIZE;
      for (let i = 1; i < 10; i++) {
        const px = obj.pos.x + sx * i * 0.5;
        const py = obj.pos.y + sy * i * 0.5;
        const c = cellOfPoint(px, py);
        if (!validMovement(env, surfaces, c, 0)) break;
        if (!checkDestination(env, self, grid.cxOf(c), grid.cyOf(c), fp.radius, fp.center)) break;
        if (within(px, py)) {
          const path = new GamePath();
          path.prepend(px, py, terrain.heightAt(px, py), true);
          path.prepend(obj.pos.x, obj.pos.y, terrain.heightAt(obj.pos.x, obj.pos.y), true);
          path.setNextOptimized(0, 1);
          return { kind: 'done', resolved: { status: 'ready', result: { nodes: path.smoothed(), raw: path.raw(), goal: { x: px, y: py }, partial: false, path, blockedByAlly: false, unreachable: false } } };
        }
      }
    }

    const params: SearchParams = {
      surfaces,
      start: startIdx,
      goal: a.goalIdx,
      radius: fp.radius,
      center: fp.center,
      isHuman: !isComputer(obj.owner),
      self,
      attackDistance: Math.trunc(range) + 3 * CELL_SIZE,
      ignoreObstacle: o.ignoreObstacle ?? 0,
      avoid: o.avoid ?? null,
      tunneling: false,
      accept: { start: startIdx, targetX: tx, targetY: ty, range, mover: obj.id, radius: fp.radius, center: fp.center, self },
      cellCap: SEARCH_CELL_CAP,
    };
    return { kind: 'search', active: a, params };
  }

  function start(req: Request): Started {
    if (hasStatus(req.obj.status, 'destroyed')) return failed('failed');
    const surfaces = surfaceMask(surfacesOf(req.obj, req.opts));
    if (surfaces === SURFACE_AIR) {
      const z = terrain.heightAt(req.goalX, req.goalY);
      const path = aircraftPath(req.obj.pos.x, req.obj.pos.y, req.goalX, req.goalY, z);
      return { kind: 'done', resolved: { status: 'ready', result: { nodes: path.smoothed(), raw: path.raw(), goal: { x: req.goalX, y: req.goalY }, partial: false, path, blockedByAlly: false, unreachable: false } } };
    }
    if (req.opts.mode === 'attack') return startAttack(req);
    return startMove(req, null);
  }

  /** Finishes a search into a resolution. Returns a restart when the search failed and a fallback applies. */
  function finish(a: Active, status: ReturnType<AStar['run']>, search: AStar): Started | Resolved {
    if (status === 'found') return { status: 'ready', result: resultOf(a, search.endCell, a.usedFallback || a.unreachable, search) };
    if (status === 'exhausted') return { status: 'ready', result: resultOf(a, search.endCell, true, search) };
    // failed: attack searches fall back to a move toward the target, move searches to the nearest reachable cell
    if (a.attack) {
      const dest = { x: a.targetX, y: a.targetY };
      const ctx = adjustCtx(a.req.obj, a.surfaces, a.fp);
      if (!adjustToPossibleDestination(ctx, dest)) return { status: 'unreachable', result: null };
      const moveReq: Request = { ...a.req, goalX: dest.x, goalY: dest.y, opts: { ...a.req.opts, mode: 'move' } };
      return startMove(moveReq, { usedFallback: true });
    }
    const fb = fallback(a, true);
    return fb;
  }

  function searchNow(obj: SimObject, goal: Vec2, opts: PathRequestOptionsEx, search: AStar): PathResultEx | null {
    let s = start({ obj, goalX: goal.x, goalY: goal.y, opts, handle: 0 });
    for (let guard = 0; guard < 4; guard++) {
      if (s.kind === 'done') return s.resolved.result;
      search.begin(s.params);
      const out = finish(s.active, search.run(Infinity), search);
      if (!('kind' in out)) return out.result;
      s = out;
    }
    return null;
  }

  /** The same destination adjustment for a move order and for its read-only preview. */
  function moveDestination(obj: SimObject, goal: Vec2): { dest: Vec2; fp: Footprint; layer: number } {
    const surfaces = surfaceMask(surfacesOf(obj));
    const fp = footprint(obj);
    const dest = { x: goal.x, y: goal.y };
    let layer = layerAt(goal.x + (fp.center ? 0 : CELL_SIZE / 2), goal.y + (fp.center ? 0 : CELL_SIZE / 2));
    if (!adjustDestination(adjustCtx(obj, surfaces, fp, layer), dest, null)) {
      layer = 0;
      snapClosestGoalPosition(adjustCtx(obj, surfaces, fp), dest);
    }
    return { dest, fp, layer };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Queue

  function resolveHandle(handle: PathHandle, r: Resolved): void {
    st.resolved.set(handle, r);
  }

  function runActive(maxCells: number): { cells: number; done: boolean } {
    const a = st.active as Active;
    const before = searcher.cellsTouched;
    const status = searcher.run(maxCells);
    const cells = searcher.cellsTouched - before;
    if (status === 'running') return { cells, done: false };
    const out = finish(a, status, searcher);
    if ('kind' in out) {
      if (out.kind === 'done') {
        resolveHandle(a.req.handle, out.resolved);
        st.active = null;
        return { cells, done: true };
      }
      st.active = out.active;
      searcher.begin(out.params);
      return { cells, done: false };
    }
    resolveHandle(a.req.handle, out);
    st.active = null;
    return { cells, done: true };
  }

  function step(): void {
    zones.refreshIfDirty();
    let used = 0;
    while (used < budget && (st.active !== null || st.queue.length > 0)) {
      if (st.active === null) {
        const req = st.queue.shift() as Request;
        const s = start(req);
        if (s.kind === 'done') {
          resolveHandle(req.handle, s.resolved);
          continue;
        }
        st.active = s.active;
        searcher.begin(s.params);
        used += 1;
      }
      const r = runActive(budget - used);
      used += r.cells;
    }
    st.lastStepCells = used;
  }

  function cancelObject(id: number): void {
    for (let i = st.queue.length - 1; i >= 0; i--) {
      const q = st.queue[i] as Request;
      if (q.obj.id === id) {
        resolveHandle(q.handle, { status: 'failed', result: null });
        st.queue.splice(i, 1);
      }
    }
    if (st.active !== null && st.active.req.obj.id === id) {
      resolveHandle(st.active.req.handle, { status: 'failed', result: null });
      st.active = null;
    }
  }

  /** The obstacle cells `id` holds become rubble cells; they keep the owner, so the owner's removal frees them (EA `setTypeAsObstacle` on a body in the rubble state). */
  function markRubble(id: number, cells: readonly number[]): void {
    for (const i of cells) if (grid.type[i] === PATH_CELL_OBSTACLE && grid.obstacle[i] === id) grid.type[i] = PATH_CELL_RUBBLE;
  }

  /**
   * A new obstacle (a placed structure site): every unit following a path that passes within its clearance of the new cells
   * plans again (decision M5-D7: invalidate and re-path instead of EA's path patching). Clearance is the unit's radius in
   * cells plus one, the room the search itself keeps from an obstacle.
   */
  function invalidatePathsThrough(cells: readonly number[]): void {
    if (st.world === null || cells.length === 0) return;
    // persist: transient - cells of one invalidation
    const near = new Set<number>();
    for (const c of cells) {
      const cx = grid.cxOf(c);
      const cy = grid.cyOf(c);
      for (let dy = -OBSTACLE_CLEARANCE; dy <= OBSTACLE_CLEARANCE; dy++) {
        for (let dx = -OBSTACLE_CLEARANCE; dx <= OBSTACLE_CLEARANCE; dx++) if (grid.contains(cx + dx, cy + dy)) near.add(grid.index(cx + dx, cy + dy));
      }
    }
    invalidateRoutes((x, y) => near.has(grid.index(grid.cellX(x), grid.cellY(y))), 'obstacle');
  }

  /** Makes every unit whose path still ahead passes a point `reach` accepts plan again. */
  function invalidateRoutes(reach: (x: number, y: number) => boolean, cause: 'bridge' | 'obstacle' = 'bridge'): void {
    if (st.world === null) return;
    for (const o of st.world.objects()) {
      const loco = o.slots.locomotion as LocomotionImpl | undefined;
      if (loco?.repath === undefined || hasStatus(o.status, 'destroyed')) continue;
      loco.repath(reach, cause);
    }
  }

  // save/load stage 2: the grid (its obstacles change), the zones, the unit cells and the search in progress are the pathfinder's state with `st`
  const service: PathfinderImpl = withState(withState({
    grid,
    zones,
    terrain,
    get lastStepCells() { return st.lastStepCells; },
    get queued() { return st.queue.length + (st.active === null ? 0 : 1); },

    attach(w) {
      st.world = w;
    },

    request(obj, goal, opts) {
      cancelObject(obj.id);
      const handle = st.nextHandle++;
      if (st.queue.length >= PATHFIND_QUEUE_LENGTH) {
        resolveHandle(handle, { status: 'failed', result: null });
        return handle;
      }
      st.queue.push({ handle, obj, goalX: goal.x, goalY: goal.y, opts: opts as PathRequestOptionsEx });
      return handle;
    },

    status(handle) {
      const r = st.resolved.get(handle);
      if (r !== undefined) return r.status;
      if (st.active !== null && st.active.req.handle === handle) return 'pending';
      return st.queue.some((q) => q.handle === handle) ? 'pending' : 'failed';
    },

    take(handle) {
      const r = st.resolved.get(handle);
      if (r === undefined || r.status !== 'ready') return null;
      st.resolved.delete(handle);
      return r.result;
    },

    cancel(handle) {
      st.resolved.delete(handle);
      const qi = st.queue.findIndex((q) => q.handle === handle);
      if (qi >= 0) st.queue.splice(qi, 1);
      if (st.active !== null && st.active.req.handle === handle) st.active = null;
    },

    reachable(a, b, surfaces) {
      return quickPathExists(env, surfaceMask(surfaces.length > 0 ? surfaces : DEFAULT_AIR), cellOfPoint(a.x, a.y), cellOfPoint(b.x, b.y));
    },

    claimGoal(obj, goal) {
      const { dest, fp, layer } = moveDestination(obj, goal);
      units.claimGoal(obj.id, fp, dest.x, dest.y, layer);
      return dest;
    },

    adjustDestination: (obj, goal) => moveDestination(obj, goal).dest,

    claimGoalNear(obj, goal, groupDest) {
      const surfaces = surfaceMask(surfacesOf(obj));
      const fp = footprint(obj);
      const dest = { x: goal.x, y: goal.y };
      const ctx = adjustCtx(obj, surfaces, fp);
      if (!adjustDestination(ctx, dest, groupDest)) snapClosestGoalPosition(ctx, dest);
      units.claimGoal(obj.id, fp, dest.x, dest.y);
      return dest;
    },

    releaseGoal(obj) {
      units.releaseGoal(obj.id);
    },

    hasGoal: (obj) => units.hasGoal(obj.id),

    updatePos(obj) {
      if (obj.template.kinds.includes('immobile')) return;
      units.updatePos(obj.id, footprint(obj), obj.pos.x, obj.pos.y, obj.pathLayer);
    },

    updateLayer(obj, layer) {
      let l = layer;
      if (l !== 0 && (bridges === undefined || !bridges.interacts(obj.pos.x, obj.pos.y, obj.pos.z, obj.geometry.minorRadius, l))) l = 0;
      if (l === obj.pathLayer) return;
      units.removePos(obj.id);
      obj.pathLayer = l;
      if (!obj.template.kinds.includes('immobile')) units.updatePos(obj.id, footprint(obj), obj.pos.x, obj.pos.y, l);
    },

    layerAt,
    invalidateRoutes,

    findBrokenBridge(a, b, surfaces) {
      if (bridges === undefined) return 0;
      const mask = surfaceMask(surfaces.length > 0 ? surfaces : DEFAULT_AIR);
      const ca = cellOfPoint(a.x, a.y);
      const cb = cellOfPoint(b.x, b.y);
      if (quickPathExists(env, mask, ca, cb)) return 0;
      zones.refreshIfDirty();
      const za = zones.effectiveZone(mask, ca, true);
      const zb = zones.effectiveZone(mask, cb, true);
      if (za === zb) return 0;
      for (const br of bridges.bridges) {
        if (!br.closed || br.objectId === 0) continue;
        // the ground just beyond each end of the deck: 20 units out along the bridge's axis
        const c = br.corners;
        const dx = c.to.x - c.from.x;
        const dy = c.to.y - c.from.y;
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        const e1 = zones.effectiveZone(mask, cellOfPoint(c.from.x - (dx / len) * 20, c.from.y - (dy / len) * 20), true);
        const e2 = zones.effectiveZone(mask, cellOfPoint(c.to.x + (dx / len) * 20, c.to.y + (dy / len) * 20), true);
        if ((e1 === za && e2 === zb) || (e1 === zb && e2 === za)) return br.objectId;
      }
      return 0;
    },

    addBridge(bridge) {
      if (st.layers.add(bridge)) zones.markDirty();
    },

    changeBridgeState(layer, repaired) {
      const b = bridges?.forLayer(layer);
      if (b === undefined || grid.layerWindow(layer) === undefined) return false;
      const changed = st.layers.setClosed(b, !repaired);
      if (changed) zones.markDirty();
      return changed;
    },

    removePos(obj) {
      units.removePos(obj.id);
    },

    debugGrid(): DebugGrid {
      return debugGridOf(grid);
    },

    step,

    removeObject(id) {
      cancelObject(id);
      units.forget(id);
      const cells = st.obstacleCells.get(id);
      if (cells !== undefined) {
        removeObstacle(grid, id, cells);
        st.obstacleCells.delete(id);
        zones.markDirty();
      }
    },

    addObstacle(obj) {
      const cells = footprintCells(grid, obj.geometry, obj.pos, obj.yaw, symmetricFootprints);
      insertObstacle(grid, obj.id, cells);
      st.obstacleCells.set(obj.id, cells);
      if (obj.slots.body?.damageState() === 'rubble') markRubble(obj.id, cells);
      zones.markDirty();
      invalidatePathsThrough(cells);
    },

    rubbleObstacle(obj) {
      const cells = st.obstacleCells.get(obj.id);
      if (cells === undefined) return;
      markRubble(obj.id, cells);
      zones.markDirty();
    },

    addFence(obj) {
      const f = obj.template.fence;
      if (f === null) return;
      const cells = fenceCells(grid, obj.pos, obj.yaw, f.width, f.xOffset);
      insertObstacle(grid, obj.id, cells);
      st.obstacleCells.set(obj.id, cells);
      zones.markDirty();
      invalidatePathsThrough(cells);
    },

    removeObstacle(obj) {
      const cells = st.obstacleCells.get(obj.id);
      if (cells === undefined) return;
      removeObstacle(grid, obj.id, cells);
      st.obstacleCells.delete(obj.id);
      zones.markDirty();
    },

    isObstacleCell(cx, cy) {
      return grid.contains(cx, cy) && grid.type[grid.index(cx, cy)] === PATH_CELL_OBSTACLE;
    },

    refreshZones() {
      zones.refreshIfDirty();
    },

    footprint: (obj) => footprint(obj),

    findPathNow(obj, goal, opts) {
      if (st.active !== null) throw new Error('findPathNow while a queued search is in progress');
      return searchNow(obj, goal, opts, searcher);
    },

    previewMove(obj, goal) {
      if (obj.slots.locomotion === undefined) return null;
      const surfaces = surfacesOf(obj);
      const dest = surfaceMask(surfaces) === SURFACE_AIR ? goal : moveDestination(obj, goal).dest;
      return searchNow(obj, dest, { surfaces, mode: 'move' }, previewSearcher ??= new AStar(env));
    },

    linePassable(obj, surfaces, ax, ay, bx, by, allowPinched, layer = obj.pathLayer) {
      return linePassableCells(unitInfo(obj), footprint(obj), surfaceMask(surfaces), ax, ay, bx, by, allowPinched, 0, layer);
    },

    claimGoalExact(obj, pos, layer = 0) {
      units.claimGoal(obj.id, footprint(obj), pos.x, pos.y, layer);
    },

    goalPosition(obj) {
      const g = units.goalCell(obj.id);
      if (g === null) return null;
      const fp = footprint(obj);
      return { x: grid.worldX(g.cx, fp.center), y: grid.worldY(g.cy, fp.center) };
    },

    snapPosition(obj, pos) {
      const fp = footprint(obj);
      const px = pos.x + (fp.center ? 0 : CELL_SIZE / 2);
      const py = pos.y + (fp.center ? 0 : CELL_SIZE / 2);
      return { x: grid.worldX(grid.cellX(px), fp.center), y: grid.worldY(grid.cellY(py), fp.center) };
    },

    unitAhead(obj, x, y) {
      const fp = footprint(obj);
      const { cx, cy } = goalCellOf(grid, fp, x, y);
      const above = fp.radius + (fp.center ? 1 : 0);
      const infantry = obj.template.kinds.includes('infantry');
      if (noticeRuns(obj)) return 0; // 2050 Final Notice: it walks through units
      for (let i = cx - fp.radius; i < cx + above; i++) {
        for (let j = cy - fp.radius; j < cy + above; j++) {
          const c = grid.cellOn(obj.pathLayer, i, j);
          if (c < 0) continue;
          if (grid.flags(c) !== UNITS_PRESENT_FIXED) continue;
          const id = grid.posUnit[c] as number;
          if (id === obj.id) continue;
          const other = st.world?.get(id);
          if (other === undefined || hasStatus(other.status, 'destroyed')) continue;
          if (infantry && other.template.kinds.includes('infantry')) continue;
          if (noticeRuns(other)) continue; // 2050 Final Notice: units walk through it
          return id;
        }
      }
      return 0;
    },

    askAllyToMove(requester, other, path) {
      if (env.relationship(requester.owner, other.owner) !== 'allies') return false;
      const ai = other.slots.ai;
      if (ai === undefined) return false;
      const locoState = other.slots.locomotion?.state();
      if (locoState === 'moving' || locoState === 'waitingForPath') return false;
      const goalKind = ai.goal().kind;
      if (goalKind === 'attackObject' || goalKind === 'attackPosition') return false;
      // Zero Hour keeps the straight step of an idle unit (its recorded state hashes are part of the contract); a 2050 pair yields to a cell off the path, a guard post included
      if (requester.template.id.startsWith('u2050.') && other.template.id.startsWith('u2050.')) {
        const guard = ai.stateName() === 'behaviour.guardArea' && (ai.engagedVictim?.() ?? null) === null && (ai.currentVictim?.() ?? null) === null;
        const to = path === undefined || path === null ? null : service.moveAwayGoal(other, path, requester);
        ai.moveOutOfTheWay({ x: requester.pos.x, y: requester.pos.y }, to === null ? { guard } : { guard, to });
        return true;
      }
      ai.moveOutOfTheWay({ x: requester.pos.x, y: requester.pos.y });
      return true;
    },

    cellsHeldBy(id, x, y) {
      const out: number[] = [];
      const cx = grid.cellX(x);
      const cy = grid.cellY(y);
      for (let j = cy - 2; j <= cy + 2; j++) for (let i = cx - 2; i <= cx + 2; i++) if (grid.contains(i, j) && grid.posUnit[grid.index(i, j)] === id) out.push(grid.index(i, j));
      return out;
    },

    moveAllies(obj, path) {
      if (!path.blockedByAlly) return false;
      const fp = footprint(obj);
      const above = fp.radius + (fp.center ? 1 : 0);
      const seen = new Set<number>();
      let asked = false;
      for (let k = path.length - 1; k >= 1; k--) {
        const cx = grid.cellX(path.x[k] as number);
        const cy = grid.cellY(path.y[k] as number);
        for (let i = cx - fp.radius; i < cx + above; i++) {
          for (let j = cy - fp.radius; j < cy + above; j++) {
            if (!grid.contains(i, j)) continue;
            const posId = grid.posUnit[grid.index(i, j)] as number;
            if (posId === 0 || posId === obj.id || seen.has(posId)) continue;
            seen.add(posId);
            const other = st.world?.get(posId);
            if (other === undefined || hasStatus(other.status, 'destroyed')) continue;
            if (env.relationship(obj.owner, other.owner) !== 'allies') continue;
            const infantryMover = obj.template.kinds.includes('infantry');
            if (infantryMover && other.template.kinds.includes('infantry')) continue;
            if (!service.askAllyToMove(obj, other, path)) continue;
            asked = true;
          }
        }
      }
      return asked;
    },

    moveAwayGoal(ally, path, requester) {
      const surfaces = surfaceMask(surfacesOf(ally));
      const fp = footprint(ally);
      const self = unitInfo(ally);
      const onPath = new Set<number>();
      const above = fp.radius + (fp.center ? 1 : 0);
      // The ally at cell c covers c - radius .. c + above - 1; the requester at node n covers n - its radius .. n + its above - 1. The old margin (n - radius - 1 .. n + above) was
      // drawn for a one-cell requester, so a wider one could be sent an ally into its own body: a 3x3 Assembler threading a four-cell gap moved a Stalker one cell along,
      // still under its body, and the two traded that cell and the next for four minutes (FI-7, sim seed 3, map seed 7, Null Directive v Fray). The margin now also takes
      // every cell where the two bodies would overlap; for a one-cell requester (or none) that adds nothing.
      const rf = requester === undefined ? { radius: 0, center: true } : footprint(requester);
      const rAbove = rf.radius + (rf.center ? 1 : 0);
      const below = Math.max(fp.radius + 1, rf.radius + above - 1);
      const beyond = Math.max(above, rAbove - 1 + fp.radius) + 1;
      for (let k = 0; k < path.length; k++) {
        const cx = grid.cellX(path.x[k] as number);
        const cy = grid.cellY(path.y[k] as number);
        for (let i = cx - below; i < cx + beyond; i++) for (let j = cy - below; j < cy + beyond; j++) if (grid.contains(i, j)) onPath.add(grid.index(i, j));
      }
      const here = cellOfPoint(ally.pos.x, ally.pos.y);
      const from = searchFrom(ally, surfaces);
      const stand = cellOfPoint(from.x, from.y); // `here`, but for an ally a hair over a shore
      const hx = grid.cxOf(here);
      const hy = grid.cyOf(here);
      // The cell the ally's body is anchored to (`goalCellOf`) is not always the cell its position floors to: an even-width body (radius 1, not centred) at x = 205 is
      // anchored at 21 but stands in 20. A goal in that anchor cell is "already there" to its locomotion, so the ally never moved and the requester stayed wedged
      // (a Razor in a Partisan's way); that cell is never a place to step to.
      const own = goalCellOf(grid, fp, ally.pos.x, ally.pos.y);
      for (let ring = 1; ring <= 8; ring++) {
        for (let dy = -ring; dy <= ring; dy++) {
          for (let dx = -ring; dx <= ring; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
            const cx = hx + dx;
            const cy = hy + dy;
            if (!grid.contains(cx, cy)) continue;
            const idx = grid.index(cx, cy);
            if (onPath.has(idx)) continue;
            if (cx === own.cx && cy === own.cy) continue;
            if (!validMovement(env, surfaces, idx, 0) || grid.pinched[idx] === 1) continue;
            if (!zones.reachable(surfaces, stand, idx)) continue;
            if (!checkDestination(env, self, cx, cy, fp.radius, fp.center)) continue;
            return { x: grid.worldX(cx, fp.center), y: grid.worldY(cy, fp.center) };
          }
        }
      }
      return null;
    },

    writeHash(h: HashWriter) {
      // Milestone 3b: the state of the bridge layers, only on a map that has bridges
      if (grid.layers.length > 0) {
        h.u8(0xb8);
        h.u32(grid.layers.length);
        for (const w of grid.layers) {
          h.u8(w.layer);
          h.u8(bridges?.forLayer(w.layer)?.closed === true ? 1 : 0);
        }
      }
      h.u32(st.nextHandle);
      h.u32(st.queue.length);
      for (const q of st.queue) {
        h.u32(q.handle);
        h.u32(q.obj.id);
        h.f64(q.goalX);
        h.f64(q.goalY);
      }
      if (st.active === null) h.u8(0);
      else {
        h.u8(1);
        h.u32(st.active.req.handle);
        h.u32(searcher.cellsTouched);
        h.u32(searcher.cellsClosed);
      }
      const handles = [...st.resolved.keys()].sort((x, y) => x - y);
      h.u32(handles.length);
      for (const handle of handles) {
        h.u32(handle);
        h.str((st.resolved.get(handle) as Resolved).status);
      }
      const ids = units.ids();
      h.u32(ids.length);
      for (const id of ids) {
        h.u32(id);
        const g = units.goalCell(id);
        h.i32(g === null ? -1 : g.cx);
        h.i32(g === null ? -1 : g.cy);
      }
    },
  }, st), { grid, zones, units, searcher, terrain });
  return service;
}

