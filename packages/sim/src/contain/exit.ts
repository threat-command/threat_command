// Owner: WP-C. The `exit` AI behaviour (EA `AIExitState`, AIStates.cpp:6426-6500; plan 6.10): a passenger waits until its container is
// free to let it out and its exit delay has run, then leaves through the exit door. Every passenger of an evacuating container runs
// this at once; they update in ascending object id, and each exit sets the delay the next one waits out, which is what spaces
// them. Spec: docs/components/contain.md R28-R33.

import type { AiBehaviour, AiBehaviourFactory, HashWriter, ObjectId, SimObject, World } from '../contracts';
import { CONTINUE, FAILURE, SUCCESS } from '../ai/machine';
import { hasStatus } from '../core/status';
import { recipe, withState } from '../persist/registry';
import type { OpenContainSlot } from './types';

const containOf = (o: SimObject | undefined): OpenContainSlot | undefined => o?.slots.contain as OpenContainSlot | undefined;
/** Whether `obj` is in the container's list: a tunnel's list is the player's whole network, so `containedBy` (the tunnel entered) may name another tunnel (GLA milestone, WP-B). */
const inside = (c: OpenContainSlot, obj: SimObject, targetId: ObjectId): boolean => c.holds?.(obj) ?? obj.containedBy === targetId;

export const exitBehaviourFactory: AiBehaviourFactory = recipe('contain.exit', (obj: SimObject, world: World, arg: unknown): AiBehaviour => {
  const targetId = (arg as { target: ObjectId }).target;
  const st = {
    wanting: false,
  };

  const clearWant = (): void => {
    if (st.wanting) containOf(world.get(targetId))?.setWanting(obj, null);
    st.wanting = false;
  };

  return withState({
    name: 'exit',
    onEnter() {
      const c = containOf(world.get(targetId));
      if (c === undefined || !inside(c, obj, targetId)) return FAILURE;
      c.setWanting(obj, 'exit');
      st.wanting = true;
      return CONTINUE;
    },
    update() {
      const container = world.get(targetId);
      const c = containOf(container);
      if (container === undefined || c === undefined || hasStatus(container.status, 'destroyed')) return FAILURE;
      if (!inside(c, obj, targetId)) return SUCCESS; // already out (removed by something else)
      if (!c.isFreeToExit()) return CONTINUE; // waits for the container to land
      if (c.isExitBusy()) return CONTINUE; // "just wait a sec"
      c.exitObjectViaDoor(obj);
      // `exitObjectViaDoor` hands the rider a follow-path behaviour; the machine must not read our SUCCESS as that path's
      return obj.slots.ai?.stateName().startsWith('behaviour.followPath') === true ? CONTINUE : SUCCESS;
    },
    onExit() {
      clearWant();
    },
    writeHash(h: HashWriter) {
      h.u32(targetId);
      h.bool(st.wanting);
    },
  }, st);
});
