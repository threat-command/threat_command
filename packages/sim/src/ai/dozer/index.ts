// `ai.dozer`: the unit AI with the dozer controller beside it (plan 6.6, docs/components/dozer.md), and no command handlers of its own:
// `build`, `resumeBuild`, `repair`, `sell` and `cancelBuild` are WP-A's `commands/handlers.ts` (gated by `buttonStatus`), which hand the order to the
// `dozer` slot below; the controller keeps the EA relationship, health and busy checks and the handler turns a refusal into `commandRejected`.

import type { AiSlot, Command, Component, ComponentFactory, DozerSlot, SimObject, World } from '../../contracts';
import { constructStructure } from '../../construction/construct';
import { buildAi } from '../basic';
import { DozerController, TASK_BUILD, TASK_REPAIR, controllerOf } from './controller';
import type { DozerConfig } from './controller';
import { withState } from '../../persist/registry';

export { controllerOf };

function readDozerConfig(config: unknown): DozerConfig {
  const c = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    repairHealthPercentPerSecond: num(c.repairHealthPercentPerSecond, 0),
    boredTimeTicks: num(c.boredTimeTicks, 0),
    boredRange: num(c.boredRange, 0),
  };
}

/** The commands a player order cancels the dozer's current task for (`aiDoCommand`, DozerAIUpdate.cpp:2409). */
// persist: derived - the machine's slot and the dozer controller, reachable through the slots and the component's $state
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

export const aiDozerFactory: ComponentFactory = {
  type: 'ai.dozer',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj: SimObject, config: unknown, ctx): Component {
    const build = buildAi('ai.dozer', obj, config, ctx.world, false);
    const raw = obj.slots.ai as AiSlot;
    const ctl = new DozerController(obj, ctx.world, raw, readDozerConfig(config));
    const slot: DozerSlot = {
      construct: (template, pos, yaw) => constructStructure(ctx.world, obj, ctl, template, pos, yaw),
      resume(structure): boolean {
        const s = ctx.world.get(structure);
        const ok = s !== undefined && ctl.resume(s);
        if (ok) ctx.world.wake(obj, build.component);
        return ok;
      },
      repair(target): boolean {
        const t = ctx.world.get(target);
        const ok = t !== undefined && ctl.repair(t);
        if (ok) ctx.world.wake(obj, build.component);
        return ok;
      },
      cancelTask: () => ctl.cancelCurrent(),
      task: () => ctl.taskOf(),
      atWork: (structure) => ctl.atWork(structure),
    };
    obj.slots.dozer = slot;
    obj.slots.ai = withTaskCancel(raw, ctl);

    // the controller runs inside the AI component, after the machine, on the same schedule
    const component = build.component;
    const machineUpdate = component.update as NonNullable<Component['update']>;
    const machineHash = component.writeHash.bind(component);
    component.update = (uctx) => {
      const a = machineUpdate(uctx);
      const b = ctl.update();
      return Math.min(a, b);
    };
    component.writeHash = (h) => {
      machineHash(h);
      ctl.writeHash(h);
    };
    // save/load stage 2: the dozer controller is the component's state
    return withState(component, ctl);
  },
};

export const dozerFactories: readonly ComponentFactory[] = [aiDozerFactory];

export { TASK_BUILD, TASK_REPAIR };
