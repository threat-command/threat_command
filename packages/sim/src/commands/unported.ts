// STUB (Milestone 6 phase 0). Owner: orchestrator (P0 kernel). The phase 0 stand-in for a command handler its work package has not written: the command is refused `noHandler`, loudly, never dropped.
// Plan: docs/plans/milestone-6.md section 6.2. Phase 0 created this file so the four work packages start on disjoint files; the owner replaces the body
// and keeps the exported names unless a change is noted in the merge note (contracts.ts changes only through the orchestrator).

import type { Command, CommandHandler, World } from '../contracts';

/** A handler that emits `commandRejected` with reason `noHandler` for the named objects (none for a command without any). */
export const rejectUnported = (_world: World): CommandHandler => (w, command: Command) => {
  w.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: 'objects' in command ? [...command.objects] : [], reason: 'noHandler' });
};
