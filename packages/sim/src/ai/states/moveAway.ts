// moveOutOfTheWay (plan 6.3, EA `AIMoveOutOfTheWayState`): issued by the pathfinder to an idle ally that blocks a path.
// A short move directly away from the blocker, then back to idle. Ignored unless the unit is idle.

import type { HashWriter, Vec2 } from '../../contracts';
import { atan2, cos, sin } from '../../math/dmath';
import type { AiEnv, AiState, StateResult } from '../machine';
import { CONTINUE, FAILURE, SUCCESS, holdPosition } from '../machine';
import { issueMove } from './moveTo';
import { persistClasses } from '../../persist/registry';

/** Distance to step aside: two pathfinding cells. */
export const MOVE_AWAY_DISTANCE = 20;

export class MoveAwayState implements AiState {
  readonly name = 'moveOutOfTheWay' as const;
  private to: Vec2 = { x: 0, y: 0 };
  private age = 0;

  enter(env: AiEnv, arg: unknown): StateResult {
    const { from, to } = arg as { from: Vec2; to?: Vec2 };
    const dx = env.obj.pos.x - from.x;
    const dy = env.obj.pos.y - from.y;
    const yaw = dx === 0 && dy === 0 ? env.obj.yaw : atan2(dy, dx);
    this.age = 0;
    // a 2050 ally is sent to a cell off the requester's path (the pathfinder's `moveAwayGoal`); with none, and for Zero Hour always, the straight step away
    this.to = to !== undefined ? { x: to.x, y: to.y } : { x: env.obj.pos.x + cos(yaw) * MOVE_AWAY_DISTANCE, y: env.obj.pos.y + sin(yaw) * MOVE_AWAY_DISTANCE };
    return issueMove(env, this.to) ? CONTINUE : FAILURE;
  }

  update(env: AiEnv): StateResult {
    const s = env.loco()?.state();
    this.age++;
    // `idle` right after the order means the locomotion has not picked the goal up yet; only trust it after a tick.
    return s === 'arrived' || s === 'unreachable' || s === undefined || (s === 'idle' && this.age > 2) ? SUCCESS : CONTINUE;
  }

  exit(env: AiEnv): void {
    holdPosition(env);
  }

  writeHash(h: HashWriter): void {
    h.f64(this.to.x);
    h.f64(this.to.y);
    h.u32(this.age);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(MoveAwayState);
