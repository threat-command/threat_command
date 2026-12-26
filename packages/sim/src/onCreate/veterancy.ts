// Owner: WP-C (Milestone 6). onCreate.veterancy (EA `VeterancyGainCreate`, VeterancyGainCreate.cpp:60-90; docs/components/veterancy-create.md): at creation, when the
// owner has the required science (or none is required) and the object is trainable, the object starts at `startingLevel` (never lower than it is).
// With no sciences in a ruleset the module is inert, as in a skirmish without Generals powers.

import type { OnCreateVeterancyConfig } from '@threat-command/packs/sim';
import { VETERANCY_LEVELS } from '../contracts';
import type { Component, ComponentFactory, Ctx, HashWriter } from '../contracts';
import { moduleKey } from '../combat/slots';

export const onCreateVeterancyFactories: readonly ComponentFactory[] = [{
  type: 'onCreate.veterancy',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as OnCreateVeterancyConfig;
    return {
      type: 'onCreate.veterancy',
      key: moduleKey(obj, ctx, 'onCreate.veterancy'),
      onCreate(c: Ctx): void {
        const player = c.world.players[obj.owner];
        const xp = obj.slots.experience;
        if (player === undefined || xp === undefined || cfg.startingLevel === undefined) return;
        // V1: the science gate
        if (cfg.scienceRequired !== null && !player.sciences.has(cfg.scienceRequired)) return;
        // V2: only objects that can be trained
        if (obj.template.experience?.trainable !== true) return;
        // V3: raise to the starting level, never lower
        if (VETERANCY_LEVELS.indexOf(cfg.startingLevel) > VETERANCY_LEVELS.indexOf(xp.level)) xp.setLevel(cfg.startingLevel);
      },
      writeHash(_h: HashWriter): void {},
    };
  },
}];
