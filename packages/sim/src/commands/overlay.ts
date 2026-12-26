// The `overlay.apply` command handler (Milestone 7, plan 7.2; docs/components/live-content.md).
//
// What the world has already done by the time the handler runs: `source: 'ai'` was refused `overlayNotAllowed` (a controller never tunes), an unknown
// player `unknownPlayer`. The handler does the rest, in this order, each refusal a `commandRejected` event with `objects: []`:
//   1. `world.live === null`                        -> `overlaysDisabled`
//   2. `applyOverlays(base, stack)` fails           -> `overlayInvalid`, `detail: { issues }`
//   3. a changed leaf is not live (or a new object) -> `overlayNotLive`, `detail: { notLive }`; nothing changes
//   4. otherwise: incremental compile, in-place update, `onContentChanged` rebinds, the live diff, the `overlayApplied` event (content/live.ts).

import type { Command, CommandHandler, World } from '../contracts';
import { applyLiveStack } from '../content/live';

const refuse = (world: World, command: Command, reason: 'overlaysDisabled'): void => {
  world.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: [], reason });
};

export const overlayApplyHandler: CommandHandler = (world, command) => {
  if (command.type !== 'overlay.apply') return;
  if (world.live === null) return refuse(world, command, 'overlaysDisabled');
  applyLiveStack(world, command); // steps 2-4: content/live.ts
};
