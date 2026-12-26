// dead: the AI of an object that has begun to die does nothing further (EA `AIDeadState`). Entered from `onDie`.

import type { HashWriter } from '../../contracts';
import type { AiEnv, AiState, StateResult } from '../machine';
import { CONTINUE } from '../machine';
import { persistClasses } from '../../persist/registry';

export class DeadState implements AiState {
  readonly name = 'dead' as const;

  enter(env: AiEnv): StateResult {
    env.machine.setGoal({ kind: 'idle' });
    env.loco()?.clearGoal();
    return CONTINUE;
  }

  update(): StateResult {
    return CONTINUE;
  }

  exit(): void {}

  writeHash(_h: HashWriter): void {}
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(DeadState);
