// moveTo (plan 6.3, EA `AIInternalMoveToState`): request a path, follow it through the locomotion, arrive within the
// close-enough distance. `blocked` for longer than BLOCKED_REPATH_TICKS re-issues the goal (a fresh path request).
// An unreachable goal ends the move: the pathfinder has already snapped the goal to the closest reachable point.

import type { HashWriter, ObjectId, Vec2 } from '../../contracts';
import type { AiEnv, AiState, StateResult } from '../machine';
import { BLOCKED_REPATH_TICKS, CONTINUE, FAILURE, SUCCESS, holdPosition } from '../machine';
import { persistClasses } from '../../persist/registry';
import { claimAirSpot } from '../../path/airSpots';
import { fireWhileMoving, pickOnOrder } from './moveFire';

export interface MoveToArg {
  to: Vec2;
  /** 2050 rule F: the enemy the unit was engaged on when the order came. */
  was?: ObjectId;
}

/** Issues the locomotion goal for a plain move. Shared with attack-move, guard return and move-out-of-the-way. */
export function issueMove(env: AiEnv, to: Vec2): boolean {
  const loco = env.loco();
  if (loco === undefined) return false;
  loco.setGoal({ pos: { x: to.x, y: to.y }, mode: env.cfg.heli || env.obj.layer === 'air' ? 'direct' : 'path', arriveWithin: env.cfg.closeEnough });
  return true;
}

/**
 * `issueMove` for an order that sends a unit to a point (a plain move, an attack-move): a 2050 aircraft takes a holding spot near the point that no other own aircraft holds
 * (`path/airSpots.ts`), as a ground unit takes a free goal cell from the pathfinder. Every other unit goes to the point as given.
 */
export function issueMoveClaimed(env: AiEnv, to: Vec2): boolean {
  return issueMove(env, env.cfg.heli || env.obj.layer === 'air' ? claimAirSpot(env.world, env.obj, to) : to);
}

export class MoveToState implements AiState {
  readonly name = 'moveTo' as const;
  private to: Vec2 = { x: 0, y: 0 };
  private blockedFor = 0;
  /** 2050 rule F (`moveFire.ts`): the enemy the unit's turret is shooting at while it drives; 0 for none, and always 0 for a unit the rule does not apply to. */
  private victim: ObjectId | 0 = 0;

  enter(env: AiEnv, arg: unknown): StateResult {
    this.to = { ...(arg as MoveToArg).to };
    this.blockedFor = 0;
    this.victim = 0;
    if (!issueMoveClaimed(env, this.to)) return FAILURE; // a unit that cannot move cannot be ordered to
    this.victim = pickOnOrder(env, (arg as MoveToArg).was); // 2050 rule F: a unit already shooting keeps shooting through the order
    return CONTINUE;
  }

  update(env: AiEnv): StateResult {
    const result = this.follow(env);
    if (result === CONTINUE) this.victim = fireWhileMoving(env, this.victim); // 2050 rule F: the turret shoots, the move goes on untouched
    return result;
  }

  private follow(env: AiEnv): StateResult {
    const loco = env.loco();
    if (loco === undefined) return FAILURE;
    switch (loco.state()) {
      case 'arrived':
      case 'unreachable':
        return SUCCESS;
      case 'blocked':
        this.blockedFor++;
        if (this.blockedFor > BLOCKED_REPATH_TICKS) {
          this.blockedFor = 0;
          issueMoveClaimed(env, this.to);
        }
        return CONTINUE;
      case 'idle':
        // The locomotion lost its goal (cleared by someone else): re-issue once, then we are done if it stays idle.
        if (this.blockedFor++ > 1) return SUCCESS;
        issueMoveClaimed(env, this.to);
        return CONTINUE;
      default:
        this.blockedFor = 0;
        return CONTINUE;
    }
  }

  exit(env: AiEnv): void {
    this.victim = 0;
    holdPosition(env);
  }

  writeHash(h: HashWriter): void {
    h.f64(this.to.x);
    h.f64(this.to.y);
    h.u32(this.blockedFor);
    if (this.victim !== 0) { // only while a 2050 turret holds a victim, so every other world hashes as before
      h.u8(0xa3);
      h.u32(this.victim);
    }
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(MoveToState);
