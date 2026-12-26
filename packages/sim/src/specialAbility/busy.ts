// Owner: WP-C (Milestone 6b). Small helpers the WP-C unit behaviours share (docs/components/special-ability.md "AI hooks").
// EA's `aiBusy(CMD_FROM_AI)` / `aiIdle(CMD_FROM_AI)`: park the unit's AI under a command that came from the AI itself, so a later player order (source `player`) is noticed by the
// module that parked it. `AiSlot.stop()` always counts as a player order here, so the modules park through this behaviour instead.

import type { AiBehaviour, HashWriter, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { persistConstant } from '../persist/registry';

const CONTINUE = -1;

/** A top-level behaviour that does nothing and never ends: the unit stands still, its AI "busy", under source `ai`. */
export const BUSY: AiBehaviour = persistConstant('ai.busy', {
  name: 'busy',
  onEnter: () => CONTINUE,
  update: () => CONTINUE,
  onExit(env) {
    env.loco()?.clearGoal();
  },
  writeHash(h: HashWriter) {
    h.u8(1);
  },
});

const SUCCESS = -2;

/** A behaviour that ends at once: the machine goes to `idle` with the command source kept as `ai` (EA `aiIdle(CMD_FROM_AI)`; `AiSlot.stop()` counts as a player order). */
export const IDLE_AI: AiBehaviour = persistConstant('ai.idleAi', {
  name: 'idleAi',
  onEnter: () => SUCCESS,
  update: () => SUCCESS,
  onExit() {},
  writeHash(h: HashWriter) {
    h.u8(2);
  },
});

/** Idles the unit under an AI-sourced command, so it counts as idle (`isIdle()`) and its last command still came from the AI. */
export function idleAi(obj: SimObject): void {
  obj.slots.ai?.run(IDLE_AI, 'ai');
}

/** Parks the unit under an AI-sourced command (EA `aiBusy` / `aiIdle(CMD_FROM_AI)`). */
export function parkAi(obj: SimObject): void {
  obj.slots.ai?.run(BUSY, 'ai');
}

/** EA `Object::isEffectivelyDead`. */
export function effectivelyDead(o: SimObject): boolean {
  return hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');
}

/** A live object by id; 0 and unknown ids give undefined. */
export function liveObject(world: World, id: number): SimObject | undefined {
  if (id === 0) return undefined;
  const o = world.get(id);
  return o === undefined || effectivelyDead(o) ? undefined : o;
}
