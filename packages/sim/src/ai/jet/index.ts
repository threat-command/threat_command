// Owner: WP-B (Milestone 6). The full `ai.jet` (plan 7.2): a fixed-wing jet takes off from a runway, flies orders, returns to an airfield for ammo, lands, taxis to its slot and
// reloads; a helicopter (`needsRunway` false) keeps the M4 behaviour and gains the pad (take off, land, heal, take off again). Replaces the M4 factory of `ai/heli.ts`
// (a factory passed to the world replaces the built-in of the same type).

import type { ComponentFactory } from '../../contracts';
import { buildAi } from '../basic';
import { JetControl, wrapSlot } from './control';
import { readJetConfig } from './config';
import { withState } from '../../persist/registry';

export { JetControl, jetControlOf, legalLandingSpot } from './control';
export type { FlightState } from './control';
export { readJetConfig } from './config';
export type { JetConfig } from './config';

export const aiJetFactory: ComponentFactory = {
  type: 'ai.jet',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx) {
    const jetCfg = readJetConfig(config);
    // A runway jet is not a helicopter: it cannot hover, so a stopped jet circles instead of holding a hover goal (`AiConfig.jet`).
    const built = buildAi('ai.jet', obj, config, ctx.world, true, 'ai.jet', jetCfg.needsRunway);
    const baseSlot = obj.slots.ai as NonNullable<typeof obj.slots.ai>;
    const control = new JetControl(obj, ctx.world, jetCfg, built, baseSlot);
    obj.slots.ai = wrapSlot(control, baseSlot);
    const base = built.component;
    // save/load stage 2: the jet controller is the component's state (with the machine's, which `...base` carries)
    return withState({
      ...base,
      update(c) {
        control.update(c);
        // a jet never sleeps (EA UPDATE_SLEEP_NONE); a helicopter sleeps as the ground machine does
        const next = base.update?.(c) ?? 1;
        return jetCfg.needsRunway ? 1 : next;
      },
      onDisabledEdge: (_c, becomingDisabled) => {
        if (becomingDisabled) control.disabledEdge();
      },
      onCreate: () => {
        if (obj.producer !== null) return; // produced at an airfield: the parking place's exit gives it its first orders
        // Placed or spawned with no airfield: it flies at once (EA getProducerLocation). A helicopter takes off to its hover height, as in M4.
        obj.layer = 'air';
        if (!jetCfg.needsRunway) {
          obj.slots.locomotion?.setGoal({ pos: { x: obj.pos.x, y: obj.pos.y }, mode: 'direct', arriveWithin: 1 });
        }
      },
      writeHash(h) {
        base.writeHash(h);
        control.writeHash(h);
      },
    }, control);
  },
};

/** Registered by `parts/m6b.ts`: replaces the M4 helicopter-mode `ai.jet`. */
export const jetFactories: readonly ComponentFactory[] = [aiJetFactory];
