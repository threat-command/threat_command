// Owner: WP-C (stub from Milestone 6b phase 0). The remaining unit behaviours: special abilities (capture, TNT, charges, hacks), drones and spawn modes, point defence,
// deploy styles, assault transports, the Combat Chinook drop, pilots, poison and cleanup, flame streams, subdual and the special damage types, hackers, preorder
// (docs/plans/milestone-6b.md section 12.1). The fragment is `partsM6bC`; its factories are the stub arrays of the directories C owns.
// C registers a factory only for content that configures it, so a world built from an older pack keeps its hashes; the stubs below are empty, so phase 0 changes nothing.

import type { SimContent, World } from '../contracts';
import { assaultTransportFactories } from '../ai/assaultTransport';
import { chinookDropFactories, registerCombatDrop } from '../ai/chinookDrop';
import { commandButtonHuntFactories, registerCommandButtonHunt } from '../ai/commandButtonHunt';
import { deployStyleFactories } from '../ai/deployStyle';
import { hackInternetFactories, registerHackInternet } from '../ai/hackInternet';
import { wanderFactories } from '../ai/wander';
import { pointDefenseFactories } from '../combat/pointDefense';
import { projectileStreamFactories } from '../combat/projectileStream';
import { subdualFactories } from '../combat/subdual';
import { internetHackContainFactories } from '../contain/internetHack';
import { droneFactories } from '../drones';
import { firestormFactories } from '../fire/firestorm';
import { hazardFactories } from '../hazard';
import { preorderFactories } from '../onCreate/preorder';
import { pilotFactories } from '../pilot';
import { specialAbilityFactories } from '../specialAbility';
import type { PartsFragment } from './index';

/**
 * The module types whose gen.rules/4 config has fields. A gen.rules/3 pack carries every one of them with an EMPTY config (their INI lines are in `unmapped`), so a content that has one with a
 * non-empty config is a gen.rules/4 content. Older content keeps its hashes only if no WP-C component is attached to its objects (an attached module adds to every object's hash), so the
 * factories are registered for gen.rules/4 content alone; for older content these types stay unported, as before.
 */
const V4_MARKERS: ReadonlySet<string> = new Set([
  'specialAbility', 'stickyBomb', 'slaved', 'pointDefenseLaser', 'ai.deployStyle', 'ai.assaultTransport', 'death.ejectPilot', 'pilotFindVehicle', 'poisoned', 'cleanupHazard',
  'firestormDynamicGeometryInfo', 'ai.wander', 'ai.hackInternet', 'container.internetHack',
]);

export function isV4Content(content: SimContent): boolean {
  for (const t of content.templates) {
    for (const c of t.components) {
      if (V4_MARKERS.has(c.type) && c.config !== null && typeof c.config === 'object' && Object.keys(c.config).length > 0) return true;
    }
  }
  return false;
}

export function partsM6bC(content: SimContent): PartsFragment {
  if (!isV4Content(content)) return { bind: bindCommands };
  return {
    factories: [
      ...specialAbilityFactories, ...commandButtonHuntFactories, ...droneFactories, ...pointDefenseFactories, ...deployStyleFactories, ...assaultTransportFactories,
      ...chinookDropFactories, ...pilotFactories, ...hazardFactories, ...projectileStreamFactories, ...subdualFactories, ...firestormFactories, ...wanderFactories,
      ...hackInternetFactories, ...internetHackContainFactories, ...preorderFactories,
    ],
    bind: bindCommands,
  };
}

function bindCommands(world: World): void {
  registerHackInternet(world);
  registerCommandButtonHunt(world);
  registerCombatDrop(world);
}
