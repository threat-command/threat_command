// Owner: WP-A (stub from the GLA milestone phase 0). Workers, holes and the GLA base: `ai.worker`, rebuild holes, fake buildings, salvage, Cash Bounty, Stinger spawn points, the Demo Trap, the
// GPS Scrambler, then the Scud Storm shot count and the Sneak Attack (docs/plans/milestone-gla.md section 11, WP-A). The fragment is `partsGlaA`; its factories are the arrays the stub files
// of the directories A owns export. A registers them for gen.rules/5 content only (`isV5Content`, the M6b WP-C rule): a gen.rules/4 pack names these module types with an EMPTY config, and
// registering a factory there would add an inert (and crashing) component to those objects and move their recorded hashes for nothing (decision G-D3).

import { workerFactories } from '../ai/worker';
import { salvageFactories } from '../crates/salvage';
import { demoTrapFactories } from '../demoTrap';
import { cashBountyFactories } from '../power/modules/cashBounty';
import { spawnPointExitFactories } from '../production/spawnPointExit';
import { rebuildFactories } from '../rebuild';
import { grantStealthFactories } from '../stealth/grant';
import { replaceObjectFactories } from '../upgrades/replaceObject';
import type { SimContent } from '../contracts';
import { isV5Content } from './glaContent';
import type { PartsFragment } from './index';

export function partsGlaA(content: SimContent): PartsFragment {
  if (!isV5Content(content)) return {};
  return {
    factories: [
      ...workerFactories, ...rebuildFactories, ...replaceObjectFactories, ...salvageFactories, ...cashBountyFactories, ...spawnPointExitFactories, ...demoTrapFactories, ...grantStealthFactories,
    ],
  };
}
