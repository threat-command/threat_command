// Owner: WP-C (Milestone 6b). `ai.wander` (EA `WanderAIUpdate`, WanderAIUpdate.cpp:53-69): the ordinary AI with one addition: whenever the unit stands still it walks a short random way (5 to 50 units
// along each axis). The Dragon's fire wall pieces and a few scenery objects use it. It never sleeps (EA: "must not sleep"). Spec: docs/components/wander.md.

import type { Component, ComponentFactory, Sleep, UpdateContext } from '../contracts';
import { buildAi } from './basic';

export const wanderFactory: ComponentFactory = {
  type: 'ai.wander',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    const { component } = buildAi('ai.wander', obj, config, ctx.world, false);
    return {
      ...component,
      update(c: UpdateContext): Sleep {
        const slot = obj.slots.ai;
        if (slot !== undefined && slot.isIdle()) {
          // "If I'm standing still, move somewhere"
          const dx = c.world.rng.int(5, 50);
          const dy = c.world.rng.int(5, 50);
          slot.moveTo({ x: obj.pos.x + dx, y: obj.pos.y + dy });
        }
        component.update?.(c);
        return 1;
      },
    };
  },
};

export const wanderFactories: readonly ComponentFactory[] = [wanderFactory];
