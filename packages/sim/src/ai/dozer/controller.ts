// The dozer controller: EA `DozerAIUpdate` (DozerAIUpdate.cpp) and its two state machines, docs/components/dozer.md.
//
// EA runs a second machine next to the unit's AI: the primary machine (idle / build / repair) whose action states drive
// the unit through pick position -> move -> do the work. Here the controller sits beside the M4 AI machine in the same
// component: it reads `ai.isIdle()` and commands the machine with the raw (un-wrapped) slot, exactly as EA's states call
// `aiMoveToPosition`. A command from the player cancels the current task first (`aiDoCommand`'s default branch), which the
// wrapper installed by the factory arranges.

import { disabledBit } from '@threat-command/packs/sim';
import type { AiSlot, HashWriter, ObjectId, SimObject, Vec2, Vec3, World } from '../../contracts';
import { advanceConstruction } from '../../construction/progress';
import { findPositionAroundZ } from '../../spatial/findPosition';
import { setCondition, hasStatus } from '../../core/status';
import { isDown, isStructure } from '../../construction/queries';
import { attemptHealingFromSoleBenefactor, soleBenefactor } from '../../construction/state';
import { distanceSquared } from '../../spatial/distance';
import { boundingCircleRadius } from '../../spatial/geometry';
import { bridgeControllerOf, bridgeOfTower, repairedObject } from '../../bridge';
import { pathfinderOf } from '../../construction/queries';
import { atan2 } from '../../math/dmath';
import { angleDiff } from '../../math/angles';
import { persistClasses } from '../../persist/registry';

export const TASK_BUILD = 0;
export const TASK_REPAIR = 1;
type Task = typeof TASK_BUILD | typeof TASK_REPAIR;
const TASKS: readonly Task[] = [TASK_BUILD, TASK_REPAIR];

const START = 0;
const ACTION = 1;
const END = 2;

/** `MIN_ACTION_TOLERANCE` (DozerAIUpdate.cpp:68): the dozer starts working once this near its action position. */
export const MIN_ACTION_TOLERANCE = 70;
/** `SLOP` (DozerAIUpdate.cpp:345). */
const ACTION_SLOP = 15;
/** `MAX_Z_DELTA` (DozerAIUpdate.cpp:1903): a work position may differ this much in height from the target. */
const MAX_Z_DELTA = 10;
/** The end position lies this many cells from the work position (DozerAIUpdate.cpp:2019, 5 cells of 10). */
const END_DISTANCE = 50;
/** A claim on a repair target lasts the tick it is made and the next (`attemptHealingFromSoleBenefactor(..., 2)`). */
const REPAIR_CLAIM_TICKS = 2;
/**
 * Facing the work (deviation from EA, by request: EA's dozer and worker never turn to the site, they work in whatever heading they arrived with; only SpecialAbilityUpdate has a face step).
 * The worker turns toward the site at its locomotor's turn rate before it starts and keeps the heading while it works. EA's own threshold for "facing" (`AIFaceState`, REL_THRESH).
 */
export const FACE_THRESHOLD = 0.035;
/** A worker that cannot reach the heading (a locomotor with no turn rate, a blocked turn) starts after this many ticks, so a task never stalls on facing. */
export const FACE_TIMEOUT_TICKS = 90;
/** Ticks between looks at the world while the dozer is idle and nothing is pending. */
export const IDLE_POLL_TICKS = 10;

export interface DozerConfig {
  repairHealthPercentPerSecond: number;
  boredTimeTicks: number;
  boredRange: number;
}

interface Point { valid: boolean; x: number; y: number }

type ActionState = 'pick' | 'move' | 'do';
type BuildSub = 'select' | 'moving' | 'facing' | 'building';

// persist: shell - filled by the constructor, so a load's rebuilt object registers its own controller
const controllers = new WeakMap<SimObject, DozerController>();

/** The dozer controller of an object, if it is a dozer. */
export function controllerOf(obj: SimObject | undefined): DozerController | undefined {
  return obj === undefined ? undefined : controllers.get(obj);
}

export class DozerController {
  /** Target per task (0 = none) and the tick the order was given on. */
  private readonly target: [ObjectId, ObjectId] = [0, 0];
  private readonly orderTick: [number, number] = [0, 0];
  private readonly dock: Point[][] = [[], []];
  /** Primary machine: -1 idle, else the task whose action machine runs. */
  private current: Task | -1 = -1;
  private action: ActionState = 'pick';
  private sub: BuildSub = 'select';
  private began = false;
  /** The tick a worker still turning to face its site starts working anyway. */
  private faceDeadline = 0;
  private idleSince = 0;

  constructor(
    private readonly obj: SimObject,
    private readonly world: World,
    private readonly raw: AiSlot,
    private readonly cfg: DozerConfig,
  ) {
    for (const t of TASKS) this.dock[t] = [0, 1, 2].map(() => ({ valid: false, x: 0, y: 0 }));
    controllers.set(obj, this);
  }

  // ----- queries (the DozerSlot) -------------------------------------------------------------------

  taskOf(): 'none' | 'build' | 'repair' {
    if (this.current === TASK_BUILD) return 'build';
    if (this.current === TASK_REPAIR) return 'repair';
    return 'none';
  }

  /** True once a build of `structure` has brought the dozer to its work position: it is turning to the site or constructing, however far from the structure's centre that spot lies. */
  atWork(structure: ObjectId): boolean {
    return this.current === TASK_BUILD && this.target[TASK_BUILD] === structure && (this.sub === 'facing' || this.sub === 'building');
  }

  isTaskPending(task: Task): boolean {
    return this.target[task] !== 0;
  }

  isAnyTaskPending(): boolean {
    return this.target[TASK_BUILD] !== 0 || this.target[TASK_REPAIR] !== 0;
  }

  taskTarget(task: Task): ObjectId {
    return this.target[task];
  }

  /** The task given most recently that is still pending (EA `getMostRecentCommand`), or -1. */
  private mostRecent(): Task | -1 {
    let best: Task | -1 = -1;
    let bestTick = 0;
    for (const t of TASKS) {
      if (this.isTaskPending(t) && this.orderTick[t] > bestTick) {
        best = t;
        bestTick = this.orderTick[t];
      }
    }
    return best;
  }

  // ----- tasks ---------------------------------------------------------------------------------------

  /** EA `findGoodBuildOrRepairPosition` (DozerAIUpdate.cpp:1879): the closest spot to the dozer that the dozer can get to. */
  private workPosition(target: SimObject): Vec2 {
    const o = this.obj;
    let ox = o.pos.x - target.pos.x;
    let oy = o.pos.y - target.pos.y;
    let oz = o.pos.z - target.pos.z;
    const len = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (len > 0) {
      const scale = target.geometry.majorRadius / 2 / len; // biases the search toward the dozer's side
      ox *= scale;
      oy *= scale;
      oz *= scale;
    } else {
      ox = oy = oz = 0;
    }
    const working: Vec3 = { x: target.pos.x + ox, y: target.pos.y + oy, z: target.pos.z + oz };
    const air = o.layer === 'air';
    // 2050 (not EA): a work point the builder cannot get close enough to is turned down. The zones call a pocket between two buildings reachable, but the pathfinder moves the goal out of it to
    // the nearest cell the builder's body fits on; when that is farther than `allowed` below, the builder stops there short of the site and the primary machine picks the same point again
    // for the rest of the match. Zero Hour keeps EA's pick.
    const radius = boundingCircleRadius(o.geometry);
    const arrive = !air && o.template.id.startsWith('u2050.') ? { arriveWithin: Math.max(MIN_ACTION_TOLERANCE, radius + ACTION_SLOP) + radius } : {};
    const found = findPositionAroundZ(this.world, working, { minRadius: 0, maxRadius: 100, pathableFrom: o, startAngle: 'random', ...(air ? { ignore: target.id } : {}), ...arrive }, air ? 1e10 : MAX_Z_DELTA);
    return found !== null ? { x: found.x, y: found.y } : { x: working.x, y: working.y };
  }

  /** EA `DozerAIUpdate::newTask`. */
  newTask(task: Task, target: SimObject): void {
    if (this.isTaskPending(task)) this.cancelTask(task);
    const pos = this.workPosition(target);
    if (task === TASK_BUILD) target.builder = this.obj.id; // even thinking about building makes us its builder
    const d = this.dock[task] as Point[];
    d[START] = { valid: true, x: pos.x, y: pos.y };
    d[ACTION] = { valid: true, x: pos.x, y: pos.y };
    let ox = pos.x - target.pos.x;
    let oy = pos.y - target.pos.y;
    const len = Math.sqrt(ox * ox + oy * oy);
    if (len > 0) {
      ox = (ox / len) * END_DISTANCE;
      oy = (oy / len) * END_DISTANCE;
    }
    d[END] = { valid: true, x: pos.x + ox, y: pos.y + oy };
    this.target[task] = target.id;
    this.orderTick[task] = this.world.tick;
    this.resetPrimary();
  }

  /** `internalTaskComplete` / `internalCancelTask`: forget the task and its dock points. */
  private forget(task: Task): void {
    if (task === TASK_REPAIR) this.releaseBridgeScaffold(this.target[TASK_REPAIR]);
    this.target[task] = 0;
    this.orderTick[task] = 0;
    for (const p of this.dock[task] as Point[]) p.valid = false;
    setCondition(this.obj.conditions, 'activelyConstructing', false);
  }

  /** When a repair ends, a tower's scaffold goes away (WorkerAIUpdate.cpp:855). */
  private releaseBridgeScaffold(targetId: ObjectId): void {
    const t = this.world.get(targetId);
    if (t === undefined || !t.template.kinds.includes('bridgeTower')) return;
    bridgeControllerOf(this.world.get(bridgeOfTower(t)))?.removeScaffolding();
  }

  private resetPrimary(): void {
    this.idleSince = this.world.tick; // the idle state starts its bored timer when it is entered
    this.current = -1;
    this.action = 'pick';
    this.sub = 'select';
  }

  /** EA `cancelTask`: forgets the task, stops the unit and lets the primary machine choose again. */
  cancelTask(task: Task): void {
    this.forget(task);
    this.raw.stop();
    this.resetPrimary();
  }

  /** `aiIdle(CMD_FROM_AI)`: stops the unit without touching its tasks (`BuildAssistant::buildObjectNow`). */
  stopFromAi(): void {
    this.raw.stop();
  }

  /** The current task, or every pending one (what a player order cancels, `aiDoCommand` default branch). */
  cancelCurrent(): void {
    if (this.current !== -1) this.cancelTask(this.current);
  }

  // ----- the update ----------------------------------------------------------------------------------

  /** One tick of the primary machine. Returns ticks until the controller needs to run again. */
  update(): number {
    if (hasStatus(this.obj.status, 'dying') || hasStatus(this.obj.status, 'destroyed')) return Number.POSITIVE_INFINITY;
    const tick = this.world.tick;

    // validate the repair task each tick (DozerAIUpdate.cpp:1610)
    if (this.current === TASK_REPAIR) {
      const t = this.world.get(this.target[TASK_REPAIR]);
      if (t === undefined || !this.canRepair(t)) this.cancelTask(TASK_REPAIR);
    }

    if (this.current === -1) {
      if (!this.raw.isIdle()) this.idleSince = tick;
      if (this.raw.isIdle()) {
        const recent = this.mostRecent();
        if (recent !== -1) {
          this.current = recent;
          this.action = 'pick';
          this.sub = 'select';
          this.began = false;
        }
      }
      if (this.current === -1) {
        if (tick - this.idleSince > this.cfg.boredTimeTicks && !this.isAnyTaskPending()) {
          this.idleSince = tick;
          const victim = this.findObjectToRepair();
          if (victim !== undefined) this.repair(victim);
        }
        return this.isAnyTaskPending() ? 1 : IDLE_POLL_TICKS;
      }
    }
    this.runAction(this.current);
    return 1;
  }

  private runAction(task: Task): void {
    const goal = this.world.get(this.target[task]);
    switch (this.action) {
      case 'pick': {
        if (goal === undefined || isDown(goal)) {
          this.cancelTask(task);
          return;
        }
        const start = (this.dock[task] as Point[])[START] as Point;
        this.raw.moveTo({ x: start.x, y: start.y });
        this.action = 'move';
        return;
      }
      case 'move': {
        if (goal === undefined || isDown(goal)) return this.failAction();
        const benefactor = soleBenefactor(this.world, goal.id);
        if (task === TASK_REPAIR && benefactor !== 0 && benefactor !== this.obj.id) {
          this.forget(task); // someone beat me to it
          return this.failAction();
        }
        if (task === TASK_BUILD && goal.builder !== this.obj.id) {
          this.forget(task); // somebody else took over this building
          return this.failAction();
        }
        const start = (this.dock[task] as Point[])[START] as Point;
        const d2 = distanceSquared(this.obj.pos, this.obj.geometry, { x: start.x, y: start.y, z: this.obj.pos.z }, null, 'boundingCircle2d');
        const allowed = Math.max(MIN_ACTION_TOLERANCE, boundingCircleRadius(this.obj.geometry) + ACTION_SLOP);
        if (d2 <= allowed * allowed) {
          if (task === TASK_BUILD) {
            setCondition(goal.conditions, 'awaitingConstruction', false);
            setCondition(goal.conditions, 'partiallyConstructed');
            setCondition(goal.conditions, 'activelyBeingConstructed');
          }
          this.action = 'do';
          this.sub = 'select';
          this.began = false;
        } else if (this.raw.isIdle()) {
          this.action = 'pick'; // the move failed: choose again
        }
        return;
      }
      case 'do':
        return this.doAction(task, goal);
    }
  }

  /** A failing action state returns the primary machine to idle (EA `EXIT_MACHINE_WITH_FAILURE`); the task stays pending. */
  private failAction(): void {
    this.resetPrimary();
  }

  /** `DozerActionDoActionState::update`. */
  private doAction(task: Task, goal: SimObject | undefined): void {
    if (goal === undefined || isDown(goal)) return this.failAction();
    if (((this.obj.disabled[0] ?? 0) & (1 << disabledBit('unmanned'))) !== 0) return this.failAction(); // sniped
    const w = this.world;
    if (task === TASK_BUILD) {
      if (goal.owner !== this.obj.owner) return this.failAction(); // changed sides in mid build
      const action = (this.dock[task] as Point[])[ACTION] as Point;
      if (this.sub === 'select') {
        if (action.valid) this.raw.moveTo({ x: action.x, y: action.y });
        this.sub = 'moving';
      }
      if (this.sub === 'moving' && this.raw.isIdle()) this.beginFacing();
      if (this.sub === 'facing' && !this.facingDone(goal)) return;
      if (this.sub !== 'building') return;
      this.faceTarget(goal); // keep the heading if the worker was nudged
      setCondition(this.obj.conditions, 'activelyConstructing');
      if (!this.began) {
        this.began = true;
        w.emit({ type: 'constructionBegan', builder: this.obj.id, id: goal.id });
      }
      goal.producer = this.obj.id;
      goal.builder = this.obj.id;
      if (advanceConstruction(w, goal, this.obj)) {
        const end = (this.dock[task] as Point[])[END] as Point;
        this.forget(task);
        this.resetPrimary();
        this.raw.moveTo(end.valid ? { x: end.x, y: end.y } : { x: this.obj.pos.x, y: this.obj.pos.y });
      }
      return;
    }
    // repair (a bridge tower stands for its bridge: the bridge's own health is what the dozer restores)
    const healed = repairedObject(w, goal);
    const body = healed.slots.body;
    if (body === undefined || body.health >= body.maxHealth) {
      this.forget(task);
      this.resetPrimary();
      return;
    }
    if (this.sub === 'select') {
      // EA heals while the dozer is still rolling up to its work position, and that stays: a dozer already pointing at the structure starts at once;
      // one that is not waits until it has stopped (a turn cannot be ordered mid-move) and then turns to face it.
      if (!this.raw.isIdle()) {
        if (!this.isFacing(goal)) return;
        this.sub = 'building';
      } else this.beginFacing();
    }
    if (this.sub === 'facing' && !this.facingDone(goal)) return;
    this.faceTarget(goal);
    setCondition(this.obj.conditions, 'activelyConstructing');
    // a bridge is repaired at a tower, under a scaffold that must be all the way up before the healing starts (DozerAIUpdate.cpp:686-718)
    if (goal.template.kinds.includes('bridgeTower')) {
      const ctl = bridgeControllerOf(w.get(bridgeOfTower(goal)));
      ctl?.createScaffolding();
      if (ctl?.isScaffoldInMotion() === true) return;
    }
    const amount = Math.fround((body.maxHealth * (this.cfg.repairHealthPercentPerSecond / 100)) / 30);
    if (!attemptHealingFromSoleBenefactor(w, healed.id, amount, this.obj.id, REPAIR_CLAIM_TICKS)) {
      this.forget(task);
      this.resetPrimary();
      this.failAction();
    }
  }

  // ----- facing the work -----------------------------------------------------------------------------

  private beginFacing(): void {
    this.sub = 'facing';
    this.faceDeadline = this.world.tick + FACE_TIMEOUT_TICKS;
  }

  /** In the facing sub-state: true (and on to the work) once the heading is right or the deadline passed. */
  private facingDone(goal: SimObject): boolean {
    if (this.faceTarget(goal) || this.world.tick >= this.faceDeadline) {
      this.sub = 'building'; // the one "working" sub-state of build and repair alike
      return true;
    }
    return false;
  }

  /** True when the worker already points at `goal` (within `FACE_THRESHOLD`), or has no locomotor to turn with. */
  private isFacing(goal: SimObject): boolean {
    if (this.obj.slots.locomotion === undefined) return true;
    const dx = goal.pos.x - this.obj.pos.x;
    const dy = goal.pos.y - this.obj.pos.y;
    if (dx * dx + dy * dy < 1) return true; // standing on the centre: no heading to take
    return Math.abs(angleDiff(this.obj.yaw, atan2(dy, dx))) <= FACE_THRESHOLD;
  }

  /** Turns a stopped worker toward `goal` at its locomotor's turn rate; true when it already faces it. A moving worker is left to its move. */
  private faceTarget(goal: SimObject): boolean {
    if (this.isFacing(goal)) return true;
    if (!this.raw.isIdle()) return false;
    this.obj.slots.locomotion?.faceTowards(atan2(goal.pos.y - this.obj.pos.y, goal.pos.x - this.obj.pos.x));
    return false;
  }

  // ----- the player-facing actions ------------------------------------------------------------------

  /** EA `ActionManager::canRepairObject` (ActionManager.cpp:383) for this dozer. */
  canRepair(target: SimObject): boolean {
    if (this.world.relationship(this.obj.owner, target.owner) === 'enemies') return false;
    const bridgeKind = target.template.kinds.includes('bridge') || target.template.kinds.includes('bridgeTower');
    // a bridge can be destroyed and brought back by repair; anything else that is down stays down
    if (isDown(target) && !bridgeKind) return false;
    if (hasStatus(this.obj.status, 'underConstruction') || hasStatus(target.status, 'underConstruction')) return false;
    if (!isStructure(target)) return false;
    if (bridgeKind && this.world.gameData.bridgeRepair === false) return false; // the shipped game's "repairing bridges is cut"
    const body = repairedObject(this.world, target).slots.body;
    if (body === undefined || body.health >= body.maxHealth) return false;
    return this.obj.containedBy === null;
  }

  /** EA `ActionManager::canResumeConstructionOf` (ActionManager.cpp:453): null when this dozer may take the structure over, else why not. */
  resumeRefusal(target: SimObject): 'invalidTarget' | 'busy' | null {
    if (this.world.relationship(this.obj.owner, target.owner) !== 'allies') return 'invalidTarget';
    if (!hasStatus(target.status, 'underConstruction') || isDown(this.obj)) return 'invalidTarget';
    if (target.builder !== null) {
      const other = controllerOf(this.world.get(target.builder));
      // the builder is on it only while that dozer is actually working on this structure
      if (other !== undefined && other !== this && other.taskOf() === 'build' && other.taskTarget(TASK_BUILD) === target.id) return 'busy';
    }
    return null;
  }

  resume(structure: SimObject): boolean {
    if (this.resumeRefusal(structure) !== null) return false;
    if (this.current === -1) this.raw.stop(); // no task right now: go idle so the order is answered at once
    this.newTask(TASK_BUILD, structure);
    return true;
  }

  /**
   * EA `findGoodBuildOrRepairPositionAndTarget` (DozerAIUpdate.cpp:1924): a bridge is repaired at one of its towers, the nearest one the dozer can get to.
   * Returns the tower to work on, or undefined when no tower can be reached.
   */
  private towerToRepair(bridge: SimObject): SimObject | undefined {
    const ctl = bridgeControllerOf(bridge);
    if (ctl === undefined) return undefined;
    const pf = pathfinderOf(this.world);
    let best: SimObject | undefined;
    let bestD = Infinity;
    for (const id of ctl.towers) {
      const t = this.world.get(id);
      if (t === undefined) continue;
      const p = this.workPosition(t);
      if (pf !== null && !pf.reachable(this.obj.pos, p, ['ground'])) continue;
      const d = (this.obj.pos.x - p.x) * (this.obj.pos.x - p.x) + (this.obj.pos.y - p.y) * (this.obj.pos.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  repair(order: SimObject): boolean {
    let target = order;
    if (order.template.kinds.includes('bridge')) {
      if (!this.canRepair(order)) return false;
      const tower = this.towerToRepair(order);
      if (tower === undefined) return false;
      target = tower;
    }
    // already repairing this target (canAcceptNewRepair)
    if (this.current === TASK_REPAIR && this.target[TASK_REPAIR] === target.id) return false;
    // or any other tower of the same bridge
    if (this.current === TASK_REPAIR && target.template.kinds.includes('bridgeTower')) {
      const other = this.world.get(this.target[TASK_REPAIR]);
      if (other !== undefined && other.template.kinds.includes('bridgeTower') && bridgeOfTower(other) === bridgeOfTower(target)) return false;
    }
    if (!this.canRepair(target)) return false;
    const benefactor = soleBenefactor(this.world, target.id);
    if (benefactor !== 0 && benefactor !== this.obj.id) return false;
    if (this.current === -1) this.raw.stop();
    this.newTask(TASK_REPAIR, target);
    return true;
  }

  /** EA `findObjectToRepair`: the closest own structure within the bored range that can be repaired. */
  private findObjectToRepair(): SimObject | undefined {
    const near = this.world.services.partition.inRange(this.obj.pos, this.cfg.boredRange, 'center2d', (o) => o.owner === this.obj.owner && isStructure(o));
    return near.find((o) => this.canRepair(o));
  }

  writeHash(h: HashWriter): void {
    h.u32(this.target[0]);
    h.u32(this.target[1]);
    h.u32(this.orderTick[0]);
    h.u32(this.orderTick[1]);
    for (const t of TASKS) {
      for (const p of this.dock[t] as Point[]) {
        h.bool(p.valid);
        h.f64(p.x);
        h.f64(p.y);
      }
    }
    h.i32(this.current);
    h.str(this.action);
    h.str(this.sub);
    h.bool(this.began);
    h.u32(this.faceDeadline);
    h.u32(this.idleSince);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(DozerController);
