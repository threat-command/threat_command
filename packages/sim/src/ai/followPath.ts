// followPath (plan 5.3 `AiSlot.followPath`, EA `aiFollowExitProductionPath`): a behaviour that moves through a list of
// points in order and then idles. Production exits use it (natural rally point, then the player's rally point).
// Real (phase 0 kernel); owner after phase 0: orchestrator.

import type { AiBehaviour, AiBehaviourEnv, HashWriter, Vec2 } from '../contracts';
import { BLOCKED_REPATH_TICKS, CONTINUE, DEFAULT_CLOSE_ENOUGH, FAILURE, SUCCESS } from './machine';
import { recipe, withState } from '../persist/registry';

function buildFollowPathBehaviour(points: readonly Vec2[]): AiBehaviour {
  // the behaviour's own copy of the points is state (a load rebuilds the closures from the arguments, then writes this record in)
  const st = {
    path: points.map((p) => ({ x: p.x, y: p.y })),
    index: 0,
    blockedFor: 0,
  };

  const issue = (env: AiBehaviourEnv): boolean => {
    const loco = env.loco();
    const to = st.path[st.index];
    if (loco === undefined || to === undefined) return false;
    loco.setGoal({ pos: { x: to.x, y: to.y }, mode: env.obj.layer === 'air' ? 'direct' : 'path', arriveWithin: DEFAULT_CLOSE_ENOUGH });
    return true;
  };

  return withState({
    name: 'followPath',
    onEnter(env) {
      st.index = 0;
      st.blockedFor = 0;
      if (st.path.length === 0) return SUCCESS;
      return issue(env) ? CONTINUE : FAILURE;
    },
    update(env) {
      const loco = env.loco();
      if (loco === undefined) return FAILURE;
      switch (loco.state()) {
        case 'arrived':
        case 'unreachable':
          st.index++;
          st.blockedFor = 0;
          if (st.index >= st.path.length) return SUCCESS;
          return issue(env) ? CONTINUE : FAILURE;
        case 'blocked':
          if (++st.blockedFor > BLOCKED_REPATH_TICKS) {
            st.blockedFor = 0;
            issue(env);
          }
          return CONTINUE;
        case 'idle':
          if (st.blockedFor++ > 1) {
            st.index++;
            st.blockedFor = 0;
            if (st.index >= st.path.length) return SUCCESS;
          }
          issue(env);
          return CONTINUE;
        default:
          st.blockedFor = 0;
          return CONTINUE;
      }
    },
    onExit(env) {
      env.loco()?.clearGoal();
    },
    writeHash(h: HashWriter) {
      h.u32(st.index);
      h.u32(st.blockedFor);
      h.u32(st.path.length);
      for (const p of st.path) {
        h.f64(p.x);
        h.f64(p.y);
      }
    },
  }, st);
}

/** Save/load stage 2: made through a recipe, so a load rebuilds it from its arguments (persist/registry.ts `recipe`). */
const followPathBehaviourRecipe = recipe('ai.followPath', buildFollowPathBehaviour);
export function followPathBehaviour(...args: Parameters<typeof buildFollowPathBehaviour>): ReturnType<typeof buildFollowPathBehaviour> {
  return followPathBehaviourRecipe(...args);
}
