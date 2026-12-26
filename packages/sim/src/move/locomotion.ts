// The locomotion bridge (plan 15 `Locomotion`; EA `AIInternalMoveToState` movement half + `AIUpdateInterface::
// doLocomotor`): takes a goal from the AI, asks the pathfinder for a path, follows it with a locomotor, and reports
// idle / waitingForPath / moving / arrived / blocked / unreachable.
//
// One component (type `locomotion`, phase `normal`) fills `obj.slots.locomotion`. It needs a `physics` component on
// the same object and `world.services.{terrain, pathfinder}`; the pathfinder is attached to the world on first use.
//
// What it does each tick:
//  - waitingForPath: polls the request; a ready path starts the move (and asks idle allies on the route to step
//    aside), an unreachable one ends it.
//  - moving: `computePointOnPath` gives the point to steer to and the distance left; the locomotor drives toward
//    it at the desired speed; a stationary unit in the next cell holds the unit (brakes) and asks it to move, and
//    after 2 s of waiting the route is recomputed with that unit's cells made expensive; the unit arrives when
//    the distance left falls under `arriveWithin` (the locomotor's close-enough distance for attack moves).
//  - arrived / idle: the locomotor holds position, the unit slides onto the centre of its goal cell and claims
//    it, so other units path around it.
// Straight-line movement (`mode: 'direct'`, and locomotors that only cross air) skips the pathfinder.

import { withState } from '../persist/registry';
import type { Component, ComponentFactory, ContentChange, Ctx, CreateContext, DamageState, HashWriter, Locomotion, LocomotionGoal, LocomotionState, SimObject, Sleep, Surface, UpdateContext, Vec2, Vec3, World } from '../contracts';
import { PATH_CELL_CLIFF, PATH_CELL_OBSTACLE, PATH_CELL_WATER, SLEEP_FOREVER } from '../contracts';
import { standHeight } from '../bridge/stand';
import { restHeight } from '../airfield/deck';
import { canCrushOrSquish } from '../crush/squish';
import { noticeRuns } from '../combat/finalNotice';
import { setCondition, setStatus } from '../core/status';
import { aircraftPath } from '../path/aircraft';
import { cellSurfaces, surfaceMask } from '../path/grid';
import { GamePath } from '../path/path';
import type { PathfinderImpl, PathRequestOptionsEx, PathResultEx } from '../path/queue';
import { Locomotor, locomotorFromContent } from './locomotor';
import type { LocomotorDef, MoveEnv } from './locomotor';
import { LocomotorSet } from './locomotorSet';
import type { LocomotorSetName } from './locomotorSet';
import type { PhysicsImpl } from './physics';
import { cos, sin } from './trig';

/** Ticks a unit waits for a stationary unit in its way before it re-plans (EA: 2 s). */
export const BLOCKED_REPATH_TICKS = 60;
/** At most two seconds to leave a transient water/cliff clip on an invalidated route. */
const OBSTACLE_REPATH_GRACE_TICKS = 60;
/** Ticks of blocking before the `moving` condition is dropped (EA: a quarter second). */
export const BLOCKED_STOP_MOVING_TICKS = 7;
/** A move may end only within this distance of the last path node (EA: 4 cells). */
const ARRIVAL_SANITY_DISTANCE = 40;
const MAX_PARTIAL_RETRIES = 3;
/** Moving units closer than this push each other's steering point apart. */
/** Centres of two ground units are kept at least this far apart. */
export const MIN_SEPARATION = 16;
/** A unit held by a stationary unit ahead for this many ticks is stalled for good: a unit yielding to it goes on (`holdBack`). Short of it a queue pulling out of a jam keeps its order. */
const HELD_LEADER_TICKS = 30;
/** 2050: a unit this near the end of its path is not held by a unit more than two bodies away (`followPath`). */
const ARRIVAL_HOLD_FREE = 10;
/** 2050: a unit held this many ticks in a row by units that are not its allies goes on past them (`followPath`): an enemy does not step aside when asked, so an idle one beside the route held a walker for good. */
const FOREIGN_HOLD_FREE_TICKS = 60;
/** `unwedge`: a unit whose path-remaining has not come within this of its best on the current path is making no headway; after `WEDGE_ASK_TICKS` such ticks it asks the idle allies beside it to move, after `WEDGE_REPATH_TICKS` it plans again. */
const WEDGE_PROGRESS = 2;
const WEDGE_ASK_TICKS = 30;
const WEDGE_REPATH_TICKS = 60;
/** A wedged 2050 unit with no ally beside it plans again from where it stands after this many ticks without headway (`unwedge`). */
const WEDGE_ALONE_REPATH_TICKS = 150;
/** A unit within this of the end of its path is not wedged, it has arrived. */
const WEDGE_MIN_REMAINING = 4;
/** Moving units closer than this slow down for the one ahead in the order. */
export const SLOW_RADIUS = 28;
const FINAL_SLIDE_SPEED = (2 * 10) / 30;

/**
 * A goal with the extras aircraft need (Milestone 6). `z` is the height of the goal point and `nodes` a multi-node straight-line route
 * (x, y, z each) that ends at `pos`; both only matter for a `direct` goal. The base `Locomotion` interface stays as it was.
 */
export interface LocomotionGoalEx extends LocomotionGoal {
  z?: number;
  nodes?: readonly Vec3[];
  /**
   * EA `setLocomotorGoalPositionExplicit`: keep driving toward the goal and never arrive. The AI decides when it is close enough (a helicopter
   * climbing straight up from its pad has an (x, y) goal it already is at; only the height changes).
   */
  explicit?: boolean;
}

export interface LocomotionConfig {
  /** The `normal` locomotor set in sim units. */
  locomotors: readonly LocomotorDef[];
}

export interface LocomotionImpl extends Locomotion {
  readonly surfaces: readonly Surface[];
  readonly set: LocomotorSet;
  /** The path being followed (raw and smoothed), or null. */
  currentPath(): GamePath | null;
  /** True while the goal itself was unreachable and the path leads to the closest reachable point. */
  readonly goalUnreachable: boolean;
  readonly blockedFrames: number;
  /** Along-path distance left at the last movement update (Infinity when not moving); lets neighbours order themselves. */
  readonly remaining: number;
  /** True while a stationary unit ahead holds this one at a standstill; a unit yielding to it must not be pinned behind it (`holdBack`). */
  readonly held: boolean;
  /** Along-path distance still to go (Infinity with no path). */
  distanceToGoal(): number;
  /** Where the current goal is (after any claim moved it), or null with no goal: what another aircraft reads to pick a holding spot of its own (`path/airSpots.ts`). */
  goalPos(): Vec2 | null;
  /** Invalidates a path that passes a point `reach` accepts; returns whether the route was affected. */
  repath(reach: (x: number, y: number) => boolean, cause?: 'bridge' | 'obstacle'): boolean;
  /** Current Locomotor (kinematics) for tests and the AI. */
  readonly locomotor: Locomotor;
}

function damageOf(obj: SimObject): DamageState {
  return obj.slots.body?.damageState() ?? 'pristine';
}

export function locomotionConfigOf(config: unknown): LocomotionConfig {
  const c = config as Partial<LocomotionConfig> | null | undefined;
  if (c === null || c === undefined || !Array.isArray(c.locomotors) || c.locomotors.length === 0) {
    throw new Error('locomotion config needs a non-empty `locomotors` list (content compiler output)');
  }
  return { locomotors: c.locomotors };
}

/** Creates the locomotion component for `obj` and fills its `locomotion` slot (WP-A's `ai.basic` calls this). */
export function createLocomotion(
  obj: SimObject,
  world: World,
  defs: readonly LocomotorDef[],
  key = 'locomotion',
  /** The object's other locomotor sets (`normalUpgraded`, `taxiing` ...) by name, for `useSet`. */
  otherSets: ReadonlyMap<string, readonly LocomotorDef[]> = new Map(),
  /**
   * Milestone 7: how to derive the definitions again from the object's template and the world's compiled locomotors (the content factory passes it).
   * Present, the component rebinds in `onContentChanged`; absent (a locomotor given as config), it has nothing to follow.
   */
  derive?: () => { defs: readonly LocomotorDef[]; others: ReadonlyMap<string, readonly LocomotorDef[]> },
): Component & LocomotionImpl {
  const mem = {
    normalDefs: defs,
    otherDefs: otherSets,
    upgraded: false,
    set: new LocomotorSet('normal', defs, world.tick, world.rng),
    current: undefined as unknown as Locomotor,
    component: null as Component | null,
    phase: 'idle' as LocomotionState,
    goal: null as LocomotionGoal | null,
    path: null as GamePath | null,
    handle: null as number | null,
    obstacleRepathDeadline: undefined as number | undefined,
    unreachable: false,
    partialRetries: 0,
    lastPartial: false,
    blockedTicks: 0,
    blockedBy: 0,
    faceYaw: null as number | null,
    finalSlide: null as { x: number; y: number } | null,
    initialised: false,
    avoid: null as Set<number> | null,
    remaining: Infinity,
    /** Consecutive ticks a ground unit under way has made no headway though nothing 'holds' it (see `unwedge`). Hashed only while non-zero. */
    wedgedTicks: 0,
    bestDist: Infinity,
    bestPathKey: -1,
    /** Consecutive ticks the unit ahead that held this one was not an ally (`FOREIGN_HOLD_FREE_TICKS`). Not hashed: it only decides whether a hold is kept. */
    foreignHoldTicks: 0,
  };
  mem.current = mem.set.locomotors[0] as Locomotor;

  const groundMovement = !mem.set.airOnly;
  /**
   * 2050 units only (`unwedge`). Zero Hour keeps the engine's original behaviour, where two idle allies a body apart hold a walker for ever, because Zero Hour's recorded state hashes are
   * part of the contract and a long AI match jams somewhere (24 of its scenarios hash differently with the breaker on). Lifting this for Zero Hour is a re-baseline solar.io decides.
   */
  const breaksWedges = obj.template.id.startsWith('u2050.');
  /**
   * 2050 units only (`backOntoTerrain`). EA's `validMovementTerrain` calls a position in an obstacle cell valid: a building's cells are every cell its footprint touches, the
   * collision geometry is what stops a unit, and EA's own comment on `fixInvalidPosition` ("we ignore invalid positions, so when units clip the edge of a building or cliff they
   * don't get stuck") says why. Here the cells are the only wall, and the pathfinder cuts across their corners: a smoothed route accepts an exact diagonal unseen, and an even-sized
   * unit's node is a cell corner, so a step between two nodes runs through the corner cell of a building. The push-out then took the unit back to the nearest free cell, against the
   * path, every tick, and it stood there for ever (solar.io's Conductor between two Interceptors, report 20261025-191210). So a 2050 unit whose centre is in an obstacle cell but outside
   * the footprint that made it is NOT pushed out when the push would lead away from the point it is steering to. A push that agrees with the path is kept,
   * and Zero Hour keeps its push whatever the direction, because its recorded state hashes are part of the contract.
   */
  const standsInObstacleCells = obj.template.id.startsWith('u2050.');


  const isPhase = (p: LocomotionState): boolean => mem.phase === p;
  const pathfinder = (): PathfinderImpl => world.services.pathfinder as PathfinderImpl;
  const physics = (): PhysicsImpl => {
    const p = obj.slots.physics as PhysicsImpl | undefined;
    if (p === undefined) throw new Error(`object ${obj.id} (${obj.template.id}) has locomotion but no physics`);
    return p;
  };
  const wake = (): void => {
    if (mem.component !== null) world.wake(obj, mem.component);
  };

  function env(): MoveEnv {
    const pf = pathfinder();
    return {
      obj,
      physics: physics(),
      terrain: pf.terrain,
      tick: world.tick,
      gravity: world.gameData.gravity,
      damageState: damageOf(obj),
      validTerrain: groundMovement ? (x, y) => {
        const g = pf.grid;
        if (g.overflows(x, y)) return false;
        // EA `validMovementTerrain(layer, ...)`: on a bridge the cell is the layer's, and where the layer has none the ground does not count
        const c = cellHere(x, y);
        if (c < 0) return false;
        return (cellSurfaces(g.type[c] as number) & surfaceMask(mem.current.surfaces)) !== 0;
      } : null,
    };
  }

  /** The grid cell under a point on the object's layer (the ground cell on the ground); -1 when the layer has no cell there. */
  function cellHere(x: number, y: number): number {
    const g = pathfinder().grid;
    if (obj.pathLayer === 0) return g.index(g.cellX(x), g.cellY(y));
    return g.cellOn(obj.pathLayer, Math.floor((x - g.originX) / 10), Math.floor((y - g.originY) / 10));
  }

  function chooseLocomotor(): void {
    if (mem.set.locomotors.length < 2) return;
    const g = pathfinder().grid;
    const cell = cellHere(obj.pos.x, obj.pos.y);
    if (cell < 0) return;
    const found = mem.set.find(cellSurfaces(g.type[cell] as number));
    if (found !== undefined) mem.current = found;
  }

  function surfaceList(): readonly Surface[] {
    return mem.set.surfaces;
  }

  function inUnsupportedShoreClip(): boolean {
    if (obj.pathLayer !== 0) return false;
    const type = pathfinder().grid.type[cellHere(obj.pos.x, obj.pos.y)] as number;
    return (type === PATH_CELL_WATER || type === PATH_CELL_CLIFF) && (cellSurfaces(type) & mem.set.mask) === 0;
  }

  function requestPath(target: Vec2): void {
    mem.obstacleRepathDeadline = undefined;
    const pf = pathfinder();
    const g = mem.goal as LocomotionGoal;
    const opts: PathRequestOptionsEx = { surfaces: surfaceList(), mode: g.attackTarget !== undefined ? 'attack' : 'move' };
    if (g.attackTarget !== undefined) {
      opts.attackDistance = g.arriveWithin;
      opts.attackTarget = g.attackTarget;
    }
    if (mem.avoid !== null) opts.avoid = mem.avoid;
    mem.handle = pf.request(obj, target, opts);
    mem.phase = 'waitingForPath';
  }

  function replanInvalidatedRoute(target: Vec2): void {
    mem.path = null;
    mem.blockedTicks = 0;
    mem.blockedBy = 0;
    requestPath(target);
  }

  function stationaryClaim(): void {
    if (!groundMovement) return;
    const pf = pathfinder();
    const snapped = pf.snapPosition(obj, obj.pos);
    pf.claimGoalExact(obj, snapped);
    mem.finalSlide = null;
  }

  function beginDirect(target: Vec2): void {
    const ex = mem.goal as LocomotionGoalEx | null;
    if (ex !== null && ex.nodes !== undefined && ex.nodes.length > 0) {
      // a multi-node flight route: the current position, then every node in order (EA `AIFollowPathState` with a path prepended by the current position)
      const route = new GamePath();
      route.append(obj.pos.x, obj.pos.y, obj.pos.z, true);
      for (const n of ex.nodes) route.append(n.x, n.y, n.z, true);
      for (let i = 0; i + 1 < route.length; i++) route.setNextOptimized(i, i + 1);
      mem.path = route;
    } else {
      const z = ex !== null && ex.z !== undefined ? ex.z : pathfinder().terrain.heightAt(target.x, target.y);
      mem.path = aircraftPath(obj.pos.x, obj.pos.y, target.x, target.y, z);
    }
    mem.phase = 'moving';
    mem.unreachable = false;
  }

  function setGoal(g: LocomotionGoal): void {
    mem.obstacleRepathDeadline = undefined;
    mem.goal = { ...g, pos: { x: g.pos.x, y: g.pos.y } };
    mem.path = null;
    mem.unreachable = false;
    mem.partialRetries = 0;
    mem.lastPartial = false;
    mem.blockedTicks = 0;
    mem.blockedBy = 0;
    mem.avoid = null;
    mem.faceYaw = null;
    mem.finalSlide = null;
    const pf = pathfinder();
    if (mem.handle !== null) pf.cancel(mem.handle);
    mem.handle = null;
    mem.current.startMove(world.tick);
    if (g.mode === 'direct' || mem.set.airOnly) {
      beginDirect(g.pos);
    } else {
      let target = g.pos;
      if (g.attackTarget === undefined) target = pf.claimGoal(obj, g.pos);
      mem.goal = { ...mem.goal, pos: { x: target.x, y: target.y } };
      requestPath(target);
    }
    wake();
  }

  function clearGoal(): void {
    mem.obstacleRepathDeadline = undefined;
    const pf = pathfinder();
    if (mem.handle !== null) pf.cancel(mem.handle);
    mem.handle = null;
    mem.goal = null;
    mem.path = null;
    mem.phase = 'idle';
    mem.unreachable = false;
    mem.blockedTicks = 0;
    if (mem.initialised) stationaryClaim();
    wake();
  }

  function receivePath(res: PathResultEx): void {
    const pf = pathfinder();
    mem.path = res.path;
    mem.unreachable = res.unreachable;
    mem.phase = 'moving';
    mem.blockedTicks = 0;
    mem.blockedBy = 0;
    if (res.blockedByAlly) pf.moveAllies(obj, mem.path);
    const last = mem.path.length - 1;
    if (groundMovement) pf.claimGoalExact(obj, { x: mem.path.x[last] as number, y: mem.path.y[last] as number }, mem.path.layer[last] as number);
    mem.lastPartial = res.partial && !res.unreachable;
  }

  function failPath(): void {
    mem.obstacleRepathDeadline = undefined;
    mem.handle = null;
    mem.phase = 'unreachable';
  }

  function arrive(): void {
    mem.obstacleRepathDeadline = undefined;
    const pf = pathfinder();
    mem.phase = mem.unreachable ? 'unreachable' : 'arrived';
    mem.path = null;
    mem.blockedTicks = 0;
    if (!groundMovement) return;
    const claimed = pf.goalPosition(obj);
    if (claimed !== null) {
      const dx = claimed.x - obj.pos.x;
      const dy = claimed.y - obj.pos.y;
      if (dx * dx + dy * dy >= 100) {
        const snapped = pf.snapPosition(obj, obj.pos);
        pf.claimGoalExact(obj, snapped);
        mem.finalSlide = snapped;
      } else {
        mem.finalSlide = claimed;
      }
    }
  }

  /**
   * Slows a unit that is catching up with another (EA `calculateMaxBlockedSpeed`, simplified). Among moving units
   * closer than `SLOW_RADIUS`, the one with more path left yields to the one with less (ties: the larger id yields),
   * holding back to 70% of the other's speed. That is a total order, so the unit closest to its goal never waits
   * and a crowd cannot deadlock.
   */
  function holdBack(speed: number): number {
    const near = world.services.partition.inRange(obj.pos, SLOW_RADIUS, 'center2d', (o) => o.id !== obj.id && o.layer === 'ground' && o.pathLayer === obj.pathLayer && o.slots.locomotion !== undefined);
    let out = speed;
    for (const o of near) {
      const other = o.slots.locomotion as LocomotionImpl;
      const st = other.state();
      if (st !== 'moving' && st !== 'blocked') continue;
      const theirs = other.remaining;
      if (!(theirs < mem.remaining || (theirs === mem.remaining && o.id < obj.id))) continue;
      // 2050: a leader held at a standstill by a unit ahead is an obstacle, not a pace to follow: capping at 0.7 x 0 pinned its follower for ever (and kept `unwedge` from seeing it)
      if (breaksWedges && other.held) continue;
      const v = o.slots.physics?.velocity;
      const os = v === undefined ? 0 : Math.sqrt(v.x * v.x + v.y * v.y);
      const cap = 0.7 * os;
      if (cap < out) out = cap;
    }
    return out;
  }

  /**
   * A unit wedged between stationary allies. `unitAhead` lets infantry pass infantry and `keepApart` never moves a stationary unit, so two idle allies closer than two bodies, with
   * a path between them, held a walker for ever (the Conductors "stuck between" things; Zero Hour's riflemen do the same). After `WEDGE_ASK_TICKS` it asks the idle allies beside it to
   * step aside (the pathfinder's own `askAllyToMove`, as a blocked unit does), after `WEDGE_REPATH_TICKS` it plans again with their cells made expensive. True when it replanned.
   */
  function unwedge(): boolean {
    const pf = pathfinder();
    const near = world.services.partition.inRange(obj.pos, MIN_SEPARATION + 1, 'center2d', (o) => o.id !== obj.id && o.layer === 'ground' && o.slots.locomotion !== undefined);
    if (mem.wedgedTicks === WEDGE_ASK_TICKS) for (const o of near) pf.askAllyToMove(obj, o, mem.path);
    if (mem.wedgedTicks < WEDGE_REPATH_TICKS || mem.obstacleRepathDeadline !== undefined) return false;
    const avoid = new Set<number>();
    for (const o of near) for (const c of pf.cellsHeldBy(o.id, o.pos.x, o.pos.y)) avoid.add(c);
    // with no ally beside it the unit keeps trying until `WEDGE_ALONE_REPATH_TICKS`, then plans again from where it stands: a route that is getting it nowhere is not kept for ever
    // (a Mason pressed against a Depot's corner at the mouth of a gap jittered on its first route for the whole match, nothing near enough to ask, once the ally in the gap had stepped clear)
    if (avoid.size === 0 && mem.wedgedTicks < WEDGE_ALONE_REPATH_TICKS) return false;
    mem.wedgedTicks = 0;
    if (mem.goal === null) return false;
    mem.avoid = avoid.size === 0 ? null : avoid;
    requestPath({ x: mem.goal.pos.x, y: mem.goal.pos.y });
    return true;
  }

  /**
   * Keeps ground units from overlapping (EA gets this from collision handling, which M4 does not port): a unit
   * closer than `MIN_SEPARATION` to another is moved straight back out along the line between their centres. Of two
   * moving units the one with more path left gives way (ties: the larger id); a unit that is not moving never does,
   * so a stationary unit is never shoved and a moving one is never pushed into terrain it cannot stand on.
   */
  function keepApart(): void {
    // a crusher does not keep apart from an enemy it can squish or out-level: it drives into it (docs/components/squish.md)
    if (noticeRuns(obj)) return; // 2050 Final Notice: it is pushed by no unit
    const near = world.services.partition.inRange(obj.pos, MIN_SEPARATION, 'center2d', (o) => o.id !== obj.id && o.layer === 'ground' && o.pathLayer === obj.pathLayer && o.slots.locomotion !== undefined && !canCrushOrSquish(world, obj, o) && !noticeRuns(o));
    if (near.length === 0) return;
    const g = pathfinder().grid;
    const mask = surfaceMask(surfaceList());
    for (const o of near) {
      const other = o.slots.locomotion as LocomotionImpl;
      const st = other.state();
      const otherMoving = st === 'moving' || st === 'blocked';
      if (otherMoving) {
        const theirs = other.remaining;
        if (!(theirs < mem.remaining || (theirs === mem.remaining && o.id < obj.id))) continue;
      } else if (breaksWedges && mem.wedgedTicks >= WEDGE_ASK_TICKS) {
        // 2050: a walker that has made no headway for `WEDGE_ASK_TICKS` and has asked the idle ally to step aside squeezes past it, as a unit does in Zero Hour's collision handling.
        // Pushing back out of an idle pair a little under two bodies apart undid every step through the gap (a replan went through the same gap), so it jittered there for good.
        continue;
      }
      let dx = obj.pos.x - o.pos.x;
      let dy = obj.pos.y - o.pos.y;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d >= MIN_SEPARATION) continue;
      if (d === 0) {
        dx = obj.id < o.id ? 1 : -1;
        dy = 0;
        d = 1;
      }
      const push = MIN_SEPARATION - d;
      let nx = obj.pos.x + (dx / d) * push;
      let ny = obj.pos.y + (dy / d) * push;
      let c = cellHere(nx, ny);
      if (obj.pathLayer !== 0 && (c < 0 || (cellSurfaces(g.type[c] as number) & mask) === 0)) {
        // on a bridge deck the way straight out is often the impassable side cells: slide out sideways along the deck instead (not in EA, which separates by physics)
        for (const [sx, sy] of [[-dy, dx], [dy, -dx]] as const) {
          const tx = obj.pos.x + (sx / d) * push;
          const ty = obj.pos.y + (sy / d) * push;
          const tc = cellHere(tx, ty);
          if (tc >= 0 && (cellSurfaces(g.type[tc] as number) & mask) !== 0) {
            nx = tx;
            ny = ty;
            c = tc;
            break;
          }
        }
      }
      if (c < 0 || (cellSurfaces(g.type[c] as number) & mask) === 0) continue;
      obj.pos.x = nx;
      obj.pos.y = ny;
    }
  }

  /** True when the point is inside the footprint (its geometry, turned by its heading) of the object `id`: the object's real body, not the whole cells it touches. */
  function insideFootprint(id: number, x: number, y: number): boolean {
    const o = world.get(id);
    if (o === undefined) return false;
    const dx = x - o.pos.x;
    const dy = y - o.pos.y;
    const gm = o.geometry;
    if (gm.shape !== 'box') return dx * dx + dy * dy <= gm.majorRadius * gm.majorRadius;
    const c = cos(o.yaw);
    const s = sin(o.yaw);
    return Math.abs(dx * c + dy * s) <= gm.majorRadius && Math.abs(dy * c - dx * s) <= gm.minorRadius;
  }

  /**
   * EA `fixInvalidPosition`, simplified: a unit whose centre has drifted onto terrain it cannot stand on (momentum
   * through a corner) steers back to the nearest cell it can; null when it is on valid terrain.
   */
  function backOntoTerrain(toward: Vec3): Vec3 | null {
    const g = pathfinder().grid;
    const mask = surfaceMask(surfaceList());
    const cx = g.cellX(obj.pos.x);
    const cy = g.cellY(obj.pos.y);
    const here = cellHere(obj.pos.x, obj.pos.y);
    if (here >= 0 && (cellSurfaces(g.type[here] as number) & mask) !== 0) return null;
    for (let ring = 1; ring <= 4; ring++) {
      let best: Vec3 | null = null;
      let bestD = Infinity;
      for (let j = cy - ring; j <= cy + ring; j++) {
        for (let i = cx - ring; i <= cx + ring; i++) {
          if (Math.max(Math.abs(i - cx), Math.abs(j - cy)) !== ring) continue;
          const c = g.cellOn(obj.pathLayer, i, j);
          if (c < 0) continue;
          if ((cellSurfaces(g.type[c] as number) & mask) === 0) continue;
          const x = g.worldX(i, true);
          const y = g.worldY(j, true);
          const d = (x - obj.pos.x) * (x - obj.pos.x) + (y - obj.pos.y) * (y - obj.pos.y);
          if (d < bestD) {
            bestD = d;
            best = { x, y, z: obj.pos.z };
          }
        }
      }
      if (best !== null) {
        // 2050: standing in the corner cell of a building is allowed when the way out leads away from the path (see `standsInObstacleCells`)
        // A water or cliff cell is the same: a smoothed route cuts the corner of a lake or a cliff between two clear nodes (a Cipher stood on the shore of one for ever, seed 3 v Fray)
        if (standsInObstacleCells && here >= 0
          && (best.x - obj.pos.x) * (toward.x - obj.pos.x) + (best.y - obj.pos.y) * (toward.y - obj.pos.y) < 0
          && (g.type[here] === PATH_CELL_WATER || g.type[here] === PATH_CELL_CLIFF
            || (g.type[here] === PATH_CELL_OBSTACLE && !insideFootprint(g.obstacle[here] as number, obj.pos.x, obj.pos.y)))) return null;
        return best;
      }
    }
    return null;
  }

  /**
   * The distance the arrival test compares (EA `AIUpdateInterface::getLocomotorDistanceToGoal`): in 3-D to the last node for a locomotor with
   * `CloseEnoughDist3D` (a parachute coming straight down); otherwise the distance along the path. (EA also measures a ground hover craft by its flight
   * distance, "because hovercraft are sloppy"; that is not ported, see docs/plans/locomotor-coverage.md.)
   */
  function arrivalDistance(p: GamePath, along: number): number {
    const last = p.length - 1;
    const dx = (p.x[last] as number) - obj.pos.x;
    const dy = (p.y[last] as number) - obj.pos.y;
    if (mem.current.def.closeEnoughDist3D) {
      const dz = (p.z[last] as number) - obj.pos.z;
      return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    return along;
  }

  function followPath(): void {
    const pf = pathfinder();
    const p = mem.path as GamePath;
    const g = mem.goal as LocomotionGoal;
    if (mem.obstacleRepathDeadline !== undefined) {
      const type = pf.grid.type[cellHere(obj.pos.x, obj.pos.y)] as number;
      if ((cellSurfaces(type) & mem.set.mask) !== 0) {
        replanInvalidatedRoute(g.pos);
        return;
      }
      if (world.tick >= mem.obstacleRepathDeadline) {
        // The old route couldn't carry us out of the clip. End the move as a failed search would.
        mem.path = null;
        mem.blockedTicks = 0;
        mem.blockedBy = 0;
        failPath();
        maintain();
        return;
      }
    }
    const e = env();
    const maxSpeed = mem.current.maxSpeed(e.damageState);
    let speed = g.desiredSpeed === undefined || g.desiredSpeed > maxSpeed ? maxSpeed : g.desiredSpeed;
    let steer: Vec3;
    let dist: number;
    if (!groundMovement) {
      const f = p.computeFlightDistToGoal(obj.pos.x, obj.pos.y);
      steer = f.goal;
      dist = f.dist;
    } else {
      const surfaces = surfaceList();
      const cp = p.computePointOnPath(obj.pos.x, obj.pos.y, (ax, ay, bx, by, layer) => pf.linePassable(obj, surfaces, ax, ay, bx, by, true, layer), obj.pathLayer);
      steer = { x: cp.x, y: cp.y, z: cp.z };
      dist = cp.distAlongPath;
      // the path near the unit is on a bridge (or back on the ground): EA `updateLayer` takes the unit onto it only if it is really there
      if (cp.layer !== 0 || obj.pathLayer !== 0) pf.updateLayer(obj, cp.layer); // every tick: a unit that has walked off the end of its bridge is back on the ground
    }


    if (groundMovement) {
      const fix = backOntoTerrain(steer);
      if (fix !== null) {
        steer = fix;
        speed = Math.min(speed, 1);
      }
    }

    // a stationary unit in the next cell holds this one
    let holding = false;
    if (groundMovement) {
      const lookX = obj.pos.x + cos(obj.yaw) * 10;
      const lookY = obj.pos.y + sin(obj.yaw) * 10;
      let id = pf.unitAhead(obj, lookX, lookY);
      const ahead = id === 0 ? undefined : world.get(id);
      if (ahead !== undefined && canCrushOrSquish(world, obj, ahead)) id = 0; // a crushable enemy ahead does not hold a crusher
      // one cell from its path's end a unit is not held by one more than two bodies away: a wide builder's look-ahead footprint reached a Hush 44 away and it stood 4 short of its site for good
      if (breaksWedges && id !== 0 && dist <= ARRIVAL_HOLD_FREE && ahead !== undefined && (ahead.pos.x - obj.pos.x) * (ahead.pos.x - obj.pos.x) + (ahead.pos.y - obj.pos.y) * (ahead.pos.y - obj.pos.y) > 4 * MIN_SEPARATION * MIN_SEPARATION) id = 0;
      if (breaksWedges && id !== 0 && ahead !== undefined && world.relationship(obj.owner, ahead.owner) !== 'allies') {
        if (++mem.foreignHoldTicks > FOREIGN_HOLD_FREE_TICKS) id = 0;
      } else mem.foreignHoldTicks = 0;
      if (id !== 0) {
        holding = true;
        mem.blockedTicks++;
        if (id !== mem.blockedBy) {
          mem.blockedBy = id;
          mem.blockedTicks = 1;
        }
        const other = world.get(id);
        if (mem.blockedTicks === 1 && other !== undefined) pf.askAllyToMove(obj, other, mem.path);
        speed = 0;
      } else {
        mem.blockedTicks = 0;
        mem.blockedBy = 0;
        speed = holdBack(speed);
      }
    }

    mem.remaining = dist;
    mem.current.moveTowardsPosition(e, steer, dist, speed, { value: false });
    if (groundMovement) keepApart();
    if (breaksWedges && groundMovement && !holding && speed > 0 && dist > WEDGE_MIN_REMAINING) {
      // a unit that is trying to go and gets no nearer along its path: the separation push undoes its steps (it was routed between idle allies standing closer than two bodies, or into a
      // pocket of them and a structure's corner), so it jitters on the spot. "Nearer" is measured against the best the current path has given it, not the last tick, as the jitter wins a little back.
      const pathKey = mem.path === null ? -1 : mem.path.length * 31 + (mem.path.x[mem.path.length - 1] as number) + (mem.path.y[mem.path.length - 1] as number) * 10007; // a number, so a checkpoint holds it
      if (mem.bestPathKey !== pathKey || dist < mem.bestDist - WEDGE_PROGRESS) {
        mem.bestPathKey = pathKey;
        mem.bestDist = dist;
        mem.wedgedTicks = 0;
      } else mem.wedgedTicks++;
      if (mem.wedgedTicks > 0 && unwedge()) return;
    } else {
      mem.wedgedTicks = 0;
      mem.bestPathKey = -1;
    }
    setCondition(obj.conditions, 'moving', !(holding && mem.blockedTicks > BLOCKED_STOP_MOVING_TICKS));

    if (holding && mem.blockedTicks >= BLOCKED_REPATH_TICKS && mem.obstacleRepathDeadline === undefined) {
      // wait is over: plan again with the blocker's cells made expensive
      const cells = pf.cellsHeldBy(mem.blockedBy, (world.get(mem.blockedBy) ?? obj).pos.x, (world.get(mem.blockedBy) ?? obj).pos.y);
      mem.avoid = new Set(cells);
      mem.blockedTicks = 0;
      // 2050: the blocker is asked again, with the route it is in the way of, each time the wait ends (its first ask may have come before it was idle, or found no cell off the path)
      const blocker = world.get(mem.blockedBy);
      if (breaksWedges && blocker !== undefined) pf.askAllyToMove(obj, blocker, mem.path);
      requestPath({ x: g.pos.x, y: g.pos.y });
      return;
    }

    // A stale route cannot complete the move while we still need to replan from land.
    if (mem.obstacleRepathDeadline !== undefined || (g as LocomotionGoalEx).explicit === true) return;
    const threshold = g.attackTarget !== undefined || g.arriveWithin <= 0 ? mem.current.closeEnoughDist : g.arriveWithin;
    if (arrivalDistance(p, dist) < threshold) {
      const last = p.length - 1;
      const lx = p.x[last] as number;
      const ly = p.y[last] as number;
      const near = Math.sqrt((obj.pos.x - lx) * (obj.pos.x - lx) + (obj.pos.y - ly) * (obj.pos.y - ly)) <= ARRIVAL_SANITY_DISTANCE;
      if (!groundMovement || near || threshold > ARRIVAL_SANITY_DISTANCE) {
        if (!mem.unreachable && mem.lastPartial && mem.partialRetries < MAX_PARTIAL_RETRIES && g.attackTarget === undefined && near) {
          mem.partialRetries++;
          // the search gave up early (cell cap): continue toward the real goal
          requestPath({ x: g.pos.x, y: g.pos.y });
          return;
        }
        arrive();
      }
    }
  }

  function maintain(): boolean {
    const e = env();
    let constant = false;
    if (mem.faceYaw !== null) {
      const turning = mem.current.moveTowardsAngle(e, mem.faceYaw);
      if (!turning) mem.faceYaw = null;
      else constant = true;
    }
    if (mem.finalSlide !== null) {
      const dx = mem.finalSlide.x - obj.pos.x;
      const dy = mem.finalSlide.y - obj.pos.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 0.25) {
        obj.pos.x = mem.finalSlide.x;
        obj.pos.y = mem.finalSlide.y;
        obj.pos.z = restHeight(world, obj, standHeight(pathfinder().terrain, obj.pos.x, obj.pos.y, obj.pathLayer));
        mem.finalSlide = null;
      } else {
        let d = Math.sqrt(d2);
        if (d < 1) d = 1;
        obj.pos.x += (FINAL_SLIDE_SPEED * dx) / d;
        obj.pos.y += (FINAL_SLIDE_SPEED * dy) / d;
        obj.pos.z = restHeight(world, obj, standHeight(pathfinder().terrain, obj.pos.x, obj.pos.y, obj.pathLayer));
        constant = true;
      }
    }
    const holds = mem.current.maintainCurrentPosition(e);
    return constant || holds;
  }

  function update(_ctx: UpdateContext): Sleep {
    const pf = pathfinder();
    if (!mem.initialised) {
      pf.attach(world);
      mem.initialised = true;
      stationaryClaim();
    }
    chooseLocomotor();
    mem.current.setPhysicsOptions(physics());
    let again = true;
    switch (mem.phase) {
      case 'waitingForPath': {
        const st = mem.handle === null ? 'failed' : pf.status(mem.handle);
        let moved = false;
        if (st === 'ready') {
          const res = pf.take(mem.handle as number) as PathResultEx | null;
          mem.handle = null;
          if (res === null) failPath();
          else {
            receivePath(res);
            moved = true;
          }
        } else if (st !== 'pending') failPath();
        if (moved) followPath();
        else again = maintain() || isPhase('waitingForPath');
        break;
      }
      case 'moving':
        if (mem.path === null) {
          mem.phase = 'idle';
          break;
        }
        followPath();
        break;
      default:
        again = maintain();
        setCondition(obj.conditions, 'moving', false);
        break;
    }
    if (mem.phase === 'arrived' || mem.phase === 'unreachable') setCondition(obj.conditions, 'moving', false);
    if (groundMovement) pf.updatePos(obj);
    setStatus(obj.status, 'airborneTarget', obj.pos.z - restHeight(world, obj, standHeight(pf.terrain, obj.pos.x, obj.pos.y, obj.pathLayer)) > mem.current.def.airborneTargetingHeight);
    const phys = physics();
    const settled = !again && mem.faceYaw === null && mem.finalSlide === null && phys.velocityMagnitude() === 0 && !phys.isMotive() && (mem.phase === 'idle' || mem.phase === 'arrived' || mem.phase === 'unreachable');
    return settled ? SLEEP_FOREVER : 1;
  }

  const impl: LocomotionImpl = withState({
    get surfaces() { return mem.set.surfaces; },
    get set() { return mem.set; },
    get locomotor() { return mem.current; },
    useSet(requested) {
      // EA `chooseLocomotorSet`: a request for the normal set means the upgraded one once the object has been upgraded
      const name = requested === 'normal' && mem.upgraded ? 'normalUpgraded' : requested;
      if (name === mem.set.name) return;
      const target = name === 'normal' ? mem.normalDefs : mem.otherDefs.get(name);
      if (target === undefined || target.length === 0) return;
      // EA `chooseLocomotorSetExplicit` rebuilds the set: new locomotors, so the caps (`setMaxLift` ...) and flags of the old ones are gone
      const kept = mem.current.upgradeSpeed;
      mem.set = new LocomotorSet(name as LocomotorSetName, target, world.tick, world.rng);
      mem.current = mem.set.locomotors[0] as Locomotor;
      // 2050 `upgrade.speed` belongs to the object, not to a set, so it survives the rebuild
      if (kept !== 1) for (const l of mem.set.locomotors) l.setUpgradeSpeedFactor(kept);
    },
    maxSpeed() {
      return mem.current.maxSpeed(env().damageState);
    },
    setUpgraded(flag) {
      mem.upgraded = flag;
      if (mem.set.name === 'normal' || mem.set.name === 'normalUpgraded') impl.useSet(flag ? 'normalUpgraded' : 'normal');
    },
    repath(reach, cause) {
      if (mem.phase !== 'moving' || mem.path === null || mem.goal === null || !groundMovement || mem.goal.mode !== 'path') return false;
      const nodes = mem.path.smoothed();
      let left = impl.distanceToGoal();
      let crosses = false;
      for (let i = nodes.length - 1; i > 0 && left > -1 && !crosses; i--) {
        const a = nodes[i - 1] as Vec3;
        const b = nodes[i] as Vec3;
        const len = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
        const steps = Math.max(1, Math.ceil(len / 5));
        for (let k = 0; k <= steps && !crosses; k++) crosses = reach(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps);
        left -= len;
      }
      if (!crosses) return false;
      if (cause === 'obstacle' && breaksWedges && mem.goal.attackTarget === undefined) {
        if (mem.obstacleRepathDeadline !== undefined) return true;
        if (inUnsupportedShoreClip()) {
          // A move search can report the goal unreachable here before the follower takes its next step onto land.
          mem.obstacleRepathDeadline = world.tick + OBSTACLE_REPATH_GRACE_TICKS;
          return true;
        }
      }
      replanInvalidatedRoute(mem.goal.pos);
      wake();
      return true;
    },
    get goalUnreachable() { return mem.unreachable; },
    get blockedFrames() { return mem.blockedTicks; },
    get remaining() { return mem.phase === 'moving' ? mem.remaining : Infinity; },
    get held() { return mem.phase === 'moving' && mem.blockedBy !== 0 && mem.blockedTicks >= HELD_LEADER_TICKS; },
    setGoal,
    clearGoal,
    state: () => (mem.blockedTicks > BLOCKED_STOP_MOVING_TICKS && mem.phase === 'moving' ? 'blocked' : mem.phase),
    faceTowards(yaw) {
      mem.faceYaw = yaw;
      wake();
    },
    path: () => (mem.path === null ? [] : mem.path.smoothed()),
    currentPath: () => mem.path,
    goalPos: () => (mem.goal === null ? null : { x: mem.goal.pos.x, y: mem.goal.pos.y }),
    distanceToGoal() {
      if (mem.path === null) return Infinity;
      return groundMovement ? mem.path.computePointOnPath(obj.pos.x, obj.pos.y, () => true).distAlongPath : mem.path.computeFlightDistToGoal(obj.pos.x, obj.pos.y).dist;
    },
  }, mem);

  const comp: Component & LocomotionImpl = Object.assign(impl, {
    type: 'locomotion',
    key,
    update,
    /**
     * Milestone 7 (live content): a compiled locomotor this object was derived from changed, or its template's sets now name other ones. The per-object copies
     * (`locomotorFromContent`) are derived again and given to the locomotors in place (`Locomotor.rebind`), so velocity, caps and state stay; a set whose
     * number of locomotors changed is rebuilt (the caps of its old locomotors are gone, as in EA's `chooseLocomotorSetExplicit`).
     */
    onContentChanged(_ctx: Ctx, change: ContentChange) {
      if (derive === undefined) return;
      const used = [...mem.set.locomotors.map((l) => l.def.id), ...[...mem.otherDefs.values()].flat().map((d) => d.id)];
      if (!change.templates.has(obj.template.id) && !used.some((id) => change.locomotors.has(id))) return;
      const fresh = derive();
      mem.normalDefs = fresh.defs;
      mem.otherDefs = fresh.others;
      const target = mem.set.name === 'normal' ? fresh.defs : fresh.others.get(mem.set.name);
      if (target === undefined || target.length === 0) return;
      if (target.length === mem.set.locomotors.length) {
        mem.set.locomotors.forEach((l, i) => l.rebind(target[i] as LocomotorDef));
      } else {
        mem.set = new LocomotorSet(mem.set.name, target, world.tick, world.rng);
        mem.current = mem.set.locomotors[0] as Locomotor;
      }
    },
    onDie() {
      mem.obstacleRepathDeadline = undefined;
      const pf = world.services.pathfinder;
      if (mem.handle !== null) pf.cancel(mem.handle);
      mem.handle = null;
      mem.path = null;
      mem.phase = 'idle';
    },
    writeHash(h: HashWriter) {
      h.str(mem.set.name);
      if (mem.upgraded && mem.set.name !== 'normalUpgraded') h.bool(true);
      h.str(mem.phase);
      h.u8(mem.unreachable ? 1 : 0);
      h.u32(mem.blockedTicks);
      h.u32(mem.blockedBy);
      h.u32(mem.partialRetries);
      if (mem.wedgedTicks >= WEDGE_ASK_TICKS) h.u32(mem.wedgedTicks); // only a unit that has really been wedged adds to the hash, so no run without one changes
      h.i32(mem.handle === null ? -1 : mem.handle);
      h.u8(mem.goal === null ? 0 : 1);
      if (mem.goal !== null) {
        h.f64(mem.goal.pos.x); h.f64(mem.goal.pos.y); h.f64(mem.goal.arriveWithin);
        h.f64(mem.goal.desiredSpeed ?? -1);
        h.u32(mem.goal.attackTarget ?? 0);
        h.str(mem.goal.mode);
        const ex = mem.goal as LocomotionGoalEx;
        if (ex.z !== undefined || ex.explicit === true) {
          h.f64(ex.z ?? 0);
          h.bool(ex.explicit === true);
        }
      }
      h.f64(mem.faceYaw ?? 99);
      h.u8(mem.finalSlide === null ? 0 : 1);
      if (mem.finalSlide !== null) { h.f64(mem.finalSlide.x); h.f64(mem.finalSlide.y); }
      h.u32(mem.path === null ? 0 : mem.path.length);
      if (mem.path !== null) {
        for (let i = 0; i < mem.path.length; i++) { h.f64(mem.path.x[i] as number); h.f64(mem.path.y[i] as number); h.i32(mem.path.nextOpt[i] as number); }
      }
      mem.current.writeHash(h);
      if (mem.obstacleRepathDeadline !== undefined) { h.u8(0xd1); h.u32(mem.obstacleRepathDeadline); }
    },
  });
  mem.component = comp;
  obj.slots.locomotion = comp;
  return comp;
}

/** Registry factory for the `locomotion` component type (config: `LocomotionConfig`). */
export const locomotionFactory: ComponentFactory = {
  type: 'locomotion',
  phase: 'normal',
  status: 'partial',
  create(obj: SimObject, config: unknown, ctx: CreateContext) {
    const c = config as Partial<LocomotionConfig> | null | undefined;
    if (c !== null && c !== undefined && Array.isArray(c.locomotors)) return createLocomotion(obj, ctx.world, locomotionConfigOf(config).locomotors);
    // compiled content: the template's `normal` locomotor set resolved through SimContent.locomotors
    const set = ctx.template.locomotorSets?.find((s) => s.set === 'normal') ?? ctx.template.locomotorSets?.[0];
    const defsOf = (refs: readonly string[]): LocomotorDef[] => refs.map((r) => ctx.world.content.locomotors?.get(r)).filter((d) => d !== undefined).map((d) => locomotorFromContent(d));
    const defs = defsOf(set?.refs ?? []);
    const others = new Map<string, readonly LocomotorDef[]>();
    for (const s of ctx.template.locomotorSets ?? []) if (s.set !== (set?.set ?? 'normal')) others.set(s.set, defsOf(s.refs));
    // Milestone 7: the same derivation again, from the object's CURRENT template (an `overlay.apply` updated it in place)
    const derive = (): { defs: readonly LocomotorDef[]; others: ReadonlyMap<string, readonly LocomotorDef[]> } => {
      const t = obj.template;
      const normal = t.locomotorSets?.find((s) => s.set === 'normal') ?? t.locomotorSets?.[0];
      const next = new Map<string, readonly LocomotorDef[]>();
      for (const s of t.locomotorSets ?? []) if (s.set !== (normal?.set ?? 'normal')) next.set(s.set, defsOf(s.refs));
      return { defs: defsOf(normal?.refs ?? []), others: next };
    };
    return createLocomotion(obj, ctx.world, defs.length > 0 ? defs : locomotionConfigOf(config).locomotors, 'locomotion', others, defs.length > 0 ? derive : undefined);
  },
};
