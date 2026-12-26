// `ai.flyingHarvester` (2050 only): the Argent Ferry's supply AI, docs/components/flying-harvester.md.
//
// The supply truck machine (truck.ts) on a hovering aircraft: it gathers from a supply dock, flies the dock legs (the dock behaviour issues direct moves for aircraft) and delivers to a
// supply center, with the same Logistics AI boost the Chinook reads. It carries nobody and drops nothing, so there is no flight status and no container: the aircraft never lands.
// Registered by `parts/u2050.ts` only for content that configures the type, so a Zero Hour ruleset gets no factory.

import type { ComponentFactory } from '../contracts';
import { buildSupplyAi } from './truck';

export const aiFlyingHarvesterFactory: ComponentFactory = {
  type: 'ai.flyingHarvester',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create: (obj, config, ctx) => {
    const { component } = buildSupplyAi('ai.flyingHarvester', obj, config, ctx.world, { heli: true }); // a helicopter hovers at its place while it has nothing to do
    // A Ferry that is disabled (a Static's jam, an EMP) no longer runs its AI, so it would hold the dock it hovers at, and the other Ferries would queue behind it for as long as the
    // disabling lasts (a Static jammed one at a supply dock for 5,500 ticks and starved the Argent economy). It leaves the dock queue the moment it is disabled; the dock behaviour
    // sees it is no longer admitted when the Ferry runs again and leaves by the exit (ai/dock).
    component.onDisabledEdge = (_c, disabled) => {
      if (!disabled) return;
      for (const o of ctx.world.objects()) o.slots.dock?.cancel(obj);
    };
    return component;
  },
};

export const flyingHarvesterFactories: ComponentFactory[] = [aiFlyingHarvesterFactory];
