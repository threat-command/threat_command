// ai.basic / ai.transport / ai.jet component factories and the `AiSlot` (plan 6.1, 6.3).
// `ai.transport` is treated as basic AI in M4 (containers and evacuation arrive with M5); `ai.jet` is built in
// helicopter mode (see heli.ts). One machine per component; commands call the slot, the slot switches state and wakes
// the component so the new state runs on the next tick.

import type { AiBehaviour, AiCommandSource, AiGoal, AiSlot, Component, ComponentFactory, Locomotion, ObjectId, QueuedGoal, SimObject, TurretsSlot, Vec2, WeaponsSlot, World } from '../contracts';
import type { AiConfig, AiEnv } from './machine';
import { AiMachine, BehaviourState, machineComponent, readAiConfig } from './machine';
import { followPathBehaviour } from './followPath';
import { AttackMoveState } from './states/attackMove';
import { AttackObjectState, AttackPositionState } from './states/attack';
import { DeadState } from './states/dead';
import { GuardState } from './states/guard';
import { IdleState } from './states/idle';
import { MoveAwayState } from './states/moveAway';
import { MoveToState } from './states/moveTo';
import { visionRangeOf } from '../vision/lookRange';
import { is2050 } from './retaliate';

export interface AiBuild {
  machine: AiMachine;
  idle: IdleState;
  component: Component;
}

function envFor(obj: SimObject, world: World, cfg: AiConfig, machine: AiMachine): AiEnv {
  return {
    obj,
    world,
    cfg,
    machine,
    get tick(): number {
      return world.tick;
    },
    loco: (): Locomotion | undefined => obj.slots.locomotion,
    weapons: (): WeaponsSlot | undefined => obj.slots.weapons,
    turrets: (): TurretsSlot | undefined => obj.slots.turrets,
    vision: (): number => visionRangeOf(obj),
  };
}

/** Builds the machine, fills `obj.slots.ai` and returns the component. Shared by the three AI types. */
export function buildAi(type: string, obj: SimObject, config: unknown, world: World, heli: boolean, key = type, jet = false): AiBuild {
  const cfg = readAiConfig(config, world.gameData, heli, jet, is2050(obj));
  const machine = new AiMachine();
  const idle = new IdleState();
  for (const s of [idle, new MoveToState(), new AttackObjectState(), new AttackPositionState(), new AttackMoveState(), new GuardState(), new MoveAwayState(), new DeadState(), new BehaviourState()]) {
    machine.register(s);
  }
  const env = envFor(obj, world, cfg, machine);
  machine.bind(env);
  const component = machineComponent(type, key, machine, () => {});

  const go = (goal: AiGoal, state: Parameters<AiMachine['setState']>[0], arg: unknown, source: AiCommandSource = 'player'): void => {
    if (machine.stateName() === 'dead') return;
    machine.resume = null; // a new order cancels a fight-back's way back
    machine.setGoal(goal);
    machine.setSource(source);
    machine.setState(state, arg);
    world.wake(obj, component);
  };
  const run = (behaviour: AiBehaviour, source: AiCommandSource): void => go({ kind: 'idle' }, 'behaviour', { behaviour }, source);
  /** `dock` / `enter`: the behaviour another package registered with `World.registerAiBehaviour`; nothing happens when none is. */
  const runRegistered = (kind: string, target: ObjectId, source: AiCommandSource): void => {
    const factory = world.aiBehaviour(kind);
    if (factory !== undefined) run(factory(obj, world, { target }), source);
  };
  /** Starts a queued order (the machine's own dispatch, or a queue that found the unit idle). */
  const dispatchQueued = (goal: QueuedGoal): void => {
    switch (goal.kind) {
      case 'move': go(goal, 'moveTo', { to: goal.to }); break;
      case 'attackMove': go(goal, 'attackMove', { to: goal.to }); break;
      case 'attackObject': go(goal, 'attackObject', { target: goal.target, canPursue: true }); break;
    }
  };
  const slot: AiSlot = {
    stateName: () => machine.stateName(),
    goal: () => machine.goal(),
    moveTo: (to: Vec2) => {
      // 2050 rule F: the victim the unit is engaged on goes with the order, so a turret already shooting keeps shooting (`ai/states/moveFire.ts`); any other unit's order carries nothing new
      const was = is2050(obj) ? machine.victim() : null;
      go({ kind: 'move', to: { ...to } }, 'moveTo', was !== null && was.kind === 'object' ? { to, was: was.id } : { to });
    },
    attackMove: (to: Vec2) => go({ kind: 'attackMove', to: { ...to } }, 'attackMove', { to }),
    // 2050: an attack order of a skirmish AI may be turned on a threat and comes back to its target (the engagement's `repick` and `ordered`); a person's order keeps its target until it dies
    attackObject: (target, from) => go({ kind: 'attackObject', target }, 'attackObject', from === 'ai' && is2050(obj) ? { target, canPursue: true, repick: true, ordered: true } : { target, canPursue: true }),
    attackPosition: (to: Vec2, maxShots?: number) => go({ kind: 'attackPosition', to: { ...to } }, 'attackPosition', maxShots === undefined ? { to } : { to, maxShots }),
    guardPosition: (at: Vec2, mode) => go({ kind: 'guardPosition', at: { ...at } }, 'guard', mode === undefined || mode === 'normal' ? { at } : { at, mode }),
    guardZone: (at: Vec2, radius: number) => go({ kind: 'guardPosition', at: { ...at }, radius }, 'guard', { at, radius }),
    guardObject: (target, mode) => go({ kind: 'guardObject', target }, 'guard', mode === undefined || mode === 'normal' ? { object: target } : { object: target, mode }),
    // retaliation: the guard machine started on the aggressor at the unit's own spot (EA `aiGuardRetaliate`), an AI order
    guardRetaliate: (aggressor) => go({ kind: 'guardPosition', at: { x: obj.pos.x, y: obj.pos.y } }, 'guard', { at: { x: obj.pos.x, y: obj.pos.y }, aggressor }, 'ai'),
    fightBack: (aggressor) => {
      const keep = machine.resume ?? { goal: machine.goal(), source: machine.source };
      // 2050 (rule C): the fight starts from where the unit stands and follows the shooter at most `FIGHT_BACK_CHASE` past its reach; the unit may switch to a worse-off shooter on the way (rule B)
      go({ kind: 'attackObject', target: aggressor }, 'attackObject', { target: aggressor, canPursue: true, repick: true, leash: true }, 'ai');
      const st = machine.stateName();
      if (st === 'dead') return;
      if (st === 'idle') slot.resumeGoal?.(keep.goal, keep.source); // the fight could not start: carry on
      else machine.resume = keep;
    },
    resumeGoal: (goal, source) => {
      switch (goal.kind) {
        case 'move': go(goal, 'moveTo', { to: goal.to }, source); break;
        case 'attackMove': go(goal, 'attackMove', { to: goal.to }, source); break;
        case 'guardPosition': go(goal, 'guard', goal.radius === undefined ? { at: goal.at } : { at: goal.at, radius: goal.radius }, source); break;
        case 'guardObject': go(goal, 'guard', { object: goal.target }, source); break;
        default: break; // idle and the attack goals are not taken up again
      }
    },
    stop: () => go({ kind: 'idle' }, 'idle', undefined),
    // a unit with nothing queued and idle takes the order now; otherwise it waits behind the current one (EA `queueWaypoint`)
    queueOrder: (goal) => {
      if (machine.stateName() === 'dead') return;
      if (machine.stateName() === 'idle' && !machine.queuePending()) dispatchQueued(goal);
      else machine.enqueue(goal);
    },
    clearQueue: () => machine.clearQueue(),
    queuedGoals: () => [...machine.queued],
    patrolPoints: () => (machine.loop === null ? null : [...machine.loop]),
    patrol: (points) => {
      if (machine.stateName() === 'dead') return;
      machine.startLoop(points);
      const next = machine.nextQueued();
      if (next !== null) dispatchQueued(next);
    },
    dispatchQueued,
    moveOutOfTheWay: (from: Vec2, how?: { to?: Vec2; guard?: boolean }) => {
      const st = machine.stateName();
      if (st === 'idle' || (how?.guard === true && st === 'behaviour.guardArea')) go({ kind: 'idle' }, 'moveOutOfTheWay', how?.to === undefined ? { from } : { from, to: how.to }, 'ai');
    },
    run,
    // EA `AIUpdateInterface::isIdle` reads the machine's CURRENT state, and a move-out-of-the-way is a TEMPORARY state laid over it (`AIStateMachine::setTemporaryState`,
    // AIStates.cpp:927; AIUpdate.cpp:3256): the unit it was asked to move was idle and is still idle underneath. Here it is a state of its own that is only entered from idle.
    isIdle: () => machine.stateName() === 'idle' || machine.stateName() === 'moveOutOfTheWay',
    lastCommandSource: () => machine.source,
    followPath: (points, source) => run(followPathBehaviour(points), source),
    dock: (target, source) => runRegistered('dock', target, source),
    enter: (target, source) => runRegistered('enter', target, source),
    currentVictim: () => machine.victim(),
    engagedVictim: () => machine.engagedVictim(),
    transferAttack: (from, to) => machine.transferAttack(from, to),
    threatened: (shooter) => machine.threatened(shooter),
    wakeUpAndAttemptToTarget: () => {
      if (machine.stateName() !== 'idle') return;
      idle.checkNow(world.tick);
      world.wake(obj, component);
    },
  };
  obj.slots.ai = slot;
  // A freshly created unit starts idle.
  machine.setState('idle');
  return { machine, idle, component };
}

export const aiBasicFactory: ComponentFactory = {
  type: 'ai.basic',
  phase: 'normal',
  status: 'partial',
  disabledTypesToProcess: ['held'],
  create: (obj, config, ctx) => buildAi('ai.basic', obj, config, ctx.world, false).component,
};

/** Treated as basic AI in M4; evacuate and container commands come with M5. */
export const aiTransportFactory: ComponentFactory = {
  type: 'ai.transport',
  phase: 'normal',
  status: 'partial',
  disabledTypesToProcess: ['held'],
  create: (obj, config, ctx) => buildAi('ai.transport', obj, config, ctx.world, false).component,
};
