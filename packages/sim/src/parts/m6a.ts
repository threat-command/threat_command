// Owner: WP-A (Milestone 6). The skirmish AI player: the controller factory and the AI command handlers.

import type { SimContent } from '../contracts';
import { registerAiPlayerCommands } from '../aiplayer/commands';
import { skirmishControllers } from '../aiplayer';
import type { PartsFragment } from './index';

export function partsM6A(_content: SimContent): PartsFragment {
  return {
    controllers: skirmishControllers,
    bind(world) {
      registerAiPlayerCommands(world);
    },
  };
}
