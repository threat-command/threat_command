// Owner: WP-A. The Worker (GLA milestone): one object that is both dozer and supply gatherer. Two brains over `ai/dozer` and `supply/truck`, arbitrated as EA does (a pending dozer task wins, a
// forced-wanting worker gathers until given an order, an idle worker gets bored after `BoredTime` and repairs within `BoredRange`).
// Engine type: `ai.worker`. EA: WorkerAIUpdate (WorkerAIUpdate.cpp:250-1331). Spec: docs/components/ai-worker.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.2.
//
// EA's `WorkerAIUpdate` owns three machines: the unit AI (the M4 machine here), the dozer machine (`DozerController`, unchanged from the Dozer) and the supply-truck machine (`SupplyTruck`, unchanged
// from the Chinook and the China truck), and a MASTER machine with two states, `AS_DOZER` (the default) and `AS_SUPPLY_TRUCK`:
//   dozer -> truck   the supply truck sub-machine wants to enter: it was forced into wanting (a new Supply Stash makes its free worker gather; a crippled warehouse) or the unit AI is docking
//   truck -> dozer   the sub-machine does not want to enter and sits in `busy` (nothing supplying is going on); or a dozer order (construct, resume, repair) was given, which sends the unit idle,
//                    puts the master back in `AS_DOZER` and drops the preferred dock ("If we are dozing, we don't want any supply truck stuff going on")
// Leaving a state resets its sub-machine. Only the active sub-machine runs. A player's order other than repair/resume cancels the dozer's current task first (`aiDoCommand`'s default branch).
// The worker's money-per-trip boost (`UpgradedSupplyBoost`) is paid once the player owns `Upgrade_GLAWorkerShoes` (EA looks the upgrade up by that name).

import type { AiSlot, Component, ComponentFactory, DozerSlot, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../../contracts';
import { SLEEP_FOREVER } from '../../contracts';
import { constructStructure } from '../../construction/construct';
import { geomCollides } from '../../construction/geom';
import { hasStatus } from '../../core/status';
import { findPositionAround } from '../../spatial/findPosition';
import { boundingCircleRadius } from '../../spatial/geometry';
import { SupplyTruck, readSupplyTruckConfig } from '../../supply/truck';
import { buildAi } from '../basic';
import { DozerController } from '../dozer/controller';
import type { DozerConfig } from '../dozer/controller';
import { persistClasses, withState } from '../../persist/registry';

/** The master machine's two states (`AS_DOZER`, `AS_SUPPLY_TRUCK`). */
const AS_DOZER = 0;
const AS_SUPPLY_TRUCK = 1;
type Master = typeof AS_DOZER | typeof AS_SUPPLY_TRUCK;

/** What the AI player and the tests may ask of a worker (EA `isCurrentlyFerryingSupplies`, `isForcedIntoWantingState`, `getAIStateType`). */
export interface WorkerStatus {
  /** `AS_DOZER` / `AS_SUPPLY_TRUCK` as `dozer` / `supplyTruck`. */
  readonly master: 'dozer' | 'supplyTruck';
  /** The supply sub-machine is wanting a dock or docking: the AI must not use the worker as a dozer (AIPlayer.cpp:3226). */
  readonly ferryingSupplies: boolean;
  /** A new stash (or a crippled warehouse) forced it to gather and it has not yet tried (AIPlayer.cpp:3226). */
  readonly forcedIntoWanting: boolean;
  /** The supply sub-machine's state name (`busy`, `idle`, `wanting`, `regrouping`, `docking`). */
  readonly supplyState: string;
  /** The dozer's task: `none`, `build` or `repair`. */
  readonly dozerTask: 'none' | 'build' | 'repair';
}

interface WorkerImpl {
  status(): WorkerStatus;
}

// persist: shell - filled by the factory, so a load's rebuilt object registers its own brain
const workers = new WeakMap<SimObject, WorkerImpl>();

/** The worker status of an object, or undefined when it has no `ai.worker`. */
export function workerStatusOf(obj: SimObject | undefined): WorkerStatus | undefined {
  return obj === undefined ? undefined : workers.get(obj)?.status();
}

function dozerConfigOf(config: unknown): DozerConfig {
  const c = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return { repairHealthPercentPerSecond: num(c.repairHealthPercentPerSecond, 0), boredTimeTicks: num(c.boredTimeTicks, 0), boredRange: num(c.boredRange, 0) };
}

/** EA `getUpgradedSupplyBoost`: the ruleset's supply-boost upgrade (`gameData.hooks.workerSupplyBoostUpgrade`), or null when it names none or the content lacks it. */
function shoesUpgradeId(world: World): string | null {
  const id = world.content.gameData.hooks.workerSupplyBoostUpgrade;
  return id !== null && world.content.upgrades.has(id) ? id : null;
}

/** Moves `obj` to the nearest free spot just outside its producer's footprint when it stands inside it (a deviation from EA, see `create`). */
export function stepOutOfProducer(world: World, obj: SimObject): boolean {
  const producer = obj.producer === null ? undefined : world.get(obj.producer);
  if (producer === undefined || !producer.template.kinds.includes('structure')) return false;
  const probe = { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 } as const;
  if (!geomCollides(obj.pos.x, obj.pos.y, probe, 0, producer.pos.x, producer.pos.y, producer.geometry, producer.yaw)) return false;
  const reach = boundingCircleRadius(producer.geometry);
  const spot = findPositionAround(world, producer.pos, { minRadius: reach, maxRadius: reach + 40 });
  if (spot === null) return false;
  obj.pos.x = spot.x;
  obj.pos.y = spot.y;
  obj.pos.z = spot.z;
  world.services.partition.update(obj);
  return true;
}

class WorkerBrain implements WorkerImpl {
  master: Master = AS_DOZER;

  constructor(
    private readonly obj: SimObject,
    private readonly world: World,
    private readonly raw: AiSlot,
    readonly ctl: DozerController,
    readonly truck: SupplyTruck,
    private readonly wake: () => void,
  ) {}

  /** The unit's AI as the world sees it (the task-cancelling wrapper): the truck machine reads it. */
  private get ai(): AiSlot {
    return this.obj.slots.ai as AiSlot;
  }

  status(): WorkerStatus {
    return {
      master: this.master === AS_DOZER ? 'dozer' : 'supplyTruck',
      ferryingSupplies: this.truck.isCurrentlyFerryingSupplies(),
      forcedIntoWanting: this.truck.isForcedIntoWantingState(),
      supplyState: this.truck.stateName,
      dozerTask: this.ctl.taskOf(),
    };
  }

  /** `WorkerStateMachine::supplyTruckSubMachineWantsToEnter`: forced into wanting, or the unit AI is already docking. */
  private wantsToEnterTruck(): boolean {
    return this.truck.isForcedIntoWantingState() || this.ai.stateName() === 'behaviour.dock';
  }

  /** The master machine's transition conditions, checked before the active sub-machine runs. */
  private masterTransitions(): void {
    if (this.master === AS_DOZER) {
      if (this.wantsToEnterTruck()) {
        this.ctl.cancelCurrent(); // `ActAsDozerState::onExit`: resetDozerBrain
        this.master = AS_SUPPLY_TRUCK;
      }
    } else if (!this.wantsToEnterTruck() && this.truck.isBusy()) {
      // `supplyTruckSubMachineReadyToLeave`: it is not on its way in, and "active and busy" means it is doing nothing supply related
      this.truck.resetToDefaultState(); // `ActAsSupplyTruckState::onExit`: resetSupplyTruckBrain
      this.master = AS_DOZER;
    }
  }

  /** EA `exitingSupplyTruckState`, called by `newTask`/`construct`: "slap it upside the head" - idle the unit, back to dozing, forget the preferred dock. */
  leaveTruckMode(): void {
    this.truck.preferredDock = null; // "If we are dozing, we don't want any supply truck stuff going on"
    if (this.master === AS_SUPPLY_TRUCK) {
      this.raw.stop();
      this.truck.resetToDefaultState();
      this.master = AS_DOZER;
    }
    this.wake();
  }

  update(): Sleep {
    if (hasStatus(this.obj.status, 'dying') || hasStatus(this.obj.status, 'destroyed')) return SLEEP_FOREVER;
    this.masterTransitions();
    return this.master === AS_DOZER ? this.ctl.update() : this.truck.update();
  }

  writeHash(h: HashWriter): void {
    h.u8(this.master);
    this.ctl.writeHash(h);
    this.truck.writeHash(h);
  }
}

/** A player's order other than repair/resume/construct cancels the dozer's current task before it runs (`WorkerAIUpdate::aiDoCommand`, default branch). */
// persist: derived - the machine's slot and the dozer controller, reachable through the slots and the worker brain (the component's $state)
function withTaskCancel(raw: AiSlot, ctl: DozerController): AiSlot {
  const cancelThen = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A): void => {
    ctl.cancelCurrent();
    fn(...args);
  };
  return {
    ...raw,
    moveTo: cancelThen(raw.moveTo),
    attackMove: cancelThen(raw.attackMove),
    attackObject: cancelThen(raw.attackObject),
    attackPosition: cancelThen(raw.attackPosition),
    guardPosition: cancelThen(raw.guardPosition),
    guardObject: cancelThen(raw.guardObject),
    stop: cancelThen(raw.stop),
    dock: (target, source) => {
      if (source === 'player') ctl.cancelCurrent();
      raw.dock(target, source);
    },
    enter: (target, source) => {
      if (source === 'player') ctl.cancelCurrent();
      raw.enter(target, source);
    },
  };
}

export const aiWorkerFactory: ComponentFactory = {
  type: 'ai.worker',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    const world = ctx.world;
    const build = buildAi('ai.worker', obj, config, world, false);
    const raw = obj.slots.ai as AiSlot;
    const component = build.component;
    const wake = (): void => world.wake(obj, component);

    // persist: derived - the dozer controller the worker brain holds (published as the component's $state)
    const ctl = new DozerController(obj, world, raw, dozerConfigOf(config));
    const supplyCfg = readSupplyTruckConfig(config);
    supplyCfg.boostUpgrade = shoesUpgradeId(world);
    const truck = new SupplyTruck(obj, world, supplyCfg, () => true, wake);
    const worker = new WorkerBrain(obj, world, raw, ctl, truck, wake);
    workers.set(obj, worker);

    // the dozer's surface, with EA's `newTask` side effect on the supply brain
    const dozer: DozerSlot = {
      construct(template, pos, yaw, reconstruct = false) {
        const r = constructStructure(world, obj, ctl, template, pos, yaw, reconstruct);
        if (r.ok) worker.leaveTruckMode();
        return r;
      },
      resume(structure: ObjectId): boolean {
        const s = world.get(structure);
        const ok = s !== undefined && ctl.resume(s);
        if (ok) worker.leaveTruckMode();
        return ok;
      },
      repair(target: ObjectId): boolean {
        const t = world.get(target);
        const ok = t !== undefined && ctl.repair(t);
        if (ok) worker.leaveTruckMode();
        return ok;
      },
      cancelTask: () => ctl.cancelCurrent(),
      task: () => ctl.taskOf(),
      atWork: (structure) => ctl.atWork(structure),
    };
    obj.slots.dozer = dozer;
    // A worker a Supply Stash makes appears at the stash's own centre (the stock exit's create point is 0, 0, 0): EA lets a produced unit walk out of its producer's footprint (the producer's obstacle
    // is ignored), but the pathfinder here leaves it stuck at the edge. The exit calls `startGathering` right after placing the unit, so the worker steps to the nearest free spot outside its producer then.
    const startGathering = truck.startGathering.bind(truck);
    truck.startGathering = (): void => {
      if (stepOutOfProducer(world, obj)) raw.stop(); // the exit path was laid from the producer centre: drop it, the truck machine decides next
      startGathering();
    };
    obj.slots.supplyTruck = truck;
    obj.slots.ai = withTaskCancel(raw, ctl);

    // the worker's two brains run inside the AI component, after the unit machine, on its schedule
    const machineUpdate = component.update as NonNullable<Component['update']>;
    const machineHash = component.writeHash.bind(component);
    component.update = (uctx: UpdateContext): Sleep => {
      const a = machineUpdate(uctx);
      const b = worker.update();
      return Math.min(a, b);
    };
    component.writeHash = (h: HashWriter): void => {
      machineHash(h);
      worker.writeHash(h);
    };
    // save/load stage 2: the worker brain (with its dozer controller and supply truck) is the component's state
    return withState(component, worker);
  },
};

export const workerFactories: readonly ComponentFactory[] = [aiWorkerFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(WorkerBrain);
