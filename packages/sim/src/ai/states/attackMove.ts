// attackMove (plan 6.3, EA `AIAttackMoveToState`): move to the destination; every scan, if an enemy is within weapon
// range, stop and engage it (no pursuit, as a human player's mood target is limited to attack range), then resume
// the move to the original destination. Arrival ends the order.

import type { HashWriter, Vec2 } from '../../contracts';
import type { AiEnv, AiState, StateResult } from '../machine';
import { BLOCKED_REPATH_TICKS, CONTINUE, FAILURE, SUCCESS, holdPosition } from '../machine';
import { Engagement, NO_EXIT, repickOn } from './attack';
import { issueMoveClaimed as issueMove } from './moveTo';
import { persistClasses } from '../../persist/registry';

export class AttackMoveState implements AiState {
  readonly name = 'attackMove' as const;
  readonly engagement = new Engagement();
  private to: Vec2 = { x: 0, y: 0 };
  private fighting = false;
  private nextScan = 0;
  private blockedFor = 0;

  enter(env: AiEnv, arg: unknown): StateResult {
    this.to = { ...(arg as { to: Vec2 }).to };
    this.fighting = false;
    this.blockedFor = 0;
    this.nextScan = env.tick;
    return issueMove(env, this.to) ? CONTINUE : FAILURE;
  }

  update(env: AiEnv): StateResult {
    const loco = env.loco();
    if (loco === undefined) return FAILURE;
    if (this.fighting) {
      if (this.engagement.update(env) === 'continue') return CONTINUE;
      this.fighting = false;
      this.nextScan = env.tick;
      if (!issueMove(env, this.to)) return FAILURE;
      return CONTINUE;
    }
    const weapons = env.weapons();
    if (weapons !== undefined && env.tick >= this.nextScan) {
      this.nextScan = env.tick + env.world.gameData.guardEnemyScanTicks;
      const range = weapons.maxRange();
      const found = range > 0 ? env.world.services.combat.targeting.findRanked(env.obj, range) : null; // 2050: by threat, then distance
      if (found !== null && this.engagement.start(env, { kind: 'object', id: found.id }, { canPursue: false, exit: NO_EXIT, ...(repickOn(env) ? { repick: true } : {}) })) {
        holdPosition(env);
        this.fighting = true;
        return this.engagement.update(env) === 'continue' ? CONTINUE : this.resume(env);
      }
    }
    switch (loco.state()) {
      case 'arrived':
      case 'unreachable':
        return SUCCESS;
      case 'blocked':
        if (++this.blockedFor > BLOCKED_REPATH_TICKS) {
          this.blockedFor = 0;
          issueMove(env, this.to);
        }
        return CONTINUE;
      case 'idle':
        // Goal dropped (for instance after an engagement cleared it): re-issue.
        issueMove(env, this.to);
        return CONTINUE;
      default:
        this.blockedFor = 0;
        return CONTINUE;
    }
  }

  private resume(env: AiEnv): StateResult {
    this.fighting = false;
    return issueMove(env, this.to) ? CONTINUE : FAILURE;
  }

  exit(env: AiEnv): void {
    this.engagement.stop(env);
    holdPosition(env);
  }

  writeHash(h: HashWriter): void {
    h.f64(this.to.x);
    h.f64(this.to.y);
    h.bool(this.fighting);
    h.f64(this.nextScan);
    h.u32(this.blockedFor);
    this.engagement.writeHash(h);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(AttackMoveState);
