// followPath "as a team" (EA `AIFollowWaypointPathState` with `m_moveAsGroup`, AIStates.cpp:4014-4240; `groupFollowWaypointPathAsTeam`, AIGroup.cpp:2008).
// What differs from walking the path alone:
//   - the team shares ONE current waypoint (`Team::setCurrentWaypoint`): the first unit to finish a leg moves it on and every other unit switches to it at its next update;
//   - every unit moves at the speed of the slowest member (`AIGroup::getSpeed`) and keeps the offset from the group's centre it had when the order was given;
//   - a skirmish AI's unit also counts a leg as done when the group's centre is within (members x SkirmishGroupFudgeDistance) of its own goal.
// So a mixed team travels as a clump instead of arriving fastest-first and being shot piecemeal.

import type { AiBehaviour, AiBehaviourEnv, HashWriter, ObjectId, Vec2, World } from '../contracts';
import { hasStatus } from '../core/status';
import { BLOCKED_REPATH_TICKS, CONTINUE, DEFAULT_CLOSE_ENOUGH, FAILURE, SUCCESS } from './machine';
import { persistClasses, recipe, withState } from '../persist/registry';

/** `AIData.ini` `SkirmishGroupFudgeDistance` (stock 5.0), multiplied by the number of units in the group. */
export const SKIRMISH_GROUP_FUDGE = 5;

/** What a team shares while it follows a path together. */
export class TeamPathRun {
  /** `Team::getCurrentWaypoint` as an index into `points`. */
  index = 0;
  constructor(readonly points: readonly Vec2[], readonly members: readonly ObjectId[], readonly speed: number, readonly skirmish: boolean, private readonly world: World) {}

  /** Live members' centre and count (`AIGroup::getCenter`, `getCount`). */
  group(): { x: number; y: number; n: number } {
    let x = 0;
    let y = 0;
    let n = 0;
    for (const id of this.members) {
      const o = this.world.get(id);
      if (o === undefined || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying')) continue;
      x += o.pos.x;
      y += o.pos.y;
      n++;
    }
    return n === 0 ? { x: 0, y: 0, n: 0 } : { x: x / n, y: y / n, n };
  }
}

function buildFollowPathAsTeamBehaviour(run: TeamPathRun, offset: Vec2): AiBehaviour {
  // the run is the team's (one object for every member): held in the record, so a load keeps it shared
  const st = {
    run,
    mine: 0,
    blockedFor: 0,
  };

  const goal = (i: number): Vec2 => ({ x: (st.run.points[i] as Vec2).x + offset.x, y: (st.run.points[i] as Vec2).y + offset.y });
  const issue = (env: AiBehaviourEnv): boolean => {
    const loco = env.loco();
    if (loco === undefined) return false;
    loco.setGoal({ pos: goal(st.mine), mode: env.obj.layer === 'air' ? 'direct' : 'path', arriveWithin: DEFAULT_CLOSE_ENOUGH, desiredSpeed: st.run.speed });
    return true;
  };

  return withState({
    name: 'followPath',
    onEnter(env) {
      st.mine = st.run.index;
      st.blockedFor = 0;
      if (st.run.points.length === 0) return SUCCESS;
      return issue(env) ? CONTINUE : FAILURE;
    },
    update(env) {
      const loco = env.loco();
      if (loco === undefined) return FAILURE;
      // another member finished a leg: take the team's waypoint (AIStates.cpp:4142)
      if (st.mine !== st.run.index) {
        st.mine = st.run.index;
        if (st.mine >= st.run.points.length) return SUCCESS;
        st.blockedFor = 0;
        issue(env);
        return CONTINUE;
      }
      let done = false;
      const state = loco.state();
      if (state === 'arrived' || state === 'unreachable') done = true;
      else if (state === 'blocked') {
        if (++st.blockedFor > BLOCKED_REPATH_TICKS) {
          st.blockedFor = 0;
          issue(env);
        }
      } else if (state === 'idle') {
        if (st.blockedFor++ > 1) done = true;
        else issue(env);
      } else st.blockedFor = 0;
      // a skirmish AI's team is "close enough" when its centre is (members x fudge) from the goal (AIStates.cpp:4171-4190)
      if (!done && st.run.skirmish) {
        const g = st.run.group();
        const at = goal(st.mine);
        const reach = g.n * SKIRMISH_GROUP_FUDGE;
        if (g.n > 0 && (g.x - at.x) * (g.x - at.x) + (g.y - at.y) * (g.y - at.y) <= reach * reach) done = true;
      }
      if (!done) return CONTINUE;
      st.blockedFor = 0;
      if (st.mine + 1 >= st.run.points.length) return SUCCESS; // no link from this waypoint: the end of the path
      st.mine++;
      st.run.index = st.mine;
      return issue(env) ? CONTINUE : FAILURE;
    },
    onExit(env) {
      env.loco()?.clearGoal();
    },
    writeHash(h: HashWriter) {
      h.u32(st.mine);
      h.u32(st.run.index);
      h.u32(st.blockedFor);
      h.f64(offset.x);
      h.f64(offset.y);
    },
  }, st);
}

/** Save/load stage 2: made through a recipe, so a load rebuilds it from its arguments (persist/registry.ts `recipe`). */
const followPathAsTeamBehaviourRecipe = recipe('ai.followPathAsTeam', buildFollowPathAsTeamBehaviour);
export function followPathAsTeamBehaviour(...args: Parameters<typeof buildFollowPathAsTeamBehaviour>): ReturnType<typeof buildFollowPathAsTeamBehaviour> {
  return followPathAsTeamBehaviourRecipe(...args);
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(TeamPathRun);
