// idle (plan 6.3). Port of the idle mood check in EA `AIUpdate.cpp:4459-4575` (`getNextMoodTarget`):
// on entry the next check is `forceIdle` ticks away; each check re-arms `moodCheckRate` ticks ahead, the first one
// randomised by +- half the rate from the logic RNG. A human player's idle unit only acquires targets already
// within weapon range (EA `WITHIN_ATTACK_RANGE`), and it does not pursue them.

import type { HashWriter } from '../../contracts';
import type { AiEnv, AiState, StateResult } from '../machine';
import { CONTINUE, holdPosition } from '../machine';
import { hasStatus } from '../../core/status';
import { repickOn } from './attack';
import { persistClasses } from '../../persist/registry';

export class IdleState implements AiState {
  readonly name = 'idle' as const;
  private nextCheck = 0;
  private randomise = true;

  enter(env: AiEnv): StateResult {
    env.machine.setGoal({ kind: 'idle' });
    holdPosition(env);
    this.nextCheck = env.tick + env.cfg.forceIdleTicks;
    this.randomise = true;
    return CONTINUE;
  }

  /** Forces the next mood check to happen now (EA `wakeUpAndAttemptToTarget`). */
  checkNow(tick: number): void {
    this.nextCheck = tick;
    this.randomise = true;
  }

  update(env: AiEnv): StateResult {
    const weapons = env.weapons();
    if (!env.cfg.autoAcquire || weapons === undefined) return env.cfg.moodCheckTicks > 0 ? env.cfg.moodCheckTicks : 30;
    if (hasStatus(env.obj.status, 'dying')) return 30;
    if (env.tick < this.nextCheck) return this.nextCheck - env.tick;
    // A structure whose weapon set is empty (the 2050 Relay Pylon outside the Defensive mode) has nothing to acquire with. Its mood check must not roll the shared logic RNG either:
    // the roll is a draw every other object's rolls come after, so a pylon built at tick N would reshuffle the whole match. It checks again as soon as a weapon arrives.
    if (env.obj.template.kinds.includes('structure') && weapons.maxRange() <= 0) return env.cfg.moodCheckTicks > 0 ? env.cfg.moodCheckTicks : 30;
    const rate = env.cfg.moodCheckTicks;
    this.nextCheck = env.tick + rate;
    if (this.randomise) {
      const half = rate >> 1;
      this.nextCheck += env.world.rng.int(-half, half);
      this.randomise = false;
    }
    const range = weapons.maxRange();
    if (range > 0) {
      const target = env.world.services.combat.targeting.findRanked(env.obj, range); // 2050: by threat, then distance (combat/threat.ts)
      if (target !== null) {
        env.machine.setState('attackObject', repickOn(env) ? { target: target.id, canPursue: false, acquired: true, repick: true } : { target: target.id, canPursue: false, acquired: true });
        return CONTINUE;
      }
    }
    return Math.max(1, this.nextCheck - env.tick);
  }

  exit(): void {}

  writeHash(h: HashWriter): void {
    h.f64(this.nextCheck);
    h.bool(this.randomise);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(IdleState);
