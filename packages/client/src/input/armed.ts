// A command that waits for its click on the ground (the Guard buttons and the G key, Attack Move): what the cursor shows meanwhile. EA changes the cursor (`GUICOMMANDMODE`); the original
// UI has no status line to say "click the ground", so without this a Guard press on the `.wnd` bar looked like it did nothing (solar.io, 2026-10-21). Pure.
import type { GuardMode } from '@threat-command/sim';

export type ArmedKind = '' | 'guard' | 'attackMove';

/** `zone`: a Guard Area waiting for its drag shows the Guard cursor too. */
export function armedKind(guard: GuardMode | null, attackMove: boolean, zone = false): ArmedKind {
  if (guard !== null || zone) return 'guard';
  return attackMove ? 'attackMove' : '';
}
