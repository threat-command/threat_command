// The `dock` AI behaviour: EA `AIDockMachine` (AIDock.cpp), shared by supply trucks, Chinooks and anything repaired at a repair
// dock (plan 6.7, docs/components/dock.md). Registered with `World.registerAiBehaviour('dock', ...)`; `AiSlot.dock(target, source)`
// runs it. States, as EA defines them:
//   approach -> waitForClearance -> (advance -> waitForClearance)* -> moveToEntry -> moveToDock -> processDock -> moveToExit
// A failed approach, wait or advance ends the behaviour; a failed entry, dock or process leaves through the exit. While waiting,
// a docker that has reached its slot moves up whenever the slot ahead is free (the dock admits the first docker to reach a slot).
// Not ported: the machine lock that makes the docker deaf to orders while inside (an order interrupts it and the dock is told to
// forget it), the drone helper, and the rally-point leg (no dock kind in the rules uses it).

import type { AiBehaviour, AiBehaviourEnv, AiCommandSource, Command, CommandSource, ComponentFactory, HashWriter, ObjectId, SimObject, Vec2, World } from '../../contracts';
import { canTransferSuppliesAt } from '../../supply/transfer';
import { setGatherCycle } from '../../supply/gather';
import { groundHeight } from '../../construction/queries';
import type { LocomotionImpl } from '../../move/locomotion';
import { dockOf } from '../../dock';
import { findPositionAround } from '../../spatial/findPosition';
import type { DockSlotImpl } from '../../dock';
import { BLOCKED_REPATH_TICKS, CONTINUE, FAILURE, SUCCESS, holdPosition } from '../machine';
import type { AiEnv } from '../machine';
import { persistClasses } from '../../persist/registry';
import { atan2, cos, sin } from '../../math/dmath';

export const dockBehaviourFactories: readonly ComponentFactory[] = [];

/** Seconds a docker waits in line before giving up (`30*LOGICFRAMES_PER_SECOND`, AIDock.cpp:282). */
export const WAIT_FOR_CLEARANCE_TICKS = 30 * 30;
/** An aircraft being served flies back to the dock point when it has drifted farther than this. */
export const STATION_KEEPING_RADIUS = 6;

/**
 * An aircraft docking at a supply source does not work from its cruising height: it comes down to this share of it for the dock's actions and climbs back when it leaves.
 * EA's Chinook shows a net on a rope at the dock (the `DOCKING` model condition); a flier with no such art lowers a cable of its own, and both need the aircraft low enough
 * for the line to reach the ground (docs/components/supply-visuals.md).
 */
export const DOCK_HOVER_FRACTION = 0.3;
/** ...and never lower than this far above the dock's own top, so the aircraft hovers over a building instead of inside it (EA's combat drop does the same: `getMaxHeightAbovePosition + MinDropHeight`, ChinookAIUpdate.cpp:731). */
export const DOCK_ROOF_CLEARANCE = 10;
/** An aircraft counts as settled at the dock when it is this close to its hover height. */
export const DOCK_SETTLE_TOLERANCE = 3;
/** The descent ends this many ticks after the aircraft reached the dock point even if the height did not settle (a lift-limited locomotor). */
export const DOCK_SETTLE_TIMEOUT_TICKS = 150;

/**
 * 2050 only (a supply truck whose template id starts `u2050.`; Zero Hour's trucks keep the engine's behaviour, where a blocked approach re-plans for ever): a truck whose approach has made
 * no headway for `JAM_TICKS` is jammed. Three Haulers in the lane between the Supply Yard and the warehouse, two loaded for the yard and one empty for the warehouse, stood head to head for
 * the rest of the game: each held the next, each re-planned the same blocked path, and the AI's watchdog skips a truck that is docking. So the lowest-ranked jammed truck gives way: it
 * leaves its approach slot, backs off `YIELD_DISTANCE` away from the others and the dock, waits `YIELD_WAIT_TICKS` and queues again. Rank: a truck with boxes (bound for the centre) before
 * an empty one, then the lower id. A truck that no neighbour outranks and is still stuck after `JAM_GIVE_UP_TICKS` ends the behaviour, so the truck's own machine wants a dock again; after
 * `MAX_YIELDS` gives way it does the same.
 */
export const JAM_TICKS = 90;
export const JAM_GIVE_UP_TICKS = 450;
export const JAM_PROGRESS = 6;
export const JAM_NEIGHBOUR_RADIUS = 48;
export const YIELD_DISTANCE = 80;
export const YIELD_WAIT_TICKS = 90;
export const YIELD_MOVE_TICKS = 180;
export const MAX_YIELDS = 4;

type Phase = 'approach' | 'wait' | 'advance' | 'toEntry' | 'toDock' | 'settle' | 'process' | 'toExit' | 'yield' | 'yieldWait';

class DockBehaviour implements AiBehaviour {
  readonly name = 'dock';
  private phase: Phase = 'approach';
  private index = -1;
  private waitSince = 0;
  private nextAction = 0;
  /** The move in progress. */
  private goal: Vec2 | null = null;
  /** Where an aircraft keeps itself while the dock works on it (the dock point). */
  private anchor: Vec2 | null = null;
  private blockedFor = 0;
  /** An aircraft at the dock: the cruising height it will climb back to (null while it has not been lowered), and the tick it began to settle. */
  private cruise: number | null = null;
  private settleSince = 0;
  /** The tick the current dock action interval began (the gather cycle the client draws is `actionStart` to `nextAction`). */
  private actionStart = 0;
  /** 2050 trucks: the spot the approach is judged from and since when it has not moved (`JAM_TICKS`), how often the truck gave way, and when its give-way wait ends. */
  private watch: Vec2 | null = null;
  private watchSince = 0;
  private seenSince = 0;
  private yields = 0;
  private yieldSince = 0;
  private yieldUntil = 0;
  private readonly u2050: boolean;

  constructor(private readonly obj: SimObject, private readonly world: World, private readonly targetId: ObjectId) {
    this.u2050 = obj.template.id.startsWith('u2050.') && obj.slots.supplyTruck !== undefined;
  }

  private dock(): DockSlotImpl | undefined {
    return dockOf(this.world.get(this.targetId));
  }

  // ----- movement (the base of every moving state is EA's AIInternalMoveToState) ---------------------

  private startMove(env: AiBehaviourEnv, to: Vec2): void {
    this.goal = { x: to.x, y: to.y };
    this.blockedFor = 0;
    const loco = env.loco();
    if (loco === undefined) return;
    const closeEnough = (env as Partial<AiEnv>).cfg?.closeEnough ?? 1;
    loco.setGoal({ pos: { x: to.x, y: to.y }, mode: this.obj.layer === 'air' ? 'direct' : 'path', arriveWithin: closeEnough });
  }

  /** 'moving', or 'done' when the unit has arrived (or cannot get closer). */
  private stepMove(env: AiBehaviourEnv): 'moving' | 'done' {
    const loco = env.loco();
    const g = this.goal;
    if (loco === undefined || g === null) return 'done';
    switch (loco.state()) {
      case 'arrived':
      case 'unreachable':
        this.hold(env);
        return 'done';
      case 'blocked':
        if (++this.blockedFor > BLOCKED_REPATH_TICKS) {
          this.blockedFor = 0;
          this.startMove(env, g);
        }
        return 'moving';
      case 'idle':
        if (this.blockedFor++ > 1) {
          this.hold(env);
          return 'done';
        }
        this.startMove(env, g);
        return 'moving';
      default:
        this.blockedFor = 0;
        return 'moving';
    }
  }

  /** Starts a move, or reports it done at once when the unit already stands there. */
  private moveOrArrive(env: AiBehaviourEnv, to: Vec2): boolean {
    const dx = to.x - this.obj.pos.x;
    const dy = to.y - this.obj.pos.y;
    if (dx * dx + dy * dy < 1) {
      this.goal = null;
      return true;
    }
    this.startMove(env, to);
    return false;
  }

  /** Stops where it is: a helicopter keeps hovering there (`holdPosition`), anything else just drops the goal. */
  private hold(env: AiBehaviourEnv): void {
    this.goal = null;
    if ((env as Partial<AiEnv>).cfg !== undefined) holdPosition(env as AiEnv);
    else env.loco()?.clearGoal();
  }

  // ----- 2050 trucks: a jammed approach gives way --------------------------------------------------------

  /** Whether `a` goes before `b` in a jam: loaded before empty, then the lower id. */
  private outranks(a: SimObject, b: SimObject): boolean {
    const la = (a.slots.supplyTruck?.boxes() ?? 0) > 0 ? 0 : 1;
    const lb = (b.slots.supplyTruck?.boxes() ?? 0) > 0 ? 0 : 1;
    return la !== lb ? la < lb : a.id < b.id;
  }

  /** Ticks the truck has gone without moving `JAM_PROGRESS`. */
  private stuckFor(): number {
    const p = this.obj.pos;
    const w = this.watch;
    if (w === null || (p.x - w.x) * (p.x - w.x) + (p.y - w.y) * (p.y - w.y) > JAM_PROGRESS * JAM_PROGRESS) {
      this.watch = { x: p.x, y: p.y };
      this.watchSince = this.world.tick;
      return 0;
    }
    return this.world.tick - this.watchSince;
  }

  /** The approach or advance of a 2050 truck: null while it is not jammed, else what the behaviour returns (CONTINUE after starting to give way, FAILURE to give up). */
  private jam(loc: AiBehaviourEnv, dock: DockSlotImpl): number | null {
    if (!this.u2050) return null;
    const stuck = this.stuckFor();
    if (stuck < JAM_TICKS) return null;
    const near = this.world.services.partition.inRange(this.obj.pos, JAM_NEIGHBOUR_RADIUS, 'center2d', (o) => o.id !== this.obj.id && o.owner === this.obj.owner && o.slots.supplyTruck !== undefined && o.slots.ai?.stateName() === 'behaviour.dock');
    if (near.some((o) => this.outranks(o, this.obj)) && this.yields < MAX_YIELDS) return this.giveWay(loc, dock, near);
    return stuck >= JAM_GIVE_UP_TICKS ? FAILURE : null;
  }

  /**
   * A 2050 truck waiting in the dock's line while a higher-ranked truck of its owner stands blocked beside it for `JAM_TICKS` (the waiting truck stands in that one's lane, and only an idle ally is
   * asked to move aside): it gives way as a jammed one does. Looked at every 10 ticks.
   */
  private yieldToBlocked(loc: AiBehaviourEnv, dock: DockSlotImpl): number | null {
    if ((this.world.tick + this.obj.id) % 10 !== 0) return null;
    const near = this.world.services.partition.inRange(this.obj.pos, JAM_NEIGHBOUR_RADIUS, 'center2d', (o) => o.id !== this.obj.id && o.owner === this.obj.owner && o.slots.supplyTruck !== undefined && o.slots.ai?.stateName() === 'behaviour.dock' && o.slots.locomotion?.state() === 'blocked' && this.outranks(o, this.obj));
    if (near.length === 0) {
      this.seenSince = 0;
      return null;
    }
    if (this.seenSince === 0) this.seenSince = this.world.tick;
    if (this.world.tick - this.seenSince < JAM_TICKS || this.yields >= MAX_YIELDS) return null;
    this.seenSince = 0;
    return this.giveWay(loc, dock, near);
  }

  /** Backs away from the other trucks and the dock, off the lane, and frees the approach slot meanwhile. */
  private giveWay(loc: AiBehaviourEnv, dock: DockSlotImpl, near: readonly SimObject[]): number {
    const target = this.world.get(this.targetId);
    const pts: Vec2[] = near.map((o) => o.pos);
    if (target !== undefined) pts.push(target.pos);
    let ax = 0;
    let ay = 0;
    if (pts.length > 0) {
      ax = this.obj.pos.x - pts.reduce((n, q) => n + q.x, 0) / pts.length;
      ay = this.obj.pos.y - pts.reduce((n, q) => n + q.y, 0) / pts.length;
    }
    if (ax * ax + ay * ay < 1) {
      ax = -cos(this.obj.yaw);
      ay = -sin(this.obj.yaw);
    }
    const len = Math.sqrt(ax * ax + ay * ay);
    const goal = { x: this.obj.pos.x + (ax / len) * YIELD_DISTANCE, y: this.obj.pos.y + (ay / len) * YIELD_DISTANCE, z: this.obj.pos.z };
    const spot = findPositionAround(this.world, goal, { minRadius: 0, maxRadius: 60, pathableFrom: this.obj, startAngle: atan2(ay, ax) });
    if (spot === null) return FAILURE;
    dock.cancel(this.obj);
    this.index = -1;
    this.yields++;
    this.phase = 'yield';
    this.yieldSince = this.world.tick;
    this.startMove(loc, { x: spot.x, y: spot.y });
    return CONTINUE;
  }

  /** The back-off leg, then the wait; then the truck queues for the dock again. */
  private yielding(loc: AiBehaviourEnv, dock: DockSlotImpl): number {
    if (this.phase === 'yield') {
      if (this.stepMove(loc) === 'moving' && this.world.tick < this.yieldSince + YIELD_MOVE_TICKS) return CONTINUE;
      this.hold(loc);
      this.phase = 'yieldWait';
      // staggered by id, so two trucks that gave way together do not come back in the same tick
      this.yieldUntil = this.world.tick + YIELD_WAIT_TICKS + (this.obj.id % 4) * 15;
      return CONTINUE;
    }
    if (this.world.tick < this.yieldUntil) return CONTINUE;
    const r = dock.reserveApproach(this.obj);
    if (r === null) return FAILURE; // the dock filled while it waited
    this.index = r.index;
    this.phase = 'approach';
    this.watch = null;
    if (this.moveOrArrive(loc, r.pos)) return this.afterApproach(dock);
    return CONTINUE;
  }

  // ----- an aircraft at the dock -----------------------------------------------------------------------

  private locomotor(env: AiBehaviourEnv): LocomotionImpl['locomotor'] | undefined {
    const loco = env.loco() as Partial<LocomotionImpl> | undefined;
    return this.obj.layer === 'air' ? loco?.locomotor : undefined;
  }

  /** EA `Locomotor::setPreferredHeight` (the Chinook's combat drop does the same, ChinookAIUpdate.cpp:740): the aircraft's height is steered to the lower one. */
  private lowerToDock(env: AiBehaviourEnv): void {
    const l = this.locomotor(env);
    if (l === undefined || this.cruise !== null || l.preferredHeight <= 0) return;
    this.cruise = l.preferredHeight;
    const top = (this.world.get(this.targetId)?.geometry.height ?? 0) + DOCK_ROOF_CLEARANCE;
    l.preferredHeight = Math.min(l.preferredHeight, Math.max(l.preferredHeight * DOCK_HOVER_FRACTION, top));
  }

  private raiseFromDock(env: AiBehaviourEnv): void {
    if (this.cruise === null) return;
    const l = this.locomotor(env);
    if (l !== undefined) l.preferredHeight = this.cruise;
    this.cruise = null;
  }

  /** Whether the aircraft has come down to its dock hover height (always true for anything that was not lowered). */
  private settled(env: AiBehaviourEnv): boolean {
    const l = this.locomotor(env);
    if (l === undefined || this.cruise === null) return true;
    return this.obj.pos.z - groundHeight(this.world, this.obj.pos.x, this.obj.pos.y) <= l.preferredHeight + DOCK_SETTLE_TOLERANCE;
  }

  /** The interval the client draws: a warehouse's box (while there is stock and room), a center's delivery (while the unit carries anything). */
  private recordCycle(dock: DockSlotImpl): void {
    const truck = this.obj.slots.supplyTruck;
    let mode: 'gather' | 'deliver' | null = null;
    if (truck !== undefined) {
      if (dock.kind === 'supplyWarehouse' && (dock.boxesStored?.() ?? 0) > 0 && truck.boxes() < truck.maxBoxes()) mode = 'gather';
      else if (dock.kind === 'supplyCenter' && truck.boxes() > 0) mode = 'deliver';
    }
    setGatherCycle(this.obj, mode === null ? null : { mode, start: this.actionStart, end: this.nextAction });
  }

  // ----- phases ---------------------------------------------------------------------------------------

  onEnter(env: AiBehaviourEnv): number {
    this.phase = 'approach';
    const dock = this.dock();
    if (dock === undefined) return FAILURE;
    const r = dock.reserveApproach(this.obj);
    if (r === null) return FAILURE; // the dock is full
    this.index = r.index;
    if (this.moveOrArrive(env, r.pos)) return this.afterApproach(dock);
    return CONTINUE;
  }

  private afterApproach(dock: DockSlotImpl): number {
    this.watch = null;
    dock.onApproachReached(this.obj);
    this.phase = 'wait';
    this.waitSince = this.world.tick;
    return CONTINUE;
  }

  private beginEntry(env: AiBehaviourEnv, dock: DockSlotImpl): number {
    this.phase = 'toEntry';
    this.index = -1;
    this.lowerToDock(env);
    if (this.moveOrArrive(env, dock.enterPos(this.obj))) return this.afterEntry(env, dock);
    return CONTINUE;
  }

  private afterEntry(env: AiBehaviourEnv, dock: DockSlotImpl): number {
    dock.onEnterReached(this.obj);
    this.phase = 'toDock';
    if (this.moveOrArrive(env, dock.dockPos(this.obj))) return this.afterDockArrived(env, dock);
    return CONTINUE;
  }

  /** At the dock point: an aircraft that is still above its hover height settles first, so the dock's timers (and the line the client draws) start with it low. */
  private afterDockArrived(env: AiBehaviourEnv, dock: DockSlotImpl): number {
    if (this.settled(env)) return this.afterDockReached(dock);
    const at = dock.dockPos(this.obj);
    this.anchor = { x: at.x, y: at.y };
    this.phase = 'settle';
    this.settleSince = this.world.tick;
    return CONTINUE;
  }

  private afterDockReached(dock: DockSlotImpl): number {
    dock.onDockReached(this.obj);
    this.phase = 'process';
    const at = dock.dockPos(this.obj);
    this.anchor = this.obj.layer === 'air' ? { x: at.x, y: at.y } : null;
    this.actionStart = this.world.tick;
    this.nextAction = this.world.tick + this.actionDelay();
    this.recordCycle(dock);
    return CONTINUE;
  }

  /** Ticks between the dock's actions for this docker (a supply truck's own delay per dock kind; 0 for anything else). */
  private actionDelay(): number {
    const dock = this.world.get(this.targetId);
    return dock === undefined ? 0 : (this.obj.slots.supplyTruck?.actionDelayFor(dock) ?? 0);
  }

  /** An aircraft drifts on its momentum after arriving; while it is being served it flies back to the dock point when it has wandered. */
  private keepStation(env: AiBehaviourEnv): number {
    const a = this.anchor;
    const loco = env.loco();
    if (a !== null && loco !== undefined && loco.state() !== 'moving' && loco.state() !== 'waitingForPath') {
      const dx = a.x - this.obj.pos.x;
      const dy = a.y - this.obj.pos.y;
      if (dx * dx + dy * dy > STATION_KEEPING_RADIUS * STATION_KEEPING_RADIUS) this.startMove(env, a);
    }
    return CONTINUE;
  }

  private beginExit(env: AiBehaviourEnv): number {
    const dock = this.dock();
    if (dock === undefined) return FAILURE;
    this.phase = 'toExit';
    setGatherCycle(this.obj, null);
    this.raiseFromDock(env);
    if (this.moveOrArrive(env, dock.exitPos(this.obj))) return this.finish(dock);
    return CONTINUE;
  }

  private finish(dock: DockSlotImpl): number {
    dock.onExitReached(this.obj);
    return SUCCESS;
  }

  /** A 2050 aircraft the dock has let go (a disabled Ferry leaves the dock, `supply/flyingHarvester.ts`) is no longer the one the dock serves, so it leaves instead of working on. */
  private dismissed(dock: DockSlotImpl): boolean {
    return this.u2050 && this.obj.layer === 'air' && !dock.isClearToEnter(this.obj);
  }

  update(env: AiBehaviourEnv): number {
    const dock = this.dock();
    switch (this.phase) {
      case 'approach':
        if (dock === undefined) return FAILURE;
        if (this.stepMove(env) === 'done') return this.afterApproach(dock);
        return this.jam(env, dock) ?? CONTINUE;
      case 'yield':
      case 'yieldWait':
        if (dock === undefined) return FAILURE;
        return this.yielding(env, dock);
      case 'wait':
        if (dock === undefined) return FAILURE;
        if (dock.isClearToAdvance(this.obj, this.index)) {
          const a = dock.advanceApproach(this.obj, this.index);
          if (a === null) return FAILURE;
          this.index = a.index;
          this.phase = 'advance';
          if (this.moveOrArrive(env, a.pos)) return this.afterApproach(dock);
          return CONTINUE;
        }
        if (dock.isClearToEnter(this.obj)) return this.beginEntry(env, dock);
        if (this.u2050) {
          const r = this.yieldToBlocked(env, dock);
          if (r !== null) return r;
        }
        if (this.world.tick > this.waitSince + WAIT_FOR_CLEARANCE_TICKS) return FAILURE;
        return CONTINUE;
      case 'advance':
        if (dock === undefined) return FAILURE;
        if (this.stepMove(env) === 'done') return this.afterApproach(dock);
        return this.jam(env, dock) ?? CONTINUE;
      case 'toEntry':
        if (dock === undefined || this.dismissed(dock)) return this.beginExit(env);
        return this.stepMove(env) === 'done' ? this.afterEntry(env, dock) : CONTINUE;
      case 'toDock':
        if (dock === undefined || this.dismissed(dock)) return this.beginExit(env);
        return this.stepMove(env) === 'done' ? this.afterDockArrived(env, dock) : CONTINUE;
      case 'settle':
        if (dock === undefined || this.dismissed(dock)) return this.beginExit(env);
        if (this.settled(env) || this.world.tick - this.settleSince >= DOCK_SETTLE_TIMEOUT_TICKS) return this.afterDockReached(dock);
        return this.keepStation(env);
      case 'process':
        if (dock === undefined || this.dismissed(dock)) return this.beginExit(env);
        if (this.world.tick < this.nextAction) return this.keepStation(env);
        this.actionStart = this.world.tick;
        this.nextAction = this.world.tick + this.actionDelay();
        if (!dock.action(this.obj)) return this.beginExit(env);
        this.recordCycle(dock);
        return CONTINUE;
      case 'toExit':
        if (dock === undefined) return FAILURE;
        return this.stepMove(env) === 'done' ? this.finish(dock) : CONTINUE;
    }
  }

  onExit(env: AiBehaviourEnv): void {
    // an order that interrupts the docker (or the end of the behaviour) tells the dock to forget it
    this.dock()?.cancel(this.obj);
    setGatherCycle(this.obj, null);
    this.raiseFromDock(env);
    this.hold(env);
  }

  writeHash(h: HashWriter): void {
    h.str(this.phase);
    h.u32(this.targetId);
    h.i32(this.index);
    h.u32(this.waitSince);
    h.u32(this.nextAction);
    h.u32(this.blockedFor);
    h.u32(this.settleSince);
    h.u32(this.actionStart);
    if (this.yields > 0) {
      // only a truck that has given way adds to the hash, so no run without a jam changes
      h.u32(this.yields);
      h.u32(this.yieldSince);
      h.u32(this.yieldUntil);
    }
    h.bool(this.cruise !== null);
    if (this.cruise !== null) h.f64(this.cruise);
    h.bool(this.anchor !== null);
    if (this.anchor !== null) {
      h.f64(this.anchor.x);
      h.f64(this.anchor.y);
    }
    h.bool(this.goal !== null);
    if (this.goal !== null) {
      h.f64(this.goal.x);
      h.f64(this.goal.y);
    }
  }
}

/** EA `ActionManager::canDockAt` (ActionManager.cpp:300): trucks may dock where they can transfer supplies; anything damaged may dock at an ally's repair dock. */
export function canDockAt(world: World, obj: SimObject, dest: SimObject): boolean {
  const dock = dockOf(dest);
  if (dock === undefined) return false;
  if (obj.slots.supplyTruck !== undefined) return canTransferSuppliesAt(world, obj, dest);
  if (dock.kind !== 'repair') return false;
  const body = obj.slots.body;
  return body !== undefined && body.health < body.maxHealth && world.relationship(obj.owner, dest.owner) === 'allies';
}

/** The `dock` command: a truck remembers the dock it was sent to (EA `SupplyTruckAIUpdate::privateDock`), then the behaviour runs. */
function dockHandler(world: World, c: Command, source?: CommandSource): void {
  if (c.type !== 'dock') return;
  const target = world.get(c.target);
  for (const id of c.objects) {
    const obj = world.get(id);
    if (obj === undefined) continue;
    const ai = obj.slots.ai;
    // A computer player's order is EA's `aiDock` called straight from `AIPlayer` (AIPlayer.cpp:336, 374, 1111), which asks nothing of `canDockAt`; that check belongs to the
    // control bar. It matters: the AI sends a supply truck that stands idle with no boxes back to its supply centre to restart it (the truck then docks, delivers nothing and wants a warehouse).
    const allowed = source === 'ai' ? target !== undefined && dockOf(target) !== undefined : target !== undefined && canDockAt(world, obj, target);
    if (ai === undefined || target === undefined || !allowed) {
      world.emit({ type: 'commandRejected', player: c.player, commandType: 'dock', objects: [id], reason: 'invalidTarget' });
      continue;
    }
    if (obj.slots.supplyTruck !== undefined) obj.slots.supplyTruck.preferredDock = target.id;
    ai.dock(target.id, 'player');
  }
}

export function registerDockBehaviours(world: World): void {
  world.registerAiBehaviour('dock', (obj, w, arg) => new DockBehaviour(obj, w, (arg as { target: ObjectId }).target));
  world.registerCommandHandler('dock', dockHandler);
}

export type { AiCommandSource };

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(DockBehaviour);
