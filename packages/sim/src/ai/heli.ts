// ai.jet in helicopter mode (plan 6.1, 6.2 heli; EA `JetAIUpdate.cpp:1708` builds `HeliAIStateMachine` when
// `NeedsRunway No`). Same state machine as ai.basic with three differences: every move is a direct (straight-line)
// air move, the unit keeps a hover goal at its own position whenever it is not travelling (so the locomotion holds
// its preferred height), and it attacks while hovering. Altitude itself is the locomotor's (`zAxis`). Runway jets,
// parking and return-to-base are M6.

import type { ComponentFactory } from '../contracts';
import { buildAi } from './basic';

export const aiJetFactory: ComponentFactory = {
  type: 'ai.jet',
  phase: 'normal',
  status: 'partial',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx) {
    const { component } = buildAi('ai.jet', obj, config, ctx.world, true);
    // Take off to the preferred height as soon as the object exists: the idle hover goal is what lifts it.
    return {
      ...component,
      onCreate: () => {
        obj.layer = 'air';
        obj.slots.locomotion?.setGoal({ pos: { x: obj.pos.x, y: obj.pos.y }, mode: 'direct', arriveWithin: 1 });
      },
    };
  },
};
