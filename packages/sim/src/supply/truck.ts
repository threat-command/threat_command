// `ai.supplyTruck`: EA `SupplyTruckAIUpdate` (SupplyTruckAIUpdate.cpp), docs/components/supply-truck.md.
//
// The unit AI (M4 machine) carries a second state machine beside it, as in EA: busy, idle, wanting, regrouping, docking.
//   busy        the unit is doing something that is not supplying (a player order); when it is idle it becomes idle
//   idle        waits; a forced "wanting" (a new truck from a supply center, a warehouse that was crippled) starts it gathering
//   wanting     with boxes: the best supply center; without: the best warehouse; run the `dock` behaviour there. Nothing found: regroup
//   regrouping  go to the closest cash generator, else command center, else any structure of the player, and wait there
//   docking     the dock behaviour runs; when the unit is idle again it wants again (the loop that makes a truck harvest on its own)
// Transition conditions are checked after each state's update, ahead of its success / failure exit, as EA's `StateMachine` does.

import type { AiSlot, Component, ComponentFactory, HashWriter, ObjectId, SimObject, SupplyTruckSlot, Vec2, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus, setCondition } from '../core/status';
import { buildAi } from '../ai/basic';
import { CONTINUE, FAILURE, SUCCESS } from '../ai/machine';
import { findPositionAround } from '../spatial/findPosition';
import { distanceSquared } from '../spatial/distance';
import { persistClasses } from '../persist/registry';

/** `REGROUP_SUCCESS_DISTANCE_SQUARED` (SupplyTruckAIUpdate.cpp:66): near enough to its regroup building already. */
export const REGROUP_SUCCESS_DISTANCE_SQUARED = 225;

export interface SupplyTruckConfig {
  maxBoxes: number;
  centerDelayTicks: number;
  warehouseDelayTicks: number;
  warehouseScanDistance: number;
  /** `ai.chinook` only: the money a delivery gains while the player owns `boostUpgrade`. */
  boost: number;
  boostUpgrade: string | null;
}

export function readSupplyTruckConfig(config: unknown): SupplyTruckConfig {
  const c = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    maxBoxes: num(c.maxBoxes, 0),
    centerDelayTicks: num(c.supplyCenterActionDelayTicks, 0),
    warehouseDelayTicks: num(c.supplyWarehouseActionDelayTicks, 0),
    warehouseScanDistance: num(c.supplyWarehouseScanDistance, 0),
    boost: num(c.upgradedSupplyBoost, 0),
    boostUpgrade: typeof c.upgradedSupplyBoostUpgrade === 'string' ? c.upgradedSupplyBoostUpgrade : null,
  };
}

/** What the resource manager, the transfer rules and the Chinook need beyond the contract's `SupplyTruckSlot`. */
export interface SupplyTruckImpl extends SupplyTruckSlot {
  /** `getWarehouseScanDistance`: doubled for computer players. */
  warehouseScanDistance(): number;
  /** The configured scan distance, never doubled: the reach a human player's truck has. */
  unscaledWarehouseScanDistance(): number;
  /** `isAvailableForSupplying`: always true for a truck; a Chinook is not while it carries passengers. */
  isAvailableForSupplying(): boolean;
  readonly stateName: string;
}

const BUSY = 0;
const IDLE = 1;
const WANTING = 2;
const REGROUPING = 3;
const DOCKING = 4;
type StateId = typeof BUSY | typeof IDLE | typeof WANTING | typeof REGROUPING | typeof DOCKING;
const STATE_NAMES = ['busy', 'idle', 'wanting', 'regrouping', 'docking'] as const;
const ON_SUCCESS: readonly StateId[] = [BUSY, BUSY, BUSY, WANTING, BUSY];
const ON_FAILURE: readonly StateId[] = [BUSY, BUSY, REGROUPING, BUSY, BUSY];

export class SupplyTruck implements SupplyTruckImpl {
  private numberBoxes = 0;
  preferredDock: ObjectId | null = null;
  private forceWanting = false;
  private forceBusy = false;
  private state: StateId = BUSY;

  constructor(
    private readonly obj: SimObject,
    private readonly world: World,
    private readonly cfg: SupplyTruckConfig,
    private readonly available: () => boolean,
    private readonly wake: () => void,
  ) {
    this.enter(BUSY);
  }

  /** The unit's AI slot as the world sees it (a Chinook's wraps the flight status), read late because the wrapper is installed after the truck. */
  private get ai(): AiSlot {
    return this.obj.slots.ai as AiSlot;
  }

  get stateName(): string {
    return STATE_NAMES[this.state];
  }

  // ----- the worker's master machine (GLA milestone, `ai/worker`): EA's `WorkerAIUpdate` runs this machine as a sub-brain -----

  /** EA `isForcedIntoWantingState`: a new truck from a supply center, or a warehouse that was crippled, asked it to gather. */
  isForcedIntoWantingState(): boolean {
    return this.forceWanting;
  }
  /** EA `isSupplyTruckBrainActiveAndBusy` (the state half): the machine sits in `busy`, doing nothing that is supplying. */
  isBusy(): boolean {
    return this.state === BUSY;
  }
  /** EA `isCurrentlyFerryingSupplies`: wanting a dock or docking (`idle`, `busy` and `regrouping` are not). */
  isCurrentlyFerryingSupplies(): boolean {
    return this.state === WANTING || this.state === DOCKING;
  }
  /** EA `m_supplyTruckStateMachine->resetToDefaultState()`: back to `busy` (the force latches are the AI update's and stay). */
  resetToDefaultState(): void {
    this.enter(BUSY);
  }

  // ----- the slot --------------------------------------------------------------------------------------

  boxes(): number {
    return this.numberBoxes;
  }
  maxBoxes(): number {
    return this.cfg.maxBoxes;
  }
  setBoxes(n: number): void {
    this.numberBoxes = Math.max(0, Math.min(this.cfg.maxBoxes, Math.trunc(n)));
    this.showCarrying();
  }
  loseOneBox(): boolean {
    if (this.numberBoxes === 0) return false;
    this.numberBoxes--;
    this.showCarrying();
    return true;
  }
  gainOneBox(_remainingStock: number): boolean {
    if (this.numberBoxes >= this.cfg.maxBoxes) return false;
    this.numberBoxes++;
    this.showCarrying();
    return true;
  }
  /** EA `W3DModelDraw::updateDrawModuleSupplyStatus` (W3DModelDraw.cpp:3932): the `CARRYING` model condition is on while the unit holds at least one box. */
  private showCarrying(): void {
    setCondition(this.obj.conditions, 'carrying', this.numberBoxes > 0);
  }
  actionDelayFor(dock: SimObject): number {
    const kind = dock.slots.dock?.kind;
    if (kind === 'supplyWarehouse') return this.cfg.warehouseDelayTicks;
    if (kind === 'supplyCenter') return this.cfg.centerDelayTicks;
    return 0;
  }
  upgradedBoost(): number {
    const player = this.world.players[this.obj.owner];
    return this.cfg.boostUpgrade !== null && player?.upgrades.has(this.cfg.boostUpgrade) === true ? this.cfg.boost : 0;
  }
  startGathering(): void {
    this.forceWanting = true;
    this.wake();
  }
  /** EA `SupplyTruckAIInterface::setForceWantingState(v)` (a pending force flag): the skirmish AI sets it false on a worker it queued as a dozer, so the exit's force does not send it gathering. */
  setForceWantingState(v: boolean): void {
    this.forceWanting = v;
    if (v) this.wake();
  }
  warehouseScanDistance(): number {
    return this.world.players[this.obj.owner]?.type === 'computer' ? 2 * this.cfg.warehouseScanDistance : this.cfg.warehouseScanDistance;
  }
  unscaledWarehouseScanDistance(): number {
    return this.cfg.warehouseScanDistance;
  }
  isAvailableForSupplying(): boolean {
    return this.available();
  }
  /** `privateIdle` from the player: autopilot off until the unit has gone idle (SupplyTruckAIUpdate.cpp:198). */
  playerStop(): void {
    this.forceBusy = true;
  }

  // ----- the conditions (SupplyTruckStateMachine statics) -----------------------------------------------

  private ownerIdle = (): boolean => this.ai.isIdle();
  private ownerDocking = (): boolean => this.ai.stateName() === 'behaviour.dock';
  private ownerNotDockingOrIdle = (): boolean => !this.ai.isIdle() && this.ai.stateName() !== 'behaviour.dock';
  private ownerPlayerCommanded = (): boolean => this.ai.lastCommandSource() === 'player';
  private ownerAvailableForSupplying = (): boolean => this.available() && this.ai.isIdle();

  private conditions(): StateId | null {
    switch (this.state) {
      case BUSY:
        if (this.ownerIdle()) return IDLE;
        if (this.ownerDocking()) return DOCKING;
        return null;
      case IDLE:
        if (this.forceBusy) return BUSY;
        if (this.forceWanting) return WANTING;
        if (this.ownerDocking()) return DOCKING;
        if (this.ownerNotDockingOrIdle()) return BUSY;
        return null;
      case WANTING:
        if (this.ownerDocking()) return DOCKING;
        if (this.ownerNotDockingOrIdle()) return BUSY;
        return null;
      case REGROUPING:
        return this.ownerPlayerCommanded() ? BUSY : null;
      case DOCKING:
        if (this.forceBusy) return BUSY;
        if (this.ownerAvailableForSupplying()) return WANTING;
        if (this.ownerNotDockingOrIdle()) return BUSY;
        return null;
    }
  }

  // ----- the states --------------------------------------------------------------------------------------

  private enter(id: StateId): number {
    this.state = id;
    switch (id) {
      case BUSY:
        this.forceBusy = false; // the busy latch is off once we make it to busy
        return CONTINUE;
      case WANTING:
        this.forceWanting = false; // one try per force
        return CONTINUE;
      case DOCKING:
        this.forceWanting = false;
        return CONTINUE;
      case REGROUPING:
        return this.enterRegrouping();
      default:
        return CONTINUE;
    }
  }

  private setState(id: StateId): void {
    let next: StateId | null = id;
    for (let guard = 0; next !== null && guard < 8; guard++) {
      const r = this.enter(next);
      next = r === SUCCESS ? ON_SUCCESS[next] ?? null : r === FAILURE ? ON_FAILURE[next] ?? null : null;
    }
  }

  private stateUpdate(): number {
    switch (this.state) {
      case WANTING:
        return this.updateWanting();
      case REGROUPING:
        return this.ai.isIdle() ? SUCCESS : CONTINUE; // once regrouped, chill: success goes to wanting, which can handle busy
      default:
        return CONTINUE;
    }
  }

  private updateWanting(): number {
    const resources = this.world.services.resources;
    const target = this.numberBoxes > 0 ? resources.bestCenter(this.obj) : resources.bestWarehouse(this.obj);
    if (target === null) return FAILURE; // go back to base and wait there for wanting to succeed
    this.ai.dock(target.id, 'ai');
    return SUCCESS;
  }

  /** `RegroupingState::onEnter` (SupplyTruckAIUpdate.cpp:557): the closest cash generator, else command center, else any structure. */
  private enterRegrouping(): number {
    const mine = (kind: string): SimObject | undefined => {
      let best: SimObject | undefined;
      let bestD = Number.POSITIVE_INFINITY;
      for (const o of this.world.objects()) {
        if (o.owner !== this.obj.owner || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || !o.template.kinds.includes(kind)) continue;
        const dx = o.pos.x - this.obj.pos.x;
        const dy = o.pos.y - this.obj.pos.y;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          best = o;
          bestD = d;
        }
      }
      return best;
    };
    const dest = mine('cashGenerator') ?? mine('commandCenter') ?? mine('structure');
    if (dest === undefined) return FAILURE;
    if (distanceSquared(this.obj.pos, this.obj.geometry, dest.pos, dest.geometry, 'boundingCircle2d') < REGROUP_SUCCESS_DISTANCE_SQUARED) return CONTINUE; // not success: that would spin the machine
    const spot = findPositionAround(this.world, dest.pos, { minRadius: 0, maxRadius: 100, startAngle: 'random' });
    if (spot === null) return FAILURE;
    const to: Vec2 = { x: spot.x, y: spot.y };
    this.ai.followPath([to], 'ai');
    return CONTINUE;
  }

  /** One tick of the truck machine. Returns ticks until it needs to run again. */
  update(): number {
    if (hasStatus(this.obj.status, 'dying') || hasStatus(this.obj.status, 'destroyed')) return SLEEP_FOREVER;
    const result = this.stateUpdate();
    const next = this.conditions();
    if (next !== null) this.setState(next);
    else if (result === SUCCESS) this.setState(ON_SUCCESS[this.state] as StateId);
    else if (result === FAILURE) this.setState(ON_FAILURE[this.state] as StateId);
    // an idle truck with nothing forced sleeps until an order, a new load or a forced wanting wakes it
    if (this.state === IDLE && !this.forceBusy && !this.forceWanting && this.ai.isIdle()) return SLEEP_FOREVER;
    return 1;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.numberBoxes);
    h.u32(this.preferredDock ?? 0);
    h.bool(this.forceWanting);
    h.bool(this.forceBusy);
    h.u8(this.state);
  }
}

/** Builds an AI component of the given type with a supply truck beside the machine. `extend` lets the Chinook add its own state. */
export function buildSupplyAi(
  type: string,
  obj: SimObject,
  config: unknown,
  world: World,
  opts: { heli?: boolean; available?: () => boolean; wrap?: (raw: AiSlot, truck: SupplyTruck) => AiSlot; extraUpdate?: () => number; extraHash?: (h: HashWriter) => void } = {},
): { component: Component; truck: SupplyTruck } {
  const build = buildAi(type, obj, config, world, opts.heli === true);
  const raw = obj.slots.ai as AiSlot;
  const cfg = readSupplyTruckConfig(config);
  const truck = new SupplyTruck(obj, world, cfg, opts.available ?? (() => true), () => world.wake(obj, build.component));
  obj.slots.supplyTruck = truck;
  const wrapped: AiSlot = {
    ...raw,
    stop: () => {
      truck.playerStop();
      raw.stop();
    },
  };
  obj.slots.ai = opts.wrap === undefined ? wrapped : opts.wrap(wrapped, truck);

  const component = build.component;
  const machineUpdate = component.update as NonNullable<Component['update']>;
  const machineHash = component.writeHash.bind(component);
  component.update = (uctx) => {
    const mine = truck.update(); // the truck machine runs first, then the unit AI (SupplyTruckAIUpdate.cpp:102)
    const extra = opts.extraUpdate?.() ?? SLEEP_FOREVER;
    return Math.min(mine, extra, machineUpdate(uctx));
  };
  component.writeHash = (h) => {
    machineHash(h);
    truck.writeHash(h);
    opts.extraHash?.(h);
  };
  return { component, truck };
}

export const aiSupplyTruckFactory: ComponentFactory = {
  type: 'ai.supplyTruck',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create: (obj, config, ctx) => buildSupplyAi('ai.supplyTruck', obj, config, ctx.world).component,
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(SupplyTruck);
