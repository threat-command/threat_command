// The engine parts fragments: one per work package, composed here. `realParts` (scenario/assembly.ts) merges the result with the M4 parts,
// so the CLI, the browser worker and the tests all build the same world.
// Milestone 5 (plan 4.2): `M5_FRAGMENTS` (a.ts .. d.ts). Milestone 6 (plan 5.2): `M6_FRAGMENTS` (m6a.ts .. m6d.ts), the same shape plus a controller
// factory: A's skirmish AI player, B's air and weapons, C's ground modules, D's vision, victory and client-facing services.
// Owner: orchestrator. Each work package fills its own file and leaves this one alone.

import type { ComponentFactory, ControllerFactory, SimContent, Services, World } from '../contracts';
import { partsA } from './a';
import { partsB } from './b';
import { partsC } from './c';
import { partsD } from './d';
import { partsM6A } from './m6a';
import { partsM6B } from './m6b';
import { partsM6C } from './m6c';
import { partsM6D } from './m6d';
import { partsM6bA } from './m6bA';
import { partsM6bB } from './m6bB';
import { partsM6bC } from './m6bC';
import { partsGlaA } from './glaA';
import { partsGlaB } from './glaB';
import { partsGlaC } from './glaC';

/** What one work package contributes to a world. Everything is optional. */
export interface PartsFragment {
  /** Component factories (production, docks, containers ...). */
  factories?: readonly ComponentFactory[];
  /** Service implementations (`buildAssistant`, `resources`, `ocl`, `vision` ...) that replace the phase 0 defaults. */
  services?: Partial<Services>;
  /** Called once with the finished world: register command handlers, AI behaviours, late-bound services. */
  bind?(world: World): void;
  /** Milestone 6: builds the controller of a computer player. Fragments are asked in order; the first non-null answer wins. */
  controllers?: ControllerFactory;
}

export type PartsFragmentProvider = (content: SimContent) => PartsFragment;

/** The fragments in merge order (A, B, C, D). Later fragments' services win; factories keep this order. */
export const M5_FRAGMENTS: readonly PartsFragmentProvider[] = [partsA, partsB, partsC, partsD];
/** The Milestone 6 fragments in merge order (A, B, C, D), applied after the M5 ones. */
export const M6_FRAGMENTS: readonly PartsFragmentProvider[] = [partsM6A, partsM6B, partsM6C, partsM6D];
/**
 * The Milestone 6b fragments in merge order (A, B, C), applied after the M6 ones: A powers and superweapons, B vision and the map world, C unit behaviours. WP-D's importer,
 * client and AI completion need no fragment of their own (the AI is the M6 controller factory). Each fragment is a stub from phase 0 and registers nothing yet.
 */
export const M6B_FRAGMENTS: readonly PartsFragmentProvider[] = [partsM6bA, partsM6bB, partsM6bC];

/**
 * The GLA milestone fragments in merge order (A, B, C), applied after the M6b ones: A workers, holes and the GLA base, B containers, riders and transports, C deception and infiltration.
 * WP-D's importer and client need no fragment. Each fragment registers a factory only for gen.rules/5 content (`isV5Content`); the stub files export empty arrays until their owners fill them.
 */
export const GLA_FRAGMENTS: readonly PartsFragmentProvider[] = [partsGlaA, partsGlaB, partsGlaC];

/** A composed set of fragments: the same fields as a fragment, `controllers` present only when some fragment has them. */
export type ComposedParts = Required<Pick<PartsFragment, 'factories' | 'services' | 'bind'>> & Pick<PartsFragment, 'controllers'>;

export function composeParts(content: SimContent, providers: readonly PartsFragmentProvider[]): ComposedParts {
  // persist: setup - the engine parts, composed once
  const fragments = providers.map((p) => p(content));
  const services: Partial<Services> = {};
  for (const f of fragments) Object.assign(services, f.services ?? {});
  const makers = fragments.map((f) => f.controllers).filter((c): c is ControllerFactory => c !== undefined);
  const controllers: ControllerFactory | undefined = makers.length === 0
    ? undefined
    : (player, config, world) => {
      for (const make of makers) {
        const c = make(player, config, world);
        if (c !== null) return c;
      }
      return null;
    };
  return {
    factories: fragments.flatMap((f) => [...(f.factories ?? [])]),
    services,
    bind(world: World): void {
      for (const f of fragments) f.bind?.(world);
    },
    ...(controllers === undefined ? {} : { controllers }),
  };
}

/** The merged Milestone 5 parts for compiled content. */
export function m5Parts(content: SimContent, providers: readonly PartsFragmentProvider[] = M5_FRAGMENTS): ComposedParts {
  return composeParts(content, providers);
}

/** The merged Milestone 6 parts for compiled content. */
export function m6Parts(content: SimContent, providers: readonly PartsFragmentProvider[] = M6_FRAGMENTS): ComposedParts {
  return composeParts(content, providers);
}

/** The merged Milestone 6b parts for compiled content. */
export function m6bParts(content: SimContent, providers: readonly PartsFragmentProvider[] = M6B_FRAGMENTS): ComposedParts {
  return composeParts(content, providers);
}

/** The merged GLA milestone parts for compiled content. */
export function glaParts(content: SimContent, providers: readonly PartsFragmentProvider[] = GLA_FRAGMENTS): ComposedParts {
  return composeParts(content, providers);
}
