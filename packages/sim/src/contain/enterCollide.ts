// The enter-and-collide seam (GLA milestone phase 0, decision G-D2). REAL code up to the slot call: the order, its availability verdict and the walk to the target. What happens on
// contact is the unit's `slots.infiltrate` (WP-C: hijack, car bomb, the seven sabotage collides).
//
// EA: the player picks a `hijackVehicle` / `convertToCarBomb` / `sabotageBuilding` button, then clicks a target; the unit walks into the target (`AIEnterState`) and the target's
// collision runs the unit's `CrateCollide` module. The pathfinder here stops a unit at the edge of a footprint, so, as `contain/enter.ts` does for a pilot or a rider, a unit that
// that has come within a small slack of the target's bounding circle (pressed against a footprint, or beside a vehicle) makes the contact from there. `execute` is called ONLY from here
// (the modules must not also run on the collide pass).
// Spec: docs/components/enter-collide.md.

import type {
  AiBehaviour, AiBehaviourEnv, CommandDef, CommandRejectReason, CommandSource, EnterCollideKind, HashWriter, ObjectId, SimObject, World,
} from '../contracts';
import { ENTER_COLLIDE_ACTIONS, ENTER_COLLIDE_KINDS } from '../contracts';
import { BLOCKED_REPATH_TICKS, CONTINUE, FAILURE, SUCCESS } from '../ai/machine';
import { actionButton, buttonStatus, powerTargetVerdict } from '../commands/availability';
import { hasStatus } from '../core/status';
import { disabledBit } from '@threat-command/packs/sim';
import { recipe, withState } from '../persist/registry';

/** A unit this close (beyond the two bounding circles) to its target makes the contact (the pathfinder stops it at the footprint's edge, so it never overlaps a structure). */
const CONTACT_SLACK = 20;
const UNMANNED_BIT = 1 << disabledBit('unmanned');

/** Button options per kind when no button is in the way (a controller acts through the template alone, as `commands/powers.ts` `bareButton` does). */
const BARE_OPTIONS: Readonly<Record<EnterCollideKind, readonly string[]>> = {
  hijack: ['needTargetEnemyObject'],
  carBomb: ['needTargetNeutralObject', 'needTargetAllyObject'],
  sabotage: ['needTargetEnemyObject'],
  tap: ['needTargetEnemyObject'],
  latch: ['needTargetEnemyObject'],
};

const bareButton = (kind: EnterCollideKind): CommandDef => ({
  id: '', action: ENTER_COLLIDE_ACTIONS[kind], object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: BARE_OPTIONS[kind],
});

/** The button of `actor`'s command set for `kind` (action `hijackVehicle` / `convertToCarBomb` / `sabotageBuilding`). */
export const enterCollideButton = (world: World, actor: SimObject, kind: EnterCollideKind): CommandDef | undefined => actionButton(world, actor, ENTER_COLLIDE_ACTIONS[kind]);

const down = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

/**
 * The refusal for `actor` entering `target` with `kind`, or null: the same verdict for the control bar's cursor, the command handler and the AI (decision M5-D1).
 * In order: the actor has a module of the kind; the target is alive, finished and not unmanned (EA `isValidToExecute`: "can't hijack an unmanned vehicle"); the target's relation fits the
 * button (enemy for hijack and sabotage, neutral or allied for the car bomb); the module's own checks (`RequiredKindOf` ...). The button itself is `enterCollideCommand`'s business.
 */
export function enterCollideVerdict(world: World, player: number, actor: SimObject, target: SimObject, kind: EnterCollideKind, button?: CommandDef): CommandRejectReason | null {
  const infiltrate = actor.slots.infiltrate;
  if (infiltrate === undefined || !infiltrate.supports(kind)) return 'invalidTarget';
  if (target === actor || down(target)) return 'invalidTarget';
  if (hasStatus(target.status, 'underConstruction') || target.constructionPercent !== -1) return 'invalidTarget';
  if (((target.disabled[0] ?? 0) & UNMANNED_BIT) !== 0) return 'invalidTarget';
  if (powerTargetVerdict(world, player, button ?? enterCollideButton(world, actor, kind) ?? bareButton(kind), { obj: target.id }) !== null) return 'invalidTarget';
  return infiltrate.validate(kind, target);
}

/** The bounding circle of the target, so the walk ends overlapping it. */
function reach(o: SimObject): number {
  const g = o.geometry;
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

interface Arg { target: ObjectId; kind: EnterCollideKind }

/** The AI behaviour `enterAndCollide` runs: walk to the target, then run the infiltrate module on contact. */
function buildEnterCollideBehaviour(obj: SimObject, world: World, arg: Arg): AiBehaviour {
  const st = {
    blockedFor: 0,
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
  return withState({
    name: 'enterCollide',
    onEnter(env) {
      const target = world.get(arg.target);
      if (target === undefined || enterCollideVerdict(world, obj.owner, obj, target, arg.kind) !== null) return FAILURE;
      st.blockedFor = 0;
      return issue(env, target) ? CONTINUE : FAILURE;
    },
    update(env) {
      if (hasStatus(obj.status, 'destroyed')) return SUCCESS; // the module consumed the actor (the terrorist, the hijacker getting in)
      const target = world.get(arg.target);
      if (target === undefined || down(target)) return FAILURE;
      const loco = env.loco();
      if (loco === undefined) return FAILURE;
      const dx = obj.pos.x - target.pos.x;
      const dy = obj.pos.y - target.pos.y;
      const state = loco.state();
      const near = reach(target) + reach(obj) + CONTACT_SLACK;
      if (dx * dx + dy * dy <= near * near) {
        // the contact: the verdict is asked again (the target may have been captured, emptied or finished since the order)
        if (enterCollideVerdict(world, obj.owner, obj, target, arg.kind) !== null) return FAILURE;
        const done = (obj.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>).execute(arg.kind, target);
        return done || hasStatus(obj.status, 'destroyed') ? SUCCESS : FAILURE;
      }
      switch (state) {
        case 'arrived':
        case 'unreachable':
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
          if ((st.goalX - target.pos.x) * (st.goalX - target.pos.x) + (st.goalY - target.pos.y) * (st.goalY - target.pos.y) > 25) issue(env, target); // the goal follows a target that moves
          return CONTINUE;
      }
    },
    onExit(env) {
      env.loco()?.clearGoal();
    },
    writeHash(h: HashWriter) {
      h.u32(arg.target);
      h.u8(ENTER_COLLIDE_KINDS.indexOf(arg.kind));
      h.u32(st.blockedFor);
      h.f64(st.goalX);
      h.f64(st.goalY);
    },
  }, st);
}

/** Save/load stage 2: made through a recipe, so a load rebuilds it from its arguments (persist/registry.ts `recipe`). */
const enterCollideBehaviourRecipe = recipe('contain.enterCollide', buildEnterCollideBehaviour);
export function enterCollideBehaviour(...args: Parameters<typeof buildEnterCollideBehaviour>): ReturnType<typeof buildEnterCollideBehaviour> {
  return enterCollideBehaviourRecipe(...args);
}

function reject(world: World, command: { player: number; type: 'enterAndCollide'; objects: ObjectId[] }, ids: readonly ObjectId[], reason: CommandRejectReason): void {
  world.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: [...ids], reason });
}

/** The `enterAndCollide` command: each named unit gets the order through the same button verdict as the bar; a controller acts through the template alone. */
export function registerEnterCollide(world: World): void {
  world.registerCommandHandler('enterAndCollide', (w, command, from?: CommandSource) => {
    if (command.type !== 'enterAndCollide') return;
    const target = w.get(command.target);
    if (target === undefined || down(target)) return reject(w, command, command.objects, 'invalidTarget');
    for (const id of command.objects) {
      const actor = w.get(id);
      if (actor === undefined || down(actor)) continue;
      const own = enterCollideButton(w, actor, command.kind);
      if (own === undefined && from !== 'ai') {
        reject(w, command, [id], 'notInCommandSet');
        continue;
      }
      const button = own ?? bareButton(command.kind);
      const status = buttonStatus(w, actor, button);
      if (status.state !== 'active') {
        reject(w, command, [id], status.reason ?? 'busy');
        continue;
      }
      const refusal = enterCollideVerdict(w, command.player, actor, target, command.kind, button);
      if (refusal !== null || actor.slots.ai === undefined) {
        reject(w, command, [id], refusal ?? 'invalidTarget');
        continue;
      }
      actor.slots.ai.run(enterCollideBehaviour(actor, w, { target: target.id, kind: command.kind }), from === 'ai' ? 'ai' : 'player');
    }
  });
}
