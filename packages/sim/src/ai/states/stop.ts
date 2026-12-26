// stop (plan 6.3, EA `aiIdle`): clear every goal and movement, weapons stop, return to idle. It is instantaneous, so it
// is not a resident state; this helper is what `AiSlot.stop()` calls.

import type { AiEnv } from '../machine';

export function stopUnit(env: AiEnv): void {
  env.machine.setState('idle');
}
