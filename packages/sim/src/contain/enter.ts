// Owner: WP-C. The `enter` AI behaviour (EA `AIEnterState`, AIStates.cpp:6221-6350; plan 6.10): a unit walks to a container and goes
// in. The container does the actual loading when the two collide (`OpenContain::onCollide`); the walk also ends with the
// "close enough" check so a transport on the map border still gets its rider. Spec: docs/components/contain.md R20-R27.

import type { AiBehaviour, AiBehaviourEnv, AiBehaviourFactory, HashWriter, ObjectId, SimObject, World } from '../contracts';
import { BLOCKED_REPATH_TICKS, CONTINUE, FAILURE, SUCCESS } from '../ai/machine';
import { objectExt, setObjectExt } from '../core/objects';
import { recipe, withState } from '../persist/registry';
import { hasStatus } from '../core/status';
import { isSignificantlyAboveTerrain } from '../ocl/runtime';
import { canRecrew, recrew } from '../pilot/killPilot';
import type { OpenContainSlot } from './types';

/** Who each unit is trying to enter (EA `AIUpdateInterface::getEnterTarget` / `getGoalObject`), on the unit (`SimObject.ext`). Derived from the behaviour's hashed state. */
const ENTERING = 'contain.entering';

/** The container `obj` is currently walking to, or undefined. */
export function enteringTarget(obj: SimObject): ObjectId | undefined {
  return objectExt<ObjectId>(obj, ENTERING);
}

/**
 * EA walks the rider onto the container (`ignoreObstacle`) and loads it on the collision. The pathfinder here stops a unit at the edge
 * of a container's footprint, so a rider that has come to a stop within this slack of the container's bounding circle boards from there
 * (the "close enough" board of AIEnterState::update, widened by two path cells).
 */
const BOARD_SLACK = 20;

const containOf = (o: SimObject | undefined): OpenContainSlot | undefined => o?.slots.contain as OpenContainSlot | undefined;
/** A unit that carries a collision effect of its own (a pilot's `crate.veterancy`) may "enter" something that is no container: its collision is the entering. */
export const isCollider = (o: SimObject): boolean => o.components.some((c) => c.type === 'crate.veterancy');
/** GLA milestone (WP-B): `o` may be sent to `target` although it is no container: a collider (a pilot), or infantry taking an unmanned vehicle (`pilot/killPilot.ts`, gen.rules/5 content). */
export const canEnterNonContainer = (world: World, o: SimObject, target: SimObject): boolean => isCollider(o) || canRecrew(world, o, target);
const dead = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');

/** The goal radius: bounding circle of the container, so the walk ends overlapping it. */
function reach(target: SimObject): number {
  const g = target.geometry;
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

export const enterBehaviourFactory: AiBehaviourFactory = recipe('contain.enter', (obj: SimObject, world: World, arg: unknown): AiBehaviour => {
  const targetId = (arg as { target: ObjectId }).target;
  const st = {
    blockedFor: 0,
    wanting: false,
    goalX: 0,
    goalY: 0,
  };
  const issue = (env: AiBehaviourEnv, target: SimObject): boolean => {
    const loco = env.loco();
    if (loco === undefined) return false;
    st.goalX = target.pos.x;
    st.goalY = target.pos.y;
    loco.setGoal({ pos: { x: target.pos.x, y: target.pos.y }, mode: env.obj.layer === 'air' ? 'direct' : 'path', arriveWithin: Math.max(1, reach(target) * 0.5) });
    return true;
  };
  const clearWant = (): void => {
    const c = containOf(world.get(targetId));
    if (c !== undefined && st.wanting) c.setWanting(obj, null);
    st.wanting = false;
  };

  return withState({
    name: 'enter',
    onEnter(env) {
      const target = world.get(targetId);
      const c = containOf(target);
      if (target === undefined || dead(target) || target === obj || obj.containedBy !== null) return FAILURE;
      if (c === undefined ? !canEnterNonContainer(world, obj, target) : !c.canContain(obj)) return FAILURE;
      setObjectExt(obj, ENTERING, targetId);
      if (c !== undefined) {
        c.setWanting(obj, 'enter');
        st.wanting = true;
      }
      st.blockedFor = 0;
      if (obj.containedBy === null && env.loco() !== undefined) issue(env, target);
      return CONTINUE;
    },
    update(env) {
      const target = world.get(targetId);
      const c = containOf(target);
      if (target === undefined || dead(target)) return FAILURE;
      if (c === undefined && !canEnterNonContainer(world, obj, target)) return FAILURE;
      if (obj.containedBy === targetId) return SUCCESS; // loaded by the collision: held means "entered"
      if (obj.containedBy !== null) return FAILURE;
      if (hasStatus(obj.status, 'destroyed')) return SUCCESS; // a pilot that did its job is gone
      // a transport carried by something that is flying: the rider cannot follow it up there
      if (target.containedBy !== null && isSignificantlyAboveTerrain(world, target) && !isSignificantlyAboveTerrain(world, obj)) return FAILURE;
      if (c !== undefined && !c.canContain(obj)) return FAILURE;
      const loco = env.loco();
      if (loco === undefined) return FAILURE;
      const dx = obj.pos.x - target.pos.x;
      const dy = obj.pos.y - target.pos.y;
      const state = loco.state();
      const stopped = state === 'arrived' || state === 'unreachable' || state === 'blocked' || state === 'idle';
      // close enough and no longer walking: board from here
      const near = reach(target) + reach(obj) + BOARD_SLACK;
      // infantry over an unmanned vehicle: a vehicle is a moving obstacle the unit pushes against rather than stops at, so the contact is judged by the distance alone (EA: the bounding spheres overlap)
      const recrewing = c === undefined && canRecrew(world, obj, target);
      if ((stopped || recrewing) && dx * dx + dy * dy <= near * near && !isSignificantlyAboveTerrain(world, target)) {
        if (c !== undefined) return c.add(obj) ? SUCCESS : FAILURE;
        // infantry over an unmanned vehicle: the collision re-crews it (EA `PhysicsBehavior::onCollide`)
        if (recrewing) return recrew(world, obj, target) ? SUCCESS : FAILURE;
        // a pilot: the collision is the entering, run it from here
        for (const comp of obj.components) comp.onCollide?.({ tick: world.tick, world, self: obj }, target);
        return hasStatus(obj.status, 'destroyed') ? SUCCESS : FAILURE;
      }
      switch (state) {
        case 'arrived':
        case 'unreachable':
          // an airborne container is waited for (EA: "if it's airborne, wait for it to land"), anything else is out of reach
          if (isSignificantlyAboveTerrain(world, target) && !isSignificantlyAboveTerrain(world, obj)) {
            issue(env, target);
            return CONTINUE;
          }
          return FAILURE;
        case 'blocked':
          if (++st.blockedFor > BLOCKED_REPATH_TICKS) {
            st.blockedFor = 0;
            issue(env, target);
          }
          return CONTINUE;
        case 'idle':
          issue(env, target);
          return CONTINUE;
        default:
          // the goal follows a container that moves
          if ((st.goalX - target.pos.x) * (st.goalX - target.pos.x) + (st.goalY - target.pos.y) * (st.goalY - target.pos.y) > 25) issue(env, target);
          return CONTINUE;
      }
    },
    onExit(env) {
      setObjectExt(obj, ENTERING, undefined);
      clearWant();
      if (obj.containedBy === null) env.loco()?.clearGoal();
    },
    writeHash(h: HashWriter) {
      h.u32(targetId);
      h.u32(st.blockedFor);
      h.bool(st.wanting);
      h.f64(st.goalX);
      h.f64(st.goalY);
    },
  }, st);
});
