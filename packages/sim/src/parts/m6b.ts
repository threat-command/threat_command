// Owner: WP-B (Milestone 6). Air and weapons: jets, airfields, countermeasures, assisted targeting, the weapon commands.

import type { SimContent } from '../contracts';
import { jetFactories } from '../ai/jet';
import { airfieldFactories } from '../airfield';
import { assistedTargetingFactories } from '../combat/assistedTargeting';
import { countermeasuresFactories } from '../combat/countermeasures';
import { registerWeaponCommands } from '../commands/weapon';
import type { PartsFragment } from './index';

type Rec = Record<string, unknown>;

/** True when some template carries a `type` component whose (converted) config is usable. */
function anyConfigured(content: SimContent, type: string, usable: (config: Rec) => boolean): boolean {
  return content.templates.some((t) => t.components.some((c) => c.type === type && typeof c.config === 'object' && c.config !== null && usable(c.config as unknown as Rec)));
}

/**
 * The airfield, flare and Patriot modules are registered only for content that configures them. A gen.rules/2 pack names them with an empty config (no
 * geometry, no volleys): registering their factories would add inert components to those objects and change every recorded world hash of a scenario that
 * contains one, for nothing. They stay "unported" there, exactly as before, until the pack is imported as gen.rules/3.
 */
export function partsM6B(content: SimContent): PartsFragment {
  const factories = [
    ...jetFactories,
    ...(anyConfigured(content, 'parkingPlace', (c) => Array.isArray(c.slots) && c.slots.length > 0) ? airfieldFactories : []),
    ...(anyConfigured(content, 'countermeasures', (c) => Array.isArray(c.triggeredBy) && typeof c.volleySize === 'number') ? countermeasuresFactories : []),
    ...(anyConfigured(content, 'assistedTargeting', (c) => typeof c.assistingClipSize === 'number') ? assistedTargetingFactories : []),
  ];
  return {
    factories,
    bind(world) {
      registerWeaponCommands(world);
    },
  };
}
