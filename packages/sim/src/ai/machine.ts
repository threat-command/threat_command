// The unit AI state machine (plan 6.3, docs/components/ai-states.md). Ported from EA `AIStates.cpp` / `AIGuard.cpp`
// (behaviour, not structure): a flat set of named top-level states, each of which may drive an `Engagement`
// (approach / aim / fire) as its inner machine. A state returns CONTINUE, SUCCESS, FAILURE or a sleep length;
// SUCCESS and FAILURE return to `idle`, as EA's `defineState(..., AI_IDLE, AI_IDLE)` does for the plain states.

import type {
  AiBehaviour, AiBehaviourEnv, AiCommandSource, AiGoal, Component, GameData, HashWriter, Locomotion, ObjectId, QueuedGoal, SimObject, Sleep, Target, TurretsSlot, Vec2, WeaponsSlot, World,
} from '../contracts';
import { ORDER_QUEUE_LIMIT, SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses, withState } from '../persist/registry';

export const CONTINUE = -1;
export const SUCCESS = -2;
export const FAILURE = -3;
/** A state result: CONTINUE (run again next tick), SUCCESS, FAILURE, or a positive tick count to sleep. */
export type StateResult = number;

/**
 * The resident states of the machine. Milestone 5 opens the set: `behaviour` is the one state that hosts the named top-level
 * behaviours other packages own (`AiBehaviour`: dozer tasks, docking, entering a container, following an exit path).
 */
export type StateName = string;
export const STATE_NAMES: readonly string[] = ['idle', 'moveTo', 'attackObject', 'attackPosition', 'attackMove', 'guard', 'moveOutOfTheWay', 'dead', 'behaviour'];

/** Tunables of one AI component, read from its (possibly placeholder) config and the game data. */
export interface AiConfig {
  /** Idle units look for targets (`AutoAcquireEnemiesWhenIdle`). */
  autoAcquire: boolean;
  /** Ticks between idle target checks (`MoodAttackCheckRate`). */
  moodCheckTicks: number;
  /** Ticks after entering idle before the first check (`ForceIdleMSEC`). */
  forceIdleTicks: number;
  /** Arrival tolerance for plain moves, world units. */
  closeEnough: number;
  /** Helicopter mode: every move is a direct (straight line) move at altitude. */
  heli: boolean;
  /**
   * Milestone 6: a fixed-wing jet (`ai.jet` with `needsRunway`). Moves are direct like a helicopter's, but a jet cannot hover: stopping
   * clears the goal and the wings locomotor circles (`move/wings.ts`), and attacks fly through the target instead of turning to face it.
   */
  jet: boolean;
}

export const DEFAULT_CLOSE_ENOUGH = 1;
/** Ticks a unit may be reported `blocked` before its goal is re-issued (re-path) [unverified vs `AIInternalMoveToState`]. */
export const BLOCKED_REPATH_TICKS = 30;

type Obj = Record<string, unknown>;
function asRecord(v: unknown): Obj {
  return typeof v === 'object' && v !== null ? (v as Obj) : {};
}

/** Reads an AI component config. Every field is optional: a v0 placeholder config (`{}`) yields the defaults. */
export function readAiConfig(config: unknown, gd: GameData, heli: boolean, jet = false, moodInMs = false): AiConfig {
  const c = asRecord(config);
  const auto = asRecord(c.autoAcquire);
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  // The rules carry the idle check's rate as `moodCheckRateMs`, but this reads `moodCheckRateTicks`, which nothing sets: every unit has always used the fallback (2 s). The 2050 game's
  // units (`moodInMs`) honour the 1 s they ship. Zero Hour units keep the fallback they have always had: their recorded hashes depend on it (the same slip affects them, and it stays).
  const ms = c.moodCheckRateMs;
  const shipped = moodInMs && typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? Math.max(1, Math.round((ms * TICKS_PER_SECOND) / 1000)) : undefined;
  return {
    autoAcquire: auto.whenIdle === undefined ? true : auto.whenIdle === true,
    moodCheckTicks: num(c.moodCheckRateTicks, shipped ?? gd.moodAttackCheckRateTicks),
    forceIdleTicks: num(c.forceIdleTicks, gd.forceIdleTicks),
    closeEnough: num(c.closeEnoughDist, DEFAULT_CLOSE_ENOUGH),
    heli,
    jet,
  };
}

/** What a state may use. One per AI component. A superset of the contract's `AiBehaviourEnv`. */
export interface AiEnv extends AiBehaviourEnv {
  readonly cfg: AiConfig;
  readonly machine: AiMachine;
}

/** An engagement that can be pointed at another victim (GLA milestone, `AIUpdateInterface::transferAttack`). Every `Engagement` registers itself on the machine while it runs. */
export interface Retargetable {
  retarget(from: ObjectId, to: ObjectId): boolean;
  /** 2050 (rule B): the unit was hit by `shooter`; the engagement may switch to it. Optional: an engagement that never re-picks omits it. */
  threatened?(env: AiEnv, shooter: SimObject): boolean;
}

export interface AiState {
  readonly name: StateName;
  /** GLA milestone: a state that keeps a victim of its own besides its engagement (the guard's nemesis) follows a transfer. Optional. */
  transferAttack?(from: ObjectId, to: ObjectId): void;
  /** Called once when the state becomes current. `arg` is whatever `setState` was given. */
  enter(env: AiEnv, arg: unknown): StateResult;
  update(env: AiEnv): StateResult;
  exit(env: AiEnv): void;
  writeHash(h: HashWriter): void;
}

export class AiMachine {
  private readonly states = new Map<StateName, AiState>();
  private sourceValue: AiCommandSource = 'ai';
  private current: AiState | null = null;
  /** Tick at which `update` next does anything (state sleeps). */
  private nextTick = 0;
  private goalValue: AiGoal = { kind: 'idle' };
  /** A fight-back (2050 retaliation, `AiSlot.fightBack`) interrupted this order; when the fight ends the machine takes it up again. Any new order drops it. */
  resume: { goal: AiGoal; source: AiCommandSource } | null = null;
  /**
   * Shift-queued orders still to run, in order (2050; EA `m_waypointQueue`). The next one starts when the current order ends. Hashed only while
   * `queuePending()` or `advanceDue`, so a unit that never queued hashes as before.
   */
  queued: QueuedGoal[] = [];
  /** A patrol's points: when `queued` runs dry it refills with an attack-move through each point, so the patrol never ends. `null` when not patrolling. */
  loop: Vec2[] | null = null;
  /**
   * The current order has ended and a queued one is due. It starts on the next update, not inside the update that ended the last order, so a queue of orders that
   * end at once (a move to where the unit already stands) cannot recurse.
   */
  advanceDue = false;
  private envValue: AiEnv | null = null;
  /** The engagements running now, in the order they started; read only by `transferAttack` (derived state, not hashed). */
  readonly engagements = new Set<Retargetable>();

  /**
   * EA `AIUpdateInterface::transferAttack(fromID, toID)`: "if we are attacking `from`, stop that and attack `to` instead". The goal object, every running engagement (the attack
   * states, the guard's inner chase, the hunts) and the current state's own victim all follow. The machine stays in its state.
   */
  transferAttack(from: ObjectId, to: ObjectId): void {
    const g = this.goalValue;
    if ((g.kind === 'attackObject' || g.kind === 'guardObject') && g.target === from) this.goalValue = { ...g, target: to };
    for (const e of this.engagements) e.retarget(from, to);
    this.current?.transferAttack?.(from, to);
  }

  /** 2050 (rule B, on damage): offers `shooter` to every running engagement that may re-pick; true when one switched to it. */
  threatened(shooter: SimObject): boolean {
    let switched = false;
    for (const e of this.engagements) if (e.threatened?.(this.env, shooter) === true) switched = true;
    return switched;
  }

  register(state: AiState): void {
    this.states.set(state.name, state);
  }

  bind(env: AiEnv): void {
    this.envValue = env;
  }

  get env(): AiEnv {
    if (this.envValue === null) throw new Error('AiMachine used before bind()');
    return this.envValue;
  }

  stateName(): string {
    const name = this.current?.name ?? 'none';
    return name === 'behaviour' ? `behaviour.${(this.states.get('behaviour') as BehaviourState).behaviourName()}` : name;
  }

  /**
   * GLA milestone: the victim of the first running engagement, or null. A hunt or an area attack attacks through an engagement of its own inside a behaviour, which `victim()` (the state's
   * engagement) does not see; EA's `getCurrentVictim` answers for every attacking state, and the Bomb Truck's reveal distance reads it. Derived state, not hashed.
   */
  engagedVictim(): Target | null {
    for (const e of this.engagements) {
      const t = (e as unknown as { target?: Target | null }).target;
      if (t !== undefined && t !== null) return t;
    }
    return null;
  }

  /** The engagement target of the current state (attack, attack-move, guard), or null (EA `getCurrentVictim`). */
  victim(): Target | null {
    return (this.current as { engagement?: { target: Target | null } } | null)?.engagement?.target ?? null;
  }

  /** Source of the order that put the machine in its current state. */
  get source(): AiCommandSource {
    return this.sourceValue;
  }

  setSource(source: AiCommandSource): void {
    this.sourceValue = source;
  }

  goal(): AiGoal {
    return this.goalValue;
  }

  setGoal(goal: AiGoal): void {
    this.goalValue = goal;
  }

  /** True while queued orders or a patrol loop are pending (the unit is not idle for good). */
  queuePending(): boolean {
    return this.queued.length > 0 || this.loop !== null;
  }

  /** Appends a queued order. The caller checks the limit. */
  enqueue(goal: QueuedGoal): void {
    if (this.queued.length < ORDER_QUEUE_LIMIT) this.queued.push(goal);
  }

  /** Drops the pending orders and the patrol loop. The due flag goes too: nothing is left to start. */
  clearQueue(): void {
    this.queued = [];
    this.loop = null;
    this.advanceDue = false;
  }

  /** Starts a patrol: the queue is replaced by the loop, which the caller then starts with `nextQueued`. */
  startLoop(points: readonly Vec2[]): void {
    this.queued = [];
    this.loop = points.map((p) => ({ x: p.x, y: p.y }));
    this.advanceDue = false;
  }

  /** The next queued order, or null. A patrol loop refills the queue first when it has run dry. */
  nextQueued(): QueuedGoal | null {
    if (this.queued.length === 0 && this.loop !== null && this.loop.length > 0) {
      this.queued = this.loop.map((p): QueuedGoal => ({ kind: 'attackMove', to: { x: p.x, y: p.y } }));
    }
    return this.queued.shift() ?? null;
  }

  /** Leaves the current state (running its exit) and enters `name`. A state that finishes on entry hands over at once. */
  setState(name: StateName, arg?: unknown): void {
    const env = this.env;
    this.current?.exit(env);
    const next = this.states.get(name);
    if (next === undefined) throw new Error(`unknown AI state "${name}"`);
    this.current = next;
    this.nextTick = env.tick;
    this.apply(next.enter(env, arg), env);
  }

  private apply(result: StateResult, env: AiEnv): void {
    if (result === SUCCESS || result === FAILURE) {
      if (this.current?.name !== 'idle') {
        const resume = this.resume;
        this.resume = null;
        this.goalValue = { kind: 'idle' };
        this.setState('idle');
        if (resume !== null) env.obj.slots.ai?.resumeGoal?.(resume.goal, resume.source);
        else if (this.queuePending()) this.advanceDue = true; // the next queued order starts on the next update
      }
    } else if (result >= 1) {
      this.nextTick = env.tick + result;
    }
  }

  /** Runs the current state if it is due. Returns ticks until the component next needs to run. */
  update(): Sleep {
    const env = this.env;
    if (this.current === null) {
      this.setState('idle');
      return 1;
    }
    if (this.current.name === 'dead') return SLEEP_FOREVER;
    if (this.advanceDue) {
      this.advanceDue = false;
      const next = this.nextQueued();
      if (next !== null) env.obj.slots.ai?.dispatchQueued?.(next);
      return 1;
    }
    if (env.tick < this.nextTick) return Math.max(1, this.nextTick - env.tick);
    const before = this.current;
    const result = this.current.update(env);
    if (this.current === before) this.apply(result, env);
    if (this.stateName() === 'dead') return SLEEP_FOREVER;
    if (this.current !== before) return 1; // switched state during update: run the new one next tick
    if (result >= 1) return result;
    return Math.max(1, this.nextTick - env.tick);
  }

  writeHash(h: HashWriter): void {
    h.u8(STATE_NAMES.indexOf((this.current?.name ?? 'idle')));
    h.u8(this.sourceValue === 'player' ? 1 : 0);
    h.f64(this.nextTick);
    hashGoal(h, this.goalValue);
    if (this.resume !== null) { // only while a fight-back is under way, so every other world hashes as before
      h.u8(5);
      h.u8(this.resume.source === 'player' ? 1 : 0);
      hashGoal(h, this.resume.goal);
    }
    if (this.queuePending() || this.advanceDue) { // only while orders are queued or a patrol loops, so a unit that never queued hashes as before
      h.u8(6);
      h.u8(this.advanceDue ? 1 : 0);
      h.u32(this.queued.length);
      for (const g of this.queued) hashGoal(h, g);
      if (this.loop === null) {
        h.u8(0);
      } else {
        h.u8(1);
        h.u32(this.loop.length);
        for (const p of this.loop) { h.f64(p.x); h.f64(p.y); }
      }
    }
    for (const name of STATE_NAMES) this.states.get(name)?.writeHash(h);
  }
}

export function hashGoal(h: HashWriter, g: AiGoal): void {
  h.str(g.kind);
  switch (g.kind) {
    case 'idle':
      break;
    case 'move':
    case 'attackMove':
    case 'attackPosition':
      h.f64(g.to.x);
      h.f64(g.to.y);
      break;
    case 'guardPosition':
      h.f64(g.at.x);
      h.f64(g.at.y);
      if (g.radius !== undefined) h.f64(g.radius); // a Guard Area only, so every other goal hashes as before
      break;
    case 'attackObject':
    case 'guardObject':
      h.u32(g.target);
      break;
  }
}

export function hashTarget(h: HashWriter, t: Target | null): void {
  if (t === null) {
    h.u8(0);
  } else if (t.kind === 'object') {
    h.u8(1);
    h.u32(t.id);
  } else {
    h.u8(2);
    h.f64(t.pos.x);
    h.f64(t.pos.y);
    h.f64(t.pos.z);
  }
}

// ---------------------------------------------------------------------------------------------------------
// Helpers shared by the states

/** True when the object exists and is neither dying nor destroyed. */
export function isAlive(world: World, id: ObjectId): boolean {
  const o = world.get(id);
  return o !== undefined && !hasStatus(o.status, 'dying') && !hasStatus(o.status, 'destroyed');
}

export function targetPos(world: World, t: Target): Vec2 | null {
  if (t.kind === 'position') return { x: t.pos.x, y: t.pos.y };
  const o = world.get(t.id);
  return o === undefined ? null : { x: o.pos.x, y: o.pos.y };
}

/**
 * Stops moving. A helicopter keeps a hover goal at its own position so the locomotion holds its altitude
 * (plan 6.2 heli: "hover at height while idle"); everything else just drops the goal.
 */
export function holdPosition(env: AiEnv): void {
  const loco = env.loco();
  if (loco === undefined) return;
  loco.clearGoal();
  if (env.cfg.heli && !env.cfg.jet) loco.setGoal({ pos: { x: env.obj.pos.x, y: env.obj.pos.y }, mode: 'direct', arriveWithin: 1 });
}

/** Builds the component shell around a machine: it updates the machine and forwards death. */
export function machineComponent(type: string, key: string, machine: AiMachine, extraHash: (h: HashWriter) => void): Component {
  // the machine is the component's state: reachable as its `$state` (save/load stage 2)
  return withState({
    type,
    key,
    update: () => machine.update(),
    onDie: () => {
      if (machine.stateName() !== 'dead') machine.setState('dead');
    },
    writeHash: (h) => {
      machine.writeHash(h);
      extraHash(h);
    },
  }, machine);
}

/**
 * The `behaviour` resident state: runs one `AiBehaviour` at a time (entered with `{ behaviour }`). The behaviour's own
 * result codes are the machine's (`CONTINUE`, `SUCCESS`, `FAILURE`, or a sleep length).
 */
export class BehaviourState implements AiState {
  readonly name = 'behaviour' as const;
  private behaviour: AiBehaviour | null = null;

  behaviourName(): string {
    return this.behaviour?.name ?? 'none';
  }

  enter(env: AiEnv, arg: unknown): StateResult {
    this.behaviour = (arg as { behaviour: AiBehaviour }).behaviour;
    return this.behaviour.onEnter(env);
  }

  update(env: AiEnv): StateResult {
    return this.behaviour === null ? FAILURE : this.behaviour.update(env);
  }

  exit(env: AiEnv): void {
    this.behaviour?.onExit(env);
    this.behaviour = null;
  }

  writeHash(h: HashWriter): void {
    h.str(this.behaviour?.name ?? '');
    this.behaviour?.writeHash(h);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(AiMachine, BehaviourState);
