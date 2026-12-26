// Owner: WP-A (Milestone 6b). Airborne delivery: `DeliverPayloadAIUpdate`, the parachute container, the MOAB homing and the bunker buster (the OCL step itself is `ocl/deliverPayload.ts`).
// Engine types this file registers: `ai.deliverPayload`, `container.parachute`, `smartBombTargetHoming`, `bunkerBuster`. Spec: docs/components/deliver-payload.md.
// A module type is registered here for every world; a world whose content never names one pays nothing (the factories are looked up by type).

import type { ComponentFactory } from '../contracts';
import { aiDeliverPayloadFactory } from './deliverPayload';
import { containParachuteFactory } from './parachute';
import { bunkerBusterFactory, smartBombTargetHomingFactory } from './smartBomb';

export { aiDeliverPayloadFactory, deliverPayloadOf } from './deliverPayload';
export type { DeliveryData, DeliveryView, DeliverPayloadHandle } from './deliverPayload';
export { containParachuteFactory } from './parachute';
export type { ParachuteSlot } from './parachute';
export { bunkerBusterFactory, smartBombTargetHomingFactory } from './smartBomb';

export const payloadFactories: readonly ComponentFactory[] = [aiDeliverPayloadFactory, containParachuteFactory, smartBombTargetHomingFactory, bunkerBusterFactory];
